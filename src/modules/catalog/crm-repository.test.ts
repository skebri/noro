import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {resetCrmCircuits} from '@/server/integrations/crm';

import {crmCatalogRepository} from './crm-repository';

vi.mock('../../server/observability', () => ({
	reportError: vi.fn(),
	reportEvent: vi.fn(),
}));

/**
 * The money conversion is the reason this file exists.
 *
 * The CRM sends major-unit floats. Everything above this boundary does integer arithmetic on
 * minor units. If the conversion is wrong — wrong currency, wrong exponent, or a float that
 * slips through unconverted — the failure is a customer charged the wrong amount, and it will
 * not look like a bug until someone reconciles a payout.
 */

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
	resetCrmCircuits();
	fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('listProducts', () => {
	it('converts prices to integer minor units in the market currency', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				products: [
					{handle: 'noro-trakice', title: 'Noro Trakice', image: '/a.jpg', price: 1890, compareAt: 2490, type: 'simple'},
				],
			}),
		);

		const [product] = await crmCatalogRepository.listProducts({market: 'RS'});

		expect(product).toEqual({
			handle: 'noro-trakice',
			title: 'Noro Trakice',
			imageUrl: '/a.jpg',
			price: {amountMinor: 189_000, currency: 'RSD'},
			compareAt: {amountMinor: 249_000, currency: 'RSD'},
			type: 'simple',
		});
	});

	it('uses the currency of the market being read, not a hardcoded one', async () => {
		fetchMock.mockResolvedValue(jsonResponse({products: [{handle: 'x', price: 29.99}]}));

		const [product] = await crmCatalogRepository.listProducts({market: 'EU'});

		// The bug this prevents: nine call sites in the code being replaced passed
		// `market=RS` and formatted with `'RSD'`, so an EU price would have rendered as
		// dinars.
		expect(product?.price).toEqual({amountMinor: 2999, currency: 'EUR'});
	});

	it('returns an empty list rather than throwing when the catalog is empty', async () => {
		fetchMock.mockResolvedValue(jsonResponse({products: null}));
		await expect(crmCatalogRepository.listProducts({market: 'RS'})).resolves.toEqual([]);
	});

	it('rejects a price that is not a finite number', async () => {
		// zod's `z.number()` accepts NaN, which would otherwise propagate into every total on
		// the page as a silently missing value.
		fetchMock.mockResolvedValue(jsonResponse({products: [{handle: 'x', price: 'free'}]}));
		await expect(crmCatalogRepository.listProducts({market: 'RS'})).rejects.toThrow(/validation/i);
	});
});

describe('findProduct', () => {
	it('maps variants, tiers and bundle components', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				product: {
					handle: 'noro-trakice',
					title: 'Noro Trakice',
					price: 1890,
					compareAt: 2490,
					type: 'simple',
					description: '<p>Opis</p>',
					image: '/a.jpg',
					images: [{url: '/a.jpg'}, {url: '/b.jpg'}],
					variants: [{id: 42, name: '2 pakovanja', price: 3400, compareAt: null}],
					tiers: [{min_qty: 2, price: 1700, label: 'Ušteda'}],
					bundle: [{quantity: 2, name: 'Trakice'}],
				},
			}),
		);

		const product = await crmCatalogRepository.findProduct('noro-trakice', {market: 'RS'});

		expect(product?.price).toEqual({amountMinor: 189_000, currency: 'RSD'});
		expect(product?.imageUrls).toEqual(['/a.jpg', '/b.jpg']);
		// Numeric CRM ids become strings at the boundary, because the cart stores them as
		// strings and the mismatch used to surface as a variant that never matched.
		expect(product?.variants).toEqual([
			{id: '42', name: '2 pakovanja', price: {amountMinor: 340_000, currency: 'RSD'}, compareAt: null},
		]);
		expect(product?.tiers).toEqual([
			{minQuantity: 2, price: {amountMinor: 170_000, currency: 'RSD'}, label: 'Ušteda'},
		]);
		expect(product?.bundle).toEqual([{quantity: 2, name: 'Trakice'}]);
	});

	it('sanitizes the description', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				product: {handle: 'x', price: 1, description: '<p>Opis</p><script>alert(1)</script>'},
			}),
		);

		const product = await crmCatalogRepository.findProduct('x', {market: 'RS'});

		expect(product?.descriptionHtml).toBe('<p>Opis</p>');
	});

	it('falls back to the cheapest variant when the product has no price of its own', async () => {
		// Never to zero. "Free" is the one wrong price that looks deliberate.
		fetchMock.mockResolvedValue(
			jsonResponse({
				product: {
					handle: 'x',
					price: null,
					variants: [
						{id: '1', price: 3400},
						{id: '2', price: 1890},
					],
				},
			}),
		);

		const product = await crmCatalogRepository.findProduct('x', {market: 'RS'});

		expect(product?.price).toEqual({amountMinor: 189_000, currency: 'RSD'});
	});

	it('throws when a product has no price and no priced variant', async () => {
		fetchMock.mockResolvedValue(jsonResponse({product: {handle: 'x', price: null, variants: []}}));
		await expect(crmCatalogRepository.findProduct('x', {market: 'RS'})).rejects.toThrow(/neither a price/);
	});

	it('returns null for a missing product', async () => {
		fetchMock.mockResolvedValue(jsonResponse({product: null}));
		await expect(crmCatalogRepository.findProduct('nema-me', {market: 'RS'})).resolves.toBeNull();
	});
});

describe('listReviews', () => {
	it('clamps an out-of-range rating instead of dropping every review', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({reviews: [{rating: 9, title: null, body: 'Odlično', author: 'M.'}]}),
		);

		const [review] = await crmCatalogRepository.listReviews({market: 'RS'});

		expect(review).toEqual({rating: 5, title: null, body: 'Odlično', author: 'M.'});
	});
});
