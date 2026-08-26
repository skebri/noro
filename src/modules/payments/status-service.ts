import type {CorvusTransactionStatus} from '@/server/integrations/corvus';
import {CORVUS_TRANSACTION_TYPES, corvusNumericCurrencyCode, corvusOutcomeOf, isCorvusError} from '@/server/integrations/corvus';

import type {PaymentDependencies} from './dependencies';
import type {AttemptPatch} from './repository';
import {canTransition} from './state-machine';
import {activateSubscriptionForPaidAttempt, recordSubscriptionCredential} from './subscriptions';
import type {PaymentAttemptRecord, PaymentCheckoutRecord, PaymentEventSource, PaymentMessageCode, PaymentStatus, PublicPaymentStatus} from './types';
import {isOpenPaymentStatus} from './types';

/**
 * Two things: what the browser may know, and how the provider's answer becomes a state.
 *
 * ## The public view
 *
 * `publicStatusOf` reduces an attempt to the frozen `PublicPaymentStatus` shape. No amount,
 * no order number, no provider text. The status endpoint is public and an attempt id,
 * while unguessable, will sit in browser history and support screenshots.
 *
 * ## Confirmation
 *
 * `confirmAttempt` is the **only** code path that moves an attempt to `paid` or
 * `authorized`. It asks `/status` over mutual TLS and believes the answer only after
 * checking that it is about this order number, in this currency, for this amount. A
 * mismatch on any of the three is `failed` with a reason — a person looks at it — never a
 * quiet `paid`.
 *
 * When there is no client certificate the provider cannot be asked, and the honest answer
 * is `unavailable`: the attempt stays `pending_confirmation`, the customer sees
 * `confirmation_delayed`, and reconciliation retries on its schedule. That is the state of
 * the test store today.
 */

export function messageCodeOf(attempt: PaymentAttemptRecord): PaymentMessageCode {
	switch (attempt.status) {
		case 'created':
		case 'pending_redirect':
			return attempt.cancelSignalledAt !== null ? 'cancelled_by_customer' : 'awaiting_redirect';
		case 'pending_confirmation':
			return attempt.reconciliationAttempts > 0 || attempt.failureReason !== null ? 'confirmation_delayed' : 'awaiting_confirmation';
		case 'authorized':
			return 'payment_authorized';
		case 'paid':
			return 'payment_confirmed';
		case 'declined':
			return 'payment_declined';
		case 'cancelled':
			return 'payment_cancelled';
		case 'expired':
			return 'payment_expired';
		case 'refund_pending':
			return 'payment_refund_pending';
		case 'partially_refunded':
			return 'payment_partially_refunded';
		case 'refunded':
			return 'payment_refunded';
		case 'failed':
			return 'payment_failed';
	}
}

export function publicStatusOf(attempt: PaymentAttemptRecord, checkout: PaymentCheckoutRecord | null): PublicPaymentStatus {
	return {
		paymentAttemptId: attempt.id,
		status: attempt.status,
		terminal: !isOpenPaymentStatus(attempt.status),
		orderId: checkout?.orderId ?? null,
		messageCode: messageCodeOf(attempt),
	};
}

/** `GET /api/v1/payments/{id}/status`. Read-only: it never asks the provider. */
export async function publicPaymentStatus(attemptId: string, deps: PaymentDependencies): Promise<PublicPaymentStatus | null> {
	const attempt = await deps.repository.findAttempt(attemptId);
	if (attempt === null) return null;
	const checkout = await deps.repository.findCheckout(attempt.checkoutId);
	return publicStatusOf(attempt, checkout);
}

// ── Confirmation ─────────────────────────────────────────────────────────────────

export type ConfirmationOutcome =
	| {readonly kind: 'settled'; readonly attempt: PaymentAttemptRecord}
	| {readonly kind: 'noop'; readonly attempt: PaymentAttemptRecord; readonly reason: string}
	| {readonly kind: 'unavailable'; readonly reason: 'account_not_enabled' | 'certificate_unavailable'}
	| {readonly kind: 'pending'; readonly reason: string; readonly retryable: boolean};

/** Attempt statuses a `/status` answer may change. `authorized` waits for `/complete`, not a poll. */
const CONFIRMABLE: readonly PaymentStatus[] = ['pending_redirect', 'pending_confirmation', 'expired'];

/** The reduced provider record written on the attempt. Codes, statuses, the mask Corvus already applied. */
function patchFrom(status: CorvusTransactionStatus): AttemptPatch {
	return {
		approvalCode: status.approvalCode,
		providerReference: status.rrn,
		providerStatus: status.status ?? 'unknown',
		responseCode: status.responseCode,
		responseMessage: status.responseMessage,
		cardType: status.cardType,
		maskedCard: status.maskedCard,
		transactionType: status.transactionType === null ? null : (CORVUS_TRANSACTION_TYPES[status.transactionType] ?? status.transactionType),
		providerMetadata: {
			acquirerCode: status.acquirerCode,
			currencyCode: status.currencyCode,
			reportedAmountMinor: status.amountMinor,
			installments: status.installments,
			transactionDateTime: status.transactionDateTime,
		},
		releaseLease: true,
	};
}

/**
 * Asks the provider what happened to an attempt and records the answer.
 *
 * `source` names who is asking, for the event log: the return route (`status_query`) or
 * the scheduled worker (`reconciliation`).
 */
export async function confirmAttempt(
	attempt: PaymentAttemptRecord,
	source: Extract<PaymentEventSource, 'status_query' | 'reconciliation'>,
	deps: PaymentDependencies,
): Promise<ConfirmationOutcome> {
	const log = deps.logger.child({scope: 'payments', paymentAttemptId: attempt.id, account: attempt.merchantAccountKey});

	if (!CONFIRMABLE.includes(attempt.status)) {
		return {kind: 'noop', attempt, reason: `status_${attempt.status}_not_confirmable`};
	}

	const client = deps.managementClientFor(attempt.merchantAccountKey);
	if (client === null) return {kind: 'unavailable', reason: 'account_not_enabled'};
	if (!client.available) return {kind: 'unavailable', reason: 'certificate_unavailable'};

	let status: CorvusTransactionStatus;
	try {
		status = await client.status({orderNumber: attempt.corvusOrderNumber, currency: attempt.currency});
	} catch (error) {
		const code = isCorvusError(error) ? error.code : 'unknown';
		const retryable = isCorvusError(error) ? error.retryable : false;
		// The provider's own error text is kept out of the log line and put in the event as
		// a code; the description can name the order number and is stored, not logged.
		log.warn('provider status query failed', {code, retryable, source});
		await deps.repository.recordEvent({
			attemptId: attempt.id,
			fromStatus: attempt.status,
			toStatus: attempt.status,
			source,
			detail: {query: 'status', outcome: 'error', code, description: isCorvusError(error) ? error.message.slice(0, 200) : null},
			at: deps.now(),
		});
		return {kind: 'pending', reason: code, retryable};
	}

	const at = deps.now();
	const base = patchFrom(status);

	// ── Is the answer about this attempt? ────────────────────────────────────────
	const mismatch =
		status.orderNumber !== null && status.orderNumber !== attempt.corvusOrderNumber
			? 'order_number_mismatch'
			: status.currencyCode !== null && status.currencyCode !== corvusNumericCurrencyCode(attempt.currency)
				? 'currency_mismatch'
				: null;
	if (mismatch !== null) {
		log.error('provider status answer does not match the attempt', {reason: mismatch});
		const failed = await deps.repository.transition({
			attemptId: attempt.id,
			from: attempt.status,
			to: 'failed',
			source,
			detail: {query: 'status', outcome: mismatch},
			patch: {...base, failureReason: mismatch, nextCheckAt: null},
			at,
		});
		return failed === null ? {kind: 'pending', reason: 'lost_race', retryable: true} : {kind: 'settled', attempt: failed};
	}

	const outcome = corvusOutcomeOf(status, attempt.requireComplete);
	const amountAgrees = status.amountMinor === null || status.amountMinor === attempt.amountMinor;

	let target: PaymentStatus | null;
	let failureReason: string | null = null;
	switch (outcome) {
		case 'approved_sale':
			target = amountAgrees ? 'paid' : 'failed';
			failureReason = amountAgrees ? null : 'amount_mismatch';
			break;
		case 'approved_preauth':
			target = amountAgrees ? 'authorized' : 'failed';
			failureReason = amountAgrees ? null : 'amount_mismatch';
			break;
		case 'partially_completed':
			// A partial capture is a merchant action after authorization; the amount differs
			// by design and is recorded in the metadata rather than compared.
			target = 'paid';
			break;
		case 'declined':
			target = 'declined';
			break;
		case 'voided':
			target = 'cancelled';
			break;
		case 'refunded':
		case 'partially_refunded':
			// Refunded implies captured. From a pending state that is two moves, and the
			// first records that the money was taken.
			target = 'paid';
			break;
		case 'unknown':
			target = null;
			break;
	}

	if (target === null) {
		await deps.repository.recordEvent({
			attemptId: attempt.id,
			fromStatus: attempt.status,
			toStatus: attempt.status,
			source,
			detail: {query: 'status', outcome: 'unknown', providerStatus: status.status, responseCode: status.responseCode},
			at: deps.now(),
		});
		return {kind: 'pending', reason: `provider_status_${status.status ?? 'absent'}`, retryable: true};
	}

	if (!canTransition(attempt.status, target)) {
		// Reachable only for `expired → cancelled`/`failed` and similar edge combinations;
		// recorded rather than forced, because forcing is how a table stops being a rule.
		log.warn('provider status answer implies a move the state machine refuses; left for a person', {
			from: attempt.status,
			to: target,
			outcome,
			reason: failureReason,
		});
		await deps.repository.recordEvent({
			attemptId: attempt.id,
			fromStatus: attempt.status,
			toStatus: attempt.status,
			source,
			detail: {query: 'status', outcome, refused: `${attempt.status}->${target}`},
			at: deps.now(),
		});
		return {kind: 'noop', attempt, reason: `illegal_${attempt.status}_to_${target}`};
	}

	const moved = await deps.repository.transition({
		attemptId: attempt.id,
		from: attempt.status,
		to: target,
		source,
		detail: {query: 'status', outcome, providerStatus: status.status, responseCode: status.responseCode, amountAgrees},
		patch: {...base, failureReason, nextCheckAt: null, lastCheckedAt: at},
		at,
	});
	if (moved === null) return {kind: 'pending', reason: 'lost_race', retryable: true};

	let settled = moved;
	if ((outcome === 'refunded' || outcome === 'partially_refunded') && settled.status === 'paid') {
		const refundTarget: PaymentStatus = outcome === 'refunded' ? 'refunded' : 'partially_refunded';
		settled =
			(await deps.repository.transition({
				attemptId: attempt.id,
				from: 'paid',
				to: refundTarget,
				source,
				detail: {query: 'status', outcome},
				at,
			})) ?? settled;
	}

	if (failureReason !== null) {
		log.error('provider approved a different amount than the attempt asked for', {
			reason: failureReason,
			expectedMinor: attempt.amountMinor,
			reportedMinor: status.amountMinor,
		});
	} else {
		log.info('payment attempt settled from provider status', {status: settled.status, outcome, source});
	}

	if (status.accountId !== null && settled.paymentType === 'subscription') {
		await recordSubscriptionCredential(settled, {accountId: status.accountId, subscriptionExpDate: status.subscriptionExpDate}, deps);
	}

	if (settled.status === 'paid' || settled.status === 'partially_refunded' || settled.status === 'refunded') {
		await onPaymentCaptured(settled, deps);
	}

	return {kind: 'settled', attempt: settled};
}

/**
 * What happens once money is confirmed captured: the checkout is marked paid, a
 * subscription is activated, and the paid intent is offered to the order of record.
 *
 * Idempotent by construction. `markCheckoutPaid` is conditional on `status = 'open'`, so
 * a second confirmation of the same attempt finds nothing to do; the handoff runs only
 * when the checkout transitioned here and now.
 */
export async function onPaymentCaptured(attempt: PaymentAttemptRecord, deps: PaymentDependencies): Promise<void> {
	const paidAt = attempt.paidAt ?? deps.now();
	const checkout = await deps.repository.markCheckoutPaid(attempt.checkoutId, paidAt);
	if (checkout === null) return;

	await activateSubscriptionForPaidAttempt(attempt, deps);

	const detail = await deps.repository.findCheckoutDetail(checkout.id);
	if (detail === null) return;
	const log = deps.logger.child({scope: 'payments', paymentAttemptId: attempt.id, checkoutId: checkout.id});
	try {
		const result = await deps.handoff.handOff(detail, attempt);
		await deps.repository.recordHandoff(checkout.id, {
			status: result.status,
			reason: result.status === 'done' ? null : result.reason,
			orderId: result.status === 'done' ? result.orderId : null,
		});
		log.info('paid checkout offered to the order of record', {handoff: deps.handoff.id, outcome: result.status});
	} catch (error) {
		await deps.repository.recordHandoff(checkout.id, {status: 'failed', reason: 'handoff_threw', orderId: null});
		log.error('paid checkout handoff threw', {error, handoff: deps.handoff.id});
	}
}
