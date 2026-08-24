import {defineConfig} from 'drizzle-kit';

/**
 * Migration tooling.
 *
 * Uses the **unpooled** connection. DDL through a transaction-pooling proxy such as
 * pgbouncer fails in ways that are slow to diagnose — advisory locks and prepared
 * statements do not survive the proxy — so `drizzle-kit` gets the direct endpoint
 * while the application gets the pooled one. Falls back to `DATABASE_URL` for local
 * Postgres and CI, where there is no proxy and only one URL exists.
 *
 * Migrations are generated and committed, never applied by `push`. A generated SQL file
 * is reviewable, replayable and identical in every environment; `push` diffs against
 * whatever the database currently happens to look like, which is exactly the wrong tool
 * for a database that will hold orders. CI enforces this by regenerating and failing if
 * anything appears, so a schema change without a committed migration cannot merge.
 */
export default defineConfig({
	schema: './src/server/db/schema/index.ts',
	out: './drizzle',
	dialect: 'postgresql',
	dbCredentials: {
		url: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL || '',
	},
});
