import type {LandingBundle} from '@/server/integrations/crm';

/**
 * The landing-page funnel.
 *
 * This is the largest component tree in the repository — `src/components/modules/`, around
 * 4,000 lines — and it is the only part of the storefront that already prices correctly: it
 * posts `tier_index` and lets the CRM decide the amount, rather than sending a price from
 * the browser. It is in scope here because the four locked decisions put it on the same
 * commerce domain as the shop, so that both share one pricing and order path from Phase 2.
 *
 * `LandingBundle` is the CRM's validated response shape, re-exported rather than remapped.
 * That is deliberate, and the one place in `modules/` where a CRM shape reaches the domain.
 * The funnel's configuration *is* that bundle: `buildConfig` reads roughly sixty optional
 * copy fields out of `content`, each with a static fallback in `src/lib/constants`, and
 * restating that tree as domain types would add hundreds of lines that can only turn a CRM
 * copy edit into a validation failure on the highest-revenue routes in the business. Phase 5
 * replaces the funnel's content model wholesale; until then, callers depend on this name so
 * the eventual change is local to this module.
 */
export type {LandingBundle};

export type LandingScope = {
	/** Optional: the CRM resolves a landing page by slug, and market is a filter on it. */
	market?: string | null | undefined;
	/** Suppresses the CRM's visit counter, for the always-on preview host. */
	preview?: boolean | undefined;
	/** Counts the visit against the A/B parent instead of the variant. */
	abRender?: boolean | undefined;
	requestId?: string | undefined;
};

/**
 * Flat configuration consumed by the funnel templates through `useConfig()`.
 *
 * Untyped by necessity: the keys are the union of every override the CRM can set and every
 * default in `src/lib/constants`, read with optional chaining throughout.
 */
export type LandingConfig = Record<string, any>;

export type LandingRepository = {
	/** `null` when no landing page has this slug, which the route turns into a 404. */
	resolve(slug: string, scope?: LandingScope): Promise<LandingBundle | null>;
};
