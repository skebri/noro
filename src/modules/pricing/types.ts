import {z} from 'zod';

import type {Money} from './money';

/**
 * The pricing contract.
 *
 * Two shapes, split along the trust boundary — the same split `modules/commerce/order.ts`
 * makes between `OrderSubmission` and `CanonicalOrder`, and for the same reason.
 *
 * `PricingSelection` is what a client may ask for: which products, how many, which offer,
 * which coupon code, which shipping method. It is parsed with zod and `.strict()`, so a
 * caller that sends `unitPrice` is *refused* rather than having the key stripped. Stripping
 * is the dangerous outcome: a landing page would keep sending prices and keep believing
 * they applied.
 *
 * `PricingResult` is what the server produced. Every amount on it is `Money` — integer
 * minor units with a currency — and none of it can be asserted by a caller.
 *
 * ## The invariants, stated once
 *
 * ```text
 * lineSubtotal   = baseUnitAmount × quantity + Σ line adjustments
 * subtotal       = Σ lineSubtotal
 * discountTotal  = Σ orderAdjustments                      (zero or negative)
 * orderTotal     = subtotal + discountTotal + shippingAmount
 * ```
 *
 * `taxAmount` is **not** a term in that sum. Both Noro markets display tax-inclusive
 * prices — `markets.taxMode` is `inclusive_single_rate`, and the live terms page states
 * "sve cene ... uključuju PDV" — so tax is *contained in* `orderTotal` and derived with
 * `taxIncludedIn`, never added to it. Adding it would overcharge every order by the VAT
 * rate, which is the one arithmetic mistake here that looks deliberate.
 *
 * `checkPricingResult` in `./snapshot.ts` verifies all of the above.
 *
 * ## What is deliberately absent
 *
 * **No `codAmount`.** What a courier must collect is a payment question, not a pricing
 * one: `OrderMoney.codAmount` already exists on the canonical order and is deliberately
 * independent of `orderTotal` there, because an upsell, a partial prepayment or a card
 * order all break the equality. Deriving it here would encode `codAmount = orderTotal` as
 * a permanent invariant in the one place it is hardest to unpick.
 *
 * **No product, order or catalogue types.** Lines carry opaque references. Pricing must
 * not grow a second `Product`, and `modules/catalog` already owns the first one.
 *
 * **No currency conversion.** A price list either matches the membership's currency or is
 * a `price_list_currency_mismatch`. Converting at a rate nobody chose is how a EUR amount
 * gets charged as MKD.
 */

// ── Context: server-produced, never from a payload ───────────────────────────────

/**
 * The commercial facts pricing is allowed to depend on.
 *
 * Structurally a subset of `CommercialResolution` from `modules/commerce`, so a resolved
 * commercial context can be passed straight in — see the assignability test in
 * `./pricing.test.ts`, which is what keeps the two from drifting.
 *
 * Declared here as its own type rather than imported, for two reasons. It keeps this module
 * a leaf: `modules/commerce` imports `Money` from here, and importing its types back would
 * make the dependency circular. And it states positively what pricing may read — a market,
 * a country, a currency, a tax rate and a price list — rather than being handed an OMS
 * route and a credentials pointer it has no business seeing.
 *
 * Every field is server-owned. `resolveCommercialContext` derives all of them from the
 * normalised destination country and the trusted intake channel.
 */
export type PricingContext = {
	readonly marketCode: string;
	/** Normalised ISO-3166-1 alpha-2. Never the free text that produced it. */
	readonly countryIso2: string;
	/**
	 * The market membership.
	 *
	 * Carried because it, not the country, is what a price list is keyed on. Croatia is a
	 * member of `BALKAN_COD` and of `EU`; pricing the two the same way is exactly the bug
	 * the membership split exists to prevent.
	 */
	readonly marketCountryId: string;
	/** The currency this order is sold in. Authoritative over any price list's own. */
	readonly currency: string;
	readonly currencyExponent: number;
	/** Basis points, or null where the tax treatment is unverified. Never coerce to 0. */
	readonly vatRateBp: number | null;
	/** Resolved by `market_country.price_list_ref ?? market.default_price_list_ref`. */
	readonly priceList: string | null;
};

// ── Selection: untrusted input ───────────────────────────────────────────────────

/**
 * One line a client asked to be priced.
 *
 * Identifiers and a quantity. `.strict()` for the reason `orderLineSubmission` is: zod's
 * default is to strip unknown keys, so a price on a line would vanish silently instead of
 * being refused.
 *
 * `productRef` and `variantRef` are deliberately opaque strings rather than a union of the
 * identifier namespaces. §8 of the brief records that whether a Noro product has one SKU
 * identity across Shopify, the CRM and the landing pages is *unverified*; naming a
 * namespace here would encode an answer this repository does not have. Resolving a
 * reference to a catalogue entry is the authority's job, and `unknown_product` is what it
 * returns when it cannot.
 */
export const pricingSelectionLine = z
	.object({
		productRef: z.string().trim().min(1).max(200),
		variantRef: z.string().trim().max(200).optional(),
		quantity: z.number().int().positive().max(1000),
	})
	.strict();

export type PricingSelectionLine = z.infer<typeof pricingSelectionLine>;

/**
 * Everything a client may contribute to a price.
 *
 * Note what a client *may* name: an offer, a coupon code, a shipping method. All three are
 * references the server then validates — §15's rule that a client may select an offer id
 * but never a final unit price, and §17's that the browser submits `couponCode` while the
 * server resolves the discount.
 */
export const pricingSelection = z
	.object({
		lines: z.array(pricingSelectionLine).max(100).default([]),
		/** A landing-page tier index or a bundle code. Validated, never trusted. */
		selectedOffer: z.string().trim().max(120).optional(),
		/** A code only. The discount it is worth is resolved server-side. */
		couponCode: z.string().trim().max(80).optional(),
		/**
		 * The commercial shipping method, not a fulfilment provider.
		 *
		 * §18: an OMS route says who carries the parcel and is not what shipping costs. The
		 * two are resolved independently and a route is never read as a price.
		 */
		shippingMethodRef: z.string().trim().max(120).optional(),
	})
	.strict();

export type PricingSelection = z.infer<typeof pricingSelection>;

/**
 * One pricing request: trusted context plus untrusted selection.
 *
 * Nested rather than flattened so the trust boundary is visible in the type. A flat object
 * mixing `currency` with `couponCode` invites a caller to populate the wrong half, and the
 * whole point is that one half cannot come from a request body.
 */
export type PricingRequest = {
	readonly context: PricingContext;
	readonly selection: PricingSelection;
};

// ── Result: server-produced ──────────────────────────────────────────────────────

/**
 * What kind of thing reduced a price.
 *
 * Kept as separate kinds rather than collapsed into one `discountPercent`, which §16 asks
 * for and the evidence requires. Three genuinely different concepts are live today:
 *
 * - **`quantity_tier`** — three packs of one product for 4.790 RSD (`src/lib/products.ts`,
 *   and `tiers[]` on the CRM's product response).
 * - **`bundle`** — Drops plus MouthTape sold as `noro-sleep-bundle`, a product of its own
 *   with its own SKU (`0008` in the Shopify capture under `_source/`).
 * - **`promotion`** — the "3+1" offer, where a customer selects the third tier and receives
 *   four packs (`PRICE_CONFIG['4490'].quantity === 4` in `src/lib/constants.ts`). That is
 *   not a tier whose unit price happens to be lower; the quantity shipped differs from the
 *   quantity chosen, and a tier model cannot express it.
 *
 * One percentage field would flatten all three into a number that reconstructs none of
 * them, and reporting could then never answer which offer sold.
 */
export const PRICE_ADJUSTMENT_KINDS = [
	'quantity_tier',
	'bundle',
	'promotion',
	'coupon',
	/** A discount on the shipping price, not on goods. Free shipping is this, not a coupon. */
	'shipping_discount',
] as const;

export type PriceAdjustmentKind = (typeof PRICE_ADJUSTMENT_KINDS)[number];

/**
 * One reason an amount is lower than list, and by how much.
 *
 * `amount` is zero or negative, so a consumer adds it and can never forget to subtract it —
 * the same convention `OrderMoney.discountAmount` uses, and `checkOrderMoney` already
 * refuses a positive discount for the same reason.
 *
 * `ref` is what makes the price traceable to the rule that produced it (§23): a tier id, a
 * promotion code, a coupon code.
 */
export type PriceAdjustment = {
	readonly kind: PriceAdjustmentKind;
	readonly ref: string | null;
	readonly label: string | null;
	/** Zero or negative. */
	readonly amount: Money;
};

/**
 * A priced line.
 *
 * `lineSubtotal` is authoritative and `effectiveUnitAmount` is **derived for display**.
 * That ordering is forced by the data, not chosen for convenience: Noro sells three packs
 * of Drops for 4.790 RSD, and 479.000 minor units do not divide by three. Any model that
 * treats a unit price as the authoritative figure has to round it, and 159.667 × 3 is
 * 479.001 — a dinar the customer was never quoted.
 *
 * `CanonicalOrderLine` used to be unable to carry these tiers at all — `checkOrderMoney`
 * required `lineTotal === unitPrice × quantity` exactly, which no rounding of 4.790 ÷ 3
 * satisfies. That defect was corrected by giving the canonical line the same
 * base-plus-adjustments shape this type has, so a priced line now translates onto an
 * order without losing the tier or inventing a unit price.
 */
export type PricingLine = {
	readonly productRef: string;
	readonly variantRef: string | null;
	readonly quantity: number;
	/** List price for one unit, before any adjustment. From the price list. */
	readonly baseUnitAmount: Money;
	/**
	 * `lineSubtotal ÷ quantity`, rounded.
	 *
	 * For display only, and never a term in any sum. See the note above: for a tier priced
	 * as a pack total this does not multiply back to `lineSubtotal`.
	 */
	readonly effectiveUnitAmount: Money;
	/** Authoritative. `baseUnitAmount × quantity + Σ adjustments`. */
	readonly lineSubtotal: Money;
	readonly adjustments: readonly PriceAdjustment[];
};

/**
 * An authoritative price, as applied.
 *
 * Serialisable by construction — every field is a primitive, a `Money`, or an array of
 * either — so it can be persisted next to an order without a mapping layer when the
 * canonical order table lands. `pricedAt` is an ISO-8601 string rather than a `Date` for
 * that reason and one more: `Object.freeze` does not stop `Date.prototype.setTime`, so a
 * frozen snapshot holding a `Date` is not actually immutable.
 */
export type PricingResult = {
	/** The one currency every amount here is in. Equal to `context.currency`. */
	readonly currency: string;
	readonly currencyExponent: number;

	readonly lines: readonly PricingLine[];
	/** Σ `lineSubtotal`. Line-level adjustments are already inside it. */
	readonly subtotal: Money;
	/** Order-level reductions only — a coupon, an order promotion. Never line tiers again. */
	readonly orderAdjustments: readonly PriceAdjustment[];
	/** Σ `orderAdjustments`. Zero or negative. */
	readonly discountTotal: Money;
	/** The commercial price of shipping. Not a fulfilment cost and not an OMS route. */
	readonly shippingAmount: Money;
	/**
	 * Tax contained in `orderTotal`, or **null where the treatment is unverified**.
	 *
	 * Null is the correct value for every `BALKAN_COD` membership today: `vatRateBp` is null
	 * on all four, and whether Noro charges tax on a cash-on-delivery export into them is a
	 * question nobody has answered. Zero would silently assert a fiscal position.
	 */
	readonly taxAmount: Money | null;
	/** `subtotal + discountTotal + shippingAmount`. Tax-inclusive; tax is not added. */
	readonly orderTotal: Money;

	// ── Auditability (§23) ─────────────────────────────────────────────────────────

	/** Which authority produced this. `PricingAuthority.id`, e.g. `crm.price-cart`. */
	readonly authority: string;
	/** The price list applied, or null where the authority does not expose one. */
	readonly priceListRef: string | null;
	/**
	 * The authority's own version or effective marker for the rules applied.
	 *
	 * Null is honest for an authority that publishes none — the CRM's `price-cart` response
	 * carries no version field. Recording null says "this price is not reproducible from a
	 * version" rather than implying it is.
	 */
	readonly pricingVersion: string | null;
	readonly appliedOffer: string | null;
	readonly appliedCoupon: string | null;
	/** ISO-8601, UTC. */
	readonly pricedAt: string;
};
