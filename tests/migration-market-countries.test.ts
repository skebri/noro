import {eq, sql} from 'drizzle-orm';
import {afterEach, describe, expect, it, vi} from 'vitest';

import {countries, marketCountries, markets} from '@/server/db/schema';

import {seedMarkets} from '../scripts/seed-markets';
import {createTestDatabase, migrationStatements, rejection, type TestDatabase} from './support/database';

// Unlike the other database suites, every test here boots its own PGlite instance and
// replays the migrations over it (a legacy-shaped database cannot be shared). That is
// 3–4 s per test on a two-core machine, and with the rest of the suite running in
// parallel it crosses the 5 s default — a false failure of the correctness gate.
vi.setConfig({testTimeout: 30_000});

/**
 * The data migration, against rows that exist in the old shape.
 *
 * Every other database suite starts from an empty PGlite with all migrations applied,
 * which proves the *structure* is right and nothing at all about the transformation. This
 * one stands a database up at `0000`, fills it with the configuration the previous seed
 * would have written, and then runs `0001` and `0002` over it.
 *
 * The failure it exists to catch: a split that creates the new tables correctly and
 * quietly loses which market a country belonged to. There is no undo for that — the source
 * column is dropped by `0002` — so the copy has to be proved before anyone runs it against
 * a real database.
 */

const AT_0000 = '0000_markets_geography.sql';
const EXPAND = '0001_market_countries_split.sql';
const CONTRACT = '0002_countries_geography_only.sql';

let db: TestDatabase;

afterEach(async () => {
	await db.$close();
});

/**
 * A database in the pre-split shape, holding what the old seed produced.
 *
 * Written with raw SQL because the Drizzle schema no longer has `countries.market_id`,
 * `vat_rate_bp` or `is_default` — which is the point: these columns only exist in the past.
 */
async function legacyDatabase(): Promise<TestDatabase> {
	const database = await createTestDatabase({upTo: AT_0000});

	await database.execute(sql`
		insert into markets (code, name, currency, currency_exponent, vat_mode, tax_rate_source, primary_origin, is_active)
		values
			('RS', 'Srbija', 'RSD', 2, 'inclusive', 'market', 'https://noro.rs', true),
			('EU', 'European Union', 'EUR', 2, 'inclusive', 'destination_country', 'https://noro.eu', true)
	`);

	await database.execute(sql`
		insert into countries (market_id, iso2, name, vat_rate_bp, phone_prefix, postal_pattern, is_default, is_active)
		select m.id, c.iso2, c.name, c.vat_rate_bp, c.phone_prefix, c.postal_pattern, c.is_default, c.is_active
		from (values
			('RS', 'RS', 'Srbija',      2000, '+381', '^\\d{5}$', true,  true),
			('EU', 'DE', 'Deutschland', 1900, '+49',  '^\\d{5}$', true,  true),
			('EU', 'AT', 'Österreich',  2000, '+43',  '^\\d{4}$', false, true),
			('EU', 'HR', 'Hrvatska',    2500, '+385', '^\\d{5}$', false, true),
			('EU', 'IE', 'Ireland',     2300, '+353', '^\\d{5}$', false, false)
		) as c(market, iso2, name, vat_rate_bp, phone_prefix, postal_pattern, is_default, is_active)
		join markets m on m.code = c.market
	`);

	return database;
}

/** Market code and country code for every membership, so assertions read like the model. */
async function memberships(database: TestDatabase) {
	return database
		.select({
			market: markets.code,
			iso2: countries.iso2,
			isEnabled: marketCountries.isEnabled,
			isDefault: marketCountries.isDefault,
			currency: marketCountries.currency,
			vatRateBp: marketCountries.vatRateBp,
			availabilityPolicy: marketCountries.availabilityPolicy,
			commercialStatus: marketCountries.commercialStatus,
		})
		.from(marketCountries)
		.innerJoin(markets, eq(marketCountries.marketId, markets.id))
		.innerJoin(countries, eq(marketCountries.countryId, countries.id));
}

describe('migrating rows that already exist', () => {
	it('turns every country into exactly one membership of the market it belonged to', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await memberships(db);
		expect(
			rows.map(r => `${r.market}:${r.iso2}`).sort(),
		).toEqual(['EU:AT', 'EU:DE', 'EU:HR', 'EU:IE', 'RS:RS']);
	});

	it('carries the VAT rate across unchanged', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await memberships(db);
		const rates = new Map(rows.map(r => [`${r.market}:${r.iso2}`, r.vatRateBp]));
		expect(rates.get('RS:RS')).toBe(2000);
		expect(rates.get('EU:DE')).toBe(1900);
		expect(rates.get('EU:HR')).toBe(2500);
	});

	it('keeps the default country each market already had', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await memberships(db);
		// Seed intent preserved rather than re-derived. §4 of the owner decisions: move the
		// responsibility, do not re-decide the answer.
		expect(rows.filter(r => r.isDefault).map(r => `${r.market}:${r.iso2}`).sort()).toEqual(['EU:DE', 'RS:RS']);
	});

	it('reads the old is_active as commercial availability and leaves geography active', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await memberships(db);
		// Ireland was inactive. That was a commercial statement, so it becomes `is_enabled`
		// on the membership — the country itself stays a recognised place.
		expect(rows.find(r => r.iso2 === 'IE')?.isEnabled).toBe(false);
		expect(rows.filter(r => r.iso2 !== 'IE').every(r => r.isEnabled)).toBe(true);

		const [ie] = await db.select().from(countries).where(eq(countries.iso2, 'IE'));
		expect(ie?.isActive).toBe(true);
	});

	it('gives each membership the currency of the market it came from', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await memberships(db);
		expect(rows.find(r => r.market === 'RS')?.currency).toBe('RSD');
		expect(rows.filter(r => r.market === 'EU').every(r => r.currency === 'EUR')).toBe(true);
	});

	it('applies the standing stock rule to every migrated membership', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await memberships(db);
		expect(rows.every(r => r.availabilityPolicy === 'accept_without_stock')).toBe(true);
	});

	it('derives commercial status from the only commercial signal the old schema had', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await db.select({code: markets.code, status: markets.commercialStatus}).from(markets);
		// Both markets were active, so both migrate as `live`. The registry is the authority
		// and the seed corrects the European market to `planned` immediately afterwards; the
		// migration's job is to copy, not to decide.
		expect(rows.every(r => r.status === 'live')).toBe(true);
	});

	it('backfills the alpha-3 code from standards data', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await db.select({iso2: countries.iso2, iso3: countries.iso3}).from(countries);
		expect(new Map(rows.map(r => [r.iso2, r.iso3])).get('HR')).toBe('HRV');
		expect(rows.every(r => r.iso3 !== null)).toBe(true);
	});

	it('leaves payment methods unset rather than guessing one', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const result = await db.execute<{n: number}>(sql`select count(*)::int as n from market_country_payment_methods`);
		const rows = (Array.isArray(result) ? result : result.rows) as {n: number}[];
		// The old schema had no payment column. An empty set is visibly incomplete; a guessed
		// `cod` would look configured and would be wrong for the card market.
		expect(Number(rows[0]?.n)).toBe(0);
	});

	it('leaves the market default payment method unset for the same reason', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		const rows = await db.select({method: markets.defaultPaymentMethod}).from(markets);
		expect(rows.every(r => r.method === null)).toBe(true);
	});
});

describe('dropping the old columns', () => {
	it('leaves countries as geography and nothing else', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);
		await db.$apply(CONTRACT);

		const result = await db.execute<{column_name: string}>(
			sql`select column_name from information_schema.columns where table_name = 'countries'`,
		);
		const rows = (Array.isArray(result) ? result : result.rows) as {column_name: string}[];
		const names = rows.map(r => r.column_name).sort();

		expect(names).toEqual([
			'created_at',
			'id',
			'is_active',
			'iso2',
			'iso3',
			'name',
			'official_name',
			'phone_prefix',
			'postal_pattern',
			'updated_at',
		]);
	});

	it('loses no market assignment, because every one was copied first', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);
		await db.$apply(CONTRACT);

		const rows = await memberships(db);
		expect(rows).toHaveLength(5);
		expect(rows.map(r => `${r.market}:${r.iso2}`).sort()).toEqual(['EU:AT', 'EU:DE', 'EU:HR', 'EU:IE', 'RS:RS']);
	});

	it('refuses to complete the expansion if the copy is incomplete', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);

		// Simulate the copy having gone wrong, then re-run the guard that gates `0002`. Without
		// it, the contract migration would drop `countries.market_id` while a country had no
		// membership — losing the assignment with no way back.
		await db.execute(sql`delete from market_countries where id = (select id from market_countries limit 1)`);

		const statements = await migrationStatements(EXPAND);
		const guard = statements.at(-1)!;
		expect(guard).toContain('backfill is incomplete');

		const error = await rejection(db.execute(sql.raw(guard)));
		expect(error).toMatch(/backfill is incomplete: 5 countries produced 4 memberships/);
	});
});

describe('migrating, then seeding', () => {
	it('converges on the corrected configuration without losing the migrated rows', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);
		await db.$apply(CONTRACT);
		await seedMarkets(db);

		const rows = await memberships(db);

		// Croatia now has the two memberships she always needed, from one country row.
		expect(rows.filter(r => r.iso2 === 'HR').map(r => r.market).sort()).toEqual(['BALKAN_COD', 'EU']);
		expect(await db.select().from(countries).where(eq(countries.iso2, 'HR'))).toHaveLength(1);

		// Ireland's membership was migrated as disabled and the registry re-enables it. The
		// seed is the authority; the migration only carried the row forward.
		expect(rows.find(r => r.iso2 === 'IE')?.isEnabled).toBe(true);

		// And the market the registry calls future is no longer reported as live.
		const [eu] = await db.select({status: markets.commercialStatus}).from(markets).where(eq(markets.code, 'EU'));
		expect(eu?.status).toBe('planned');
	});

	it('adds the markets the old schema could not express', async () => {
		db = await legacyDatabase();
		await db.$apply(EXPAND);
		await db.$apply(CONTRACT);
		await seedMarkets(db);

		const rows = await db.select({code: markets.code}).from(markets);
		expect(rows.map(r => r.code).sort()).toEqual(['BALKAN_COD', 'EU', 'RS']);
	});
});
