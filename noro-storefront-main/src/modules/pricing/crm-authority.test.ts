import {describe, expect, it, vi} from 'vitest';

import {CrmError, type PriceCartResponse} from '@/server/integrations/crm';

import {createCrmShopPricingAuthority, type CrmListPriceLookup, listPriceKey} from './crm-authority';
import {checkPricingResult} from './snapshot';
import {type PricingContext, type PricingResult, pricingSelection} from './types';

vi.mock('../../server/observability', () => ({reportError: vi.fn(), reportEvent: vi.fn()}));

/**
 * Every guard here corresponds to a line of CRM source, not to a hypothetical.
 *
 * `server/storefront/order-intake.js` drops an unresolvable handle with `if (!r) continue`,
 * prices a product with no `sell_price` at `0`, falls back to a sibling variant's row in
 * `marketRowAny`, and derives a per-unit price with `round2(lineTotal / qty)`. Those four
 * behaviours are what the adapter exists to stop at the boundary, and each has a test below
 * named after it.
 */

// ── Fixtures ─────────────────────────────────────────────────────────────────────

const RS_CONTEXT: PricingContext = {
	marketCode: 'RS',
	countryIso2: 'RS',
	marketCountryId: 'mc-rs',
	currency: 'RSD',
	currencyExponent: 2,
	vatRateBp: 2000,
	priceList: null,
};

/** Bosnia. A `BALKAN_COD` membership: BAM, and a VAT treatment nobody has established. */
const BA_CONTEXT: PricingContext = {
	marketCode: 'BALKAN_COD',
	countryIso2: 'BA',
	marketCountryId: 'mc-balkan-ba',
	currency: 'BAM',
	currencyExponent: 2,
	vatRateBp: null,
	priceList: null,
};

function selectionOf(lines: {productRef: string; variantRef?: string; quantity: number}[], extra = {}) {
	return pricingSelection.parse({lines, ...extra});
}

/** A list-price lookup backed by a plain table of major-unit prices. */
function listPrices(table: Record<string, number | 'unknown' | 'unpriced'>): CrmListPriceLookup {
	return async ({refs, currency, currencyExponent}) => {
		const resolved = new Map<string, Awaited<ReturnType<CrmListPriceLookup>> extends ReadonlyMap<string, infer V> ? V : never>();
		for (const ref of refs) {
			const key = listPriceKey(ref);
			const entry = table[key] ?? table[ref.productRef];
			if (entry === undefined || entry === 'unknown') {
				resolved.set(key, {outcome: 'unknown_product'});
			} else if (entry === 'unpriced') {
				resolved.set(key, {outcome: 'price_not_configured'});
			} else {
				resolved.set(key, {
					outcome: 'resolved',
					unitAmount: {amountMinor: Math.round(entry * 10 ** currencyExponent), currency},
				});
			}
		}
		return resolved;
	};
}

type ResponseOverrides = Partial<PriceCartResponse>;

function crmResponse(
	lines: {handle: string; variant_id?: string | null; qty: number; line_total: number}[],
	overrides: ResponseOverrides = {},
): PriceCartResponse {
	const base = lines.reduce((total, line) => total + line.line_total, 0);
	const discount = overrides.discount ?? 0;
	const shipping = overrides.shipping ?? 0;
	return {
		currency: 'RSD',
		base,
		subtotal: base,
		discount,
		shipping,
		total: base - discount + shipping,
		free_shipping_threshold: 3000,
		coupon: null,
		couponError: null,
		coupon_error: null,
		lines,
		...overrides,
	};
}

function authorityFor(response: PriceCartResponse | (() => Promise<PriceCartResponse>), table: Record<string, number | 'unknown' | 'unpriced'>) {
	return createCrmShopPricingAuthority({
		priceCart: typeof response === 'function' ? response : async () => response,
		listPrices: listPrices(table),
		now: () => new Date('2026-08-15T12:00:00.000Z'),
	});
}

function expectFailure(outcome: Awaited<ReturnType<ReturnType<typeof authorityFor>['price']>>, code: string) {
	expect(outcome.outcome).toBe('failed');
	expect(outcome.outcome === 'failed' && outcome.failure.code).toBe(code);
}

function expectPriced(outcome: Awaited<ReturnType<ReturnType<typeof authorityFor>['price']>>): PricingResult {
	expect(outcome.outcome).toBe('priced');
	if (outcome.outcome !== 'priced') throw new Error('expected a priced outcome');
	return outcome.result;
}

// ── Non-divisible pack totals ────────────────────────────────────────────────────

describe('the three-pack offers survive the boundary exactly', () => {
	it.each([
		['noro-drops', 1990, 4790, 479_000, 159_667],
		['noro-mouth-tape', 1990, 4990, 499_000, 166_333],
		['noro-earplugs', 2190, 5290, 529_000, 176_333],
	])('%s: 3 for %s RSD', async (handle, unit, pack, packMinor, displayUnitMinor) => {
		const authority = authorityFor(crmResponse([{handle, qty: 3, line_total: pack}]), {[handle]: unit});

		const result = expectPriced(await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: handle, quantity: 3}])}));
		const [line] = result.lines;

		// The pack total is authoritative and exact. This is the whole point: 479.000 does not
		// divide by three, so a model that stored a unit price would have to round it.
		expect(line?.lineSubtotal).toEqual({amountMinor: packMinor, currency: 'RSD'});
		expect(result.orderTotal.amountMinor).toBe(packMinor);

		// The list price and the saving are both recoverable, so reporting can answer which
		// offer sold rather than only what was charged.
		expect(line?.baseUnitAmount).toEqual({amountMinor: unit * 100, currency: 'RSD'});
		expect(line?.adjustments).toEqual([
			{kind: 'quantity_tier', ref: `crm:quantity_tier:RS:3`, label: null, amount: {amountMinor: packMinor - unit * 300, currency: 'RSD'}},
		]);

		// Derived, display-only, and deliberately not a term in any sum.
		expect(line?.effectiveUnitAmount).toEqual({amountMinor: displayUnitMinor, currency: 'RSD'});
		expect((line?.effectiveUnitAmount.amountMinor ?? 0) * 3).not.toBe(packMinor);

		expect(checkPricingResult(result, RS_CONTEXT)).toEqual([]);
	});

	it('records no adjustment when a line is simply quantity times list price', async () => {
		const authority = authorityFor(crmResponse([{handle: 'noro-drops', qty: 2, line_total: 3980}]), {'noro-drops': 1990});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'noro-drops', quantity: 2}])}),
		);
		expect(result.lines[0]?.adjustments).toEqual([]);
	});

	it('represents a bundle as its own priced product, because that is what the CRM stores', async () => {
		// `bundle_items` decides what ships; `product_markets.sell_price` on the bundle decides
		// what is charged. `price-cart` exposes only the second, so a `bundle` adjustment would
		// have to be invented and is not.
		const authority = authorityFor(crmResponse([{handle: 'noro-sleep-bundle', qty: 1, line_total: 3490}]), {
			'noro-sleep-bundle': 3490,
		});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'noro-sleep-bundle', quantity: 1}])}),
		);
		expect(result.lines).toHaveLength(1);
		expect(result.lines[0]?.lineSubtotal.amountMinor).toBe(349_000);
		expect(result.lines[0]?.adjustments).toEqual([]);
	});
});

// ── Market translation ───────────────────────────────────────────────────────────

describe('market translation', () => {
	it('sends the CRM alias, never the canonical country code', async () => {
		const priceCart = vi.fn(async () => ({...crmResponse([{handle: 'x', qty: 1, line_total: 20}]), currency: 'BAM'}));
		const authority = createCrmShopPricingAuthority({priceCart, listPrices: listPrices({x: 20})});

		await authority.price({context: BA_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])});

		expect(priceCart).toHaveBeenCalledWith(expect.objectContaining({marketCode: 'BIH'}));
	});

	it('refuses a country the CRM has no market for instead of falling back to Serbia', async () => {
		const priceCart = vi.fn();
		const authority = createCrmShopPricingAuthority({priceCart, listPrices: listPrices({})});

		const outcome = await authority.price({
			context: {...RS_CONTEXT, countryIso2: 'DE', marketCode: 'EU', currency: 'EUR'},
			selection: selectionOf([{productRef: 'x', quantity: 1}]),
		});

		expectFailure(outcome, 'price_list_not_resolved');
		expect(priceCart).not.toHaveBeenCalled();
	});
});

// ── Money and currency ───────────────────────────────────────────────────────────

describe('money safety', () => {
	it('refuses a response priced in a currency the membership does not sell in', async () => {
		const authority = authorityFor(
			{...crmResponse([{handle: 'x', qty: 1, line_total: 20}]), currency: 'EUR'},
			{x: 20},
		);
		expectFailure(
			await authority.price({context: {...RS_CONTEXT, currency: 'MKD'}, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'price_list_currency_mismatch',
		);
	});

	it('refuses a line total with more precision than the currency has', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 3, line_total: 1596.667}]), {x: 1990});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 3}])}),
			'authority_response_invalid',
		);
	});

	it('refuses a total that does not equal subtotal minus discount plus shipping', async () => {
		const response = crmResponse([{handle: 'x', qty: 1, line_total: 1990}]);
		const authority = authorityFor({...response, total: 1900}, {x: 1990});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'authority_response_invalid',
		);
	});

	it('refuses a subtotal that is not the sum of the lines the CRM itself returned', async () => {
		const response = crmResponse([{handle: 'x', qty: 1, line_total: 1990}]);
		const authority = authorityFor({...response, base: 3980, subtotal: 3980, total: 3980}, {x: 1990});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'authority_response_invalid',
		);
	});
});

// ── Zero-price safety ────────────────────────────────────────────────────────────

describe('zero-price safety', () => {
	it('refuses a non-empty cart the CRM priced at zero', async () => {
		// `shopLine`: `const baseUnit = pm && pm.sell_price != null ? pm.sell_price : 0`. Every
		// market in the CRM seed is in exactly this state — a SKU and no price.
		const authority = authorityFor(crmResponse([{handle: 'noro-drops', qty: 2, line_total: 0}]), {'noro-drops': 1990});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'noro-drops', quantity: 2}])}),
			'price_not_configured',
		);
	});

	it('refuses a zero line even when other lines in the cart are priced', async () => {
		const authority = authorityFor(
			crmResponse([
				{handle: 'noro-drops', qty: 1, line_total: 1990},
				{handle: 'noro-earplugs', qty: 1, line_total: 0},
			]),
			{'noro-drops': 1990, 'noro-earplugs': 2190},
		);
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'noro-drops', quantity: 1}, {productRef: 'noro-earplugs', quantity: 1}]),
			}),
			'price_not_configured',
		);
	});

	it('allows a zero line only for an offer explicitly verified as free', async () => {
		const authority = createCrmShopPricingAuthority({
			priceCart: async () => crmResponse([{handle: 'noro-gift', qty: 1, line_total: 0}]),
			listPrices: listPrices({'noro-gift': 0}),
			verifiedFreeOffers: new Set(['noro-gift']),
		});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'noro-gift', quantity: 1}])}),
		);
		expect(result.orderTotal.amountMinor).toBe(0);
	});

	it('does not use a positive order total as the invariant', async () => {
		// A 100 % coupon on a properly priced cart is legitimate and must still price.
		const response = crmResponse([{handle: 'x', qty: 1, line_total: 1990}], {
			discount: 1990,
			coupon: {code: 'FREE100'},
		});
		const authority = authorityFor({...response, total: 0}, {x: 1990});
		const result = expectPriced(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {couponCode: 'FREE100'}),
			}),
		);
		expect(result.orderTotal.amountMinor).toBe(0);
		expect(result.subtotal.amountMinor).toBe(199_000);
	});

	it('refuses a line the catalogue carries with no price at all', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 1, line_total: 1990}]), {x: 'unpriced'});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'price_not_configured',
		);
	});
});

// ── Requested-line completeness ──────────────────────────────────────────────────

describe('requested-line completeness', () => {
	it('refuses a cart the CRM silently priced as a subset', async () => {
		// The exact behaviour of `if (!r) continue`: three requested, two priced, HTTP 200.
		const authority = authorityFor(
			crmResponse([
				{handle: 'noro-drops', qty: 1, line_total: 1990},
				{handle: 'noro-earplugs', qty: 1, line_total: 2190},
			]),
			{'noro-drops': 1990, 'noro-earplugs': 2190, 'typo-handle': 1000},
		);

		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([
					{productRef: 'noro-drops', quantity: 1},
					{productRef: 'typo-handle', quantity: 1},
					{productRef: 'noro-earplugs', quantity: 1},
				]),
			}),
			'unknown_product',
		);
	});

	it('refuses a response carrying a line that was never requested', async () => {
		const authority = authorityFor(
			crmResponse([
				{handle: 'noro-drops', qty: 1, line_total: 1990},
				{handle: 'noro-drops', qty: 1, line_total: 1990},
			]),
			{'noro-drops': 1990},
		);
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'noro-drops', quantity: 1}])}),
			'authority_response_invalid',
		);
	});

	it('refuses a response that changed a quantity', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 2, line_total: 3980}]), {x: 1990});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 3}])}),
			'unknown_product',
		);
	});

	it('refuses a response with no line breakdown, since a drop could not be seen', async () => {
		const authority = authorityFor({...crmResponse([{handle: 'x', qty: 1, line_total: 1990}]), lines: null}, {x: 1990});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'authority_response_invalid',
		);
	});

	it('refuses an empty selection rather than pricing it at zero', async () => {
		const authority = authorityFor(crmResponse([]), {});
		expectFailure(await authority.price({context: RS_CONTEXT, selection: selectionOf([])}), 'empty_selection');
	});
});

// ── Variants ─────────────────────────────────────────────────────────────────────

describe('variant safety', () => {
	it('carries the variant through and prices it from the variant’s own list price', async () => {
		const authority = authorityFor(
			crmResponse([{handle: 'noro-earplugs', variant_id: '7', qty: 1, line_total: 2190}]),
			{[listPriceKey({productRef: 'noro-earplugs', variantRef: '7'})]: 2190},
		);
		const result = expectPriced(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'noro-earplugs', variantRef: '7', quantity: 1}]),
			}),
		);
		expect(result.lines[0]?.variantRef).toBe('7');
	});

	it('refuses a variant the catalogue does not carry instead of taking a sibling’s price', async () => {
		// `marketRowAny` falls through to `ORDER BY id LIMIT 1` — any row for the product. The
		// CRM would answer with a price; it would be the wrong variant's.
		const authority = authorityFor(
			crmResponse([{handle: 'noro-earplugs', variant_id: '999', qty: 1, line_total: 2190}]),
			{[listPriceKey({productRef: 'noro-earplugs', variantRef: '7'})]: 2190},
		);
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'noro-earplugs', variantRef: '999', quantity: 1}]),
			}),
			'unknown_product',
		);
	});
});

// ── Coupons ──────────────────────────────────────────────────────────────────────

describe('coupons', () => {
	it('applies a valid coupon as a negative order adjustment', async () => {
		const response = crmResponse([{handle: 'x', qty: 1, line_total: 4000}], {
			discount: 400,
			coupon: {code: 'NORO10'},
		});
		const authority = authorityFor(response, {x: 4000});

		const result = expectPriced(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {couponCode: 'NORO10'}),
			}),
		);

		expect(result.discountTotal).toEqual({amountMinor: -40_000, currency: 'RSD'});
		expect(result.orderAdjustments).toEqual([
			{kind: 'coupon', ref: 'crm:coupon:NORO10', label: null, amount: {amountMinor: -40_000, currency: 'RSD'}},
		]);
		expect(result.appliedCoupon).toBe('NORO10');
		expect(checkPricingResult(result, RS_CONTEXT)).toEqual([]);
	});

	it.each([
		['Nevažeći kod', 'coupon_not_found'],
		['Kupon je istekao', 'coupon_expired'],
		['Kupon još ne važi', 'coupon_not_applicable'],
		['Something the CRM grew later', 'coupon_not_applicable'],
	])('maps the CRM rejection %s to %s', async (crmError, expected) => {
		const authority = authorityFor(
			crmResponse([{handle: 'x', qty: 1, line_total: 1990}], {couponError: crmError}),
			{x: 1990},
		);
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {couponCode: 'BAD'}),
			}),
			expected,
		);
	});

	it('refuses a coupon the CRM applied without being asked', async () => {
		const authority = authorityFor(
			crmResponse([{handle: 'x', qty: 1, line_total: 1990}], {coupon: {code: 'SURPRISE'}}),
			{x: 1990},
		);
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'authority_response_invalid',
		);
	});

	it('refuses a silent zero discount when a code was supplied', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 1, line_total: 1990}]), {x: 1990});
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {couponCode: 'GHOST'}),
			}),
			'coupon_not_found',
		);
	});

	it('refuses a negative total produced by a fixed coupon larger than the cart', async () => {
		// `priceShopCart` computes `base - discount + shipping` with no floor.
		const response = crmResponse([{handle: 'x', qty: 1, line_total: 1000}], {
			discount: 5000,
			coupon: {code: 'TOOBIG'},
		});
		const authority = authorityFor({...response, total: -4000}, {x: 1000});
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {couponCode: 'TOOBIG'}),
			}),
			'coupon_not_applicable',
		);
	});
});

// ── Shipping and tax ─────────────────────────────────────────────────────────────

describe('shipping', () => {
	it('carries the shipping the CRM charged into the order total', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 1, line_total: 1990}], {shipping: 280}), {x: 1990});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
		);
		expect(result.shippingAmount).toEqual({amountMinor: 28_000, currency: 'RSD'});
		expect(result.orderTotal.amountMinor).toBe(227_000);
	});

	it('records waived shipping as a zero amount, not as an invented discount', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 3, line_total: 4790}], {shipping: 0}), {x: 1990});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 3}])}),
		);
		expect(result.shippingAmount.amountMinor).toBe(0);
		expect(result.orderAdjustments).toEqual([]);
	});

	it('refuses a client-selected shipping method the CRM cannot honour', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 1, line_total: 1990}]), {x: 1990});
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {shippingMethodRef: 'express'}),
			}),
			'shipping_price_not_configured',
		);
	});
});

describe('tax', () => {
	it('derives Serbian VAT from the verified membership rate, never from markets.vat_rate', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 3, line_total: 4790}]), {x: 1990});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 3}])}),
		);
		// Tax-inclusive: 479.000 × 2000 ÷ 12000.
		expect(result.taxAmount).toEqual({amountMinor: 79_833, currency: 'RSD'});
	});

	it('leaves tax null on a market whose treatment is unverified', async () => {
		const authority = createCrmShopPricingAuthority({
			priceCart: async () => ({...crmResponse([{handle: 'x', qty: 1, line_total: 20}]), currency: 'BAM'}),
			listPrices: listPrices({x: 20}),
		});
		const result = expectPriced(
			await authority.price({context: BA_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
		);
		// The CRM's `markets.vat_rate` defaults to 0 and is read by nothing. Zero here would be
		// a fiscal assertion nobody made.
		expect(result.taxAmount).toBeNull();
	});
});

// ── Offer selection and transport failures ───────────────────────────────────────

describe('scope and transport', () => {
	it('refuses a landing-page tier index, which this authority does not price', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 1, line_total: 1990}]), {x: 1990});
		expectFailure(
			await authority.price({
				context: RS_CONTEXT,
				selection: selectionOf([{productRef: 'x', quantity: 1}], {selectedOffer: '2'}),
			}),
			'offer_not_applicable',
		);
	});

	it('reports an unreachable CRM as retryable rather than substituting a price', async () => {
		const authority = authorityFor(async () => {
			throw new CrmError('unavailable', 'timeout', {endpoint: 'shop.price-cart'});
		}, {});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'authority_unavailable',
		);
	});

	it('reports a schema failure as non-retryable', async () => {
		const authority = authorityFor(async () => {
			throw new CrmError('invalid_response', 'bad shape', {endpoint: 'shop.price-cart'});
		}, {});
		expectFailure(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
			'authority_response_invalid',
		);
	});
});

// ── Provenance ───────────────────────────────────────────────────────────────────

describe('provenance', () => {
	it('stamps the authority id and admits the CRM publishes no version', async () => {
		const authority = authorityFor(crmResponse([{handle: 'x', qty: 1, line_total: 1990}]), {x: 1990});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
		);
		expect(result.authority).toBe('crm.shop.price-cart');
		expect(result.pricingVersion).toBeNull();
		expect(result.priceListRef).toBeNull();
		expect(result.pricedAt).toBe('2026-08-15T12:00:00.000Z');
	});

	it('never leaks a raw CRM field into the domain result', async () => {
		const response = {
			...crmResponse([{handle: 'x', qty: 1, line_total: 1990}]),
			// Fields the CRM does not send today but might; none may survive the mapping.
			klaviyo_api_key: 'pk_secret',
			api_key: 'secret',
			free_shipping_threshold: 3000,
		} as PriceCartResponse;
		const authority = authorityFor(response, {x: 1990});
		const result = expectPriced(
			await authority.price({context: RS_CONTEXT, selection: selectionOf([{productRef: 'x', quantity: 1}])}),
		);

		const serialised = JSON.stringify(result);
		expect(serialised).not.toContain('secret');
		expect(serialised).not.toContain('api_key');
		expect(serialised).not.toContain('free_shipping_threshold');
	});
});
