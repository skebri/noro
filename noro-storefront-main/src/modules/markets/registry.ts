import type {
	CommercialMarketCode,
	CommercialMarketDefinition,
	CountryDetail,
	DomainDefinition,
	LocaleDetail,
	MarketCode,
	MarketDefinition,
	MarketRegistry,
} from './types';

/**
 * The market registry.
 *
 * Two views of the same configuration, and the reason there are two is worth reading
 * before editing either.
 *
 * `commercialMarkets` is the **authority**. It describes every market Noro sells
 * through, each one's country participations, and the money, tax, payment and
 * availability rules of each participation. It is the seed source for `markets`,
 * `countries`, `market_countries`, `market_country_payment_methods`, `locales` and
 * `domains`, so those tables and this file cannot drift.
 *
 * `markets` is the **routing view**: the subset of markets this application serves a
 * hostname for, flattened into the shape `resolveMarket` wants. It is derived, never
 * hand-maintained. `src/proxy.ts` reads it on every document request and cannot query
 * Postgres to find out which market a hostname belongs to without adding a round trip
 * to every page load, which is the whole reason the mapping lives in code — see A5 in
 * docs/architecture/08-decisions-and-provisioning.md.
 *
 * The practical consequences:
 *
 * - Adding a *country* to a market is a row in `commercialMarkets`, then a seed run.
 * - Adding a *market with its own hostname* is a deploy, because `MarketCode` and the
 *   domain list both widen.
 * - Adding a *market whose pages are deployed elsewhere* — `BALKAN_COD` is the first —
 *   is a row and a seed run, and touches no routing at all. Its landing pages are
 *   independent commerce entry channels that post into the same order contract; §7 and
 *   §8 of the owner decisions require that to keep working whether those pages later
 *   move into this application or not.
 */

/**
 * Geographic facts. **No market, no currency, no VAT, no payment method.**
 *
 * One row per country, keyed by ISO-3166-1 alpha-2, and that key is the invariant the
 * whole split protects: there is one Croatia, not a `HR_BALKAN` and a `HR_EU`. Croatia
 * appears twice in `commercialMarkets` below and exactly once here.
 *
 * Alpha-3 codes are carried because `country.ts` already normalises them from free-text
 * order submissions — `SRB`, `BIH`, `MNE` — and a code the normaliser recognises should
 * be a column rather than only a lookup table entry.
 */
const countryDetails: Record<string, CountryDetail> = {
	// ── Balkan operation ─────────────────────────────────────────────────────────
	RS: {iso3: 'SRB', name: 'Srbija', officialName: 'Republika Srbija', phonePrefix: '+381', postalPattern: '^\\d{5}$'},
	BA: {
		iso3: 'BIH',
		name: 'Bosna i Hercegovina',
		officialName: 'Bosna i Hercegovina',
		phonePrefix: '+387',
		postalPattern: '^\\d{5}$',
	},
	ME: {iso3: 'MNE', name: 'Crna Gora', officialName: 'Crna Gora', phonePrefix: '+382', postalPattern: '^\\d{5}$'},
	MK: {
		iso3: 'MKD',
		name: 'Severna Makedonija',
		officialName: 'Republika Severna Makedonija',
		phonePrefix: '+389',
		postalPattern: '^\\d{4}$',
	},
	HR: {iso3: 'HRV', name: 'Hrvatska', officialName: 'Republika Hrvatska', phonePrefix: '+385', postalPattern: '^\\d{5}$'},
	SI: {
		iso3: 'SVN',
		name: 'Slovenija',
		officialName: 'Republika Slovenija',
		phonePrefix: '+386',
		postalPattern: '^\\d{4}$',
	},
	// ── Western Europe ───────────────────────────────────────────────────────────
	DE: {
		iso3: 'DEU',
		name: 'Deutschland',
		officialName: 'Bundesrepublik Deutschland',
		phonePrefix: '+49',
		postalPattern: '^\\d{5}$',
	},
	AT: {iso3: 'AUT', name: 'Österreich', officialName: 'Republik Österreich', phonePrefix: '+43', postalPattern: '^\\d{4}$'},
	NL: {
		iso3: 'NLD',
		name: 'Nederland',
		officialName: 'Koninkrijk der Nederlanden',
		phonePrefix: '+31',
		postalPattern: '^\\d{4} ?[A-Za-z]{2}$',
	},
	BE: {iso3: 'BEL', name: 'België', officialName: 'Koninkrijk België', phonePrefix: '+32', postalPattern: '^\\d{4}$'},
	FR: {iso3: 'FRA', name: 'France', officialName: 'République française', phonePrefix: '+33', postalPattern: '^\\d{5}$'},
	IT: {iso3: 'ITA', name: 'Italia', officialName: 'Repubblica Italiana', phonePrefix: '+39', postalPattern: '^\\d{5}$'},
	ES: {iso3: 'ESP', name: 'España', officialName: 'Reino de España', phonePrefix: '+34', postalPattern: '^\\d{5}$'},
	// Eircode: a three-character routing key then four characters, e.g. `A65 F4E2`.
	// The `W` allows Dublin 6W's `D6W`.
	IE: {
		iso3: 'IRL',
		name: 'Ireland',
		officialName: 'Éire',
		phonePrefix: '+353',
		postalPattern: '^[A-Za-z]\\d[\\dWw] ?[A-Za-z0-9]{4}$',
	},
};

/**
 * Serbia. **CURRENT — live, automated through TOPOMS.**
 *
 * The only market with a verified automated fulfilment integration, and the reference
 * the rest of the migration is measured against.
 */
const RS: CommercialMarketDefinition = {
	code: 'RS',
	name: 'Srbija',
	primaryOrigin: 'https://noro.rs',
	currency: 'RSD',
	// RSD's published minor unit is 2. Sub-dinar amounts are never used in practice, but
	// storing exponent 2 keeps one arithmetic path for every currency instead of
	// special-casing this market. See A4.
	currencyExponent: 2,
	taxMode: 'inclusive_single_rate',
	commercialStatus: 'live',
	// Cash on delivery only. Stripe does not onboard Serbian merchants, so RS card
	// payments need a local acquirer behind the same PaymentProvider port. See A2.
	paymentMethods: ['cod'],
	defaultPaymentMethod: 'cod',
	defaultPriceList: null,
	locales: ['sr-RS'],
	defaultCountry: 'RS',
	countries: [{country: 'RS', vatRateBp: 2000}],
	isActive: true,
};

/**
 * The Balkan cash-on-delivery operation. **CURRENT — live, fulfilment worked by hand.**
 *
 * Four countries, three currencies, four courier accounts, and — today — a person
 * re-typing rows out of a spreadsheet for every one of them. It is modelled here because
 * an unmodelled manual step is invisible in every report, and because these are the
 * memberships the routing examples in §5 of the owner decisions name.
 *
 * Three things are deliberately absent rather than filled in:
 *
 * - **`primaryOrigin` is null.** Its order intake arrives from landing pages deployed
 *   outside this repository. This application serves no hostname for it, so it has no
 *   canonical origin to claim.
 * - **`locales` is empty.** Those pages own their own copy. Nominating `sr-RS` for a
 *   Croatian customer would be a guess dressed as configuration.
 * - **`defaultCountry` is null.** No prior seed expressed an intent to preserve and
 *   there is no volume evidence in this repository to infer one from. §4 of the owner
 *   decisions says not to assign a default by guessing, and the database permits a market
 *   with none.
 *
 * Currency per membership follows each country's own currency, which is why the market
 * has no single one. VAT is null throughout: whether and at what rate Noro charges tax
 * on a cash-on-delivery export into these four countries is a question this repository
 * has no evidence for, and null says "unknown" where 0 would silently mean "none".
 */
const BALKAN_COD: CommercialMarketDefinition = {
	code: 'BALKAN_COD',
	name: 'Balkan (cash on delivery)',
	primaryOrigin: null,
	currency: null,
	currencyExponent: 2,
	taxMode: 'inclusive_single_rate',
	commercialStatus: 'live',
	paymentMethods: ['cod'],
	defaultPaymentMethod: 'cod',
	defaultPriceList: null,
	locales: [],
	defaultCountry: null,
	countries: [
		{country: 'BA', currency: 'BAM', vatRateBp: null},
		{country: 'ME', currency: 'EUR', vatRateBp: null},
		{country: 'MK', currency: 'MKD', vatRateBp: null},
		// The regression case for the whole split: Croatia is here *and* in the card
		// market below, with a different currency policy, a different tax answer and a
		// different courier — against one Croatia row in `countries`.
		{country: 'HR', currency: 'EUR', vatRateBp: null},
	],
	isActive: true,
};

/**
 * Western Europe, card payments. **FUTURE — configuration only, not activated.**
 *
 * `commercialStatus: 'planned'` is the whole point of this entry. The country list, the
 * One Stop Shop tax mode and the VAT rates were chosen for a launch that has not been
 * confirmed, and §14 of the owner decisions says to classify that as future rather than
 * to delete it or to treat it as revenue. It has no OMS routes for the same reason.
 *
 * VAT rates are the standard rate as of that decision. They are seeded, not read live:
 * `orders` stores `tax_rate_bp` as applied at order time, so a rate change is a new row
 * here and never rewrites history.
 *
 * The market code stays `EU` rather than becoming `EU_CARD`. `MarketCode` is written into
 * a request header, a cookie and the domain table, so renaming it is a migration with
 * production surface, and §2 of the owner decisions says to preserve identifiers
 * production code already depends on.
 */
const EU: CommercialMarketDefinition = {
	code: 'EU',
	name: 'European Union',
	primaryOrigin: 'https://noro.eu',
	currency: 'EUR',
	currencyExponent: 2,
	taxMode: 'inclusive_destination_rate',
	commercialStatus: 'planned',
	paymentMethods: ['card'],
	defaultPaymentMethod: 'card',
	defaultPriceList: null,
	locales: ['en'],
	// Germany is first and is the display default. Stated explicitly rather than inferred
	// from list order, which is the seed intent the previous schema expressed through
	// `countries.is_default`.
	defaultCountry: 'DE',
	countries: [
		{country: 'DE', vatRateBp: 1900},
		{country: 'AT', vatRateBp: 2000},
		{country: 'SI', vatRateBp: 2200},
		{country: 'HR', vatRateBp: 2500},
		{country: 'NL', vatRateBp: 2100},
		{country: 'BE', vatRateBp: 2100},
		{country: 'FR', vatRateBp: 2000},
		{country: 'IT', vatRateBp: 2200},
		{country: 'ES', vatRateBp: 2100},
		{country: 'IE', vatRateBp: 2300},
	],
	// Active as configuration — it must stay seedable and testable. Whether it is open for
	// business is `commercialStatus`, and those are different questions.
	isActive: true,
};

const commercialMarkets: Record<CommercialMarketCode, CommercialMarketDefinition> = {RS, BALKAN_COD, EU};

/**
 * Flattens a commercial market into the shape the resolver needs.
 *
 * Throws rather than substituting, because a routing market with no origin or no
 * currency would render canonical URLs pointing nowhere and prices in nothing. Failing
 * at module load fails in CI; a fallback fails in a customer's cart.
 */
function routingView(code: MarketCode): MarketDefinition {
	const market = commercialMarkets[code];

	if (market.primaryOrigin === null) {
		throw new Error(
			`Market ${code} is served by a hostname in this application but has no primaryOrigin. ` +
				'Canonical URLs, OG images and sitemap entries are all built from it.',
		);
	}
	if (market.currency === null) {
		throw new Error(
			`Market ${code} is served by a hostname in this application but has no market currency. ` +
				'A multi-currency market cannot be a routing market until one is chosen.',
		);
	}

	return {
		code,
		name: market.name,
		primaryOrigin: market.primaryOrigin,
		currency: market.currency,
		currencyExponent: market.currencyExponent,
		taxMode: market.taxMode,
		countries: market.countries.map(membership => membership.country),
		defaultCountry: market.defaultCountry,
		locales: market.locales,
		paymentMethods: market.paymentMethods,
	};
}

const markets: Record<MarketCode, MarketDefinition> = {RS: routingView('RS'), EU: routingView('EU')};

const localeDetails: Record<string, LocaleDetail> = {
	'sr-RS': {code: 'sr-RS', language: 'sr', name: 'Srpski'},
	en: {code: 'en', language: 'en', name: 'English'},
};

const domains: readonly DomainDefinition[] = [
	{host: 'noro.rs', market: 'RS', allowedMarkets: ['RS']},
	{host: 'www.noro.rs', market: 'RS', allowedMarkets: ['RS'], canonicalHost: 'noro.rs'},
	// Landing-page preview host as this application uses it today, excluded from indexing
	// so preview copy does not compete with production for the same keywords.
	//
	// The business brief calls this hostname the CRM. The two claims conflict and the
	// conflict is not resolved here — see Contradiction 3 in
	// docs/architecture/09-integration-audit.md. This entry is left exactly as it was
	// because changing it changes which host serves market RS, and §9 of the owner
	// decisions says not to restructure runtime routing until the technical use is
	// understood.
	{host: 'testing.noro.rs', market: 'RS', allowedMarkets: ['RS'], noindex: true},
	// `market` here is a *rendering* answer — which storefront, locale and canonical host to
	// serve a document request — and not a commercial one. Commercially `noro.eu` is the
	// Balkan cash-on-delivery operation today, which is what the store on that hostname
	// sells; that mapping lives in `TRUSTED_COMMERCIAL_DOMAINS` in
	// `modules/commerce/channels.ts`, deliberately in its own table. Order resolution used to
	// read this one, which is how a reported origin of `noro.eu` came to imply card payments
	// and destination-rate VAT. Do not reintroduce that link: the two questions have
	// different answers for this hostname.
	{host: 'noro.eu', market: 'EU', allowedMarkets: ['EU']},
	{host: 'www.noro.eu', market: 'EU', allowedMarkets: ['EU'], canonicalHost: 'noro.eu'},
	{host: 'localhost', market: 'RS', allowedMarkets: ['RS', 'EU'], noindex: true},
	{host: '127.0.0.1', market: 'RS', allowedMarkets: ['RS', 'EU'], noindex: true},
];

const domainSuffixes: readonly DomainDefinition[] = [
	// Preview deployments get a new subdomain per push, so they are matched by
	// suffix. Both markets are selectable here to make EU testable before the
	// domain exists.
	{host: '.vercel.app', market: 'RS', allowedMarkets: ['RS', 'EU'], noindex: true},
];

export const marketRegistry: MarketRegistry = Object.freeze({
	markets: Object.freeze(markets),
	commercialMarkets: Object.freeze(commercialMarkets),
	countryDetails: Object.freeze(countryDetails),
	localeDetails: Object.freeze(localeDetails),
	domains,
	domainSuffixes,
	fallbackMarket: 'RS',
});

export const MARKET_CODES = Object.keys(markets) as MarketCode[];

export const COMMERCIAL_MARKET_CODES = Object.keys(commercialMarkets) as CommercialMarketCode[];

export function isMarketCode(value: unknown): value is MarketCode {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(markets, value);
}

export function isCommercialMarketCode(value: unknown): value is CommercialMarketCode {
	return typeof value === 'string' && Object.prototype.hasOwnProperty.call(commercialMarkets, value);
}

export function getMarket(code: MarketCode): MarketDefinition {
	return markets[code];
}

export function getCommercialMarket(code: CommercialMarketCode): CommercialMarketDefinition {
	return commercialMarkets[code];
}
