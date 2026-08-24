import {sql} from 'drizzle-orm';
import type {AnyPgColumn} from 'drizzle-orm/pg-core';
import {
	boolean,
	char,
	check,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uniqueIndex,
	uuid,
} from 'drizzle-orm/pg-core';

/**
 * Geography and commercial configuration — **two things, deliberately separated.**
 *
 * The first version of this file conflated them: `countries` carried `market_id` and a
 * VAT rate alongside its ISO code, with `iso2` globally unique. That makes a country
 * belong to exactly one market, and Croatia does not. It participates in the Balkan
 * cash-on-delivery operation with the euro, cash at the door and Trackify HR, and it
 * participates in the Western-Europe card operation with a card payment, One Stop Shop
 * VAT at 25 % and a courier nobody has chosen. One row cannot express both, and two
 * Croatia rows would mean every join on geography silently double-counts.
 *
 * The corrected shape:
 *
 * ```text
 * countries          geography. ISO codes, name, dialling prefix, postal pattern.
 *      │             One row per country, forever.
 *      │ 1
 *      ▼
 * market_countries   participation. currency, VAT, availability, default flag.
 *      ▲             One row per (market, country).
 *      │ many
 *   markets          commercial context. currency default, tax mode, payment
 *                    strategy, commercial status.
 * ```
 *
 * with payment configuration hanging off the participation, and `oms_routes` — in
 * `./routing.ts` — hanging off it in turn.
 *
 * Two invariants are enforced here rather than by convention, because both failure modes
 * are expensive and silent:
 *
 * - `UNIQUE (market_id, country_id)` on `market_countries`. A country may join many
 *   markets and may join each one once. A second `BALKAN_COD + HR` row would give two
 *   answers to "what currency does Croatia use here".
 * - A partial unique index for the default country, moved from `countries` to
 *   `market_countries`, which is where it always belonged. Note it permits *zero*
 *   defaults: `BALKAN_COD` has no default country because nobody has decided one, and
 *   inventing one is worse than leaving the question open.
 *
 * There is deliberately still **no** `markets.default_country_id`. Markets pointing at
 * their default participation while participations point back at their market is a
 * circular foreign key, which forces a deferrable constraint or a two-pass insert in
 * every seed and fixture. The flag stays on the child.
 */

/**
 * Whether displayed prices include tax.
 *
 * Every market is `inclusive` today and consumer EU pricing must stay that way. The
 * column exists because the first B2B or US market changes the answer, and retrofitting
 * tax-exclusive display into a schema that assumed inclusive means revisiting every
 * stored total.
 */
export const vatMode = pgEnum('vat_mode', ['inclusive', 'exclusive']);

/**
 * Which VAT rate applies to an order.
 *
 * `market` is a single national rate — Serbia's 20 %. `destination_country` is the EU One
 * Stop Shop scheme, where the rate follows the shipping address, so a €30 inclusive price
 * nets €25.21 into Germany at 19 % and €24.19 into Croatia at 25 %. See A3 in
 * docs/architecture/08-decisions-and-provisioning.md.
 *
 * Held at market level. A participation varies the *rate* it applies, not the scheme —
 * and if one ever needs to, that is an additive column rather than a redesign.
 */
export const taxRateSource = pgEnum('tax_rate_source', ['market', 'destination_country']);

/**
 * How the customer pays.
 *
 * The single most important thing that differs between two memberships of the same
 * country: Croatia is cash-on-delivery in the Balkan operation and card in the European
 * one. Modelled as an enum because the set is small, closed and drives money handling —
 * `codAmount` exists on an order only because of the first value.
 */
export const paymentMethod = pgEnum('payment_method', ['cod', 'card']);

/**
 * Where a market or a participation sits in its commercial lifecycle.
 *
 * Separate from `is_active`, which asks whether a configuration is usable. This asks
 * whether Noro sells there. The Western-Europe configuration is `planned`: real intent,
 * not current revenue. Collapsing the two is how an unconfirmed market gets activated by
 * whoever next reads the seed and assumes an active row means a live business.
 */
export const marketCommercialStatus = pgEnum('market_commercial_status', [
	'live',
	'pilot',
	'planned',
	'suspended',
]);

/**
 * Whether a participation accepts orders it cannot immediately ship.
 *
 * Noro's standing rule is that it does — customers order what is not in the warehouse,
 * on purpose — so stock is a fulfilment-readiness concern and never grounds for
 * rejecting revenue. Held per participation rather than assumed globally, because a card
 * market that charges up front cannot safely make the same promise.
 */
export const availabilityPolicy = pgEnum('availability_policy', ['accept_without_stock', 'require_stock']);

export const locales = pgTable('locales', {
	id: uuid('id').primaryKey().defaultRandom(),
	/** BCP-47, e.g. `sr-RS`, `en`. */
	code: text('code').notNull().unique(),
	/** ISO-639-1 language subtag, for matching `Accept-Language` on language alone. */
	language: char('language', {length: 2}).notNull(),
	name: text('name').notNull(),
	/** Locale to fall back to for a missing translation. Null terminates the chain. */
	fallbackLocaleId: uuid('fallback_locale_id').references((): AnyPgColumn => locales.id),
	createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

export const markets = pgTable('markets', {
	id: uuid('id').primaryKey().defaultRandom(),
	/** Short stable code used in the internal URL segment and in logs. */
	code: text('code').notNull().unique(),
	name: text('name').notNull(),
	/**
	 * ISO-4217 default, or **null where the market has no single currency**.
	 *
	 * The Balkan cash-on-delivery market spans the convertible mark, the denar and the
	 * euro. Nominating one of the three as a market-level default would put an arbitrary
	 * value in a column that formatting code is entitled to trust, so it is null and every
	 * participation states its own.
	 */
	currency: char('currency', {length: 3}),
	/**
	 * Minor-unit exponent for `currency`, so money formatting never has to consult a
	 * currency table. RSD is 2 even though sub-dinar amounts are never used, because one
	 * arithmetic path for every currency beats special-casing one market.
	 */
	currencyExponent: integer('currency_exponent').notNull().default(2),
	vatMode: vatMode('vat_mode').notNull().default('inclusive'),
	taxRateSource: taxRateSource('tax_rate_source').notNull().default('market'),
	/**
	 * Origin canonical URLs are built from, without a trailing slash, or **null for a
	 * market this application serves no hostname for**.
	 *
	 * Stored per market rather than derived from the request host so a canonical tag or
	 * sitemap entry generated on a preview deployment still names production. Null is the
	 * honest value for a market whose landing pages are deployed elsewhere and own their
	 * own canonical URLs.
	 */
	primaryOrigin: text('primary_origin'),
	/** Market-wide default payment strategy. Null leaves the choice to each participation. */
	defaultPaymentMethod: paymentMethod('default_payment_method'),
	/**
	 * Default price list, as a reference rather than a foreign key.
	 *
	 * `price_lists` does not exist yet — pricing is still the CRM's — and a foreign key to
	 * a missing table is not a thing that can be written down. This is the seam it
	 * replaces, named in §10 of the owner decisions as part of what commercial resolution
	 * must produce server-side.
	 */
	defaultPriceListRef: text('default_price_list_ref'),
	commercialStatus: marketCommercialStatus('commercial_status').notNull().default('planned'),
	/** Whether the configuration is usable. Whether it is open for business is `commercial_status`. */
	isActive: boolean('is_active').notNull().default(true),
	createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

/**
 * Countries, as geography.
 *
 * Nothing here depends on who is selling. No `market_id`, no VAT rate, no currency, no
 * payment method, no courier — all of those differ per market for the same country and
 * live on `market_countries`.
 *
 * `iso2` stays globally unique, and that uniqueness is now a feature rather than the
 * constraint that broke Croatia: it is what guarantees one geographic country is one row,
 * so `HR_BALKAN` and `HR_EU` are unrepresentable.
 */
export const countries = pgTable('countries', {
	id: uuid('id').primaryKey().defaultRandom(),
	/** ISO-3166-1 alpha-2, uppercase. */
	iso2: char('iso2', {length: 2}).notNull().unique(),
	/**
	 * ISO-3166-1 alpha-3, uppercase.
	 *
	 * Carried because `src/modules/markets/country.ts` already normalises alpha-3 out of
	 * free-text order submissions — `SRB`, `BIH`, `MNE` — and a code the normaliser
	 * recognises should be a column rather than only a lookup-table entry.
	 */
	iso3: char('iso3', {length: 3}).unique(),
	name: text('name').notNull(),
	/** Full formal name, where it differs from `name`. */
	officialName: text('official_name'),
	/** E.164 prefix including `+`, for normalising phone numbers per country. */
	phonePrefix: text('phone_prefix').notNull(),
	/**
	 * Anchored regular expression a postal code must match. Replaces the current
	 * `zipCode: z.string().min(4)`, which accepts `0000` in Serbia and rejects nothing
	 * anywhere.
	 */
	postalPattern: text('postal_pattern'),
	/** Whether Noro recognises the country at all. Commercial availability is per market. */
	isActive: boolean('is_active').notNull().default(true),
	createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});

/**
 * A country's participation in a market. **The layer the schema was missing.**
 *
 * Croatia has two rows here and one row in `countries`. That sentence is the entire point
 * of the split, and the regression test for it is named after her.
 */
export const marketCountries = pgTable(
	'market_countries',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Cascades: deleting a market removes its participations, not the countries. */
		marketId: uuid('market_id')
			.notNull()
			.references(() => markets.id, {onDelete: 'cascade'}),
		/** Restricts: a country in use by any market cannot be deleted out from under it. */
		countryId: uuid('country_id')
			.notNull()
			.references(() => countries.id, {onDelete: 'restrict'}),
		/** Whether this market currently sells into this country. */
		isEnabled: boolean('is_enabled').notNull().default(true),
		/** The market's default destination. At most one per market; possibly none. */
		isDefault: boolean('is_default').notNull().default(false),
		/**
		 * ISO-4217 for this participation, not for the market.
		 *
		 * Required, because this is the currency an order is actually priced and collected
		 * in. Bosnia is `BAM` and North Macedonia is `MKD` inside a market whose other
		 * members use the euro.
		 */
		currency: char('currency', {length: 3}).notNull(),
		currencyExponent: integer('currency_exponent').notNull().default(2),
		/** Overrides the market's default locale. Null inherits it. */
		localeId: uuid('locale_id').references(() => locales.id, {onDelete: 'restrict'}),
		/**
		 * VAT in basis points — 2000 is 20 % — or **null where the tax treatment is not
		 * confirmed**.
		 *
		 * Nullable rather than defaulted, because the two states are not the same thing: 0
		 * asserts that no tax applies, null admits nobody has established what does. Croatia
		 * is 2500 in the European market and null in the Balkan one, which is exactly the
		 * difference the old single-column model could not hold. A consumer that finds null
		 * must raise an exception; charging zero tax silently is the failure this nullability
		 * exists to make visible.
		 */
		vatRateBp: integer('vat_rate_bp'),
		/** Price list for this participation. A reference, for the reason given on `markets`. */
		priceListRef: text('price_list_ref'),
		availabilityPolicy: availabilityPolicy('availability_policy').notNull().default('accept_without_stock'),
		commercialStatus: marketCommercialStatus('commercial_status').notNull().default('planned'),
		/**
		 * Optional, provider-specific configuration only.
		 *
		 * Every core domain concept above is a normalised column on purpose. This is the
		 * escape hatch for what genuinely varies by integration; a currency or a payment
		 * method in here would defeat the split.
		 */
		configuration: jsonb('configuration').notNull().default({}),
		createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [
		// A country joins many markets, and joins each one exactly once.
		unique('market_countries_market_id_country_id_unique').on(table.marketId, table.countryId),
		// At most one default per market — and zero is legal. Enforced by the database
		// rather than by whichever code path happens to write the row.
		uniqueIndex('market_countries_one_default_per_market').on(table.marketId).where(sql`${table.isDefault}`),
		// Null means unknown; a negative rate means someone computed one wrong.
		check('market_countries_vat_rate_bp_non_negative', sql`${table.vatRateBp} is null or ${table.vatRateBp} >= 0`),
	],
);

/**
 * Payment methods offered by one participation, in display order.
 *
 * A child table rather than a column because the offered set is genuinely a set — the
 * registry has carried an ordered array since before this split — and collapsing it to a
 * single value during migration would discard information the old model held. Same shape
 * as `market_locales`, including the partial index that makes "one default" a database
 * fact.
 *
 * A participation with no rows here is invalid; the seed refuses to produce one. That is
 * a constraint a table cannot express without a trigger, and a trigger is a worse trade
 * than a validated seed.
 */
export const marketCountryPaymentMethods = pgTable(
	'market_country_payment_methods',
	{
		marketCountryId: uuid('market_country_id')
			.notNull()
			.references(() => marketCountries.id, {onDelete: 'cascade'}),
		paymentMethod: paymentMethod('payment_method').notNull(),
		isDefault: boolean('is_default').notNull().default(false),
		/** Display order. Lower first. */
		displayOrder: integer('display_order').notNull().default(0),
	},
	table => [
		primaryKey({columns: [table.marketCountryId, table.paymentMethod]}),
		uniqueIndex('market_country_payment_methods_one_default')
			.on(table.marketCountryId)
			.where(sql`${table.isDefault}`),
	],
);

export const marketLocales = pgTable(
	'market_locales',
	{
		marketId: uuid('market_id')
			.notNull()
			.references(() => markets.id, {onDelete: 'cascade'}),
		localeId: uuid('locale_id')
			.notNull()
			.references(() => locales.id, {onDelete: 'restrict'}),
		isDefault: boolean('is_default').notNull().default(false),
	},
	table => [
		primaryKey({columns: [table.marketId, table.localeId]}),
		uniqueIndex('market_locales_one_default_per_market').on(table.marketId).where(sql`${table.isDefault}`),
	],
);

export const domains = pgTable('domains', {
	id: uuid('id').primaryKey().defaultRandom(),
	/** Lowercase hostname without port or scheme. */
	hostname: text('hostname').notNull().unique(),
	marketId: uuid('market_id')
		.notNull()
		.references(() => markets.id, {onDelete: 'restrict'}),
	defaultLocaleId: uuid('default_locale_id').references(() => locales.id, {onDelete: 'restrict'}),
	/** The host that should serve this market. `www` aliases are not primary. */
	isPrimary: boolean('is_primary').notNull().default(false),
	/** Set on aliases: requests are 301'd to this domain's hostname. */
	redirectToDomainId: uuid('redirect_to_domain_id').references((): AnyPgColumn => domains.id),
	/**
	 * False for preview and development hosts. Kept explicit rather than inferred
	 * from the hostname so that adding a preview domain cannot accidentally expose
	 * duplicate content to crawlers.
	 */
	isIndexable: boolean('is_indexable').notNull().default(false),
	createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
	updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
});
