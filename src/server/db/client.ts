import 'server-only';

import {drizzle} from 'drizzle-orm/node-postgres';
import {Pool} from 'pg';

import {env} from '../env';
import * as schema from './schema';

/**
 * The database connection.
 *
 * **Driver choice.** `node-postgres` against Neon's *pooled* endpoint, not
 * `@neondatabase/serverless`. The Neon driver has better cold-start behaviour, but
 * its HTTP transport cannot hold an interactive transaction, and the outbox pattern
 * this architecture is built on requires writing an order and its outbox rows in
 * one transaction — that is the entire guarantee. Its WebSocket transport can, but
 * neither speaks to a plain Postgres, so tests and CI would run a different driver
 * from production. Neon's pooled endpoint speaks the standard wire protocol, so one
 * driver covers Neon, a local Postgres and the CI service container.
 *
 * **Pooling.** Every serverless invocation that opens its own direct connection
 * consumes one of a few hundred Postgres slots, and a traffic spike exhausts them
 * before it exhausts anything else. Two things prevent that: `DATABASE_URL` must be
 * the pooled (pgbouncer) endpoint, and the `Pool` below is cached on `globalThis`
 * so that warm invocations reuse connections instead of reconnecting. Caching on
 * `globalThis` rather than in a module-scope constant also survives dev-server hot
 * reloads, which would otherwise leak a pool per edit.
 *
 * Migrations use `DATABASE_URL_UNPOOLED` instead — see `drizzle.config.ts`. DDL
 * through a transaction-pooling proxy fails in ways that are tedious to diagnose.
 */

const MAX_CONNECTIONS = 5;

declare global {
	var __noroPgPool: Pool | undefined;
}

function createPool(): Pool {
	if (!env.DATABASE_URL) {
		throw new Error(
			'DATABASE_URL is not set. It must point at the pooled Postgres endpoint. See .env.example.',
		);
	}

	return new Pool({
		connectionString: env.DATABASE_URL,
		// Small on purpose: concurrency comes from many short-lived function instances,
		// not from many connections inside one. A large pool per instance multiplies
		// into the connection limit.
		max: MAX_CONNECTIONS,
		// A serverless instance is frozen between requests, so an idle connection is
		// worth keeping only briefly.
		idleTimeoutMillis: 10_000,
		// Fail fast rather than holding a request open waiting for a connection that a
		// saturated pool is not going to hand over.
		connectionTimeoutMillis: 5_000,
	});
}

const pool = (globalThis.__noroPgPool ??= createPool());

export const db = drizzle(pool, {schema});

export type Database = typeof db;
export {schema};
