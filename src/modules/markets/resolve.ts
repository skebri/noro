import {marketRegistry} from './registry';
import type {
	CountryCode,
	DomainDefinition,
	Locale,
	LocaleSource,
	MarketCode,
	MarketDefinition,
	MarketRegistry,
	ResolvedMarket,
	ResolveInput,
} from './types';

/**
 * Market, country and locale resolution.
 *
 * Pure: host, path, cookies and `Accept-Language` in, a decision out. No database,
 * no clock, no environment. That is a requirement rather than a preference —
 * `src/proxy.ts` calls this on every document request, so it cannot afford I/O, and
 * the precedence rules are subtle enough that they need to be unit-testable
 * without a running application.
 *
 * Precedence is ordered by explicitness, per docs/architecture/02:
 *
 *   1. Explicit user choice (cookie) — always wins.
 *   2. Domain — the primary signal, and the only one crawlers see.
 *   3. Path locale prefix — sets locale only, never market.
 *   4. `Accept-Language` — narrows locale within the chosen market, never changes it.
 *   5. Platform fallback.
 *
 * Deliberately absent: **IP geolocation does not select a market or a country.**
 * Vercel supplies `x-vercel-ip-country` and it is tempting, but silently
 * geo-switching a crawler is how a store ends up with EUR prices indexed under its
 * Serbian domain, and silently geo-switching a returning customer is how a cart
 * changes VAT regime between two page views. Geo may *suggest* a market through a
 * dismissible banner; that is a UI concern, and the suggestion is carried
 * separately from this decision.
 */

export const MARKET_COOKIE = 'noro_market';
export const COUNTRY_COOKIE = 'noro_country';
export const LOCALE_COOKIE = 'noro_locale';

/**
 * Normalise a `Host` header to a comparable hostname.
 *
 * Strips the port, lowercases, and removes the trailing dot of a fully-qualified
 * name. IPv6 literals keep their brackets, which is what the registry would hold.
 */
export function normalizeHost(host: string | null | undefined): string {
	if (!host) return '';
	let value = host.trim().toLowerCase();
	if (value.startsWith('[')) {
		// IPv6 literal: `[::1]:3000` — the colons inside the brackets are not a port.
		const close = value.indexOf(']');
		if (close !== -1) return value.slice(0, close + 1);
		return value;
	}
	const colon = value.indexOf(':');
	if (colon !== -1) value = value.slice(0, colon);
	if (value.endsWith('.')) value = value.slice(0, -1);
	return value;
}

function findDomain(host: string, registry: MarketRegistry): DomainDefinition | undefined {
	const exact = registry.domains.find(d => d.host === host);
	if (exact) return exact;
	return registry.domainSuffixes.find(d => host.endsWith(d.host));
}

/**
 * Parse `Accept-Language` into tags ordered by descending quality.
 *
 * Malformed entries are dropped rather than throwing: this header is attacker
 * controlled, and a bad value should degrade to the market default, not 500.
 */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
	if (!header) return [];
	return header
		.split(',')
		.map(part => {
			const [tag, ...params] = part.trim().split(';');
			if (!tag) return null;
			let quality = 1;
			for (const param of params) {
				const [key, raw] = param.split('=');
				if (key?.trim() !== 'q') continue;
				const parsed = Number.parseFloat(raw ?? '');
				if (Number.isFinite(parsed)) quality = parsed;
			}
			return {tag: tag.trim().toLowerCase(), quality};
		})
		.filter((entry): entry is {tag: string; quality: number} => entry !== null && entry.quality > 0)
		// Stable sort keeps header order for equal quality, which is what the spec
		// implies and what callers expect.
		.sort((a, b) => b.quality - a.quality)
		.map(entry => entry.tag);
}

/**
 * Best offered locale for a set of requested tags.
 *
 * Matches exactly first, then on the language subtag alone, so `sr` selects
 * `sr-RS` and `en-GB` selects `en`. `*` takes the market default.
 */
function matchLocale(requested: string[], offered: readonly Locale[]): Locale | null {
	const lowered = offered.map(locale => locale.toLowerCase());

	for (const tag of requested) {
		if (tag === '*') return offered[0] ?? null;

		const exact = lowered.indexOf(tag);
		if (exact !== -1) return offered[exact]!;

		const language = tag.split('-')[0];
		if (!language) continue;
		const byLanguage = lowered.findIndex(locale => locale === language || locale.startsWith(`${language}-`));
		if (byLanguage !== -1) return offered[byLanguage]!;
	}

	return null;
}

function isOffered(value: string | undefined, offered: readonly string[]): boolean {
	if (!value) return false;
	return offered.some(candidate => candidate.toLowerCase() === value.toLowerCase());
}

function canonicalize(value: string, offered: readonly string[]): string {
	return offered.find(candidate => candidate.toLowerCase() === value.toLowerCase()) ?? value;
}

/**
 * Strip a leading locale segment from the path.
 *
 * Only attempted for markets offering more than one locale. With a single locale
 * there is nothing to disambiguate, and a first segment such as `/en` is far more
 * likely to be a landing-page slug — `src/pages/[slug].tsx` matches any single
 * segment, so treating it as a locale would make that landing page unreachable.
 */
function splitLocalePrefix(
	pathname: string,
	market: MarketDefinition,
): {localePrefix: string | null; rest: string} {
	if (market.locales.length < 2) return {localePrefix: null, rest: pathname};

	const segments = pathname.split('/');
	const first = segments[1];
	if (!first || !isOffered(first, market.locales)) return {localePrefix: null, rest: pathname};

	const rest = `/${segments.slice(2).join('/')}`;
	return {localePrefix: canonicalize(first, market.locales), rest: rest === '/' ? '/' : rest.replace(/\/$/, '')};
}

export function resolveMarket(input: ResolveInput, registry: MarketRegistry = marketRegistry): ResolvedMarket {
	const host = normalizeHost(input.host);
	const domain = findDomain(host, registry);

	// 1 and 2: market from an explicit cookie if the domain permits it, else the
	// domain itself, else the platform fallback.
	const domainMarket: MarketCode = domain?.market ?? registry.fallbackMarket;
	const allowed = domain?.allowedMarkets ?? [registry.fallbackMarket];
	const cookieMarket = input.cookies?.market?.toUpperCase();

	let market: MarketCode;
	let marketSource: ResolvedMarket['marketSource'];
	if (cookieMarket && isOffered(cookieMarket, allowed) && cookieMarket in registry.markets) {
		market = cookieMarket as MarketCode;
		marketSource = 'cookie';
	} else if (domain) {
		market = domainMarket;
		marketSource = 'domain';
	} else {
		market = registry.fallbackMarket;
		marketSource = 'fallback';
	}

	const definition = registry.markets[market];

	// 3, then 4, then 5: locale from the path prefix, else a cookie, else
	// Accept-Language narrowed to this market's locales, else the market default.
	const {localePrefix, rest} = splitLocalePrefix(input.pathname || '/', definition);
	const cookieLocale = input.cookies?.locale;

	let locale: Locale;
	let localeSource: LocaleSource;
	if (localePrefix) {
		locale = localePrefix;
		localeSource = 'path_prefix';
	} else if (isOffered(cookieLocale, definition.locales)) {
		locale = canonicalize(cookieLocale!, definition.locales);
		localeSource = 'cookie';
	} else {
		const matched = matchLocale(parseAcceptLanguage(input.acceptLanguage), definition.locales);
		if (matched) {
			locale = matched;
			localeSource = 'accept_language';
		} else {
			locale = definition.locales[0]!;
			localeSource = 'market_default';
		}
	}

	// Country: explicit choice, else the market default. Never geo.
	//
	// The default is the market's stated `defaultCountry`, falling back to the first
	// offered country for a market that has not named one. Both branches give the same
	// answer for every market served by a hostname today; the field exists so that
	// reordering a country list cannot silently move a market's default, which is the
	// mistake `countries.is_default` used to encode positionally.
	const cookieCountry = input.cookies?.country?.toUpperCase();
	let country: CountryCode;
	let countrySource: ResolvedMarket['countrySource'];
	if (cookieCountry && isOffered(cookieCountry, definition.countries)) {
		country = canonicalize(cookieCountry, definition.countries);
		countrySource = 'cookie';
	} else {
		country = definition.defaultCountry ?? definition.countries[0]!;
		countrySource = 'market_default';
	}

	return {
		market,
		country,
		locale,
		currency: definition.currency,
		currencyExponent: definition.currencyExponent,
		taxMode: definition.taxMode,
		paymentMethods: definition.paymentMethods,
		marketSource,
		countrySource,
		localeSource,
		localePrefix,
		pathname: rest,
		canonicalHost: domain?.canonicalHost ?? null,
		// An unmapped host is never indexable. `domain?.noindex ?? true` would be
		// wrong here: production hosts carry no `noindex` key, so it would resolve to
		// `undefined ?? true` and deindex noro.rs.
		noindex: domain ? (domain.noindex ?? false) : true,
		unknownHost: !domain,
	};
}
