import {describe, expect, it} from 'vitest';

import {normalizeHost, parseAcceptLanguage, resolveMarket} from './resolve';
import type {MarketDefinition, MarketRegistry} from './types';

/**
 * Every precedence branch, against a fixture registry rather than the real one.
 *
 * The fixture exists so the tests describe the *rules* instead of today's market
 * list — adding Germany or renaming a domain must not break a test about cookie
 * precedence. It also lets multi-locale behaviour be tested, which the real
 * registry cannot express yet because both markets ship one locale.
 */

const alpha: MarketDefinition = {
	code: 'RS',
	name: 'Alpha',
	primaryOrigin: 'https://alpha.test',
	currency: 'RSD',
	currencyExponent: 2,
	taxMode: 'inclusive_single_rate',
	countries: ['RS', 'ME'],
	locales: ['sr-RS'],
	paymentMethods: ['cod'],
};

const beta: MarketDefinition = {
	code: 'EU',
	name: 'Beta',
	primaryOrigin: 'https://beta.test',
	currency: 'EUR',
	currencyExponent: 2,
	taxMode: 'inclusive_destination_rate',
	countries: ['DE', 'AT', 'HR'],
	// Two locales, so the path-prefix branch is reachable.
	locales: ['en', 'de'],
	paymentMethods: ['card'],
};

const registry: MarketRegistry = {
	markets: {RS: alpha, EU: beta},
	domains: [
		{host: 'alpha.test', market: 'RS', allowedMarkets: ['RS']},
		{host: 'www.alpha.test', market: 'RS', allowedMarkets: ['RS'], canonicalHost: 'alpha.test'},
		{host: 'beta.test', market: 'EU', allowedMarkets: ['EU', 'RS']},
		{host: 'preview.alpha.test', market: 'RS', allowedMarkets: ['RS'], noindex: true},
	],
	domainSuffixes: [{host: '.preview.test', market: 'EU', allowedMarkets: ['EU'], noindex: true}],
	fallbackMarket: 'RS',
};

const resolve = (input: Parameters<typeof resolveMarket>[0]) => resolveMarket(input, registry);

describe('market precedence', () => {
	it('takes the market from the domain when no cookie is set', () => {
		const result = resolve({host: 'beta.test', pathname: '/'});
		expect(result.market).toBe('EU');
		expect(result.marketSource).toBe('domain');
	});

	it('lets an explicit cookie override the domain when the domain permits it', () => {
		const result = resolve({host: 'beta.test', pathname: '/', cookies: {market: 'RS'}});
		expect(result.market).toBe('RS');
		expect(result.marketSource).toBe('cookie');
	});

	it('ignores a cookie naming a market the domain does not permit', () => {
		// The guard that matters: the Serbian domain is indexed in RSD, so a cookie
		// must not be able to render EUR prices on it.
		const result = resolve({host: 'alpha.test', pathname: '/', cookies: {market: 'EU'}});
		expect(result.market).toBe('RS');
		expect(result.marketSource).toBe('domain');
	});

	it('ignores a cookie naming a market that does not exist', () => {
		const result = resolve({host: 'beta.test', pathname: '/', cookies: {market: 'ZZ'}});
		expect(result.market).toBe('EU');
		expect(result.marketSource).toBe('domain');
	});

	it('accepts a lowercase cookie value', () => {
		const result = resolve({host: 'beta.test', pathname: '/', cookies: {market: 'rs'}});
		expect(result.market).toBe('RS');
		expect(result.marketSource).toBe('cookie');
	});

	it('falls back for an unmapped host and flags it', () => {
		const result = resolve({host: 'someone-elses-domain.test', pathname: '/'});
		expect(result.market).toBe('RS');
		expect(result.marketSource).toBe('fallback');
		expect(result.unknownHost).toBe(true);
	});

	it('matches preview hosts by suffix', () => {
		const result = resolve({host: 'noro-git-feature-abc123.preview.test', pathname: '/'});
		expect(result.market).toBe('EU');
		expect(result.marketSource).toBe('domain');
		expect(result.unknownHost).toBe(false);
	});
});

describe('locale precedence', () => {
	it('prefers a path prefix over everything else', () => {
		const result = resolve({
			host: 'beta.test',
			pathname: '/de/pages/about',
			cookies: {locale: 'en'},
			acceptLanguage: 'en-GB,en;q=0.9',
		});
		expect(result.locale).toBe('de');
		expect(result.localeSource).toBe('path_prefix');
		expect(result.localePrefix).toBe('de');
		expect(result.pathname).toBe('/pages/about');
	});

	it('prefers a cookie over Accept-Language', () => {
		const result = resolve({
			host: 'beta.test',
			pathname: '/pages/about',
			cookies: {locale: 'de'},
			acceptLanguage: 'en-GB,en;q=0.9',
		});
		expect(result.locale).toBe('de');
		expect(result.localeSource).toBe('cookie');
	});

	it('uses Accept-Language when there is no cookie', () => {
		const result = resolve({host: 'beta.test', pathname: '/', acceptLanguage: 'de-AT,de;q=0.9,en;q=0.5'});
		expect(result.locale).toBe('de');
		expect(result.localeSource).toBe('accept_language');
	});

	it('falls back to the market default when Accept-Language offers nothing available', () => {
		const result = resolve({host: 'beta.test', pathname: '/', acceptLanguage: 'ja,ko;q=0.8'});
		expect(result.locale).toBe('en');
		expect(result.localeSource).toBe('market_default');
	});

	it('ignores a cookie locale the market does not offer', () => {
		const result = resolve({host: 'alpha.test', pathname: '/', cookies: {locale: 'de'}});
		expect(result.locale).toBe('sr-RS');
		expect(result.localeSource).toBe('market_default');
	});

	it('never lets a locale change the market', () => {
		// Rule 3 and 4 in the precedence list: locale narrows presentation only.
		const result = resolve({host: 'alpha.test', pathname: '/', acceptLanguage: 'de-DE,de;q=0.9'});
		expect(result.market).toBe('RS');
		expect(result.locale).toBe('sr-RS');
	});

	it('does not treat a first path segment as a locale in a single-locale market', () => {
		// `src/pages/[slug].tsx` matches any single segment, so a landing page called
		// "en" must stay reachable rather than being read as a locale prefix.
		const result = resolve({host: 'alpha.test', pathname: '/en'});
		expect(result.localePrefix).toBeNull();
		expect(result.pathname).toBe('/en');
	});

	it('keeps the root path intact when stripping a locale prefix', () => {
		const result = resolve({host: 'beta.test', pathname: '/de'});
		expect(result.localePrefix).toBe('de');
		expect(result.pathname).toBe('/');
	});
});

describe('country precedence', () => {
	it('defaults to the market default country', () => {
		const result = resolve({host: 'beta.test', pathname: '/'});
		expect(result.country).toBe('DE');
		expect(result.countrySource).toBe('market_default');
	});

	it('honours an explicit country cookie within the market', () => {
		const result = resolve({host: 'beta.test', pathname: '/', cookies: {country: 'hr'}});
		expect(result.country).toBe('HR');
		expect(result.countrySource).toBe('cookie');
	});

	it('ignores a country the market does not ship to', () => {
		const result = resolve({host: 'beta.test', pathname: '/', cookies: {country: 'US'}});
		expect(result.country).toBe('DE');
		expect(result.countrySource).toBe('market_default');
	});

	it('resolves country from the market that won, not the domain default', () => {
		const result = resolve({host: 'beta.test', pathname: '/', cookies: {market: 'RS', country: 'ME'}});
		expect(result.market).toBe('RS');
		expect(result.country).toBe('ME');
	});
});

describe('canonical host and indexing', () => {
	it('reports the canonical host for a www alias', () => {
		expect(resolve({host: 'www.alpha.test', pathname: '/x'}).canonicalHost).toBe('alpha.test');
	});

	it('reports no canonical host for the apex', () => {
		expect(resolve({host: 'alpha.test', pathname: '/x'}).canonicalHost).toBeNull();
	});

	it('leaves production hosts indexable', () => {
		// Regression guard: `domain?.noindex ?? true` would deindex the live storefront,
		// because production domains carry no `noindex` key at all.
		expect(resolve({host: 'alpha.test', pathname: '/'}).noindex).toBe(false);
		expect(resolve({host: 'beta.test', pathname: '/'}).noindex).toBe(false);
	});

	it('marks preview and unmapped hosts as noindex', () => {
		expect(resolve({host: 'preview.alpha.test', pathname: '/'}).noindex).toBe(true);
		expect(resolve({host: 'anything-else.test', pathname: '/'}).noindex).toBe(true);
	});
});

describe('market configuration carried through', () => {
	it('carries currency, tax mode and payment methods from the resolved market', () => {
		const rs = resolve({host: 'alpha.test', pathname: '/'});
		expect(rs).toMatchObject({currency: 'RSD', taxMode: 'inclusive_single_rate', paymentMethods: ['cod']});

		const eu = resolve({host: 'beta.test', pathname: '/'});
		expect(eu).toMatchObject({currency: 'EUR', taxMode: 'inclusive_destination_rate', paymentMethods: ['card']});
	});
});

describe('normalizeHost', () => {
	it.each([
		['NORO.RS', 'noro.rs'],
		['noro.rs:443', 'noro.rs'],
		['localhost:3005', 'localhost'],
		['  noro.rs  ', 'noro.rs'],
		// Trailing dot is a legal fully-qualified name and would otherwise miss the registry.
		['noro.rs.', 'noro.rs'],
		['[::1]:3000', '[::1]'],
		['', ''],
	])('normalizes %s to %s', (input, expected) => {
		expect(normalizeHost(input)).toBe(expected);
	});

	it('treats a missing host as empty rather than throwing', () => {
		expect(normalizeHost(null)).toBe('');
		expect(normalizeHost(undefined)).toBe('');
	});
});

describe('parseAcceptLanguage', () => {
	it('orders tags by descending quality', () => {
		expect(parseAcceptLanguage('en;q=0.5,de;q=0.9,fr;q=0.7')).toEqual(['de', 'fr', 'en']);
	});

	it('treats a missing q as 1', () => {
		expect(parseAcceptLanguage('de,en;q=0.9')).toEqual(['de', 'en']);
	});

	it('drops entries with q=0, which mean "not acceptable"', () => {
		expect(parseAcceptLanguage('de;q=0,en;q=0.9')).toEqual(['en']);
	});

	it('survives a malformed header', () => {
		// Attacker-controlled input: it must degrade to the default, never throw.
		expect(parseAcceptLanguage(';;;')).toEqual([]);
		expect(parseAcceptLanguage('en;q=notanumber')).toEqual(['en']);
		expect(parseAcceptLanguage('')).toEqual([]);
		expect(parseAcceptLanguage(null)).toEqual([]);
	});

	it('accepts the wildcard', () => {
		expect(resolve({host: 'beta.test', pathname: '/', acceptLanguage: '*'}).locale).toBe('en');
	});
});
