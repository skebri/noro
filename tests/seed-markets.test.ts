import {asc, eq, isNull, sql} from 'drizzle-orm';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';

import {marketRegistry} from '@/modules/markets';
import {
	countries,
	domains,
	locales,
	marketCountries,
	marketCountryPaymentMethods,
	marketLocales,
	markets,
	omsRoutes,
} from '@/server/db/schema';

import {seedMarkets} from '../scripts/seed-markets';
import {createTestDatabase, rejection, type TestDatabase, truncateAll} from './support/database';

/**
 * The seed, and the constraints it relies on, against real Postgres.
 *
 * This suite is the reason the committed migrations can be trusted: it applies them to an
 * in-process Postgres and then runs the seed against it, so a wrong `on conflict` target,
 * a partial index that does not do what it looks like it does, or a market selling into a
 * country with no geography all fail here rather than on a deploy.
 *
 * The invariants of the geography/commerce split itself — one Croatia, many memberships —
 * live in `market-countries.test.ts`.
 */

const commercialMarkets = marketRegistry.commercialMarkets!;

let db: TestDatabase;

beforeAll(async () => {
	db = await createTestDatabase();
});

beforeEach(async () => {
	await truncateAll(db);
});

afterAll(async () => {
	await db.$close();
});

describe('markets', () => {
	it('inserts every commercial market, including the one with no hostname here', async () => {
		await seedMarkets(db);

		const rows = await db.select().from(markets).orderBy(asc(markets.code));
		expect(rows.map(r => r.code)).toEqual(['BALKAN_COD', 'EU', 'RS']);
	});

	it('gives Serbia one national rate, cash on delivery, and live status', async () => {
		await seedMarkets(db);

		const [rs] = await db.select().from(markets).where(eq(markets.code, 'RS'));
		expect(rs).toMatchObject({
			currency: 'RSD',
			currencyExponent: 2,
			vatMode: 'inclusive',
			taxRateSource: 'market',
			primaryOrigin: 'https://noro.rs',
			defaultPaymentMethod: 'cod',
			commercialStatus: 'live',
			isActive: true,
		});
	});

	it('gives the European market One Stop Shop tax, card payment, and planned status', async () => {
		await seedMarkets(db);

		const [eu] = await db.select().from(markets).where(eq(markets.code, 'EU'));
		expect(eu).toMatchObject({
			currency: 'EUR',
			vatMode: 'inclusive',
			// The rate follows the shipping address.
			taxRateSource: 'destination_country',
			primaryOrigin: 'https://noro.eu',
			defaultPaymentMethod: 'card',
			// Configured, not activated. See §14 of the owner decisions.
			commercialStatus: 'planned',
		});
	});

	it('leaves the Balkan market without a currency or an origin, rather than picking one', async () => {
		await seedMarkets(db);

		const [balkan] = await db.select().from(markets).where(eq(markets.code, 'BALKAN_COD'));
		// Three currencies among four countries, and landing pages deployed outside this
		// repository. Both nulls are answers, not gaps.
		expect(balkan?.currency).toBeNull();
		expect(balkan?.primaryOrigin).toBeNull();
		expect(balkan?.commercialStatus).toBe('live');
		expect(balkan?.defaultPaymentMethod).toBe('cod');
	});

	it('leaves the price list unset, because pricing is still the CRM\u2019s', async () => {
		await seedMarkets(db);

		const rows = await db.select({ref: markets.defaultPriceListRef}).from(markets);
		expect(rows.every(r => r.ref === null)).toBe(true);
	});
});

describe('countries', () => {
	it('inserts one row per country any market sells into, however many markets that is', async () => {
		await seedMarkets(db);

		const expected = [
			...new Set(Object.values(commercialMarkets).flatMap(m => m.countries.map(c => c.country))),
		].sort();
		const rows = await db.select({iso2: countries.iso2}).from(countries);
		expect(rows.map(r => r.iso2).sort()).toEqual(expected);
	});

	it('gives every country both ISO codes, a dialling prefix and a postal pattern', async () => {
		await seedMarkets(db);

		const rows = await db.select().from(countries);
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row.iso2).toMatch(/^[A-Z]{2}$/);
			expect(row.iso3).toMatch(/^[A-Z]{3}$/);
			expect(row.phonePrefix).toMatch(/^\+\d+$/);
			expect(row.postalPattern).toBeTruthy();
		}
	});

	it('carries the alpha-3 codes the country normaliser already accepts', async () => {
		await seedMarkets(db);

		const byIso2 = new Map(
			(await db.select({iso2: countries.iso2, iso3: countries.iso3}).from(countries)).map(r => [r.iso2, r.iso3]),
		);
		expect(byIso2.get('RS')).toBe('SRB');
		expect(byIso2.get('BA')).toBe('BIH');
		expect(byIso2.get('ME')).toBe('MNE');
		expect(byIso2.get('HR')).toBe('HRV');
	});
});

describe('market countries', () => {
	it('inserts one participation per market/country pair in the registry', async () => {
		await seedMarkets(db);

		const expected = Object.values(commercialMarkets).reduce((total, m) => total + m.countries.length, 0);
		const [counted] = await db.select({n: sql<number>`count(*)`}).from(marketCountries);
		expect(Number(counted?.n)).toBe(expected);
	});

	it('prices each participation in its own currency, not the market\u2019s', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({market: markets.code, iso2: countries.iso2, currency: marketCountries.currency})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id));

		const by = new Map(rows.map(r => [`${r.market}:${r.iso2}`, r.currency]));
		expect(by.get('RS:RS')).toBe('RSD');
		// The reason `markets.currency` is nullable: one market, three currencies.
		expect(by.get('BALKAN_COD:BA')).toBe('BAM');
		expect(by.get('BALKAN_COD:MK')).toBe('MKD');
		expect(by.get('BALKAN_COD:ME')).toBe('EUR');
		expect(by.get('BALKAN_COD:HR')).toBe('EUR');
		expect(by.get('EU:HR')).toBe('EUR');
	});

	it('records an unconfirmed VAT treatment as null rather than as zero', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({market: markets.code, iso2: countries.iso2, vatRateBp: marketCountries.vatRateBp})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id));

		const by = new Map(rows.map(r => [`${r.market}:${r.iso2}`, r.vatRateBp]));
		expect(by.get('RS:RS')).toBe(2000);
		// Same country, two markets, two different answers — including "we do not know".
		// Zero would assert that no tax applies, which nobody has established.
		expect(by.get('EU:HR')).toBe(2500);
		expect(by.get('BALKAN_COD:HR')).toBeNull();
		expect(by.get('BALKAN_COD:BA')).toBeNull();
	});

	it('carries the per-country VAT rates that destination pricing depends on', async () => {
		await seedMarkets(db);

		const rates = new Map(
			(
				await db
					.select({iso2: countries.iso2, bp: marketCountries.vatRateBp})
					.from(marketCountries)
					.innerJoin(markets, eq(marketCountries.marketId, markets.id))
					.innerJoin(countries, eq(marketCountries.countryId, countries.id))
					.where(eq(markets.code, 'EU'))
			).map(r => [r.iso2, r.bp]),
		);
		// The whole point of `tax_rate_source = destination_country`: these differ, so a
		// single stored rate would misprice every EU order but Germany's.
		expect(rates.get('DE')).toBe(1900);
		expect(rates.get('HR')).toBe(2500);
	});

	it('accepts orders without stock, which is the standing business rule', async () => {
		await seedMarkets(db);

		const rows = await db.select({policy: marketCountries.availabilityPolicy}).from(marketCountries);
		expect(rows.every(r => r.policy === 'accept_without_stock')).toBe(true);
	});

	it('marks live participations live and future ones planned', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({market: markets.code, status: marketCountries.commercialStatus})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id));

		expect(rows.filter(r => r.market === 'RS').every(r => r.status === 'live')).toBe(true);
		expect(rows.filter(r => r.market === 'BALKAN_COD').every(r => r.status === 'live')).toBe(true);
		expect(rows.filter(r => r.market === 'EU').every(r => r.status === 'planned')).toBe(true);
	});

	it('sets each market\u2019s stated default country, and none where none is stated', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({market: markets.code, iso2: countries.iso2})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(eq(marketCountries.isDefault, true));

		// `BALKAN_COD` is deliberately absent: no prior seed expressed an intent and §4 of
		// the owner decisions forbids inventing one.
		expect(rows.sort((a, b) => a.market.localeCompare(b.market))).toEqual([
			{market: 'EU', iso2: 'DE'},
			{market: 'RS', iso2: 'RS'},
		]);
	});
});

describe('payment methods', () => {
	it('gives every participation at least one method and exactly one default', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({
				id: marketCountries.id,
				method: marketCountryPaymentMethods.paymentMethod,
				isDefault: marketCountryPaymentMethods.isDefault,
			})
			.from(marketCountries)
			.leftJoin(marketCountryPaymentMethods, eq(marketCountryPaymentMethods.marketCountryId, marketCountries.id));

		const byMembership = new Map<string, {methods: number; defaults: number}>();
		for (const row of rows) {
			const entry = byMembership.get(row.id) ?? {methods: 0, defaults: 0};
			if (row.method) entry.methods += 1;
			if (row.isDefault) entry.defaults += 1;
			byMembership.set(row.id, entry);
		}

		expect(byMembership.size).toBeGreaterThan(0);
		for (const [, entry] of byMembership) {
			expect(entry.methods).toBeGreaterThanOrEqual(1);
			expect(entry.defaults).toBe(1);
		}
	});

	it('pays cash at the door in the Balkans and by card in Europe, for the same Croatia', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({market: markets.code, method: marketCountryPaymentMethods.paymentMethod})
			.from(marketCountryPaymentMethods)
			.innerJoin(marketCountries, eq(marketCountryPaymentMethods.marketCountryId, marketCountries.id))
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${countries.iso2} = 'HR' and ${marketCountryPaymentMethods.isDefault}`);

		expect(rows.sort((a, b) => a.market.localeCompare(b.market))).toEqual([
			{market: 'BALKAN_COD', method: 'cod'},
			{market: 'EU', method: 'card'},
		]);
	});
});

describe('locales and domains', () => {
	it('links each market that renders here to its locales and marks one default', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({market: markets.code, locale: locales.code, isDefault: marketLocales.isDefault})
			.from(marketLocales)
			.innerJoin(markets, eq(marketLocales.marketId, markets.id))
			.innerJoin(locales, eq(marketLocales.localeId, locales.id));

		expect(rows).toEqual(
			expect.arrayContaining([
				{market: 'RS', locale: 'sr-RS', isDefault: true},
				{market: 'EU', locale: 'en', isDefault: true},
			]),
		);
		// The Balkan market's pages are deployed elsewhere and own their copy. Nominating a
		// locale for a Croatian customer from here would be a guess.
		expect(rows.some(r => r.market === 'BALKAN_COD')).toBe(false);
	});

	it('seeds every registry domain against its market', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({hostname: domains.hostname, market: markets.code})
			.from(domains)
			.innerJoin(markets, eq(domains.marketId, markets.id));

		expect(rows).toEqual(
			expect.arrayContaining([
				{hostname: 'noro.rs', market: 'RS'},
				{hostname: 'noro.eu', market: 'EU'},
				{hostname: 'testing.noro.rs', market: 'RS'},
			]),
		);
	});

	it('marks only the primary production hosts indexable', async () => {
		await seedMarkets(db);

		const indexable = await db
			.select({hostname: domains.hostname})
			.from(domains)
			.where(eq(domains.isIndexable, true));

		expect(indexable.map(r => r.hostname).sort()).toEqual(['noro.eu', 'noro.rs']);
	});

	it('excludes the always-on preview host from indexing', async () => {
		await seedMarkets(db);

		const [preview] = await db.select().from(domains).where(eq(domains.hostname, 'testing.noro.rs'));
		expect(preview?.isIndexable).toBe(false);
	});

	it('points each www alias at the apex it redirects to', async () => {
		await seedMarkets(db);

		const rows = await db.select().from(domains);
		const apex = rows.find(r => r.hostname === 'noro.rs')!;
		const www = rows.find(r => r.hostname === 'www.noro.rs')!;

		expect(www.redirectToDomainId).toBe(apex.id);
		expect(www.isPrimary).toBe(false);
		expect(apex.isPrimary).toBe(true);
		expect(apex.redirectToDomainId).toBeNull();
	});
});

describe('OMS routes', () => {
	it('routes each live participation to the provider account that actually ships it', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({
				market: markets.code,
				iso2: countries.iso2,
				provider: omsRoutes.provider,
				account: omsRoutes.providerAccount,
				status: omsRoutes.integrationStatus,
			})
			.from(omsRoutes)
			.innerJoin(marketCountries, eq(omsRoutes.marketCountryId, marketCountries.id))
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id));

		expect(rows.sort((a, b) => `${a.market}${a.iso2}`.localeCompare(`${b.market}${b.iso2}`))).toEqual([
			{market: 'BALKAN_COD', iso2: 'BA', provider: 'ecomsoft', account: 'ecomsoft_ba', status: 'manual'},
			{market: 'BALKAN_COD', iso2: 'HR', provider: 'trackify', account: 'trackify_hr', status: 'manual'},
			{market: 'BALKAN_COD', iso2: 'ME', provider: 'trackify', account: 'trackify_cg', status: 'manual'},
			{market: 'BALKAN_COD', iso2: 'MK', provider: 'trackify', account: 'trackify_mk', status: 'manual'},
			// The one integration the audit found working in production.
			{market: 'RS', iso2: 'RS', provider: 'topoms', account: 'topoms_rs', status: 'automated'},
		]);
	});

	it('leaves the European market unrouted, because its routing is not decided', async () => {
		await seedMarkets(db);

		const rows = await db
			.select({id: omsRoutes.id})
			.from(omsRoutes)
			.innerJoin(marketCountries, eq(omsRoutes.marketCountryId, marketCountries.id))
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.where(eq(markets.code, 'EU'));

		expect(rows).toHaveLength(0);
	});

	it('claims no provider capabilities, because none is verified', async () => {
		await seedMarkets(db);

		const rows = await db.select({capabilities: omsRoutes.capabilities}).from(omsRoutes);
		expect(rows.length).toBeGreaterThan(0);
		expect(rows.every(r => JSON.stringify(r.capabilities) === '{}')).toBe(true);
	});

	it('stores a pointer to credentials, never a credential', async () => {
		await seedMarkets(db);

		const rows = await db.select({ref: omsRoutes.credentialsReference}).from(omsRoutes);
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) {
			expect(row.ref).toMatch(/^(env|secret|vault|n8n):/);
		}
	});
});

describe('re-running the seed', () => {
	it('is idempotent — no duplicates, same row count', async () => {
		const first = await seedMarkets(db);
		await seedMarkets(db);
		await seedMarkets(db);

		const [counted] = await db
			.select({
				markets: sql<number>`(select count(*) from ${markets})`,
				countries: sql<number>`(select count(*) from ${countries})`,
				marketCountries: sql<number>`(select count(*) from ${marketCountries})`,
				paymentMethods: sql<number>`(select count(*) from ${marketCountryPaymentMethods})`,
				locales: sql<number>`(select count(*) from ${locales})`,
				domains: sql<number>`(select count(*) from ${domains})`,
				omsRoutes: sql<number>`(select count(*) from ${omsRoutes})`,
			})
			.from(sql`(select 1) as _`);

		expect(Number(counted?.markets)).toBe(first.markets);
		expect(Number(counted?.countries)).toBe(first.countries);
		expect(Number(counted?.marketCountries)).toBe(first.marketCountries);
		expect(Number(counted?.paymentMethods)).toBe(first.paymentMethods);
		expect(Number(counted?.locales)).toBe(first.locales);
		expect(Number(counted?.domains)).toBe(first.domains);
		expect(Number(counted?.omsRoutes)).toBe(first.omsRoutes);
	});

	it('applies a changed value rather than ignoring the conflict', async () => {
		await seedMarkets(db);
		await db.update(marketCountries).set({vatRateBp: 1}).where(isNull(marketCountries.priceListRef));

		await seedMarkets(db);

		const [hr] = await db
			.select({bp: marketCountries.vatRateBp})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'EU' and ${countries.iso2} = 'HR'`);

		expect(hr?.bp).toBe(2500);
	});

	it('moves the default country when the registry changes it', async () => {
		await seedMarkets(db);

		const eu = commercialMarkets.EU;
		const reordered = {
			...marketRegistry,
			commercialMarkets: {...commercialMarkets, EU: {...eu, defaultCountry: 'AT'}},
		};
		// The case the two-pass write exists for: promoting a new default while the old one
		// is still flagged would violate the partial unique index.
		await seedMarkets(db, reordered);

		const defaults = await db
			.select({iso2: countries.iso2})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${marketCountries.isDefault} and ${markets.code} = 'EU'`);

		expect(defaults.map(r => r.iso2)).toEqual(['AT']);
	});
});

describe('constraints the seed depends on', () => {
	it('rejects a duplicate country code', async () => {
		await seedMarkets(db);

		const error = await rejection(
			db.insert(countries).values({iso2: 'DE', iso3: 'XXX', name: 'Duplicate', phonePrefix: '+49'}),
		);
		expect(error).toMatch(/countries_iso2_unique/);
	});

	it('rejects a duplicate alpha-3 code', async () => {
		await seedMarkets(db);

		const error = await rejection(
			db.insert(countries).values({iso2: 'XX', iso3: 'DEU', name: 'Duplicate', phonePrefix: '+49'}),
		);
		expect(error).toMatch(/countries_iso3_unique/);
	});

	it('refuses to delete a country that a market still sells into', async () => {
		await seedMarkets(db);

		// `on delete restrict`: losing the geography would orphan the participation, and
		// with it every order's destination.
		const error = await rejection(db.delete(countries).where(eq(countries.iso2, 'HR')));
		expect(error).toMatch(/foreign key constraint/i);
	});

	it('removes a market\u2019s participations with it, but never the countries', async () => {
		await seedMarkets(db);

		await db.delete(markets).where(eq(markets.code, 'BALKAN_COD'));

		const [memberships] = await db
			.select({n: sql<number>`count(*)`})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.where(eq(markets.code, 'BALKAN_COD'));
		expect(Number(memberships?.n)).toBe(0);

		// Croatia survives, because Croatia is geography.
		const [hr] = await db.select().from(countries).where(eq(countries.iso2, 'HR'));
		expect(hr).toBeDefined();
	});

	it('rejects a duplicate hostname', async () => {
		await seedMarkets(db);
		const [market] = await db.select().from(markets).where(eq(markets.code, 'RS'));

		const error = await rejection(db.insert(domains).values({hostname: 'noro.rs', marketId: market!.id}));
		expect(error).toMatch(/domains_hostname_unique/);
	});
});

describe('registry mistakes are caught, not seeded', () => {
	const withMarket = (code: 'RS' | 'EU' | 'BALKAN_COD', patch: Record<string, unknown>) => ({
		...marketRegistry,
		commercialMarkets: {
			...commercialMarkets,
			[code]: {...commercialMarkets[code], ...patch},
		},
	});

	it('refuses a market selling into a country with no geography', async () => {
		const broken = withMarket('EU', {countries: [{country: 'DE', vatRateBp: 1900}, {country: 'PL', vatRateBp: 2300}]});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/no countryDetails entry for it/);
	});

	it('refuses a market offering an undefined locale', async () => {
		const broken = withMarket('EU', {locales: ['fr-FR']});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/no localeDetails entry for it/);
	});

	it('refuses a default country the market does not sell into', async () => {
		const broken = withMarket('EU', {defaultCountry: 'PT'});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/does not sell into it/);
	});

	it('refuses the same country listed twice in one market', async () => {
		const broken = withMarket('RS', {
			countries: [
				{country: 'RS', vatRateBp: 2000},
				{country: 'RS', vatRateBp: 1000},
			],
		});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/lists RS twice/);
	});

	it('refuses a market with no currency whose membership does not supply one', async () => {
		const broken = withMarket('BALKAN_COD', {countries: [{country: 'HR', vatRateBp: null}]});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/has no currency/);
	});

	it('refuses a membership with no way to pay', async () => {
		const broken = withMarket('RS', {countries: [{country: 'RS', vatRateBp: 2000, paymentMethods: []}]});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/offers no payment method/);
	});

	it('refuses a market defaulting to a payment method it does not offer', async () => {
		const broken = withMarket('RS', {defaultPaymentMethod: 'card'});

		await expect(seedMarkets(db, broken)).rejects.toThrow(/which it does not offer/);
	});

	it('refuses an OMS route for a country the market does not sell into', async () => {
		const routes = [
			{
				market: 'EU' as const,
				country: 'RS',
				provider: 'topoms' as const,
				providerAccount: 'topoms_rs',
				fulfilmentType: 'cod_delivery' as const,
				priority: 0,
				integrationStatus: 'automated' as const,
				credentialsReference: 'secret:oms/topoms/rs',
			},
		];

		await expect(seedMarkets(db, marketRegistry, routes)).rejects.toThrow(/has no membership for RS/);
	});

	it('refuses an OMS route whose credentials reference is a credential', async () => {
		const routes = [
			{
				market: 'RS' as const,
				country: 'RS',
				provider: 'topoms' as const,
				providerAccount: 'topoms_rs',
				fulfilmentType: 'cod_delivery' as const,
				priority: 0,
				integrationStatus: 'automated' as const,
				// What someone pastes when they are in a hurry.
				credentialsReference: 'sk_live_51H8vQ2eZvKYlo2C',
			},
		];

		await expect(seedMarkets(db, marketRegistry, routes)).rejects.toThrow(/must name where its credentials live/);
	});

	it('leaves the database untouched when it refuses', async () => {
		const broken = withMarket('EU', {countries: [{country: 'DE', vatRateBp: 1900}, {country: 'PL', vatRateBp: 2300}]});

		await expect(seedMarkets(db, broken)).rejects.toThrow();

		// The whole seed is one transaction, so a bad registry cannot leave half a
		// configuration behind — which would be worse than none.
		const rows = await db.select().from(markets);
		expect(rows).toHaveLength(0);
	});
});
