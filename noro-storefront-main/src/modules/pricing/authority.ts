import type {PricingFailure} from './errors';
import type {PricingRequest, PricingResult} from './types';

/**
 * The pricing authority port.
 *
 * One interface, one question: *what does this customer pay?* Behind it, today, sits the
 * CRM — `POST /public/storefront/shop/price-cart` is what prices every live cart, per
 * docs/architecture/09-integration-audit.md. Behind it later sits a Postgres price
 * repository. The application layer is not supposed to be able to tell the difference,
 * which is the requirement §24 states and the reason this is a port rather than a function
 * that calls the CRM.
 *
 * The shape is deliberately the same as `CatalogRepository` in `modules/catalog` — a port
 * in the domain module, adapters outside it. That module has already made the swap this one
 * is preparing for, so copying its structure is cheaper than inventing a second one.
 *
 * ## Why an outcome rather than an exception
 *
 * Because most pricing failures are business events. A coupon that expired, a quantity no
 * tier covers, a market with no price list — each belongs on a record with a code, and an
 * exception thrown through a pricing call loses the reason along with the result.
 * `resolveCommercialContext` returns an outcome for exactly this reason, and pricing sits
 * next to it in the same request.
 *
 * An adapter may still throw for genuine infrastructure faults it cannot classify. Callers
 * should treat that as `authority_unavailable`.
 *
 * ## What an implementation must never do
 *
 * Read a price from the request. There is nowhere to put one — `PricingSelection` is
 * `.strict()` and carries no monetary field — and an adapter that reaches around that by
 * accepting an amount from somewhere else defeats the entire boundary. It must also never
 * substitute a fallback price when the authority is unreachable: a stale or invented price
 * that a customer is then charged is worse than a checkout that says it cannot price.
 */
export type PricingOutcome =
	| {readonly outcome: 'priced'; readonly result: PricingResult}
	| {readonly outcome: 'failed'; readonly failure: PricingFailure};

export interface PricingAuthority {
	/**
	 * Stable identifier, recorded on every result as `PricingResult.authority`.
	 *
	 * This is what makes a historical price attributable during migration: with a CRM
	 * adapter and a Postgres repository both live behind one interface during shadow
	 * comparison, "which system produced this number" has to be answerable from the stored
	 * result rather than from a deployment date.
	 */
	readonly id: string;

	price(request: PricingRequest): Promise<PricingOutcome>;
}

/** Convenience constructors, so an adapter does not hand-build the union. */
export function priced(result: PricingResult): PricingOutcome {
	return {outcome: 'priced', result};
}

export function pricingFailed(failure: PricingFailure): PricingOutcome {
	return {outcome: 'failed', failure};
}
