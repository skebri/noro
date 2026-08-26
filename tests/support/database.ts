import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {PGlite} from '@electric-sql/pglite';
import {sql} from 'drizzle-orm';
import {drizzle, type PgliteDatabase} from 'drizzle-orm/pglite';

import * as schema from '@/server/db/schema';

/**
 * An ephemeral Postgres for tests.
 *
 * PGlite is Postgres itself compiled to WebAssembly, running in the test process, so
 * `gen_random_uuid()`, partial unique indexes, `on conflict … do update` and enum types
 * all behave as they do in production. That matters more than the convenience: a mocked
 * repository would have happily accepted the two-pass default handling in the seed and
 * proved nothing about whether `countries_one_default_per_market` actually holds.
 *
 * It is chosen over a Docker service container because CI needs no extra service and a
 * developer needs nothing installed — the barrier to running database tests locally is
 * why they get skipped.
 *
 * Each database is created in memory and discarded, so suites cannot interfere.
 */

export type TestDatabase = PgliteDatabase<typeof schema> & {
	$close: () => Promise<void>;
	/** Applies one further committed migration by filename, e.g. `0001_market_countries_split.sql`. */
	$apply: (migration: string) => Promise<void>;
};

const migrationsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../drizzle');

/** Committed migration filenames, in the order drizzle would apply them. */
export async function migrationNames(): Promise<string[]> {
	const entries = (await readdir(migrationsDir)).filter(name => name.endsWith('.sql')).sort();

	if (entries.length === 0) {
		throw new Error(`No migrations found in ${migrationsDir}. Run \`npm run db:generate\` first.`);
	}

	return entries;
}

/**
 * The statements of one committed migration.
 *
 * drizzle-kit separates them with `--> statement-breakpoint`. Splitting on that marker
 * rather than on `;` keeps semicolons inside function bodies and string literals intact,
 * which matters now that `0001` ends in a `DO $$ … $$` block.
 */
export async function migrationStatements(migration: string): Promise<string[]> {
	const sql = await readFile(path.join(migrationsDir, migration), 'utf8');
	return sql
		.split('--> statement-breakpoint')
		.map(statement => statement.trim())
		.filter(statement => statement.length > 0);
}

async function applyMigration(client: PGlite, migration: string): Promise<void> {
	for (const statement of await migrationStatements(migration)) {
		await client.exec(statement);
	}
}

/**
 * An ephemeral Postgres with the committed migrations applied.
 *
 * Reads `drizzle/*.sql` rather than pushing the schema from the TypeScript definitions.
 * Pushing would test the definitions against themselves; this runs the SQL that will
 * actually be run against production, which is where a hand-edited migration or a
 * mis-generated diff shows up.
 *
 * `upTo` stops after the named migration, so a suite can stand a database up in an older
 * shape, put rows in it, and then watch a migration transform them — which is the only way
 * to test a data migration at all.
 */
export async function createTestDatabase(options: {upTo?: string} = {}): Promise<TestDatabase> {
	const client = new PGlite();

	for (const migration of await migrationNames()) {
		await applyMigration(client, migration);
		if (options.upTo && migration === options.upTo) break;
	}

	// `Object.assign` rather than a cast: it widens the type honestly, so adding a
	// helper here cannot drift from what `TestDatabase` claims is available.
	return Object.assign(drizzle(client, {schema}), {
		$close: () => client.close(),
		$apply: (migration: string) => applyMigration(client, migration),
	});
}

/**
 * Empties every table, so one database can be shared across a suite.
 *
 * Booting PGlite takes about a second, which is fine once and not fine per test — a
 * 25-test suite that spends half a minute starting Postgres is a suite people stop
 * running. `TRUNCATE … CASCADE` in one statement sidesteps foreign-key ordering.
 *
 * Enumerated from the schema rather than queried from `information_schema` so that a new
 * table has to be added here consciously; a truncate that silently misses a table leaves
 * one suite's rows visible to the next.
 */
export async function truncateAll(db: TestDatabase): Promise<void> {
	await db.execute(
		sql`truncate table payment_events, payment_subscriptions, payment_attempts, payment_checkouts,
		    order_submissions, oms_routes, market_country_payment_methods, market_countries,
		    domains, market_locales, countries, markets, locales cascade`,
	);
}

/**
 * Runs a query that is expected to be rejected and returns the full error text,
 * including the Postgres detail.
 *
 * Needed because Drizzle wraps driver errors: `error.message` is always
 * `Failed query: …` followed by the SQL, which is equally true of a syntax error, a
 * connection failure and the constraint violation being asserted. The constraint name
 * lives on `error.cause`, so a test asserting on the message alone passes for the wrong
 * reason. This walks the whole chain.
 */
export async function rejection(operation: PromiseLike<unknown>): Promise<string> {
	try {
		await operation;
	} catch (error) {
		const messages: string[] = [];
		let current: unknown = error;
		while (current instanceof Error) {
			messages.push(current.message);
			current = current.cause;
		}
		return messages.join('\n');
	}

	throw new Error('Expected the query to be rejected, but it succeeded.');
}
