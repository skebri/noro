/**
 * Content: CMS pages and blog articles.
 *
 * This entry point is pure — types and predicates, no data access — so a Client Component can
 * import from it. The repository lives in `./server`, which is marked `server-only`.
 *
 * The split is not decoration. A repository reachable from a client bundle would ship the CRM
 * base URL, zod, and the adapter's retry machinery to the browser, and it is exactly how the
 * bug this migration started from happened: five Client Components imported a data helper
 * that read a server-only variable, got `undefined`, and silently fell back to
 * `http://localhost:3001`. The boundary is now a file boundary, which the build enforces.
 */

/**
 * Whether a CMS body is real content rather than a stub.
 *
 * The CRM's `cms_pages` table has rows that exist but hold a placeholder — a heading, or a
 * single line. The legal pages have shipped with a hardcoded section outline as the fallback
 * for exactly that case, gated on `body_html.length > 100`, and that threshold is preserved
 * here rather than reasoned about again: it is what has been deciding which of the two renders
 * in production, and changing it would change live pages as a side effect of a refactor.
 *
 * Measured after sanitization, which is stricter than before — a body that is only a stripped
 * `<script>` now correctly counts as empty.
 */
const MINIMUM_BODY_LENGTH = 100;

export function hasSubstantiveBody(bodyHtml: string): boolean {
	return bodyHtml.trim().length > MINIMUM_BODY_LENGTH;
}

export type {
	BlogPost,
	BlogPostSummary,
	ContentPage,
	ContentRepository,
	ContentScope,
	SeoFields,
} from './types';
