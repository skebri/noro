import type {CommercialResolutionOutcome, ResolutionFailureCode} from './resolution';
import {failureOriginOf} from './resolution';

/**
 * Order intake lifecycle semantics.
 *
 * Types and one pure function, establishing the distinction the next phase's intake
 * boundary is built on:
 *
 * ```text
 * submission_received  !=  order_accepted
 * ```
 *
 * ## Why they must be different states
 *
 * A customer can do everything right and Noro still be unable to accept the order. The
 * reasons are all internal:
 *
 * - no price list is configured for the membership (`price_list_unavailable`)
 * - the VAT treatment has never been verified (`tax_configuration_unverified`)
 * - the membership offers no payment method (`payment_method_unavailable`)
 * - the country has no membership in any market the entry point may sell
 *   (`market_not_found`, `market_country_not_found`)
 * - the entry point has no commercial configuration at all (`market_scope_not_established`)
 * - no courier route exists for the membership (`oms_route_not_found`)
 *
 * A system with one state has to choose between two lies in that situation: tell the
 * customer the order failed, and lose a sale that Noro wants and can fulfil by hand; or
 * tell them it succeeded, and record an acceptance nothing downstream can honour. The
 * second is worse, because it is invisible — the order looks accepted in every report and
 * no courier ever collects it.
 *
 * So receipt is a fact about *storage* and acceptance is a claim about *commerce*. Noro can
 * be certain of the first the moment the row is written, and the second only after
 * `resolveCommercialContext` has produced a market, a currency, a payment method and a
 * route. The lifecycle keeps them apart so that "we have your order" and "we have accepted
 * your order" are separately true.
 *
 * ## Error ownership
 *
 * The resolver already sorts failures by who has to act — `ResolutionFailureOrigin` is
 * `customer_input` or `configuration` — and that axis carries straight through to the
 * lifecycle:
 *
 * | Resolution failure | Lifecycle state | Who acts | What the customer is told |
 * | --- | --- | --- | --- |
 * | `customer_input` | `submission_rejected` | the customer | something they submitted needs correcting |
 * | `configuration` | `needs_operator` | Noro | the order is received; Noro is completing it |
 *
 * Both retain the submission. A configuration failure especially must not discard it: the
 * data is perfectly good and the only thing missing is a decision at Noro, so throwing it
 * away converts a Noro problem into a lost customer.
 *
 * ## What this file is not
 *
 * Not a state machine, not persistence, and not a queue. There is no transition table, no
 * `orders` write and no exception-queue implementation here — the next phase owns all
 * three, and building them before the boundary that produces the states would be inventing
 * transitions nothing has requested. This file exists so that phase starts from a
 * vocabulary rather than choosing one under pressure.
 */

export const SUBMISSION_STATES = [
	/**
	 * Noro holds the customer's data durably and has claimed nothing about it.
	 *
	 * The first state of every submission, reached before commercial resolution runs. It is
	 * an honest thing to tell a customer — "we have your details" — and it commits Noro to
	 * nothing about price, tax, payment or delivery.
	 */
	'submission_received',
	/**
	 * Commercial resolution succeeded and Noro has taken responsibility for the order.
	 *
	 * The only state that may be reported to a customer as an accepted order, and the only
	 * one from which fulfilment may be attempted.
	 */
	'order_accepted',
	/**
	 * Retained, unaccepted, and blocked by something at Noro.
	 *
	 * The submission is intact and the customer needs to do nothing. An operator has a
	 * configuration decision to make — a price list, a tax position, a courier, a market.
	 */
	'needs_operator',
	/**
	 * Retained, unaccepted, and blocked by the submitted data.
	 *
	 * An unreadable country, an address nobody can decide, a payment method this membership
	 * does not offer. Rejected in the sense that it cannot proceed as submitted, not in the
	 * sense that it was thrown away — an operator can still phone the customer.
	 */
	'submission_rejected',
] as const;

export type SubmissionState = (typeof SUBMISSION_STATES)[number];

/** True only for the state in which Noro has made a commercial commitment. */
export function isCommercialAcceptance(state: SubmissionState): boolean {
	return state === 'order_accepted';
}

/**
 * Who has to do something before a submission can progress.
 *
 * `none` is not "nobody cares" — it is the state where the lifecycle is satisfied and
 * fulfilment, not correction, is the next step.
 */
export type SubmissionActionOwner = 'noro' | 'customer' | 'none';

/**
 * What happens to one submission after commercial resolution has run.
 *
 * Deliberately not a copy of the resolution: the caller still holds that, with its
 * diagnostics. This is only the lifecycle consequence, in the shape an intake handler and
 * an operator screen both need.
 */
export type SubmissionDisposition = {
	readonly state: SubmissionState;
	/** Whether Noro may describe this to the customer as an accepted order. */
	readonly commercialCommitment: boolean;
	readonly actionOwner: SubmissionActionOwner;
	/** The resolution failure to record against the submission, or null on acceptance. */
	readonly failureCode: ResolutionFailureCode | null;
};

/**
 * Maps a resolution outcome onto its lifecycle consequence.
 *
 * Total over the outcome type and over the failure taxonomy, so a failure code added to the
 * resolver cannot arrive here without a lifecycle answer: every code is already classified
 * `customer_input` or `configuration`, and those are the two branches.
 *
 * Note what is absent. There is no branch that discards a submission, and none that reports
 * a commercial commitment on a failure — `commercialCommitment` is true in exactly one
 * place. That is the guarantee this function exists to make mechanical rather than
 * remembered.
 */
export function submissionDispositionFor(outcome: CommercialResolutionOutcome): SubmissionDisposition {
	if (outcome.outcome === 'resolved') {
		return {state: 'order_accepted', commercialCommitment: true, actionOwner: 'none', failureCode: null};
	}

	const code = outcome.failure.code;
	return failureOriginOf(code) === 'configuration'
		? {state: 'needs_operator', commercialCommitment: false, actionOwner: 'noro', failureCode: code}
		: {state: 'submission_rejected', commercialCommitment: false, actionOwner: 'customer', failureCode: code};
}
