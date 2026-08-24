import 'server-only';

import {crmContentRepository} from './crm-repository';
import type {ContentRepository} from './types';

/**
 * Server-side content access.
 *
 * `contentRepository()` is the Phase 3 swap point: when `cms_pages` and `blog_posts` land in
 * Postgres, this function returns the Postgres implementation and every page renders from the
 * database without a single call site changing.
 *
 * A function rather than a constant so the choice can eventually depend on the request —
 * market, or a per-market migration flag — while the callers stay identical.
 */
export function contentRepository(): ContentRepository {
	return crmContentRepository;
}
