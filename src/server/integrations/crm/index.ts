/**
 * The CRM adapter.
 *
 * Import from here, never from the files inside. The point of the boundary is that Phase 3
 * can replace `endpoints.ts` with Postgres queries one endpoint at a time without any
 * caller noticing, and a caller reaching into `client.ts` for `crmRequest` would defeat
 * that by inventing a fifteenth endpoint outside the inventory.
 */

export {crmCircuitState, resetCrmCircuits} from './client';
export type {ContactMessage, LandingResolveOptions, PriceCartRequest, ShopScope} from './endpoints';
export {
	applyUpsell,
	fetchBlogIndex,
	fetchBlogPost,
	fetchCatalog,
	fetchOrder,
	fetchPage,
	fetchProduct,
	fetchReviews,
	fetchShopConfig,
	fetchUpsellOffers,
	priceCart,
	recordAbandonedCart,
	resolveLandingPage,
	submitContactMessage,
	submitOrder,
} from './endpoints';
export {CrmError, type CrmErrorKind, isCrmError, isCrmNotFound} from './errors';
export {
	CRM_MARKET_CODES,
	type CrmMarketCode,
	countryForCrmMarketCode,
	crmMarketCodeForCountry,
	isCrmMarketCode,
	seededCurrencyForCrmMarket,
} from './market-codes';
export {shopSlugForMarket} from './shops';
export type {
	CatalogProduct,
	LandingBundle,
	OrderSummary,
	PriceCartResponse,
	ProductDetail,
	ShopResolveResponse,
} from './schemas';
