import type {PaymentStatus} from './types';

/**
 * The payment state machine, as a table.
 *
 * Every legal move is listed explicitly and everything else is illegal, including moves
 * that look harmless. The dangerous ones this table exists to prevent:
 *
 * - **`pending_redirect → paid`**, or anything → `paid` without `pending_confirmation` or
 *   a `/status` answer behind it. A browser return is a claim; only the provider's own
 *   answer settles it. The service enforces *who* may make a move (a `/status` result is
 *   the only source allowed to reach `paid`); this table enforces *which* moves exist.
 * - **`paid → declined`**, `paid → expired`, `paid → cancelled`. Captured money does not
 *   un-capture. It is refunded, through the refund states, or the record is `failed` for a
 *   person to look at.
 * - **`declined → anything`**, `refunded → anything`, `failed → anything`. A terminal
 *   answer is final; a second attempt is a second attempt row, never a resurrected one.
 *
 * ## The one deliberate reopening
 *
 * `expired → authorized | paid | declined` is legal. A customer can pay on the hosted form
 * and lose their connection before the return reaches this application; if the pending
 * window passes with no evidence, the attempt is marked `expired` so the checkout can be
 * retried — but the money may have been captured, and when `/status` later says so, the
 * record must be able to say it too. Every other state is reached only forward.
 *
 * ## Same-state moves
 *
 * A move from a state to itself is not in the table and `canTransition` says so. Replays
 * — a second delivery of the same success return, a reconciliation pass on an attempt
 * already confirmed — are handled by the services as *no-ops that record an event*,
 * not as transitions, so they show up in the audit trail without touching the state.
 */
const TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
	created: ['pending_redirect', 'cancelled', 'expired', 'failed'],
	// `authorized`, `paid` and `declined` directly from `pending_redirect` are what
	// reconciliation produces when the customer paid and never came back: `/status` is
	// the source, and it is as authoritative there as it is after a return.
	pending_redirect: ['pending_confirmation', 'authorized', 'paid', 'declined', 'cancelled', 'expired', 'failed'],
	pending_confirmation: ['authorized', 'paid', 'declined', 'cancelled', 'expired', 'failed'],
	// A preauthorization is completed (`/complete`) into `paid`, voided (`/cancel`) into
	// `cancelled`, or lapses after the acquirer's window into `expired`.
	authorized: ['paid', 'cancelled', 'expired', 'failed'],
	paid: ['refund_pending', 'partially_refunded', 'refunded', 'failed'],
	declined: [],
	cancelled: [],
	expired: ['authorized', 'paid', 'declined'],
	// A refund the provider refuses leaves the money where it was: back to `paid`.
	refund_pending: ['paid', 'partially_refunded', 'refunded', 'failed'],
	partially_refunded: ['refund_pending', 'refunded', 'failed'],
	refunded: [],
	failed: [],
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
	return TRANSITIONS[from].includes(to);
}

/** The states reachable from `from`, for tests and operator tooling. */
export function legalTransitionsFrom(from: PaymentStatus): readonly PaymentStatus[] {
	return TRANSITIONS[from];
}

export class IllegalPaymentTransitionError extends Error {
	readonly from: PaymentStatus;
	readonly to: PaymentStatus;

	constructor(from: PaymentStatus, to: PaymentStatus) {
		super(`Illegal payment transition ${from} → ${to}.`);
		this.name = 'IllegalPaymentTransitionError';
		this.from = from;
		this.to = to;
	}
}

export function assertTransition(from: PaymentStatus, to: PaymentStatus): void {
	if (!canTransition(from, to)) throw new IllegalPaymentTransitionError(from, to);
}

/**
 * States from which no forward move exists.
 *
 * `expired` is *not* terminal — see the reopening note above — and neither is `paid`,
 * which can still be refunded. "Terminal for the customer" is a different question,
 * answered by `isOpenPaymentStatus` in `./types.ts`.
 */
export function isTerminalPaymentStatus(status: PaymentStatus): boolean {
	return TRANSITIONS[status].length === 0;
}

/**
 * The statuses a `/status` answer is allowed to *produce*.
 *
 * Kept next to the table because it is the other half of the same rule: the table says
 * `pending_confirmation → paid` exists, this says only a provider answer may take it.
 */
export const STATUS_QUERY_OUTCOMES: readonly PaymentStatus[] = [
	'authorized',
	'paid',
	'declined',
	'cancelled',
	'expired',
	'partially_refunded',
	'refunded',
	'failed',
];
