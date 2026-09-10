import {CorvusError} from '@/server/integrations/corvus';

import type {PaymentDependencies} from './dependencies';
import type {PaymentAttemptRecord, PaymentSubscriptionRecord} from './types';

/**
 * The subscription boundary: the data model and the seam, **not** the recurring charge.
 *
 * Corvus subscriptions work in two halves (manual v5.3.29, §3.2.3 and §4.1.6). The initial
 * payment is an ordinary hosted-form transaction with `subscription=true`; its success
 * return carries `account_id` and `subscription_exp_date`. Every later charge is a
 * server-to-server `/next_sub_payment` carrying that `account_id`, a new `order_number`,
 * the amount and a hash.
 *
 * The hash for `/next_sub_payment` is documented in two conflicting forms — with and
 * without the new amount and currency in the hashed string — and Corvus has been asked
 * which applies. Until the answer arrives, `chargeNext` below refuses to run. It exists so
 * that the call site, the data it needs and the outcome it records are already agreed;
 * the one line that sends the request is what waits.
 *
 * ## The credential
 *
 * `account_id` is the thing that charges a card without the cardholder present. It is
 * encrypted with `PAYMENTS_ENCRYPTION_KEY` the moment it arrives, stored only as ciphertext,
 * never logged, never returned, and only ever decrypted inside `chargeNext`. A deployment
 * without the key cannot start a subscription at all — see `checkout-service.ts`.
 */

/** `DDMMYYYY` as Corvus returns it → `YYYY-MM-DD`, or null when it is not a calendar date. */
export function subscriptionExpDateFrom(value: string | null | undefined): string | null {
	if (typeof value !== 'string' || !/^\d{8}$/.test(value)) return null;
	const day = Number(value.slice(0, 2));
	const month = Number(value.slice(2, 4));
	const year = Number(value.slice(4, 8));
	const date = new Date(Date.UTC(year, month - 1, day));
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
	return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * One calendar month later, clamped to the last day of the shorter month, at the same UTC
 * time. The 31st of January charges on the 28th (or 29th) of February and then on the 28th
 * thereafter; that is the conventional reading of "monthly" and it never skips a month.
 */
export function nextMonthlyChargeDate(from: Date): Date {
	const year = from.getUTCFullYear();
	const month = from.getUTCMonth();
	const day = from.getUTCDate();
	const daysInNext = new Date(Date.UTC(year, month + 2, 0)).getUTCDate();
	return new Date(
		Date.UTC(year, month + 1, Math.min(day, daysInNext), from.getUTCHours(), from.getUTCMinutes(), from.getUTCSeconds()),
	);
}

/**
 * Seals and stores the credential a success return or a `/status` answer carried.
 *
 * Idempotent: a replayed return re-seals the same value under a fresh nonce and overwrites
 * the same column. Nothing here activates the agreement — that waits for the payment to be
 * confirmed `paid`.
 */
export async function recordSubscriptionCredential(
	attempt: PaymentAttemptRecord,
	credential: {accountId: string; subscriptionExpDate: string | null},
	deps: PaymentDependencies,
): Promise<'stored' | 'no_subscription' | 'no_secret_box'> {
	if (attempt.paymentType !== 'subscription') return 'no_subscription';
	if (deps.secretBox === null) return 'no_secret_box';
	const subscription = await deps.repository.findSubscriptionByCheckout(attempt.checkoutId);
	if (subscription === null) return 'no_subscription';
	await deps.repository.storeSubscriptionCredential(subscription.id, {
		// Bound to the subscription id, so a ciphertext copied onto another row will not open.
		accountIdCiphertext: deps.secretBox.seal(credential.accountId, subscription.id),
		subscriptionExpDate: subscriptionExpDateFrom(credential.subscriptionExpDate),
		at: deps.now(),
	});
	return 'stored';
}

/** Activates the agreement behind a confirmed initial payment. Safe to call more than once. */
export async function activateSubscriptionForPaidAttempt(
	attempt: PaymentAttemptRecord,
	deps: PaymentDependencies,
): Promise<PaymentSubscriptionRecord | null> {
	if (attempt.paymentType !== 'subscription' || attempt.status !== 'paid') return null;
	const subscription = await deps.repository.findSubscriptionByCheckout(attempt.checkoutId);
	if (subscription === null) return null;
	if (subscription.status !== 'pending_initial') return subscription;
	if (!subscription.hasAccountId) {
		deps.logger.warn('subscription initial payment confirmed without a stored account_id', {
			subscriptionId: subscription.id,
			paymentAttemptId: attempt.id,
		});
		return subscription;
	}
	const activatedAt = attempt.paidAt ?? deps.now();
	return deps.repository.activateSubscription(subscription.id, {nextChargeAt: nextMonthlyChargeDate(activatedAt), activatedAt});
}

export type SubscriptionChargeRequest = {
	readonly subscription: PaymentSubscriptionRecord;
	/** A fresh order number for this charge; never the initial one. */
	readonly corvusOrderNumber: string;
};

export type SubscriptionChargeOutcome =
	| {readonly kind: 'charged'; readonly approvalCode: string | null}
	| {readonly kind: 'declined'; readonly responseCode: number | null}
	| {readonly kind: 'blocked'; readonly reason: string};

/** The seam a recurring-charge worker will call. */
export interface SubscriptionChargeAdapter {
	chargeNext(request: SubscriptionChargeRequest): Promise<SubscriptionChargeOutcome>;
}

export const NEXT_SUB_PAYMENT_BLOCKED_REASON =
	'next_sub_payment_hash_unconfirmed: the manual documents the /next_sub_payment hash both as SHA1(key+order_number+store_id) and as SHA1(key+order_number+store_id+version+new_amount+currency); CorvusPay has been asked which applies and no recurring charge is sent until it answers.';

/** The only implementation today. It sends nothing. */
export function blockedSubscriptionChargeAdapter(): SubscriptionChargeAdapter {
	return {
		async chargeNext() {
			return {kind: 'blocked', reason: NEXT_SUB_PAYMENT_BLOCKED_REASON};
		},
	};
}

/** Thrown by anything that would call `/next_sub_payment` before the hash is confirmed. */
export function nextSubPaymentNotImplemented(): CorvusError {
	return new CorvusError('not_implemented', NEXT_SUB_PAYMENT_BLOCKED_REASON);
}
