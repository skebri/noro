/**
 * Market kernel types.
 *
 * Four concepts, deliberately separate:
 *
 * - **Country** is geography. `HR` is Croatia, its phone prefix is `+385` and its
 *   postal codes are five digits, and none of that depends on who sells into it.
 *   Exactly one record per country, forever.
 * - **Market** is a commercial context: a currency default, a tax mode, a payment
 *   strategy, a commercial status.
 * - **MarketCountry** is a country's *participation* in a market, and it is where
 *   currency, VAT, payment configuration and availability actually live. Croatia
 *   participates in the Balkan cash-on-delivery operation *and* in the Western-Europe
 *   card operation, with different money and different couriers in each.
 * - **OMSRoute** is fulfilment routing for one such participation.
 *
 * The earlier model collapsed the first two into one table — `countries.market_id`,
 * with `iso2` globally unique — which made a country belong to exactly one market and
 * made Croatia unrepresentable. See Finding 1 in
 * docs/architecture/09-integration-audit.md.
 */

/** ISO-3166-1 alpha-2, uppercase. */
export type CountryCode = string;

/** BCP-47, e.g. `sr-RS`, `en`. */
export type Locale = string;

/** ISO-4217, uppercase. */
export type CurrencyCode = string;

/**
 * Markets this storefront's own hostnames resolve to.
 *
 * Narrower than {@link CommercialMarketCode} on purpose. This union is what the proxy
 * writes into a request header and what a Server Component reads back, so it may only
 * contain markets that a host in `registry.domains` actually serves. A commercial
 * market whose order intake arrives from independently deployed landing pages has no
 * hostname here and therefore no business widening this type — see §7 of the owner
 * decisions: a custom domain is an order-intake channel, not necessarily a route of
 * this application.
 */
export type MarketCode = 'RS' | 'EU';

/**
 * Every commercial market, whether or not this application serves a hostname for it.
 *
 * `BALKAN_COD` is the live cash-on-delivery operation covering Bosnia, Montenegro,
 * North Macedonia and Croatia. Its order intake comes from landing pages deployed
 * outside this repository, so it is a row in `markets` and a member of this union
 * without being a {@link MarketCode}.
 */
export type CommercialMarketCode = MarketCode | 'BALKAN_COD';

/**
 * How VAT is applied.
 *
 * Both modes display tax-inclusive prices — that is not the variable. What varies
 * is which rate applies: one fixed national rate, or the destination country's
 * rate under the EU One Stop Shop scheme. See A3 in
 * docs/architecture/08-decisions-and-provisioning.md.
 */
export type TaxMode = 'inclusive_single_rate' | 'inclusive_destination_rate';

export type PaymentMethod = 'cod' | 'card';

export type MarketDefinition = {
	code: MarketCode;
	name: string;
	/**
	 * Origin this market's canonical URLs are built from, without a trailing slash.
	 *
	 * Held per market rather than inferred from the request host so that a canonical
	 * tag, an OG image URL or a sitemap entry generated on a preview deployment names
	 * the production URL. Getting this from the request is how staging URLs end up
	 * indexed.
	 */
	primaryOrigin: string;
	currency: CurrencyCode;
	/**
	 * Minor-unit exponent for `currency`. Held here so money formatting never has
	 * to look it up from a currency table at render time.
	 */
	currencyExponent: number;
	taxMode: TaxMode;
	/** Countries this market ships to, in display order. */
	countries: readonly CountryCode[];
	/**
	 * Country used when a visitor has expressed no preference.
	 *
	 * Optional so that the routing view can be built from a commercial market that has
	 * not chosen one; resolution falls back to the first entry of `countries`. Stated
	 * explicitly wherever it is known, because "first in the list" is a rule nobody
	 * remembers when they reorder the list.
	 */
	defaultCountry?: CountryCode | null;
	/** Locales offered. The first entry is the default. */
	locales: readonly Locale[];
	/**
	 * Payment methods offered, in display order. RS is cash-on-delivery only at
	 * launch because Stripe does not onboard Serbian merchants; see A2.
	 */
	paymentMethods: readonly PaymentMethod[];
};

/**
 * Geographic facts about a country. **No commercial configuration.**
 *
 * Everything here is true regardless of which market is selling: the ISO codes, the
 * name, the dialling prefix, the shape of a postal code. There is deliberately no VAT
 * rate, no currency, no payment method and no market — those differ per market for the
 * same country and live on {@link MarketCountryDefinition}.
 */
export type CountryDetail = {
	/** ISO-3166-1 alpha-3, uppercase. `SRB`, `BIH`, `HRV`. */
	iso3: string;
	/** Everyday name, in the endonym where the country has one. */
	name: string;
	/** Full formal name, where it differs from `name`. */
	officialName: string | null;
	/** E.164 prefix including `+`. */
	phonePrefix: string;
	/**
	 * Anchored regular expression a postal code must match, or null where the country
	 * has no postal code system. Replaces `zipCode: z.string().min(4)`, which accepts
	 * `0000` in Serbia and rejects nothing anywhere.
	 */
	postalPattern: string | null;
};

export type LocaleDetail = {
	code: Locale;
	/** ISO-639-1 language subtag. */
	language: string;
	name: string;
};

// ── Commercial configuration ─────────────────────────────────────────────────────

/**
 * Where a market or a market membership sits in its commercial lifecycle.
 *
 * Exists so that configuration for a market nobody sells into yet can be carried
 * without pretending it is live, and without being deleted the moment someone audits
 * the seed. The Western-Europe card configuration is `planned`: it is real intent, it
 * is not current revenue, and conflating the two is how an unconfirmed market gets
 * activated by accident. See §14 of the owner decisions.
 */
export type MarketCommercialStatus = 'live' | 'pilot' | 'planned' | 'suspended';

/**
 * Whether a membership accepts orders it cannot immediately ship.
 *
 * Noro's standing rule is that it does — a customer may order what is not in the
 * warehouse, deliberately — so `accept_without_stock` is the default and stock is a
 * *fulfilment readiness* concern rather than grounds for rejection. Held per membership
 * rather than assumed globally because a card market that charges up front cannot
 * safely make the same promise. See §13 of the owner decisions and
 * `FULFILMENT_READINESS` in `@/modules/commerce`.
 */
export type AvailabilityPolicy = 'accept_without_stock' | 'require_stock';

/**
 * Identifier of a price list, as a reference rather than a foreign key.
 *
 * `price_lists` does not exist yet — pricing is still the CRM's. This is the seam the
 * foreign key replaces when it does, and it is named in §10 of the owner decisions as
 * part of what commercial resolution must produce server-side.
 */
export type PriceListRef = string;

/**
 * One country's participation in one market.
 *
 * This is the layer the schema was missing. Croatia has two of these — one in
 * `BALKAN_COD`, one in the card market — and they disagree about currency, VAT and
 * courier while pointing at the same single Croatia row in `countries`.
 *
 * Every optional field means "inherit the market's value". `vatRateBp` is the one
 * exception: it is required and explicitly nullable, because a missing VAT rate must
 * read as *unknown* rather than as zero, and defaulting it would silently price tax at
 * nothing.
 */
export type MarketCountryDefinition = {
	country: CountryCode;
	/** Whether this market currently sells into this country. Defaults to true. */
	enabled?: boolean;
	/** Defaults to the market's currency. `BALKAN_COD` overrides it per country. */
	currency?: CurrencyCode;
	currencyExponent?: number;
	/**
	 * VAT in basis points — 2000 is 20 % — or **null where the tax treatment is not
	 * confirmed**.
	 *
	 * Required rather than optional so that every membership states an answer. Null is a
	 * deliberate "we do not know", and pricing must raise an exception on it rather than
	 * charge zero tax.
	 */
	vatRateBp: number | null;
	/** Payment methods offered here, in display order. Defaults to the market's. */
	paymentMethods?: readonly PaymentMethod[];
	/** Must be one of `paymentMethods`. Defaults to the first entry. */
	defaultPaymentMethod?: PaymentMethod;
	/** Overrides the market's default locale. Null or absent inherits it. */
	locale?: Locale | null;
	priceList?: PriceListRef | null;
	/** Defaults to `accept_without_stock`. */
	availabilityPolicy?: AvailabilityPolicy;
	/** Defaults to the market's status. */
	commercialStatus?: MarketCommercialStatus;
	/**
	 * Optional, provider-specific configuration only.
	 *
	 * Core domain concepts above are normalised columns on purpose. This is the escape
	 * hatch for the things that genuinely vary by integration, and putting a currency or
	 * a payment method in here would defeat the split.
	 */
	configuration?: Readonly<Record<string, unknown>>;
};

/**
 * A commercial market: the context that decides money, tax and payment strategy.
 *
 * Distinct from {@link MarketDefinition}, which is the *routing* view the proxy needs —
 * a hostname, a canonical origin, an offered locale list. A commercial market may have
 * no hostname in this application at all.
 */
export type CommercialMarketDefinition = {
	code: CommercialMarketCode;
	name: string;
	/**
	 * Origin canonical URLs are built from, or **null for a market this application does
	 * not serve a hostname for**. `BALKAN_COD`'s landing pages are deployed elsewhere and
	 * own their own canonical URLs.
	 */
	primaryOrigin: string | null;
	/**
	 * Default currency, or **null where the market has no single one**.
	 *
	 * `BALKAN_COD` spans the convertible mark, the denar and the euro, so a market-level
	 * currency would be an arbitrary pick among three. Every one of its memberships states
	 * its own, and null says so rather than nominating a winner.
	 */
	currency: CurrencyCode | null;
	currencyExponent: number;
	taxMode: TaxMode;
	commercialStatus: MarketCommercialStatus;
	/** Payment methods offered by default, in display order. */
	paymentMethods: readonly PaymentMethod[];
	/** Market-wide default payment strategy. Must be one of `paymentMethods`. */
	defaultPaymentMethod: PaymentMethod;
	defaultPriceList: PriceListRef | null;
	/**
	 * Locales this application renders for the market. Empty for a market whose pages
	 * are deployed outside this repository and own their own copy.
	 */
	locales: readonly Locale[];
	/** Country participations, in display order. */
	countries: readonly MarketCountryDefinition[];
	/**
	 * The country used when a visitor has expressed no preference, or **null where no
	 * default has been decided**.
	 *
	 * Explicit rather than "the first entry in the list", which is how a default gets
	 * assigned by accident. The database permits at most one default per market and
	 * permits none, so null is a legal, honest state — and for `BALKAN_COD` it is the
	 * correct one until the owner picks.
	 */
	defaultCountry: CountryCode | null;
	isActive: boolean;
};

export type DomainDefinition = {
	/** Lowercase hostname without port. */
	host: string;
	market: MarketCode;
	/**
	 * Markets a `noro_market` cookie may select on this host. A cookie naming a
	 * market outside this set is ignored, so a visitor cannot end up seeing EUR
	 * prices on the Serbian domain that Google has indexed in RSD.
	 */
	allowedMarkets: readonly MarketCode[];
	/**
	 * Host that should serve this content, when it differs. Triggers a 301 so a
	 * single URL is canonical for crawlers.
	 */
	canonicalHost?: string;
	/** Excluded from search indexing (preview and development hosts). */
	noindex?: boolean;
};

/** Which signal decided each part of the resolution. Logged, and used to decide whether to offer a market switch. */
export type MarketSource = 'cookie' | 'domain' | 'fallback';
export type CountrySource = 'cookie' | 'market_default';
export type LocaleSource = 'path_prefix' | 'cookie' | 'accept_language' | 'market_default';

export type ResolvedMarket = {
	market: MarketCode;
	country: CountryCode;
	locale: Locale;
	currency: CurrencyCode;
	currencyExponent: number;
	taxMode: TaxMode;
	paymentMethods: readonly PaymentMethod[];
	marketSource: MarketSource;
	countrySource: CountrySource;
	localeSource: LocaleSource;
	/**
	 * Locale segment stripped from the front of the path, if any — `/de/pages/x` in a
	 * multi-locale market resolves locale `de` and pathname `/pages/x`. Reported so a caller can
	 * rebuild the prefixed URL when linking, since the prefix is part of the public path.
	 */
	localePrefix: string | null;
	/** Path with any locale prefix removed. Always starts with `/`. */
	pathname: string;
	canonicalHost: string | null;
	noindex: boolean;
	/** True when the host was not in the registry and the fallback market was used. */
	unknownHost: boolean;
};

export type MarketRegistry = {
	/**
	 * The routing view: markets this application serves a hostname for.
	 *
	 * Read by `resolveMarket` on every document request, which is why it stays in code
	 * rather than in Postgres. Derived from `commercialMarkets` so the two cannot drift.
	 */
	markets: Readonly<Record<MarketCode, MarketDefinition>>;
	/**
	 * The commercial view: every market, including those with no hostname here.
	 *
	 * The authority for what gets seeded into `markets` and `market_countries`. Optional
	 * only so that a resolution-focused test fixture need not restate it; the seed refuses
	 * to run without it.
	 */
	commercialMarkets?: Readonly<Record<CommercialMarketCode, CommercialMarketDefinition>>;
	/** Geographic detail for every country referenced by any market. */
	countryDetails?: Readonly<Record<CountryCode, CountryDetail>>;
	/** Seed detail for every locale referenced by any market. */
	localeDetails?: Readonly<Record<Locale, LocaleDetail>>;
	domains: readonly DomainDefinition[];
	/**
	 * Suffix-matched hosts, for Vercel preview deployments whose subdomain changes
	 * with every push.
	 */
	domainSuffixes: readonly DomainDefinition[];
	fallbackMarket: MarketCode;
};

export type ResolveInput = {
	/** `Host` header, with or without port and case. */
	host: string | null | undefined;
	/** Request path, without query string. */
	pathname: string;
	cookies?: {
		market?: string | undefined;
		country?: string | undefined;
		locale?: string | undefined;
	};
	acceptLanguage?: string | null | undefined;
};
