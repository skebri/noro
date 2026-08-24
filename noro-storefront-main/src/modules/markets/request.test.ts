import {beforeEach, describe, expect, it, vi} from 'vitest';

const headerStore = new Map<string, string>();

// `next/headers` reads from request-scoped async storage that only exists inside a render, so it
// has to be stubbed. The stub is a plain map: what matters here is how these functions treat the
// values they are given, not how Next.js transports them.
vi.mock('next/headers', () => ({
	headers: async () => ({get: (name: string) => headerStore.get(name.toLowerCase()) ?? null}),
}));

const {currentCountry, currentLocale, currentMarket, currentMarketCode, currentRequestId} = await import(
	'./request'
);
const {COUNTRY_HEADER, LOCALE_HEADER, MARKET_HEADER, REQUEST_ID_HEADER} = await import('./headers');

function given(headers: Record<string, string>) {
	headerStore.clear();
	for (const [name, value] of Object.entries(headers)) headerStore.set(name.toLowerCase(), value);
}

beforeEach(() => headerStore.clear());

describe('market', () => {
	it('reads the market the proxy resolved', async () => {
		given({[MARKET_HEADER]: 'EU'});
		expect(await currentMarketCode()).toBe('EU');
	});

	it('accepts a lowercase value', async () => {
		// The header is written uppercase, but normalising on read costs nothing and removes a
		// class of bug where two spellings become two cache entries for one market.
		given({[MARKET_HEADER]: 'eu'});
		expect(await currentMarketCode()).toBe('EU');
	});

	it('falls back when the header is missing', async () => {
		// A request that reaches a page without the proxy having run is not hypothetical. The
		// fallback market renders a correct page in the wrong currency, which is a smaller failure
		// than a 500 on every route.
		given({});
		expect(await currentMarketCode()).toBe('RS');
	});

	it('falls back when the header names a market that does not exist', async () => {
		given({[MARKET_HEADER]: 'ZZ'});
		expect(await currentMarketCode()).toBe('RS');
	});

	it('resolves the full definition, not just the code', async () => {
		given({[MARKET_HEADER]: 'EU'});
		const market = await currentMarket();

		expect(market.currency).toBe('EUR');
		expect(market.primaryOrigin).toBe('https://noro.eu');
	});
});

describe('country', () => {
	it('reads the country the proxy resolved', async () => {
		given({[MARKET_HEADER]: 'EU', [COUNTRY_HEADER]: 'HR'});
		expect(await currentCountry()).toBe('HR');
	});

	it('rejects a country the market does not ship to', async () => {
		// The header is only as trustworthy as the hop that set it, and the country decides the VAT
		// rate and the shipping quote. A market's own default is wrong-but-fulfillable; an
		// unsupported country is an order that cannot be shipped at a price that was never valid.
		given({[MARKET_HEADER]: 'RS', [COUNTRY_HEADER]: 'DE'});
		expect(await currentCountry()).toBe('RS');
	});

	it('falls back to the market default when the header is missing', async () => {
		given({[MARKET_HEADER]: 'EU'});
		expect(await currentCountry()).toBe('DE');
	});

	it('normalises case before checking', async () => {
		given({[MARKET_HEADER]: 'EU', [COUNTRY_HEADER]: 'at'});
		expect(await currentCountry()).toBe('AT');
	});
});

describe('locale', () => {
	it('reads the locale the proxy resolved', async () => {
		given({[MARKET_HEADER]: 'RS', [LOCALE_HEADER]: 'sr-RS'});
		expect(await currentLocale()).toBe('sr-RS');
	});

	it('rejects a locale the market does not offer', async () => {
		// Otherwise `<html lang>` claims a language the page is not written in, which is worse for
		// a screen reader than a slightly wrong regional tag.
		given({[MARKET_HEADER]: 'RS', [LOCALE_HEADER]: 'de-DE'});
		expect(await currentLocale()).toBe('sr-RS');
	});

	it('falls back to the market default when the header is missing', async () => {
		given({[MARKET_HEADER]: 'EU'});
		expect(await currentLocale()).toBe('en');
	});
});

describe('request id', () => {
	it('is returned when present so adapter calls can be correlated', async () => {
		given({[REQUEST_ID_HEADER]: 'abc-123'});
		expect(await currentRequestId()).toBe('abc-123');
	});

	it('is null rather than invented when absent', async () => {
		// Generating one here would produce an id that appears in this application's logs and in
		// nothing upstream, which is worse than admitting there is no correlation id.
		given({});
		expect(await currentRequestId()).toBeNull();
	});
});
