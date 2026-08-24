import {crmRequest} from './client';
import * as s from './schemas';

/**
 * The CRM's public surface, one function per endpoint.
 *
 * Fourteen endpoints, which is the entire backend this application has today. Enumerating
 * them in one file is the point: it is the inventory Phase 3 works through as Postgres
 * takes each one over, and it makes "what does the CRM still own?" answerable by reading a
 * file rather than grepping for `fetch`.
 *
 * `shopSlug` and `market` are threaded through rather than defaulted. The current code
 * hardcodes `slug=noro-rs&market=RS` in nine places, which is exactly the assumption the
 * multi-market work exists to remove — a default here would preserve it behind a nicer
 * signature.
 */

/** Identifies which storefront and market a read applies to. */
export type ShopScope = {
	shopSlug: string;
	market?: string | undefined;
	/** Correlation id from the inbound request, forwarded so CRM logs can be joined. */
	requestId?: string | undefined;
};

function scopeQuery(scope: ShopScope): Record<string, string | undefined> {
	return {slug: scope.shopSlug, market: scope.market};
}

// ── Shop configuration and catalog ───────────────────────────────────────────────

export function fetchShopConfig(scope: ShopScope) {
	return crmRequest({
		endpoint: 'shop.resolve',
		path: '/public/storefront/shop/resolve',
		query: scopeQuery(scope),
		schema: s.shopResolveResponse,
		requestId: scope.requestId,
	});
}

export function fetchCatalog(scope: ShopScope & {collection?: string | undefined}) {
	return crmRequest({
		endpoint: 'shop.catalog',
		path: '/public/storefront/shop/catalog',
		query: {...scopeQuery(scope), collection: scope.collection},
		schema: s.catalogResponse,
		requestId: scope.requestId,
	});
}

export function fetchProduct(scope: ShopScope & {handle: string}) {
	return crmRequest({
		endpoint: 'shop.product',
		path: '/public/storefront/shop/product',
		query: {...scopeQuery(scope), handle: scope.handle},
		schema: s.productResponse,
		requestId: scope.requestId,
	});
}

export function fetchReviews(scope: ShopScope & {product?: string | undefined; limit?: number | undefined}) {
	return crmRequest({
		endpoint: 'shop.reviews',
		path: '/public/storefront/shop/reviews',
		query: {...scopeQuery(scope), product: scope.product, limit: scope.limit},
		schema: s.reviewsResponse,
		requestId: scope.requestId,
	});
}

// ── Content ──────────────────────────────────────────────────────────────────────

export function fetchPage(scope: ShopScope & {handle: string}) {
	return crmRequest({
		endpoint: 'shop.page',
		path: '/public/storefront/shop/page',
		query: {...scopeQuery(scope), handle: scope.handle},
		schema: s.pageResponse,
		requestId: scope.requestId,
	});
}

/**
 * The blog index and a single article share one URL, distinguished by `handle`.
 *
 * Split into two functions because the response shape differs — `{posts}` versus `{post}`
 * — and one function returning a union would put a narrowing burden on every caller for
 * no benefit.
 */
export function fetchBlogIndex(scope: ShopScope) {
	return crmRequest({
		endpoint: 'shop.blog.index',
		path: '/public/storefront/shop/blog',
		query: scopeQuery(scope),
		schema: s.blogIndexResponse,
		requestId: scope.requestId,
	});
}

export function fetchBlogPost(scope: ShopScope & {handle: string}) {
	return crmRequest({
		endpoint: 'shop.blog.post',
		path: '/public/storefront/shop/blog',
		query: {...scopeQuery(scope), handle: scope.handle},
		schema: s.blogPostResponse,
		requestId: scope.requestId,
	});
}

// ── Pricing ──────────────────────────────────────────────────────────────────────

export type PriceCartRequest = {
	marketCode: string;
	couponCode?: string | undefined;
	items: {handle: string; variant_id?: string | null; qty: number}[];
	shopSlug?: string | undefined;
	requestId?: string | undefined;
};

/**
 * Prices a cart on the server.
 *
 * Retried despite being a POST: it has no side effects, so an idempotency key would be
 * ceremony. The key on the other POSTs is what makes them retryable; this one is safe
 * because pricing the same cart twice changes nothing.
 */
export function priceCart(request: PriceCartRequest) {
	return crmRequest({
		endpoint: 'shop.price-cart',
		path: '/public/storefront/shop/price-cart',
		method: 'POST',
		body: {
			market_code: request.marketCode,
			coupon_code: request.couponCode,
			slug: request.shopSlug,
			items: request.items,
		},
		// Prices are what the customer is charged; a stale one is worse than a slow page.
		idempotencyKey: undefined,
		schema: s.priceCartResponse,
		requestId: request.requestId,
	});
}

// ── Orders ───────────────────────────────────────────────────────────────────────

/**
 * Submits an order.
 *
 * The idempotency key is required, not optional. It is the only thing that makes a retry
 * after a timeout safe, and a timeout on this endpoint is precisely when a retry is most
 * tempting — the request may already have created the order. Making the parameter
 * mandatory means a caller cannot reach the retrying path without having thought about it.
 *
 * `body` is deliberately `unknown`. Order payloads differ between the landing pages
 * (`tier_index`) and the shop (`items`), and both are moving to a server-built payload in
 * Phase 4; typing the current union here would encode a shape that is being replaced.
 */
export function submitOrder(body: unknown, idempotencyKey: string, requestId?: string) {
	return crmRequest({
		endpoint: 'orders.create',
		path: '/public/storefront/orders',
		method: 'POST',
		body,
		idempotencyKey,
		schema: s.submitOrderResponse,
		requestId,
	});
}

export function fetchOrder(orderId: string, requestId?: string) {
	return crmRequest({
		endpoint: 'orders.get',
		path: `/public/storefront/orders/${encodeURIComponent(orderId)}`,
		schema: s.orderResponse,
		requestId,
	});
}

export function fetchUpsellOffers(orderId: string, requestId?: string) {
	return crmRequest({
		endpoint: 'orders.upsell-offers',
		path: `/public/storefront/orders/${encodeURIComponent(orderId)}/upsell-offers`,
		schema: s.upsellOffersResponse,
		requestId,
	});
}

/**
 * Accepts a post-purchase upsell.
 *
 * Takes an idempotency key for the same reason order creation does: this modifies a real
 * order's contents and total, and applying it twice ships twice.
 */
export function applyUpsell(orderId: string, offerId: number, idempotencyKey: string, requestId?: string) {
	return crmRequest({
		endpoint: 'orders.upsell',
		path: `/public/storefront/orders/${encodeURIComponent(orderId)}/upsell`,
		method: 'POST',
		body: {offer_id: offerId},
		idempotencyKey,
		schema: s.applyUpsellResponse,
		requestId,
	});
}

/**
 * Records an abandoned cart.
 *
 * Not retried, and not idempotent: the worst outcome of losing one is a marketing email
 * that does not get sent, while a duplicate is a customer emailed twice about the same
 * cart. Given that trade-off, one attempt is right.
 */
export function recordAbandonedCart(body: unknown, requestId?: string) {
	return crmRequest({
		endpoint: 'shop.abandoned-cart',
		path: '/public/storefront/shop/abandoned-cart',
		method: 'POST',
		body,
		schema: s.acknowledgementResponse,
		requestId,
	});
}

export type ContactMessage = {
	shopSlug: string;
	name: string;
	email: string;
	message: string;
	/** Honeypot. A bot fills it; a human never sees it. */
	companyName?: string;
};

export function submitContactMessage(message: ContactMessage, requestId?: string) {
	return crmRequest({
		endpoint: 'shop.contact',
		path: '/public/storefront/shop/contact',
		method: 'POST',
		body: {
			shop_slug: message.shopSlug,
			name: message.name,
			email: message.email,
			message: message.message,
			companyName: message.companyName ?? '',
		},
		schema: s.acknowledgementResponse,
		requestId,
	});
}

// ── Landing pages ────────────────────────────────────────────────────────────────

export type LandingResolveOptions = {
	slug: string;
	market?: string | undefined;
	/**
	 * Suppresses the CRM's visit counter. Set for the always-on preview host, so internal
	 * traffic does not inflate a landing page's conversion denominator.
	 */
	preview?: boolean;
	/**
	 * Counts the visit against the A/B parent. The first resolve only reads the test
	 * configuration; this one is issued after a variant has been assigned.
	 */
	abRender?: boolean;
	requestId?: string | undefined;
};

export function resolveLandingPage(options: LandingResolveOptions) {
	return crmRequest({
		endpoint: 'landing.resolve',
		path: '/public/storefront/resolve',
		query: {
			slug: options.slug,
			market: options.market,
			preview: options.preview ? '1' : undefined,
			ab_render: options.abRender ? '1' : undefined,
		},
		schema: s.landingBundleResponse,
		requestId: options.requestId,
	});
}
