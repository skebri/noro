/**
 * Every table, in one place.
 *
 * `drizzle.config.ts` points at this file, so a table that is not re-exported here
 * does not exist as far as migrations are concerned — and a migration that silently
 * omits a table is discovered in production.
 *
 * Note the absence of `import 'server-only'`. It belongs on `../client.ts`, which
 * holds the connection; this file is imported by drizzle-kit and by the seed script,
 * both of which run in plain Node where `server-only` throws.
 */

export * from './markets';
export * from './payments';
export * from './routing';
export * from './submissions';
