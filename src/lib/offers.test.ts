import {describe, expect, it} from 'vitest';

import type {CartLine} from './cart';
import {compareFor, isTiered, quoteFor, staticTiersFor, stepQty, tierLabelFor, unitPriceFor} from './offers';

const drops = (qty: number, extra: Partial<CartLine> = {}): CartLine => ({
	handle: 'noro-drops', title: 'Noro Drops', image: null, variantId: null, variantName: null,
	qty, quoted: 0, unitPrice: 0, compareAt: null, type: 'simple', ...extra,
});

describe('pack offers', () => {
	it('reads the static three-tier table for a product with packs', () => {
		expect(staticTiersFor('noro-drops').map(t => [t.qty, t.price])).toEqual([[1, 1990], [2, 3590], [3, 4790]]);
		expect(staticTiersFor('noro-trakice-za-disanje').map(t => [t.qty, t.price])).toEqual([[1, 1890], [2, 3290], [3, 3990]]);
		expect(staticTiersFor('does-not-exist')).toEqual([]);
	});

	it('quotes the pack price for a tiered quantity and refuses one no tier covers', () => {
		// 4790 is not 3 × any whole dinar amount; the quote is the pack price itself.
		expect(quoteFor(drops(1), 3)).toBe(4790);
		expect(quoteFor(drops(1), 2)).toBe(3590);
		expect(quoteFor(drops(1), 1)).toBe(1990);
		// Four is what the CRM would charge at full rate (7960); the cart does not invent it.
		expect(quoteFor(drops(1), 4)).toBeNull();
		expect(quoteFor(drops(1), 0)).toBeNull();
	});

	it('prefers the tier table the product page attached, so CRM price edits are honoured', () => {
		const line = drops(1, {offer: {pack: 1, tiers: [{qty: 1, price: 2090}, {qty: 3, price: 4990}]}});
		expect(quoteFor(line, 3)).toBe(4990);
		expect(quoteFor(line, 2)).toBeNull();
	});

	it('prices bundles and unknown products linearly', () => {
		const bundle: CartLine = {...drops(1), handle: 'noro-sleep-bundle', type: 'bundle', quoted: 2690, qty: 1};
		expect(isTiered(bundle)).toBe(false);
		expect(quoteFor(bundle, 2)).toBe(5380);
		const unknown: CartLine = {...drops(1), handle: 'crm-only-product', quoted: 1500, qty: 1};
		expect(quoteFor(unknown, 3)).toBe(4500);
	});

	it('steps only between offered quantities', () => {
		expect(stepQty(drops(1), 1)).toBe(2);
		expect(stepQty(drops(2), 1)).toBe(3);
		expect(stepQty(drops(3), 1)).toBeNull();
		expect(stepQty(drops(1), -1)).toBeNull();
		expect(stepQty(drops(3), -1)).toBe(2);
		// A quantity that is no longer on the table snaps to the nearest offer.
		expect(stepQty(drops(5), -1)).toBe(3);
		expect(stepQty(drops(5), 1)).toBeNull();
	});

	it('steps linear products by one up to the cap', () => {
		const bundle: CartLine = {...drops(1), handle: 'noro-sleep-bundle', type: 'bundle', quoted: 2690};
		expect(stepQty(bundle, 1)).toBe(2);
		expect(stepQty({...bundle, qty: 10}, 1)).toBeNull();
		expect(stepQty(bundle, -1)).toBeNull();
	});

	it('reports the compare-at for a quantity from the tier or per unit', () => {
		expect(compareFor(drops(3), 3)).toBe(9000);
		expect(compareFor({...drops(1), handle: 'crm-only', compareAt: 100}, 2)).toBe(200);
	});

	it('labels the current tier and derives a unit price only for analytics', () => {
		expect(tierLabelFor(drops(3))).toBe('3 PAKOVANJA');
		expect(unitPriceFor(4790, 3)).toBe(1596.67);
	});
});
