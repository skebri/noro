import type {MarketCode} from '@/modules/markets';
import type {Money} from '@/modules/pricing';

/**
 * The catalog domain: products, variants, quantity tiers and reviews.
 *
 * Every amount here is `Money` — integer minor units with a currency — never the
 * major-unit float the CRM sends. The conversion happens once, in the repository, which is
 * what makes it safe for the rest of the application to do arithmetic at all.
 */

export type CatalogScope = {
	market: MarketCode;
	requestId?: string | undefined;
};

/** The card shape: what a grid, a cart line and an upsell all need. */
export type ProductSummary = {
	handle: string;
	title: string | null;
	imageUrl: string | null;
	price: Money;
	/** The struck-through "was" price, when there is one. */
	compareAt: Money | null;
	/** `simple`, `bundle`, or whatever else the CRM classifies it as. */
	type: string | null;
};

export type ProductVariant = {
	id: string;
	name: string | null;
	price: Money;
	compareAt: Money | null;
};

/** A quantity break: buy `minQuantity` or more, pay `price` each. */
export type PriceTier = {
	minQuantity: number;
	price: Money;
	label: string | null;
};

export type BundleComponent = {
	quantity: number;
	name: string | null;
};

export type Product = ProductSummary & {
	/** Sanitized HTML. Same guarantee, and for the same reason, as `ContentPage.bodyHtml`. */
	descriptionHtml: string;
	imageUrls: string[];
	variants: ProductVariant[];
	tiers: PriceTier[];
	/** Non-empty when this product ships as several units of something else. */
	bundle: BundleComponent[];
};

export type Review = {
	rating: number;
	title: string | null;
	body: string | null;
	author: string | null;
};

/**
 * The catalog port.
 *
 * Phase 3 swaps the implementation in `./index.ts`. The signatures are deliberately narrow
 * — no pagination, no arbitrary filters — because the storefront reads the whole collection
 * today and inventing a query language before there is a second consumer would be designing
 * against a guess.
 */
export type CatalogRepository = {
	listProducts(scope: CatalogScope & {collection?: string | undefined}): Promise<ProductSummary[]>;
	findProduct(handle: string, scope: CatalogScope): Promise<Product | null>;
	listReviews(scope: CatalogScope & {handle?: string | undefined; limit?: number | undefined}): Promise<Review[]>;
};
