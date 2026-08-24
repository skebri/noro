/**
 * Pack offers in the cart.
 *
 * Noro sells multi-packs at a pack price that does not divide into a whole per-unit amount:
 * three Drops are 4790 RSD, not 3 × 1596.67. The CRM prices a line by matching the *exact*
 * quantity against its `quantity_tiers` (`docs/architecture/14-crm-current-state.md` §E) and
 * charges the base price × quantity for any quantity no tier covers. So "one more" on a
 * three-pack is not 4790 + something — it is four units at full price, 7960 RSD, a worse deal
 * than the customer had a click earlier.
 *
 * This module is what keeps the cart honest about that. A line carries the amount actually
 * quoted for its quantity (`quoted`), never a rounded unit price, and the quantity stepper
 * moves between the quantities that have an offer rather than by ±1 into a quantity nobody
 * priced. The server (`/api/v1/shop/price-cart`) remains the authority for what is charged;
 * this is the optimistic display, and it agrees with the server by construction because both
 * apply the same exact-match rule to the same tier table.
 */

import type {CartLine} from './cart';
import {offerVariantsFor} from './products';

/** One quantity the storefront has a price for. `price` is the total for `qty` units. */
export type OfferTier = {qty: number; price: number; compare?: number | null; label?: string | null};

/** Sorted, deduplicated by quantity, first entry wins on a duplicate. */
export function normalizeTiers(tiers: readonly OfferTier[]): OfferTier[] {
	const byQty = new Map<number, OfferTier>();
	for (const t of tiers) {
		if (!Number.isInteger(t.qty) || t.qty < 1 || !(t.price >= 0)) continue;
		if (!byQty.has(t.qty)) byQty.set(t.qty, t);
	}
	return [...byQty.values()].sort((a, b) => a.qty - b.qty);
}

/** The static pack offers for a handle, as `OfferTier`s. Empty for an unknown handle. */
export function staticTiersFor(handle: string): OfferTier[] {
	return normalizeTiers(offerVariantsFor(handle).map(v => ({qty: v.pack, price: v.price, compare: v.compare ?? null, label: v.title})));
}

/**
 * The tier table a cart line prices against: what the product page knew when the line was
 * added (which already includes CRM overrides), else the static configuration. A bundle has a
 * single tier at quantity one and is priced linearly, which is also the CRM's rule for bundles.
 */
export function tiersFor(line: Pick<CartLine, 'handle' | 'offer' | 'type'>): OfferTier[] {
	const own = line.offer?.tiers ? normalizeTiers(line.offer.tiers) : [];
	return own.length ? own : staticTiersFor(line.handle);
}

/** Whether the product prices by exact-quantity tiers (simple products) or linearly (bundles, unknowns). */
export function isTiered(line: Pick<CartLine, 'handle' | 'offer' | 'type'>): boolean {
	return line.type !== 'bundle' && tiersFor(line).length > 1;
}

/**
 * The amount the storefront quotes for `qty` units of a line, or `null` when no offer covers
 * that quantity for a tiered product. For a linear product it is the single price × qty.
 *
 * `null` is a deliberate answer: the cart refuses to invent a price for a quantity the CRM
 * would charge at full rate, and the stepper never offers such a quantity.
 */
export function quoteFor(line: Pick<CartLine, 'handle' | 'offer' | 'type' | 'unitPrice' | 'qty' | 'quoted'>, qty: number): number | null {
	if (!Number.isInteger(qty) || qty < 1) return null;
	const tiers = tiersFor(line);
	if (!isTiered(line)) {
		const unit = tiers[0]?.qty === 1 ? tiers[0].price : (line.quoted != null && line.qty > 0 ? line.quoted / line.qty : line.unitPrice);
		return round2(unit * qty);
	}
	const exact = tiers.find(t => t.qty === qty);
	return exact ? exact.price : null;
}

/** Compare-at ("regular") price for `qty` units, when the product states one. */
export function compareFor(line: Pick<CartLine, 'handle' | 'offer' | 'type' | 'compareAt' | 'qty'>, qty: number): number | null {
	const tiers = tiersFor(line);
	const exact = tiers.find(t => t.qty === qty);
	if (exact?.compare != null) return exact.compare;
	if (line.compareAt != null) return round2(line.compareAt * qty);
	const unit = tiers[0]?.compare;
	return unit != null && tiers[0]?.qty === 1 ? round2(unit * qty) : null;
}

export const MAX_LINEAR_QTY = 10;

/**
 * The quantity the stepper moves to, or `null` when there is nowhere to go: below the smallest
 * offer, above the largest offer, or above `MAX_LINEAR_QTY` for a linear product.
 */
export function stepQty(line: Pick<CartLine, 'handle' | 'offer' | 'type' | 'qty'>, direction: 1 | -1): number | null {
	if (!isTiered(line)) {
		const next = line.qty + direction;
		return next >= 1 && next <= MAX_LINEAR_QTY ? next : null;
	}
	const quantities = tiersFor(line).map(t => t.qty);
	const index = quantities.indexOf(line.qty);
	// A quantity that is not on the table (an old cart, a CRM tier removed since) steps to the
	// nearest offer in the requested direction rather than being stuck.
	if (index === -1) {
		const candidates = direction > 0 ? quantities.filter(q => q > line.qty) : quantities.filter(q => q < line.qty).reverse();
		return candidates[0] ?? null;
	}
	return quantities[index + direction] ?? null;
}

/** The tier label for a line's current quantity (e.g. "3 PAKOVANJA"), when its offers name one. */
export function tierLabelFor(line: Pick<CartLine, 'handle' | 'offer' | 'type' | 'qty' | 'variantName'>): string | null {
	const exact = tiersFor(line).find(t => t.qty === line.qty);
	return exact?.label ?? line.variantName ?? null;
}

/** Per-unit figure for analytics only — derived on demand, never stored, never summed. */
export function unitPriceFor(quoted: number, qty: number): number {
	return qty > 0 ? Math.round((quoted / qty) * 100) / 100 : quoted;
}

export function round2(n: number): number {
	return Math.round(n * 100) / 100;
}
