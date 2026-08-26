import type {CorvusReturnParams} from '@/server/integrations/corvus';
import {corvusAccount, corvusCancelReturnOrderNumber, isCorvusError, verifyCorvusSuccessReturn} from '@/server/integrations/corvus';

import type {PaymentDependencies} from './dependencies';
import {confirmAttempt} from './status-service';
import {recordSubscriptionCredential} from './subscriptions';
import type {PaymentAttemptRecord} from './types';

/**
 * The browser comes back.
 *
 * Corvus sends the customer's browser to `success_url` or `cancel_url` (manual v5.3.29,
 * §3.4.1), by POST or GET as the store is configured. Those two requests are the only
 * thing Corvus ever sends this application unprompted — there is no server-to-server
 * notification — and both arrive through a browser, which means both can be forged,
 * replayed, or never arrive at all.
 *
 * So:
 *
 * - A **success return** is verified against the signature Corvus computed with the store's
 *   secret key, over every returned parameter except `signature`. A valid signature proves
 *   Corvus produced these parameters for this store. It does **not** prove the acquirer
 *   approved the payment beyond doubt at this moment, and it says nothing about the
 *   amount — so a verified return moves the attempt to `pending_confirmation` and no
 *   further. `/status` decides `paid`.
 * - A **cancel return** is unsigned. It is a UI signal: the customer left the hosted form.
 *   It is recorded on the attempt and changes no state; reconciliation settles the attempt
 *   from the provider's own answer.
 * - Every return that names an attempt is recorded as an event, including the ones that
 *   fail verification, so a forgery campaign is visible in the audit trail.
 *
 * Nothing here reads an amount from the return, and nothing here returns anything to the
 * browser except an opaque attempt id.
 */

export type SuccessReturnOutcome =
	| {readonly outcome: 'received'; readonly attemptId: string; readonly status: PaymentAttemptRecord['status']}
	| {readonly outcome: 'replayed'; readonly attemptId: string; readonly status: PaymentAttemptRecord['status']}
	| {readonly outcome: 'rejected'; readonly attemptId: string; readonly reason: 'signature_mismatch' | 'missing_signature' | 'account_not_enabled'}
	| {readonly outcome: 'unknown_order'};

export type CancelReturnOutcome = {readonly outcome: 'signalled'; readonly attemptId: string} | {readonly outcome: 'unknown_order'};

/** The parameters worth keeping from a success return: names only, plus the two identifiers. */
function returnDetail(parameters: CorvusReturnParams): Record<string, unknown> {
	return {
		parameters: Object.keys(parameters).sort(),
		language: parameters.language ?? null,
		hasApprovalCode: typeof parameters.approval_code === 'string' && parameters.approval_code.length > 0,
		hasAccountId: typeof parameters.account_id === 'string' && parameters.account_id.length > 0,
	};
}

export async function handleSuccessReturn(params: CorvusReturnParams, deps: PaymentDependencies): Promise<SuccessReturnOutcome> {
	const log = deps.logger.child({scope: 'payments', endpoint: 'return.success'});
	const orderNumber = params.order_number;
	if (typeof orderNumber !== 'string' || orderNumber.length === 0) return {outcome: 'unknown_order'};

	const attempt = await deps.repository.findAttemptByOrderNumber(orderNumber);
	if (attempt === null) {
		log.warn('success return for an unknown order number');
		return {outcome: 'unknown_order'};
	}

	let secretKey: string;
	try {
		secretKey = corvusAccount(deps.config, attempt.merchantAccountKey).secretKey;
	} catch (error) {
		log.error('success return for an attempt whose account is no longer enabled', {
			paymentAttemptId: attempt.id,
			code: isCorvusError(error) ? error.code : 'unknown',
		});
		return {outcome: 'rejected', attemptId: attempt.id, reason: 'account_not_enabled'};
	}

	const verification = verifyCorvusSuccessReturn(params, secretKey);
	if (!verification.ok) {
		const reason = verification.reason === 'missing_order_number' ? 'missing_signature' : verification.reason;
		log.warn('success return failed verification', {paymentAttemptId: attempt.id, reason});
		await deps.repository.recordEvent({
			attemptId: attempt.id,
			fromStatus: attempt.status,
			toStatus: attempt.status,
			source: 'success_return',
			detail: {outcome: 'rejected', reason, parameters: Object.keys(params).sort()},
			at: deps.now(),
		});
		return {outcome: 'rejected', attemptId: attempt.id, reason};
	}

	const {result} = verification;
	const now = deps.now();

	if (attempt.status !== 'pending_redirect') {
		// A second delivery of the same return, or a return for an attempt reconciliation
		// already settled. Recorded, never re-applied.
		await deps.repository.recordEvent({
			attemptId: attempt.id,
			fromStatus: attempt.status,
			toStatus: attempt.status,
			source: 'success_return',
			detail: {outcome: 'replay', ...returnDetail(result.parameters)},
			at: deps.now(),
		});
		log.info('success return replayed', {paymentAttemptId: attempt.id, status: attempt.status});
		return {outcome: 'replayed', attemptId: attempt.id, status: attempt.status};
	}

	const moved = await deps.repository.transition({
		attemptId: attempt.id,
		from: 'pending_redirect',
		to: 'pending_confirmation',
		source: 'success_return',
		detail: {outcome: 'verified', ...returnDetail(result.parameters)},
		patch: {
			approvalCode: result.approvalCode,
			returnReceivedAt: now,
			// Confirm now; if that cannot happen, the worker picks it up on the next tick.
			nextCheckAt: now,
			providerMetadata: {returnLanguage: result.language},
		},
		at: now,
	});
	if (moved === null) {
		// Lost the race to a concurrent delivery of the same return.
		const current = (await deps.repository.findAttempt(attempt.id)) ?? attempt;
		return {outcome: 'replayed', attemptId: attempt.id, status: current.status};
	}

	if (result.accountId !== null && moved.paymentType === 'subscription') {
		const stored = await recordSubscriptionCredential(moved, {accountId: result.accountId, subscriptionExpDate: result.subscriptionExpDate}, deps);
		if (stored !== 'stored') log.warn('subscription credential from the return was not stored', {reason: stored, paymentAttemptId: moved.id});
	}

	log.info('success return verified', {paymentAttemptId: moved.id});

	// Best effort, immediately: a customer waiting on the result page deserves an answer
	// now when the certificate is available. Every failure mode leaves the attempt in
	// `pending_confirmation` for reconciliation.
	const confirmation = await confirmAttempt(moved, 'status_query', deps);
	const status = confirmation.kind === 'settled' || confirmation.kind === 'noop' ? confirmation.attempt.status : moved.status;
	if (confirmation.kind === 'unavailable') {
		log.info('immediate confirmation unavailable; left for reconciliation', {reason: confirmation.reason, paymentAttemptId: moved.id});
	}
	return {outcome: 'received', attemptId: moved.id, status};
}

export async function handleCancelReturn(params: CorvusReturnParams, deps: PaymentDependencies): Promise<CancelReturnOutcome> {
	const log = deps.logger.child({scope: 'payments', endpoint: 'return.cancel'});
	const orderNumber = corvusCancelReturnOrderNumber(params);
	if (orderNumber === null) return {outcome: 'unknown_order'};

	const attempt = await deps.repository.findAttemptByOrderNumber(orderNumber);
	if (attempt === null) {
		log.warn('cancel return for an unknown order number');
		return {outcome: 'unknown_order'};
	}

	const now = deps.now();
	await deps.repository.markCancelSignalled(attempt.id, now);
	await deps.repository.recordEvent({
		attemptId: attempt.id,
		fromStatus: attempt.status,
		toStatus: attempt.status,
		source: 'cancel_return',
		detail: {outcome: 'signalled', language: params.language ?? null},
		at: deps.now(),
	});
	log.info('cancel return recorded', {paymentAttemptId: attempt.id, status: attempt.status});
	return {outcome: 'signalled', attemptId: attempt.id};
}
