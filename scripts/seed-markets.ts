import {pathToFileURL} from 'node:url';

import {and, eq, inArray, sql} from 'drizzle-orm';
import {drizzle} from 'drizzle-orm/node-postgres';
import type {PgDatabase, PgQueryResultHKT} from 'drizzle-orm/pg-core';
import {Pool} from 'pg';

import {OMS_PROVIDERS, OMS_ROUTE_SEED, requireCredentialsReference} from '../src/modules/commerce/routing.ts';
import type {OMSRouteSeed} from '../src/modules/commerce/routing.ts';
import {marketRegistry} from '../src/modules/markets/registry.ts';
import type {
	AvailabilityPolicy,
	CommercialMarketDefinition,
	MarketCommercialStatus,
	MarketRegistry,
	PaymentMethod,
} from '../src/modules/markets/types.ts';
import {
	countries,
	domains,
	locales,
	marketCountries,
	marketCountryPaymentMethods,
	marketLocales,
	markets,
} from '../src/server/db/schema/markets.ts';
import {omsRoutes} from '../src/server/db/schema/routing.ts';

/**
 * Seeds geography, commercial configuration and fulfilment routing.
 *
 * `src/modules/markets/registry.ts` is the single source rather than a parallel SQL
 * fixture, because the proxy reads the registry on every request while everything after
 * routing reads the tables. Two hand-maintained copies of the same configuration would
 * drift, and the failure mode is one market serving another market's currency.
 *
 * Idempotent: every insert upserts on its natural key, so re-running after a registry
 * change applies the change instead of failing on a duplicate. This runs on every deploy
 * that touches market configuration.
 *
 * ## What it refuses to do
 *
 * The seed validates the registry and throws rather than filling a gap. A country with no
 * geographic detail, a market whose stated default country is not one of its members, a
 * membership with no payment method, an OMS route pointing at a market/country pair that
 * is not a membership, a credentials reference that looks like an actual credential —
 * every one of those aborts the whole transaction. The registry is data written by hand,
 * and a seed that silently repairs it is a seed that hides the mistake until an order is
 * routed by it.
 *
 * ## Why it lives in `scripts/`
 *
 * It reads domain modules *and* the database schema, which no layer is allowed to do — a
 * script is a composition root, not part of the layering, and the ESLint boundary rules
 * scope themselves to `src/` accordingly. It also opens its own direct connection: the
 * application client imports `server-only`, which throws outside a Server Component
 * graph, and points at the pooled endpoint, which is the wrong choice for a single long
 * transaction.
 *
 * Run with `npm run db:seed`, which is plain `node` — Node 24 strips types natively, so
 * there is no build step and no transpiler to keep in sync with the application's.
 *
 * That has one consequence worth knowing before editing the imports above. Node resolves
 * ES modules exactly, with no extension guessing and no `@/*` alias, so specifiers are
 * relative and carry `.ts`. They also point at leaf modules rather than at
 * `modules/markets/index.ts` and `db/schema/index.ts`, whose own extensionless re-exports
 * Node cannot follow. Reaching past a module's entry point is normally the thing to avoid;
 * here it is what removes the need for a loader hook, and the ESLint rule that forbids it
 * scopes itself to `src/` for that reason. Every one of those leaves imports only bare
 * packages and *types* — `routing.ts` reaches for `@/modules/markets` with `import type`,
 * which Node erases along with the rest of the annotations — so nothing else has to
 * resolve.
 */

/**
 * Any Drizzle Postgres database, whichever driver is underneath.
 *
 * The generics are widened deliberately. Drizzle parameterises its database type by
 * driver result type and by schema, and there is no public alias meaning "any Postgres
 * driver" — but this function genuinely works with all of them, and it has to:
 * production runs it through node-postgres and `seed-markets.test.ts` runs it against
 * PGlite. The alternative is a copy of the function per driver, where the copy the
 * tests exercise is not the copy that runs.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPgDatabase = PgDatabase<PgQueryResultHKT, any, any>;

export type SeedSummary = {
	markets: number;
	countries: number;
	marketCountries: number;
	paymentMethods: number;
	locales: number;
	domains: number;
	omsRoutes: number;
};

/** Everything a membership needs, with market-level defaults already applied. */
type ResolvedMembership = {
	marketCode: string;
	countryIso2: string;
	isEnabled: boolean;
	isDefault: boolean;
	currency: string;
	currencyExponent: number;
	vatRateBp: number | null;
	priceListRef: string | null;
	availabilityPolicy: AvailabilityPolicy;
	commercialStatus: MarketCommercialStatus;
	locale: string | null;
	paymentMethods: readonly PaymentMethod[];
	defaultPaymentMethod: PaymentMethod;
	configuration: Record<string, unknown>;
};

/**
 * Flattens the registry's markets into memberships, applying inheritance and checking the
 * things that cannot be checked by a column type.
 *
 * Inheritance is resolved here rather than in the database so that a stored row always
 * states its own currency and its own payment set. A reader of `market_countries` should
 * never have to join to a market to find out what an order was priced in.
 */
function resolveMemberships(market: CommercialMarketDefinition): ResolvedMembership[] {
	const seen = new Set<string>();

	if (market.countries.length === 0) {
		throw new Error(`Market ${market.code} has no countries. A market that sells nowhere is a configuration mistake.`);
	}

	if (!market.paymentMethods.includes(market.defaultPaymentMethod)) {
		throw new Error(
			`Market ${market.code} defaults to payment method ${market.defaultPaymentMethod}, which it does not offer.`,
		);
	}

	const memberships = market.countries.map(membership => {
		if (seen.has(membership.country)) {
			throw new Error(
				`Market ${market.code} lists ${membership.country} twice. ` +
					'A country participates in a market once; two rows would give two answers for its currency.',
			);
		}
		seen.add(membership.country);

		const currency = membership.currency ?? market.currency;
		if (!currency) {
			throw new Error(
				`Market ${market.code} has no currency and its ${membership.country} membership does not state one. ` +
					'An order needs a currency to be priced in, and there is nothing to inherit.',
			);
		}

		const paymentMethods = membership.paymentMethods ?? market.paymentMethods;
		if (paymentMethods.length === 0) {
			throw new Error(
				`Market ${market.code} membership ${membership.country} offers no payment method. ` +
					'An order with no way to pay cannot be placed.',
			);
		}

		const defaultPaymentMethod =
			membership.defaultPaymentMethod ??
			(paymentMethods.includes(market.defaultPaymentMethod) ? market.defaultPaymentMethod : paymentMethods[0]!);

		if (!paymentMethods.includes(defaultPaymentMethod)) {
			throw new Error(
				`Market ${market.code} membership ${membership.country} defaults to ${defaultPaymentMethod}, ` +
					'which is not among the methods it offers.',
			);
		}

		if (membership.vatRateBp !== null && membership.vatRateBp < 0) {
			throw new Error(`Market ${market.code} membership ${membership.country} has a negative VAT rate.`);
		}

		return {
			marketCode: market.code,
			countryIso2: membership.country,
			isEnabled: membership.enabled ?? true,
			isDefault: market.defaultCountry === membership.country,
			currency,
			currencyExponent: membership.currencyExponent ?? market.currencyExponent,
			vatRateBp: membership.vatRateBp,
			priceListRef: membership.priceList ?? market.defaultPriceList,
			availabilityPolicy: membership.availabilityPolicy ?? 'accept_without_stock',
			commercialStatus: membership.commercialStatus ?? market.commercialStatus,
			locale: membership.locale ?? null,
			paymentMethods,
			defaultPaymentMethod,
			configuration: {...(membership.configuration ?? {})},
		} satisfies ResolvedMembership;
	});

	// A default country that is not a member would produce a market whose default
	// destination it does not ship to — and, because `is_default` is set by matching codes,
	// would silently produce a market with no default at all.
	if (market.defaultCountry !== null && !seen.has(market.defaultCountry)) {
		throw new Error(
			`Market ${market.code} names ${market.defaultCountry} as its default country but does not sell into it.`,
		);
	}

	return memberships;
}

export async function seedMarkets(
	db: AnyPgDatabase,
	registry: MarketRegistry = marketRegistry,
	routeSeed: readonly OMSRouteSeed[] = OMS_ROUTE_SEED,
): Promise<SeedSummary> {
	const commercialMarkets = registry.commercialMarkets;
	if (!commercialMarkets) {
		throw new Error('The registry defines no commercial markets, so there is nothing to seed.');
	}

	return db.transaction(async tx => {
		// ── Locales ──────────────────────────────────────────────────────────────────
		const localeRows = Object.values(registry.localeDetails ?? {});
		if (localeRows.length === 0) throw new Error('The registry defines no locales.');

		await tx
			.insert(locales)
			.values(localeRows.map(l => ({code: l.code, language: l.language, name: l.name})))
			.onConflictDoUpdate({
				target: locales.code,
				set: {language: sql`excluded.language`, name: sql`excluded.name`, updatedAt: sql`now()`},
			});

		const localeIds = new Map(
			(await tx.select({id: locales.id, code: locales.code}).from(locales)).map(r => [r.code, r.id]),
		);

		// ── Markets ──────────────────────────────────────────────────────────────────
		//
		// `taxMode` in the registry collapses two columns: whether displayed prices include
		// tax, and which country's rate applies. Every market is tax-inclusive, so only the
		// rate source varies — RS charges one national rate, EU charges the destination
		// country's under One Stop Shop.
		const marketDefs = Object.values(commercialMarkets);

		await tx
			.insert(markets)
			.values(
				marketDefs.map(m => ({
					code: m.code,
					name: m.name,
					currency: m.currency,
					currencyExponent: m.currencyExponent,
					vatMode: 'inclusive' as const,
					taxRateSource:
						m.taxMode === 'inclusive_destination_rate'
							? ('destination_country' as const)
							: ('market' as const),
					primaryOrigin: m.primaryOrigin,
					defaultPaymentMethod: m.defaultPaymentMethod,
					defaultPriceListRef: m.defaultPriceList,
					commercialStatus: m.commercialStatus,
					isActive: m.isActive,
				})),
			)
			.onConflictDoUpdate({
				target: markets.code,
				set: {
					name: sql`excluded.name`,
					currency: sql`excluded.currency`,
					currencyExponent: sql`excluded.currency_exponent`,
					vatMode: sql`excluded.vat_mode`,
					taxRateSource: sql`excluded.tax_rate_source`,
					primaryOrigin: sql`excluded.primary_origin`,
					defaultPaymentMethod: sql`excluded.default_payment_method`,
					defaultPriceListRef: sql`excluded.default_price_list_ref`,
					commercialStatus: sql`excluded.commercial_status`,
					isActive: sql`excluded.is_active`,
					updatedAt: sql`now()`,
				},
			});

		const marketIds = new Map(
			(await tx.select({id: markets.id, code: markets.code}).from(markets)).map(r => [r.code, r.id]),
		);

		const requireMarketId = (code: string): string => {
			const id = marketIds.get(code);
			if (!id) throw new Error(`Market ${code} was not inserted.`);
			return id;
		};

		// ── Countries: geography ─────────────────────────────────────────────────────
		//
		// One row per country referenced by any market, however many markets reference it.
		// Croatia is in two and is written once; that is the invariant the split exists for.
		const countryDetails = registry.countryDetails ?? {};
		const memberships = marketDefs.flatMap(resolveMemberships);
		const referenced = [...new Set(memberships.map(m => m.countryIso2))];

		const countryValues = referenced.map(iso2 => {
			const detail = countryDetails[iso2];
			if (!detail) {
				throw new Error(
					`A market sells into ${iso2} but the registry has no countryDetails entry for it. ` +
						'Geography is required: without a postal pattern and a dialling prefix, address validation ' +
						'accepts anything and the order reaches a courier as typed.',
				);
			}
			return {
				iso2,
				iso3: detail.iso3,
				name: detail.name,
				officialName: detail.officialName,
				phonePrefix: detail.phonePrefix,
				postalPattern: detail.postalPattern,
				isActive: true,
			};
		});

		await tx
			.insert(countries)
			.values(countryValues)
			.onConflictDoUpdate({
				target: countries.iso2,
				set: {
					iso3: sql`excluded.iso3`,
					name: sql`excluded.name`,
					officialName: sql`excluded.official_name`,
					phonePrefix: sql`excluded.phone_prefix`,
					postalPattern: sql`excluded.postal_pattern`,
					isActive: sql`excluded.is_active`,
					updatedAt: sql`now()`,
				},
			});

		const countryIds = new Map(
			(await tx.select({id: countries.id, iso2: countries.iso2}).from(countries)).map(r => [r.iso2, r.id]),
		);

		const requireCountryId = (iso2: string): string => {
			const id = countryIds.get(iso2);
			if (!id) throw new Error(`Country ${iso2} was not inserted.`);
			return id;
		};

		// ── Market countries: commercial participation ───────────────────────────────
		//
		// Written in two statements. `market_countries_one_default_per_market` is a unique
		// index, checked per statement rather than deferred to commit, so promoting a new
		// default while the previous one is still flagged would collide. Every row is written
		// with `is_default = false` first, then the defaults are set.
		await tx
			.insert(marketCountries)
			.values(
				memberships.map(m => ({
					marketId: requireMarketId(m.marketCode),
					countryId: requireCountryId(m.countryIso2),
					isEnabled: m.isEnabled,
					isDefault: false,
					currency: m.currency,
					currencyExponent: m.currencyExponent,
					localeId: m.locale ? (localeIds.get(m.locale) ?? null) : null,
					vatRateBp: m.vatRateBp,
					priceListRef: m.priceListRef,
					availabilityPolicy: m.availabilityPolicy,
					commercialStatus: m.commercialStatus,
					configuration: m.configuration,
				})),
			)
			.onConflictDoUpdate({
				target: [marketCountries.marketId, marketCountries.countryId],
				set: {
					isEnabled: sql`excluded.is_enabled`,
					isDefault: sql`false`,
					currency: sql`excluded.currency`,
					currencyExponent: sql`excluded.currency_exponent`,
					localeId: sql`excluded.locale_id`,
					vatRateBp: sql`excluded.vat_rate_bp`,
					priceListRef: sql`excluded.price_list_ref`,
					availabilityPolicy: sql`excluded.availability_policy`,
					commercialStatus: sql`excluded.commercial_status`,
					configuration: sql`excluded.configuration`,
					updatedAt: sql`now()`,
				},
			});

		const membershipIds = new Map(
			(
				await tx
					.select({id: marketCountries.id, market: markets.code, iso2: countries.iso2})
					.from(marketCountries)
					.innerJoin(markets, eq(marketCountries.marketId, markets.id))
					.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			).map(r => [`${r.market}:${r.iso2}`, r.id]),
		);

		const requireMembershipId = (marketCode: string, iso2: string): string => {
			const id = membershipIds.get(`${marketCode}:${iso2}`);
			if (!id) throw new Error(`Market ${marketCode} has no membership for ${iso2}.`);
			return id;
		};

		const defaultMembershipIds = memberships
			.filter(m => m.isDefault)
			.map(m => requireMembershipId(m.marketCode, m.countryIso2));

		if (defaultMembershipIds.length > 0) {
			await tx
				.update(marketCountries)
				.set({isDefault: true, updatedAt: sql`now()`})
				.where(inArray(marketCountries.id, defaultMembershipIds));
		}

		// ── Payment methods per membership ───────────────────────────────────────────
		// Two statements for the same reason as the defaults above.
		const paymentValues = memberships.flatMap(m =>
			m.paymentMethods.map((method, index) => ({
				marketCountryId: requireMembershipId(m.marketCode, m.countryIso2),
				paymentMethod: method,
				isDefault: false,
				displayOrder: index,
			})),
		);

		await tx
			.insert(marketCountryPaymentMethods)
			.values(paymentValues)
			.onConflictDoUpdate({
				target: [marketCountryPaymentMethods.marketCountryId, marketCountryPaymentMethods.paymentMethod],
				set: {isDefault: sql`false`, displayOrder: sql`excluded.display_order`},
			});

		for (const m of memberships) {
			await tx
				.update(marketCountryPaymentMethods)
				.set({isDefault: true})
				.where(
					and(
						eq(marketCountryPaymentMethods.marketCountryId, requireMembershipId(m.marketCode, m.countryIso2)),
						eq(marketCountryPaymentMethods.paymentMethod, m.defaultPaymentMethod),
					),
				);
		}

		// ── Market locales ───────────────────────────────────────────────────────────
		//
		// A market with no locales is legal and seeds nothing here: `BALKAN_COD`'s pages are
		// deployed outside this repository and own their own copy, so nominating one would be
		// a guess rather than configuration.
		const marketLocaleValues: {marketId: string; localeId: string; isDefault: boolean}[] = [];
		for (const market of marketDefs) {
			for (const code of market.locales) {
				const localeId = localeIds.get(code);
				if (!localeId) {
					throw new Error(
						`Market ${market.code} offers locale ${code} but the registry has no localeDetails entry for it.`,
					);
				}
				marketLocaleValues.push({marketId: requireMarketId(market.code), localeId, isDefault: false});
			}
		}

		if (marketLocaleValues.length > 0) {
			await tx
				.insert(marketLocales)
				.values(marketLocaleValues)
				.onConflictDoUpdate({
					target: [marketLocales.marketId, marketLocales.localeId],
					set: {isDefault: sql`false`},
				});
		}

		for (const market of marketDefs) {
			const defaultLocale = market.locales[0];
			const localeId = defaultLocale ? localeIds.get(defaultLocale) : undefined;
			if (!localeId) continue;

			await tx
				.update(marketLocales)
				.set({isDefault: true})
				.where(and(eq(marketLocales.marketId, requireMarketId(market.code)), eq(marketLocales.localeId, localeId)));
		}

		// ── Domains ──────────────────────────────────────────────────────────────────
		//
		// Only the explicitly listed hosts become rows. `registry.domainSuffixes` matches
		// Vercel preview deployments, whose subdomain changes on every push and so cannot
		// be enumerated as hostnames; that entry stays proxy-only.
		//
		// Aliases are linked in a second pass because `redirect_to_domain_id` points at
		// another row in this same table.
		const domainDefs = registry.domains;

		await tx
			.insert(domains)
			.values(
				domainDefs.map(d => {
					const defaultLocale = registry.markets[d.market].locales[0];
					return {
						hostname: d.host,
						marketId: requireMarketId(d.market),
						defaultLocaleId: defaultLocale ? (localeIds.get(defaultLocale) ?? null) : null,
						isPrimary: !d.canonicalHost,
						// An alias 301s away and a preview host is excluded deliberately, so
						// neither is indexable. Everything else is.
						isIndexable: !d.noindex && !d.canonicalHost,
					};
				}),
			)
			.onConflictDoUpdate({
				target: domains.hostname,
				set: {
					marketId: sql`excluded.market_id`,
					defaultLocaleId: sql`excluded.default_locale_id`,
					isPrimary: sql`excluded.is_primary`,
					isIndexable: sql`excluded.is_indexable`,
					updatedAt: sql`now()`,
				},
			});

		const domainIds = new Map(
			(await tx.select({id: domains.id, hostname: domains.hostname}).from(domains)).map(r => [r.hostname, r.id]),
		);

		for (const d of domainDefs) {
			if (!d.canonicalHost) continue;
			const target = domainIds.get(d.canonicalHost);
			if (!target) {
				throw new Error(`Domain ${d.host} canonicalises to ${d.canonicalHost}, which is not itself in the registry.`);
			}
			await tx
				.update(domains)
				.set({redirectToDomainId: target, updatedAt: sql`now()`})
				.where(eq(domains.hostname, d.host));
		}

		// ── OMS routes ───────────────────────────────────────────────────────────────
		//
		// A route belongs to a membership, so a route for a country a market does not sell
		// into cannot be written — `requireMembershipId` throws. That is the check that stops
		// a courier being configured for a market that never reaches it.
		//
		// `requireCredentialsReference` re-applies the rule the database check constraint
		// enforces, so a pasted API key fails here with a message naming the field rather
		// than as a constraint violation on insert.
		if (routeSeed.length > 0) {
			await tx
				.insert(omsRoutes)
				.values(
					routeSeed.map(route => {
						if (!OMS_PROVIDERS.includes(route.provider)) {
							throw new Error(
								`OMS route for ${route.market}/${route.country} names provider ${route.provider}, ` +
									`which is not one of ${OMS_PROVIDERS.join(', ')}.`,
							);
						}

						return {
							marketCountryId: requireMembershipId(route.market, route.country),
							provider: route.provider,
							providerAccount: route.providerAccount,
							fulfilmentType: route.fulfilmentType,
							priority: route.priority,
							isEnabled: route.enabled ?? true,
							integrationStatus: route.integrationStatus,
							credentialsReference: requireCredentialsReference(
								route.credentialsReference,
								`OMS route ${route.market}/${route.country} → ${route.providerAccount}`,
							),
							capabilities: {...(route.capabilities ?? {})},
							configuration: {...(route.configuration ?? {})},
						};
					}),
				)
				.onConflictDoUpdate({
					target: [omsRoutes.marketCountryId, omsRoutes.provider, omsRoutes.providerAccount],
					set: {
						fulfilmentType: sql`excluded.fulfilment_type`,
						priority: sql`excluded.priority`,
						isEnabled: sql`excluded.is_enabled`,
						integrationStatus: sql`excluded.integration_status`,
						credentialsReference: sql`excluded.credentials_reference`,
						capabilities: sql`excluded.capabilities`,
						configuration: sql`excluded.configuration`,
						updatedAt: sql`now()`,
					},
				});
		}

		return {
			markets: marketDefs.length,
			countries: countryValues.length,
			marketCountries: memberships.length,
			paymentMethods: paymentValues.length,
			locales: localeRows.length,
			domains: domainDefs.length,
			omsRoutes: routeSeed.length,
		};
	});
}

async function main(): Promise<void> {
	const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
	if (!url) {
		throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be set. See .env.example.');
	}

	const pool = new Pool({connectionString: url, max: 1});
	try {
		const summary = await seedMarkets(drizzle(pool));
		console.log(
			`Seeded ${summary.markets} markets, ${summary.countries} countries, ` +
				`${summary.marketCountries} market countries, ${summary.paymentMethods} payment methods, ` +
				`${summary.locales} locales, ${summary.domains} domains, ${summary.omsRoutes} OMS routes.`,
		);
	} finally {
		await pool.end();
	}
}

// Only when run directly, so importing `seedMarkets` from a test does not open a
// connection or read the environment.
const invokedDirectly = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
	main().catch((error: unknown) => {
		console.error('Seed failed:', error);
		process.exit(1);
	});
}
