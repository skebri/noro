/**
 * Catalog: products, variants, tiers and reviews.
 *
 * Types only. The repository is in `./server` and marked `server-only`; see the note in
 * `modules/content/index.ts` for why the split is a file boundary rather than a convention.
 */

export type {
	BundleComponent,
	CatalogRepository,
	CatalogScope,
	PriceTier,
	Product,
	ProductSummary,
	ProductVariant,
	Review,
} from './types';
