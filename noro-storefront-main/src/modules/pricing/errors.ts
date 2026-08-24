/**
 * Pricing failure taxonomy.
 *
 * The same shape as `modules/commerce/resolution.ts`, and for the same reason: a failure
 * has to say *whose problem it is* before anyone can act on it. A missing price list is a
 * Noro decision; an expired coupon is something to tell the customer; a CRM timeout is
 * neither and is the only one of the three worth retrying.
 *
 * Three origins rather than resolution's two. Resolution has no provider to call — it
 * reads configuration and answers deterministically, so `configuration` and
 * `customer_input` cover it. Pricing may sit in front of an external authority (the CRM
 * today, per docs/architecture/09-integration-audit.md), and "the authority did not
 * answer" is a third thing. Collapsing it into `configuration` would put a transient
 * outage in the queue a person works by hand.
 *
 * Nothing here is a *price*. A failure never carries a fallback amount, because a
 * fallback amount is what the client-side pricing this module replaces was made of.
 */

/**
 * Who has to do something about a pricing failure.
 *
 * `authority` is the only retryable origin. The other two return the same answer however
 * many times they are asked, exactly as in resolution.
 */
export type PricingFailureOrigin = 'customer_input' | 'configuration' | 'authority';

/**
 * Every way pricing can fail, and whose problem each one is.
 *
 * Two names deliberately differ from their counterparts in the resolution taxonomy even
 * though they describe related conditions:
 *
 * - `price_list_not_resolved` versus resolution's `price_list_unavailable`. Resolution's
 *   fires when no reference is *configured* on the membership; this one fires when a
 *   reference exists and pricing could not turn it into a usable list. Two different
 *   remedies — configure a membership, or fix a list — so two codes.
 * - `tax_treatment_unverified` versus resolution's `tax_configuration_unverified`. Same
 *   business condition, reached from the other side: resolution refuses up front when the
 *   caller declared `requires.tax`, and this fires when a pricing result would have to
 *   state a tax figure that no one has established. Keeping the names distinct means a log
 *   line says which layer refused.
 */
export const PRICING_FAILURE_CODES = {
	/** Nothing to price. A cart with no lines has no total, and zero is not one. */
	empty_selection: 'customer_input',
	/** A selected product or variant is not in the catalogue this price list covers. */
	unknown_product: 'customer_input',
	/** The quantity asked for falls outside every configured tier. */
	quantity_not_offered: 'customer_input',
	/** The offer or tier the client selected does not exist. */
	offer_not_found: 'customer_input',
	/** The offer exists and does not apply to this selection, market or quantity. */
	offer_not_applicable: 'customer_input',
	/** No coupon with this code. Never a silent zero discount. */
	coupon_not_found: 'customer_input',
	/** The coupon exists and its restrictions exclude this order. */
	coupon_not_applicable: 'customer_input',
	/** The coupon is outside its validity window or past its redemption limit. */
	coupon_expired: 'customer_input',

	/** A price-list reference resolved to no usable list. */
	price_list_not_resolved: 'configuration',
	/** The list exists and carries no price for this product at this quantity. */
	price_not_configured: 'configuration',
	/**
	 * The price list's currency is not the currency the market membership sells in.
	 *
	 * §11 of the brief in full: a EUR amount must not be charged as MKD because the number
	 * exists. `market_country.currency` wins, and a list that disagrees is a configuration
	 * error rather than something to convert on the fly at a rate nobody chose.
	 */
	price_list_currency_mismatch: 'configuration',
	/** Tiers overlap, duplicate a boundary, or invert min and max. See `./tiers.ts`. */
	tier_configuration_invalid: 'configuration',
	/** A shipping method was selected and no price is configured for it. */
	shipping_price_not_configured: 'configuration',
	/** A tax figure was required and the membership's VAT treatment is null. */
	tax_treatment_unverified: 'configuration',

	/** The authority could not be reached, timed out, or refused. Retryable. */
	authority_unavailable: 'authority',
	/** The authority answered in a shape this application cannot trust. */
	authority_response_invalid: 'authority',
} as const satisfies Record<string, PricingFailureOrigin>;

export type PricingFailureCode = keyof typeof PRICING_FAILURE_CODES;

export function pricingFailureOriginOf(code: PricingFailureCode): PricingFailureOrigin {
	return PRICING_FAILURE_CODES[code];
}

/** True when a failure needs a Noro decision rather than better customer input. */
export function isPricingConfigurationFailure(code: PricingFailureCode): boolean {
	return PRICING_FAILURE_CODES[code] === 'configuration';
}

/** True when asking again could produce a different answer. Only `authority` qualifies. */
export function isPricingFailureRetryable(code: PricingFailureCode): boolean {
	return PRICING_FAILURE_CODES[code] === 'authority';
}

/**
 * A pricing failure, in the shape an exception queue consumes.
 *
 * `detail` is written for whoever has to fix it and never interpolates customer input or a
 * coupon code, because this string reaches logs. The caller already holds the submission.
 */
export type PricingFailure = {
	readonly code: PricingFailureCode;
	readonly origin: PricingFailureOrigin;
	readonly detail: string;
};

export function pricingFailure(code: PricingFailureCode, detail: string): PricingFailure {
	return {code, origin: PRICING_FAILURE_CODES[code], detail};
}
