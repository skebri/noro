import 'server-only';

import {sanitizeCmsHtml} from '@/lib/sanitize';
import {getMarket, type MarketCode} from '@/modules/markets';
import {fromMajor, type Money} from '@/modules/pricing';
import {CrmError, fetchCatalog, fetchProduct, fetchReviews, shopSlugForMarket} from '@/server/integrations/crm';

import type {
	CatalogRepository,
	CatalogScope,
	Product,
	ProductSummary,
	ProductVariant,
	Review,
} from './types';

/**
 * The catalog port, backed by the CRM.
 *
 * The important work here is the money conversion. The CRM sends prices as major-unit
 * JSON numbers; every one of them is converted to integer minor units before it is allowed
 * any further, using the currency and exponent of the market being read — not a hardcoded
 * `'RSD'`, which is what the code being replaced assumed in nine places.
 */

type MoneyConverter = {
	required(amount: number): Money;
	optional(amount: number | null | undefined): Money | null;
};

function converterFor(market: MarketCode): MoneyConverter {
	const {currency, currencyExponent} = getMarket(market);

	return {
		required: (amount: number) => fromMajor(amount, currency, currencyExponent),
		optional: (amount: number | null | undefined) =>
			amount == null ? null : fromMajor(amount, currency, currencyExponent),
	};
}

function nullOnNotFound(error: unknown): null {
	if (error instanceof CrmError && error.kind === 'not_found') return null;
	throw error;
}

export const crmCatalogRepository: CatalogRepository = {
	async listProducts(scope: CatalogScope & {collection?: string | undefined}): Promise<ProductSummary[]> {
		const response = await fetchCatalog({
			shopSlug: shopSlugForMarket(scope.market),
			market: scope.market,
			collection: scope.collection,
			requestId: scope.requestId,
		});

		const convert = converterFor(scope.market);

		return (response.products ?? []).map(product => ({
			handle: product.handle,
			title: product.title ?? null,
			imageUrl: product.image ?? null,
			price: convert.required(product.price),
			compareAt: convert.optional(product.compareAt),
			type: product.type ?? null,
		}));
	},

	async findProduct(handle: string, scope: CatalogScope): Promise<Product | null> {
		const response = await fetchProduct({
			shopSlug: shopSlugForMarket(scope.market),
			market: scope.market,
			handle,
			requestId: scope.requestId,
		}).catch(nullOnNotFound);

		const product = response?.product;
		if (!product) return null;

		const convert = converterFor(scope.market);
		const variants: ProductVariant[] = (product.variants ?? []).map(variant => ({
			id: variant.id,
			name: variant.name ?? null,
			price: convert.required(variant.price),
			compareAt: convert.optional(variant.compareAt),
		}));

		// A product's own price is optional in the CRM — a variant-only product has none of
		// its own. Falling back to the cheapest variant rather than to zero: zero is a price
		// a customer could be charged, and "free" is the one wrong answer that looks
		// deliberate.
		const basePrice =
			convert.optional(product.price) ??
			variants.reduce<Money | null>(
				(cheapest, variant) =>
					cheapest === null || variant.price.amountMinor < cheapest.amountMinor ? variant.price : cheapest,
				null,
			);

		if (!basePrice) {
			throw new CrmError('invalid_response', `Product ${handle} has neither a price nor a priced variant`, {
				endpoint: 'shop.product',
			});
		}

		return {
			handle: product.handle,
			title: product.title ?? null,
			imageUrl: product.image ?? null,
			price: basePrice,
			compareAt: convert.optional(product.compareAt),
			type: product.type ?? null,
			descriptionHtml: sanitizeCmsHtml(product.description),
			imageUrls: (product.images ?? []).map(image => image.url),
			variants,
			tiers: (product.tiers ?? []).map(tier => ({
				minQuantity: tier.min_qty,
				price: convert.required(tier.price),
				label: tier.label ?? null,
			})),
			bundle: (product.bundle ?? []).map(component => ({
				quantity: component.quantity,
				name: component.name ?? null,
			})),
		};
	},

	async listReviews(
		scope: CatalogScope & {handle?: string | undefined; limit?: number | undefined},
	): Promise<Review[]> {
		const response = await fetchReviews({
			shopSlug: shopSlugForMarket(scope.market),
			market: scope.market,
			product: scope.handle,
			limit: scope.limit,
			requestId: scope.requestId,
		});

		return (response.reviews ?? []).map(review => ({
			rating: review.rating,
			title: review.title ?? null,
			body: review.body ?? null,
			author: review.author ?? null,
		}));
	},
};
