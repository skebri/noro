/**
 * Market code to CRM shop slug.
 *
 * The CRM identifies a storefront by slug; this application identifies one by market. The
 * translation is an adapter concern and lives here so no domain module has to carry a
 * `shopSlug`, and so the nine places that currently hardcode `slug=noro-rs&market=RS` have
 * exactly one thing to be replaced by.
 *
 * The parameter is `string`, not `MarketCode`, on purpose: `src/server/**` is the outermost
 * infrastructure layer and must not import from `src/modules/**` — dependencies point inward,
 * and an adapter that knows the domain's market union is an adapter the domain cannot be
 * refactored without. Callers pass a `MarketCode`; this file only needs to look it up.
 *
 * Every market falls back to `noro-rs`, because that is the only shop the CRM has. EU is served
 * from Postgres from Phase 3 onward and will never need a row here; until then an EU content
 * read returns Serbian content rather than failing, which is the right behaviour while the
 * market has no traffic. This file disappears with the CRM.
 */

const DEFAULT_SHOP_SLUG = 'noro-rs';

const SHOP_SLUG_BY_MARKET: Record<string, string> = {
	RS: 'noro-rs',
	EU: 'noro-rs',
};

export function shopSlugForMarket(market: string): string {
	return SHOP_SLUG_BY_MARKET[market.toUpperCase()] ?? DEFAULT_SHOP_SLUG;
}
