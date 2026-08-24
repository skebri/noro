/**
 * Quantity-tier selection.
 *
 * Pure, provider-independent, and deliberately narrow: given a set of tiers and a
 * quantity, which tier applies? Nothing here reads a price, because what a tier's price
 * *means* is not settled and this module refuses to guess.
 *
 * ## Why the price is not in scope
 *
 * The CRM's product response carries `tiers[] { min_qty, price, label }`, and `price` is
 * the total for the pack rather than a price per unit: `src/lib/products.ts:490` selects
 * `tiers.find(t => t.min_qty === v.pack)` and assigns it to the variant's price, and the
 * product detail page then divides by the pack size to get something to display
 * (`PdpProduct.tsx:673`, `unitPrice: v.price / qty`). The Shopify capture in `_source/`
 * agrees: Kaching's `discountValue` for the two-pack of Trakice is 3290 against a single
 * price of 1890.
 *
 * Meanwhile the target schema in docs/architecture/03-data-model.md specifies
 * `price_tiers.unit_amount_minor` — a price per unit.
 *
 * Those are two different quantities, and a helper that assumed either one would be wrong
 * half the time and silently. So selection is generic over the caller's own tier type: an
 * adapter attaches a pack total, the future Postgres repository attaches a unit amount, and
 * both share this boundary logic instead of reimplementing it.
 *
 * ## Why selection needs to be shared at all
 *
 * Because it is currently done three different ways. `mergeServerPricing` matches
 * `min_qty === pack` — an exact equality, so a tier at `min_qty: 3` does not apply to a
 * quantity of four. The landing-page form indexes `PRICES` by position. The cart drawer
 * does not tier at all. One of those is a bug the moment a customer orders five of
 * something, and it is not obvious from any of the three call sites which.
 */

/**
 * The minimum a tier must state to be selectable.
 *
 * `maxQuantity` is optional and `null` means unbounded. Both are needed: an open-ended top
 * tier is the normal case, and a bounded tier is how a "2 or 3 packs" offer is expressed
 * without implying it also applies to thirty.
 */
export type QuantityTier = {
	readonly minQuantity: number;
	readonly maxQuantity?: number | null;
	/** Traceability back to the rule that priced the line. See `PriceAdjustment.ref`. */
	readonly ref?: string | null;
	readonly label?: string | null;
};

/**
 * Selects the tier that applies to a quantity, or null if none does.
 *
 * The most specific applicable tier wins: the highest `minQuantity` that does not exceed
 * the quantity, and whose `maxQuantity` — if it states one — is not below it. That rule
 * makes an unsorted tier list safe to pass in, which matters because the CRM does not
 * promise an order.
 *
 * Returning null rather than falling back to the lowest tier is the whole point. A quantity
 * no tier covers is `quantity_not_offered`, and the caller decides; quietly pricing five
 * units at the single-unit rate is how a customer is overcharged, and quietly pricing them
 * at the three-pack rate is how Noro is.
 *
 * Ties on `minQuantity` resolve to the earlier entry so the result is deterministic, but a
 * tie is a configuration error — `validateQuantityTiers` reports it.
 */
export function selectQuantityTier<T extends QuantityTier>(tiers: readonly T[], quantity: number): T | null {
	if (!Number.isInteger(quantity) || quantity < 1) return null;

	let selected: T | null = null;

	for (const tier of tiers) {
		if (tier.minQuantity > quantity) continue;
		if (tier.maxQuantity != null && quantity > tier.maxQuantity) continue;
		// Strictly greater, so the first of two tiers sharing a boundary is kept.
		if (selected === null || tier.minQuantity > selected.minQuantity) selected = tier;
	}

	return selected;
}

export const TIER_PROBLEM_CODES = [
	'min_quantity_not_positive_integer',
	'max_quantity_not_positive_integer',
	'max_below_min',
	'duplicate_min_quantity',
	'overlapping_range',
] as const;

export type TierProblemCode = (typeof TIER_PROBLEM_CODES)[number];

/**
 * A malformed tier set, in the shape an operator screen can point at.
 *
 * `index` rather than a message about "the third tier", so the caller can highlight the row.
 */
export type TierProblem = {
	readonly code: TierProblemCode;
	readonly index: number;
	readonly detail: string;
};

/**
 * Checks a tier set for the configurations that make selection ambiguous.
 *
 * Returns problems rather than throwing, matching `checkOrderMoney`: whoever fixes a price
 * list wants the whole list of what is wrong with it, not whichever check ran first.
 *
 * Overlap is reported because it is undetectable at selection time — `selectQuantityTier`
 * returns *an* answer for an overlapping set, and that answer is stable, so a wrong price
 * would be applied consistently and never look like a bug.
 */
export function validateQuantityTiers(tiers: readonly QuantityTier[]): TierProblem[] {
	const problems: TierProblem[] = [];

	tiers.forEach((tier, index) => {
		if (!Number.isInteger(tier.minQuantity) || tier.minQuantity < 1) {
			problems.push({
				code: 'min_quantity_not_positive_integer',
				index,
				detail: `minQuantity is ${tier.minQuantity}; a tier starts at a whole number of units`,
			});
			return;
		}

		if (tier.maxQuantity != null) {
			if (!Number.isInteger(tier.maxQuantity) || tier.maxQuantity < 1) {
				problems.push({
					code: 'max_quantity_not_positive_integer',
					index,
					detail: `maxQuantity is ${tier.maxQuantity}; use null for an unbounded tier`,
				});
				return;
			}
			if (tier.maxQuantity < tier.minQuantity) {
				problems.push({
					code: 'max_below_min',
					index,
					detail: `maxQuantity ${tier.maxQuantity} is below minQuantity ${tier.minQuantity}, so the tier covers nothing`,
				});
				return;
			}
		}

		for (let other = 0; other < index; other += 1) {
			const earlier = tiers[other]!;
			if (!Number.isInteger(earlier.minQuantity) || earlier.minQuantity < 1) continue;

			if (earlier.minQuantity === tier.minQuantity) {
				problems.push({
					code: 'duplicate_min_quantity',
					index,
					detail: `minQuantity ${tier.minQuantity} is already claimed by tier ${other}`,
				});
				continue;
			}

			// Only a bounded tier can overlap: two unbounded tiers differ by their start,
			// and the higher one simply wins from there on, which is the intended shape.
			const earlierEnd = earlier.maxQuantity ?? Number.POSITIVE_INFINITY;
			const tierEnd = tier.maxQuantity ?? Number.POSITIVE_INFINITY;
			const bounded = earlier.maxQuantity != null || tier.maxQuantity != null;

			if (bounded && tier.minQuantity <= earlierEnd && earlier.minQuantity <= tierEnd) {
				problems.push({
					code: 'overlapping_range',
					index,
					detail: `range ${tier.minQuantity}–${tier.maxQuantity ?? '∞'} overlaps tier ${other}`,
				});
			}
		}
	});

	return problems;
}
