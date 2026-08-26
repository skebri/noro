import type {PaymentAttemptRecord, PaymentCheckoutDetail} from './types';

/**
 * The handoff: a **paid** checkout becomes an order in the order of record.
 *
 * This is the port through which card orders will reach the CRM. It is called exactly once
 * per paid checkout, only after `/status` has confirmed capture, and its implementation is
 * expected to be idempotent on the checkout id — a retry after a timeout must find the
 * order it already created rather than create another.
 *
 * ## Why the only implementation today is `blocked`
 *
 * Read from the CRM source (`server/storefront/order-intake.js`, snapshot 2026-07-13):
 *
 * - `POST /public/storefront/orders` creates every order with `payment_option = 'COD'` and
 *   `cod_amount = total` (lines 186 and 305). There is no field through which a caller can
 *   say "this order is prepaid". A card order created through it would be shipped with a
 *   cash-on-delivery instruction for the full amount — the customer would be charged twice.
 * - The dispatcher (`oms-retry.js`, lines 28–37) selects `status = 'new'` and ships it. It
 *   does not look at payment, so there is no state in which an order can wait for money.
 * - The endpoint fires the Klaviyo *Placed Order* and Meta *Purchase* events at creation,
 *   so even an order created and then corrected would already have been counted.
 * - The CRM has no `EU` market (`config-db.js`, lines 427–437); `market_code: 'EU'` is
 *   refused with `Nepoznato tržište` (`order-intake.js`, lines 246–247).
 *
 * So the safe move is to create nothing and say why. `payment_checkouts.handoff_status`
 * records `blocked` with the reason, which is what an operator screen and the
 * reconciliation report read. The moment the CRM offers a prepaid-order contract, the
 * implementation swaps here and nothing upstream changes.
 *
 * ## The CRM change this port is waiting for
 *
 * One authenticated server-to-server endpoint (or a `noro_commerce` namespace on the
 * existing one) that accepts: `payment_option = 'CARD'`, `cod_amount = 0`, a payment
 * reference (`payment_attempts.corvus_order_number` and the provider RRN), the priced lines
 * as charged, an idempotency key equal to the checkout id, and a market the CRM knows —
 * plus a dispatcher rule that sends a `CARD` order without a collection amount. Until that
 * exists, `handoff_status = 'blocked'` is the truthful state of every paid card checkout.
 */

export type HandoffOutcome =
	| {readonly status: 'done'; readonly orderId: string}
	| {readonly status: 'pending'; readonly reason: string}
	| {readonly status: 'blocked'; readonly reason: string}
	| {readonly status: 'failed'; readonly reason: string};

export interface PaidOrderHandoff {
	readonly id: string;
	handOff(checkout: PaymentCheckoutDetail, attempt: PaymentAttemptRecord): Promise<HandoffOutcome>;
}

export const CRM_HANDOFF_BLOCKED_REASON =
	'crm_prepaid_order_contract_missing: POST /public/storefront/orders records every order as COD with cod_amount = total and the dispatcher ships status=new without a payment gate; the CRM also has no EU market. A prepaid-order endpoint (payment_option=CARD, cod_amount=0, payment reference, idempotency on checkout id, EU market) is required before a paid card checkout can become an order.';

/** The only implementation that exists: records the block, creates nothing. */
export function blockedCrmHandoff(reason: string = CRM_HANDOFF_BLOCKED_REASON): PaidOrderHandoff {
	return {
		id: 'crm.blocked',
		async handOff() {
			return {status: 'blocked', reason};
		},
	};
}

/** A test double that "creates" an order and remembers what it was given. */
export function recordingHandoff(orderIdFor: (checkoutId: string) => string): PaidOrderHandoff & {calls: {checkoutId: string; attemptId: string}[]} {
	const calls: {checkoutId: string; attemptId: string}[] = [];
	return {
		id: 'recording',
		calls,
		async handOff(checkout, attempt) {
			calls.push({checkoutId: checkout.id, attemptId: attempt.id});
			return {status: 'done', orderId: orderIdFor(checkout.id)};
		},
	};
}
