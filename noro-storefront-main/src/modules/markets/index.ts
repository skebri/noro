/**
 * Market kernel — public entry point.
 *
 * Import from `@/modules/markets`, never from its files directly; ESLint enforces
 * this. The internals change in Phase 1.7, when the registry becomes the seed for
 * the `markets`, `countries`, `locales` and `domains` tables and configuration
 * reads move to Postgres. Callers should not have to notice.
 *
 * One deliberate exception: `@/modules/markets/request`, which answers "which market is *this*
 * request in?" and is kept out of this barrel because it imports `next/headers`. Pulling that
 * in here would break both places this file is used from — the proxy, which runs before the
 * render, and client components, which have no request to read.
 */

export {
	classifyCountryInput,
	isKnownCountry,
	isOfferedBy,
	KNOWN_COUNTRIES,
	normalizeCountry,
	requireCountry,
	UnknownCountryError,
} from './country';
export type {CountryClassification, KnownCountry} from './country';
export {
	COUNTRY_HEADER,
	GEO_SUGGESTION_HEADER,
	LOCALE_HEADER,
	MARKET_HEADER,
	REQUEST_ID_HEADER,
} from './headers';
export {
	COMMERCIAL_MARKET_CODES,
	getCommercialMarket,
	getMarket,
	isCommercialMarketCode,
	isMarketCode,
	MARKET_CODES,
	marketRegistry,
} from './registry';
export {
	COUNTRY_COOKIE,
	LOCALE_COOKIE,
	MARKET_COOKIE,
	normalizeHost,
	parseAcceptLanguage,
	resolveMarket,
} from './resolve';
export type {
	AvailabilityPolicy,
	CommercialMarketCode,
	CommercialMarketDefinition,
	CountryCode,
	CountryDetail,
	CountrySource,
	CurrencyCode,
	DomainDefinition,
	Locale,
	LocaleDetail,
	LocaleSource,
	MarketCode,
	MarketCommercialStatus,
	MarketCountryDefinition,
	MarketDefinition,
	MarketRegistry,
	MarketSource,
	PaymentMethod,
	PriceListRef,
	ResolvedMarket,
	ResolveInput,
	TaxMode,
} from './types';
