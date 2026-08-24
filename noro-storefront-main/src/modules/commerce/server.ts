import 'server-only';

import {db} from '@/server/db/client';

import {postgresCommercialConfigRepository} from './postgres-repository';
import type {CommercialConfigRepository} from './repository';

/**
 * Server-side commercial configuration access.
 *
 * The swap point, matching `modules/catalog/server.ts` and `modules/content/server.ts`.
 * It exists as a separate file rather than a function in the barrel because
 * `@/server/db/client` imports `server-only`: anything that touches it poisons its own
 * import graph for client components, so the boundary has to be a file that a component
 * simply never imports.
 *
 * `./index.ts` therefore exports the resolver, the repository *interface* and the
 * in-memory implementation — all of which are pure — while this file is the only place the
 * database is reached.
 *
 * `./postgres-repository` is not re-exported from the barrel either, and that is a change
 * from the previous phase. The adapter takes a handle rather than opening one, so it needs
 * no `server-only` marker and the tests drive it with PGlite — but it imports Drizzle's
 * `sql` tag, so re-exporting it made `drizzle-orm` reachable from every module that
 * imported `@/modules/commerce`, including client components importing nothing but an order
 * contract. The adapter is now reached by its own path: this file for production wiring, a
 * direct import for the tests that supply their own database.
 *
 * **Nothing calls this yet.** The resolver is complete and dark: the next phase's order
 * intake boundary is what will invoke it. Adding it now, unreferenced, is deliberate — it
 * means the wiring is proved by tests before any internet-facing traffic depends on it.
 */
export function commercialConfigRepository(): CommercialConfigRepository {
	return postgresCommercialConfigRepository(db);
}
