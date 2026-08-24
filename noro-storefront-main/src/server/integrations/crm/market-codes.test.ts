import {describe, expect, it} from 'vitest';

import {
	CRM_MARKET_CODES,
	countryForCrmMarketCode,
	crmMarketCodeForCountry,
	isCrmMarketCode,
	seededCurrencyForCrmMarket,
} from './market-codes';

/**
 * The alias table is small enough to assert exhaustively, and it decides which country's
 * prices a cart is quoted at. Asserting it entry by entry is cheap; discovering an inverted
 * pair from a Montenegrin order priced in dinars is not.
 */

describe('crmMarketCodeForCountry', () => {
	it.each([
		['BA', 'BIH'],
		['ME', 'MNE'],
		['XK', 'KS'],
	])('translates the three aliases that are not ISO alpha-2: %s → %s', (country, expected) => {
		expect(crmMarketCodeForCountry(country)).toBe(expected);
	});

	it.each(['RS', 'MK', 'HR', 'SI', 'BG', 'AL'])('passes through the six that coincide: %s', country => {
		expect(crmMarketCodeForCountry(country)).toBe(country);
	});

	it('returns null for an EU country the CRM was never configured with', () => {
		// The failure mode this prevents: falling back to RS and charging Serbian dinars in
		// Germany. `shopSlugForMarket` does fall back, and may — content is not money.
		for (const country of ['DE', 'AT', 'NL', 'BE', 'FR', 'IT', 'ES', 'IE']) {
			expect(crmMarketCodeForCountry(country)).toBeNull();
		}
	});

	it('never resolves a CRM alias as if it were a canonical country', () => {
		// `BIH` is a CRM code, not an alpha-2. Accepting it here would mean the boundary can
		// be crossed twice, and a double-translated code is one nobody can trace.
		expect(crmMarketCodeForCountry('BIH')).toBeNull();
		expect(crmMarketCodeForCountry('MNE')).toBeNull();
		expect(crmMarketCodeForCountry('KS')).toBeNull();
	});

	it('accepts surrounding whitespace and lower case', () => {
		expect(crmMarketCodeForCountry(' ba ')).toBe('BIH');
		expect(crmMarketCodeForCountry('me')).toBe('MNE');
	});

	it('returns null for empty and nonsense input rather than guessing', () => {
		for (const input of ['', '   ', 'XX', 'SERBIA', 'R']) {
			expect(crmMarketCodeForCountry(input)).toBeNull();
		}
	});
});

describe('countryForCrmMarketCode', () => {
	it('round-trips every CRM market code', () => {
		for (const code of CRM_MARKET_CODES) {
			const country = countryForCrmMarketCode(code);
			expect(country).not.toBeNull();
			expect(crmMarketCodeForCountry(country as string)).toBe(code);
		}
	});

	it('returns null for a tenth market added in the CRM admin UI', () => {
		expect(countryForCrmMarketCode('GR')).toBeNull();
	});
});

describe('the table itself', () => {
	it('covers exactly the nine markets storefront.db seeds', () => {
		expect([...CRM_MARKET_CODES].sort()).toEqual(['AL', 'BG', 'BIH', 'HR', 'KS', 'MK', 'MNE', 'RS', 'SI']);
	});

	it('maps every code to a distinct country', () => {
		const countries = CRM_MARKET_CODES.map(countryForCrmMarketCode);
		expect(new Set(countries).size).toBe(CRM_MARKET_CODES.length);
	});

	it('records the seeded currency for each market', () => {
		expect(seededCurrencyForCrmMarket('RS')).toBe('RSD');
		expect(seededCurrencyForCrmMarket('BIH')).toBe('BAM');
		expect(seededCurrencyForCrmMarket('MK')).toBe('MKD');
		expect(seededCurrencyForCrmMarket('MNE')).toBe('EUR');
	});

	it('recognises its own codes and nothing else', () => {
		expect(isCrmMarketCode('BIH')).toBe(true);
		expect(isCrmMarketCode('BA')).toBe(false);
		expect(isCrmMarketCode(null)).toBe(false);
	});
});
