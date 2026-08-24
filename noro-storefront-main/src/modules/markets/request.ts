import {headers} from 'next/headers';

import {COUNTRY_HEADER, LOCALE_HEADER, MARKET_HEADER, REQUEST_ID_HEADER} from './headers';
import {getMarket, isMarketCode, marketRegistry} from './registry';
import type {CountryCode, Locale, MarketCode, MarketDefinition} from './types';

/**
 * How a Server Component learns which market it is rendering.
 *
 * `src/proxy.ts` resolves market, country and locale once per request and writes them as
 * request headers; everything below reads them back. Nothing else in the application should
 * call `resolveMarket` — resolution happens exactly once, at the edge of the request, so that
 * a page and the Server Action it submits to cannot disagree about which country a visitor is
 * shopping from.
 *
 * ## Why headers and not `next/root-params`
 *
 * The original design put `[market]` in the URL as a root dynamic segment and had the proxy
 * rewrite `/pages/x` to `/rs/pages/x`, so that `await marketParam()` would work anywhere in
 * the tree. That is the better mechanism — it is cacheable per market and needs no request
 * access — and it cannot be used yet. A root dynamic segment in the App Router collides with
 * the root dynamic segment the Pages Router already has: `src/pages/[slug].tsx`, the
 * landing-page funnel. Next.js refuses to serve *any* route when the two disagree on the
 * segment's name, failing with `You cannot use different slug names for the same dynamic path`
 * — the whole application returns 500, not just the migrated routes.
 *
 * Renaming the funnel's segment to `[market]` would satisfy the check by lying about what the
 * parameter is, and moving the funnel under a prefix would need a second rewrite rule and a
 * new internal path to keep unindexed. Reading a header costs neither, and it is the same value
 * the proxy already resolved.
 *
 * The cost is real: `headers()` opts a route into dynamic rendering, so the storefront frame
 * cannot be prerendered per market. Cached data reads are unaffected — a cached function takes
 * the market as an argument, which is what puts it in its cache key — so the expensive part
 * still hits cache. When the funnel moves to the App Router the root segment becomes available,
 * and this file is the only thing that has to change.
 */

/**
 * The market this request belongs to.
 *
 * Falls back rather than throwing. A request that reaches a page without the proxy having run
 * is not hypothetical — a direct hit on an internal path, a platform quirk, a unit test — and
 * the fallback market renders a correct page in the wrong currency, which is a smaller failure
 * than a 500 on every route. Resolution itself already treats an unrecognised host this way.
 */
export async function currentMarketCode(): Promise<MarketCode> {
	const value = (await headers()).get(MARKET_HEADER)?.toUpperCase();
	return isMarketCode(value) ? value : marketRegistry.fallbackMarket;
}

/** The full market definition: currency, tax mode, payment methods, canonical origin. */
export async function currentMarket(): Promise<MarketDefinition> {
	return getMarket(await currentMarketCode());
}

/**
 * The destination country, which is what VAT and shipping depend on.
 *
 * Distinct from the market: market EU spans 27 countries with different VAT rates, and it is
 * the country that decides the rate, not the market.
 */
export async function currentCountry(): Promise<CountryCode> {
	const header = (await headers()).get(COUNTRY_HEADER)?.toUpperCase();
	const market = await currentMarket();
	// Validated against the market rather than trusted: a header is only as trustworthy as the
	// hop that set it, and shipping to a country this market does not serve is a real order that
	// cannot be fulfilled.
	if (market.countries.includes(header ?? '')) return header as CountryCode;
	return market.defaultCountry ?? market.countries[0];
}

export async function currentLocale(): Promise<Locale> {
	const header = (await headers()).get(LOCALE_HEADER);
	const market = await currentMarket();
	return market.locales.includes(header ?? '') ? (header as Locale) : market.locales[0];
}

/**
 * The correlation id for this request, for passing into adapter calls so a CRM request can be
 * traced back to the page render that caused it.
 *
 * Never bake this into a cached value: a request id inside a cache entry attributes every
 * later hit to whichever request happened to populate it.
 */
export async function currentRequestId(): Promise<string | null> {
	return (await headers()).get(REQUEST_ID_HEADER);
}
