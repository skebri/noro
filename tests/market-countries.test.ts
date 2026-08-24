import {eq, sql} from 'drizzle-orm';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';

import {countries, marketCountries, marketCountryPaymentMethods, markets, omsRoutes} from '@/server/db/schema';

import {seedMarkets} from '../scripts/seed-markets';
import {createTestDatabase, rejection, type TestDatabase, truncateAll} from './support/database';

/**
 * The invariants of the geography/commerce split, against real Postgres.
 *
 * Croatia is the regression case throughout, because Croatia is what broke the previous
 * schema. She is sold cash-on-delivery in euros through Trackify HR as part of the Balkan
 * operation, and — whenever the card market opens — by card in euros through some other
 * courier, under a different VAT answer. The old `countries` table had `market_id` not
 * null and `iso2` globally unique, so one of those two truths had to be discarded or
 * Croatia had to exist twice. Both outcomes are wrong: the first loses a market, the
 * second makes every join on geography double-count.
 *
 * Each test here names the failure it prevents rather than the column it reads.
 */

let db: TestDatabase;

beforeAll(async () => {
	db = await createTestDatabase();
});

beforeEach(async () => {
	await truncateAll(db);
	await seedMarkets(db);
});

afterAll(async () => {
	await db.$close();
});

async function countryId(iso2: string): Promise<string> {
	const [row] = await db.select({id: countries.id}).from(countries).where(eq(countries.iso2, iso2));
	if (!row) throw new Error(`${iso2} was not seeded.`);
	return row.id;
}

async function marketId(code: string): Promise<string> {
	const [row] = await db.select({id: markets.id}).from(markets).where(eq(markets.code, code));
	if (!row) throw new Error(`Market ${code} was not seeded.`);
	return row.id;
}

/**
 * Creates the card market under the name the owner decisions use for it, directly in the
 * database rather than in the registry.
 *
 * Deliberately not a registry change. It proves that a third market can participate in
 * Croatia with no code change at all — which is the actual claim being made about the
 * schema — and it keeps `MarketCode`, the proxy and the domain table out of a test about
 * storage.
 */
async function createEuCardMarket(): Promise<string> {
	const [row] = await db
		.insert(markets)
		.values({
			code: 'EU_CARD',
			name: 'European Union (card)',
			currency: 'EUR',
			primaryOrigin: null,
			defaultPaymentMethod: 'card',
			commercialStatus: 'planned',
		})
		.returning({id: markets.id});
	return row!.id;
}

describe('geography is never duplicated', () => {
	it('holds exactly one Croatia, even though two markets sell into her', async () => {
		const rows = await db.select().from(countries).where(eq(countries.iso2, 'HR'));
		expect(rows).toHaveLength(1);

		const memberships = await db
			.select({n: sql<number>`count(*)`})
			.from(marketCountries)
			.where(eq(marketCountries.countryId, rows[0]!.id));
		expect(Number(memberships[0]?.n)).toBe(2);
	});

	it('refuses a second Croatia row', async () => {
		// The invariant that makes `HR_BALKAN` and `HR_EU` unrepresentable. Splitting a
		// country per market is the tempting shortcut, and it silently doubles every count
		// grouped by country.
		const error = await rejection(
			db.insert(countries).values({iso2: 'HR', iso3: 'XHR', name: 'Hrvatska (Balkan)', phonePrefix: '+385'}),
		);
		expect(error).toMatch(/countries_iso2_unique/);
	});

	it('keeps no commercial configuration on the country itself', async () => {
		const [hr] = await db.select().from(countries).where(eq(countries.iso2, 'HR'));

		// A country row that carried a currency, a VAT rate or a market would have to pick
		// one market's answer. These are the keys that must not come back.
		const commercial = ['marketId', 'vatRateBp', 'currency', 'paymentMethod', 'isDefault', 'priceListRef'];
		expect(Object.keys(hr!).filter(key => commercial.includes(key))).toEqual([]);
	});
});

describe('a country participates in many markets', () => {
	it('lets Croatia belong to the Balkan market and the card market at once', async () => {
		const euCardId = await createEuCardMarket();
		const hr = await countryId('HR');

		await db.insert(marketCountries).values({
			marketId: euCardId,
			countryId: hr,
			currency: 'EUR',
			vatRateBp: 2500,
			commercialStatus: 'planned',
		});

		const rows = await db
			.select({market: markets.code})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.where(eq(marketCountries.countryId, hr));

		expect(rows.map(r => r.market).sort()).toEqual(['BALKAN_COD', 'EU', 'EU_CARD']);
	});

	it('gives each participation its own money and payment configuration', async () => {
		const euCardId = await createEuCardMarket();
		const hr = await countryId('HR');

		const [membership] = await db
			.insert(marketCountries)
			.values({marketId: euCardId, countryId: hr, currency: 'EUR', vatRateBp: 2500})
			.returning({id: marketCountries.id});

		await db
			.insert(marketCountryPaymentMethods)
			.values({marketCountryId: membership!.id, paymentMethod: 'card', isDefault: true});

		const rows = await db
			.select({
				market: markets.code,
				vatRateBp: marketCountries.vatRateBp,
				method: marketCountryPaymentMethods.paymentMethod,
			})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(
				marketCountryPaymentMethods,
				eq(marketCountryPaymentMethods.marketCountryId, marketCountries.id),
			)
			.where(sql`${marketCountries.countryId} = ${hr} and ${marketCountryPaymentMethods.isDefault}`);

		// Three answers for one geography: cash with an unconfirmed tax treatment, card at
		// 25 %, card at 25 %. None of them had to be discarded.
		expect(rows.sort((a, b) => a.market.localeCompare(b.market))).toEqual([
			{market: 'BALKAN_COD', vatRateBp: null, method: 'cod'},
			{market: 'EU', vatRateBp: 2500, method: 'card'},
			{market: 'EU_CARD', vatRateBp: 2500, method: 'card'},
		]);
	});

	it('rejects the same country twice in the same market', async () => {
		const balkan = await marketId('BALKAN_COD');
		const hr = await countryId('HR');

		// Two `BALKAN_COD + HR` rows would give two answers to "what currency is a Croatian
		// cash-on-delivery order priced in", and whichever the query happened to read first
		// would win.
		const error = await rejection(
			db.insert(marketCountries).values({marketId: balkan, countryId: hr, currency: 'EUR', vatRateBp: null}),
		);
		expect(error).toMatch(/market_countries_market_id_country_id_unique/);
	});
});

describe('default country', () => {
	it('allows at most one default per market', async () => {
		const eu = await marketId('EU');
		const hr = await countryId('HR');

		// Germany is already the European default. Promoting Croatia alongside it must fail
		// at the database rather than leave the market with two.
		const error = await rejection(
			db
				.update(marketCountries)
				.set({isDefault: true})
				.where(sql`${marketCountries.marketId} = ${eu} and ${marketCountries.countryId} = ${hr}`),
		);
		expect(error).toMatch(/market_countries_one_default_per_market/);
	});

	it('allows one default per market rather than one overall', async () => {
		const defaults = await db.select().from(marketCountries).where(eq(marketCountries.isDefault, true));
		expect(defaults).toHaveLength(2);
	});

	it('allows a market with no default at all', async () => {
		const balkan = await marketId('BALKAN_COD');

		const rows = await db
			.select({n: sql<number>`count(*)`})
			.from(marketCountries)
			.where(sql`${marketCountries.marketId} = ${balkan} and ${marketCountries.isDefault}`);

		// Zero is a legal state and the honest one here: nobody has decided which of Bosnia,
		// Montenegro, North Macedonia and Croatia is the Balkan market's default.
		expect(Number(rows[0]?.n)).toBe(0);
	});

	it('moves a default within a market in one statement', async () => {
		const eu = await marketId('EU');
		const de = await countryId('DE');
		const at = await countryId('AT');

		await db.transaction(async tx => {
			await tx
				.update(marketCountries)
				.set({isDefault: false})
				.where(sql`${marketCountries.marketId} = ${eu} and ${marketCountries.countryId} = ${de}`);
			await tx
				.update(marketCountries)
				.set({isDefault: true})
				.where(sql`${marketCountries.marketId} = ${eu} and ${marketCountries.countryId} = ${at}`);
		});

		const rows = await db
			.select({iso2: countries.iso2})
			.from(marketCountries)
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${marketCountries.marketId} = ${eu} and ${marketCountries.isDefault}`);

		expect(rows.map(r => r.iso2)).toEqual(['AT']);
	});

	it('rejects a participation in no market', async () => {
		const hr = await countryId('HR');

		const error = await rejection(
			db.insert(marketCountries).values({
				marketId: '00000000-0000-0000-0000-000000000000',
				countryId: hr,
				currency: 'EUR',
				vatRateBp: null,
			}),
		);
		expect(error).toMatch(/foreign key constraint/i);
	});
});

describe('routing follows the participation, not the country', () => {
	it('sends Croatian Balkan orders to Trackify HR', async () => {
		const rows = await db
			.select({provider: omsRoutes.provider, account: omsRoutes.providerAccount})
			.from(omsRoutes)
			.innerJoin(marketCountries, eq(omsRoutes.marketCountryId, marketCountries.id))
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'BALKAN_COD' and ${countries.iso2} = 'HR'`);

		expect(rows).toEqual([{provider: 'trackify', account: 'trackify_hr'}]);
	});

	it('lets a second Croatian route exist without touching the country record', async () => {
		const before = await db.select().from(countries).where(eq(countries.iso2, 'HR'));

		const euCardId = await createEuCardMarket();
		const hr = await countryId('HR');
		const [membership] = await db
			.insert(marketCountries)
			.values({marketId: euCardId, countryId: hr, currency: 'EUR', vatRateBp: 2500})
			.returning({id: marketCountries.id});

		await db.insert(omsRoutes).values({
			marketCountryId: membership!.id,
			provider: 'ecomsoft',
			providerAccount: 'ecomsoft_eu',
			fulfilmentType: 'prepaid_delivery',
			priority: 0,
			// Configuration for a market that is not open. It must not be dispatched to.
			integrationStatus: 'planned',
			credentialsReference: 'secret:oms/ecomsoft/eu',
		});

		const routes = await db
			.select({market: markets.code, account: omsRoutes.providerAccount, type: omsRoutes.fulfilmentType})
			.from(omsRoutes)
			.innerJoin(marketCountries, eq(omsRoutes.marketCountryId, marketCountries.id))
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.where(eq(marketCountries.countryId, hr));

		expect(routes.sort((a, b) => a.market.localeCompare(b.market))).toEqual([
			{market: 'BALKAN_COD', account: 'trackify_hr', type: 'cod_delivery'},
			{market: 'EU_CARD', account: 'ecomsoft_eu', type: 'prepaid_delivery'},
		]);

		// The point of the whole exercise: adding a market, a membership and a courier
		// changed nothing about Croatia.
		const after = await db.select().from(countries).where(eq(countries.iso2, 'HR'));
		expect(after).toEqual(before);
	});

	it('rejects two enabled routes tied on priority for one participation', async () => {
		const [balkanHr] = await db
			.select({id: marketCountries.id})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'BALKAN_COD' and ${countries.iso2} = 'HR'`);

		// A tie makes "which courier gets this parcel" depend on row order. There is no
		// recovering a parcel handed to the wrong courier.
		const error = await rejection(
			db.insert(omsRoutes).values({
				marketCountryId: balkanHr!.id,
				provider: 'ecomsoft',
				providerAccount: 'ecomsoft_hr',
				fulfilmentType: 'cod_delivery',
				priority: 0,
				credentialsReference: 'secret:oms/ecomsoft/hr',
			}),
		);
		expect(error).toMatch(/oms_routes_one_route_per_priority/);
	});

	it('allows a disabled fallback route at the same priority', async () => {
		const [balkanHr] = await db
			.select({id: marketCountries.id})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'BALKAN_COD' and ${countries.iso2} = 'HR'`);

		await db.insert(omsRoutes).values({
			marketCountryId: balkanHr!.id,
			provider: 'ecomsoft',
			providerAccount: 'ecomsoft_hr',
			fulfilmentType: 'cod_delivery',
			priority: 0,
			isEnabled: false,
			credentialsReference: 'secret:oms/ecomsoft/hr',
		});

		const rows = await db.select().from(omsRoutes).where(eq(omsRoutes.marketCountryId, balkanHr!.id));
		expect(rows).toHaveLength(2);
		expect(rows.filter(r => r.isEnabled)).toHaveLength(1);
	});

	it('removes routes with the participation they belong to', async () => {
		const balkan = await marketId('BALKAN_COD');
		await db.delete(marketCountries).where(eq(marketCountries.marketId, balkan));

		const rows = await db.select().from(omsRoutes);
		expect(rows.map(r => r.providerAccount)).toEqual(['topoms_rs']);
	});
});

describe('credentials never live in commerce configuration', () => {
	it('has no column that could hold a secret', async () => {
		const result = await db.execute<{column_name: string}>(
			sql`select column_name from information_schema.columns where table_name = 'oms_routes'`,
		);
		const rows = (Array.isArray(result) ? result : result.rows) as {column_name: string}[];
		const names = rows.map(r => r.column_name);

		expect(names).toContain('credentials_reference');
		// The brief describes an existing `oms_routes` with an empty API-key column. That
		// shape is refused rather than reproduced.
		for (const forbidden of ['api_key', 'api_token', 'secret', 'password', 'token', 'private_key']) {
			expect(names).not.toContain(forbidden);
		}
	});

	it('rejects a credentials reference that is actually a credential', async () => {
		const rs = await marketId('RS');
		const [membership] = await db
			.select({id: marketCountries.id})
			.from(marketCountries)
			.where(eq(marketCountries.marketId, rs));

		const error = await rejection(
			db.insert(omsRoutes).values({
				marketCountryId: membership!.id,
				provider: 'topoms',
				providerAccount: 'topoms_rs_backup',
				fulfilmentType: 'cod_delivery',
				priority: 1,
				credentialsReference: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9',
			}),
		);
		expect(error).toMatch(/oms_routes_credentials_reference_is_a_pointer/);
	});

	it('accepts every scheme the domain module names', async () => {
		const rs = await marketId('RS');
		const [membership] = await db
			.select({id: marketCountries.id})
			.from(marketCountries)
			.where(eq(marketCountries.marketId, rs));

		const references = ['env:OMS_TOPOMS_RS_TOKEN', 'secret:oms/topoms/rs', 'vault:noro/oms/topoms', 'n8n:credential/17'];

		for (const [index, reference] of references.entries()) {
			await db.insert(omsRoutes).values({
				marketCountryId: membership!.id,
				provider: 'topoms',
				providerAccount: `topoms_rs_${index}`,
				fulfilmentType: 'cod_delivery',
				priority: index + 1,
				credentialsReference: reference,
			});
		}

		const rows = await db.select().from(omsRoutes).where(eq(omsRoutes.marketCountryId, membership!.id));
		expect(rows).toHaveLength(references.length + 1);
	});
});

describe('VAT is a market answer, not a country fact', () => {
	it('rejects a negative rate', async () => {
		const balkan = await marketId('BALKAN_COD');
		const ba = await countryId('BA');

		const error = await rejection(
			db
				.update(marketCountries)
				.set({vatRateBp: -100})
				.where(sql`${marketCountries.marketId} = ${balkan} and ${marketCountries.countryId} = ${ba}`),
		);
		expect(error).toMatch(/market_countries_vat_rate_bp_non_negative/);
	});

	it('distinguishes an unknown rate from a zero rate', async () => {
		const balkan = await marketId('BALKAN_COD');
		const ba = await countryId('BA');

		const [row] = await db
			.select({vatRateBp: marketCountries.vatRateBp})
			.from(marketCountries)
			.where(sql`${marketCountries.marketId} = ${balkan} and ${marketCountries.countryId} = ${ba}`);

		// Null, not 0. Zero asserts that no tax applies to a cash-on-delivery export into
		// Bosnia; nobody has established that, and pricing must raise rather than charge it.
		expect(row?.vatRateBp).toBeNull();
	});
});
