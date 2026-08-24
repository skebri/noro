/**
 * Klaviyo onsite tracking — the browser half of the Klaviyo integration.
 *
 * The CRM owns the server half: it sends `Placed Order` (and the abandoned-checkout event)
 * with its private key after it creates the order (`docs/architecture/14-crm-current-state.md`
 * §W). The storefront must never hold that key. What the browser contributes is what a Shopify
 * store's Klaviyo app contributes onsite: identifying the visitor, and the behaviour events —
 * `Viewed Product`, `Added to Cart`, `Started Checkout` — that drive browse-abandonment and
 * cart-abandonment flows. Names and properties follow Klaviyo's documented Shopify shapes so
 * the flows and segments an operator already has keep working.
 *
 * Loading is by public company (site) id only. It comes from `NEXT_PUBLIC_KLAVIYO_COMPANY_ID`
 * or, when the CRM supplies one in its tracking config, `tracking.klaviyo_company_id`. With
 * neither set, calls are held in a bounded in-memory queue and never reach the page.
 *
 * The queue: Klaviyo's script drains `window._klOnsite` on load, so pushing there before the
 * script arrives is the documented way to call it early. No event is lost to load order.
 */

declare global {
	interface Window {
		_klOnsite?: unknown[][];
		klaviyo?: unknown;
	}
}

let companyId: string | null = null;

/**
 * Calls made before the site id is known. The id arrives with the CRM's tracking config after
 * hydration, and a product page's `Viewed Product` can fire before that answer lands; holding
 * the call here and replaying it once configured is what keeps the event. Bounded, and dropped
 * on a page that never configures Klaviyo.
 */
const PENDING_LIMIT = 50;
let pending: unknown[][] = [];

function onsiteQueue(): unknown[][] {
	window._klOnsite = window._klOnsite || [];
	return window._klOnsite;
}

/** Set by the tracking component once the site id is known. Replays anything queued before it. */
export function configureKlaviyo(id: string | null | undefined): void {
	companyId = id?.trim() || null;
	if (companyId && pending.length && typeof window !== 'undefined') {
		const replay = pending;
		pending = [];
		onsiteQueue().push(...replay);
	}
}

export function klaviyoCompanyId(): string | null {
	return companyId;
}

export function klaviyoScriptUrl(id: string): string {
	return `https://static.klaviyo.com/onsite/js/${encodeURIComponent(id)}/klaviyo.js`;
}

/** Where a call goes: Klaviyo's own queue once configured, the holding queue until then. */
function queue(): unknown[][] | null {
	if (typeof window === 'undefined') return null;
	if (companyId) return onsiteQueue();
	if (pending.length >= PENDING_LIMIT) pending.shift();
	return pending;
}

export type KlaviyoProfile = {
	email?: string | null;
	phone?: string | null;
	firstName?: string | null;
	lastName?: string | null;
	city?: string | null;
	country?: string | null;
};

/** Attaches the visitor's identity so their events land on a profile. Requires email or phone. */
export function klaviyoIdentify(profile: KlaviyoProfile): void {
	const q = queue();
	if (!q) return;
	const email = profile.email?.trim();
	const phone = profile.phone?.trim();
	if (!email && !phone) return;
	const payload: Record<string, string> = {};
	if (email) payload.$email = email;
	if (phone) payload.$phone_number = phone;
	if (profile.firstName?.trim()) payload.$first_name = profile.firstName.trim();
	if (profile.lastName?.trim()) payload.$last_name = profile.lastName.trim();
	if (profile.city?.trim()) payload.$city = profile.city.trim();
	if (profile.country?.trim()) payload.$country = profile.country.trim();
	q.push(['identify', payload]);
}

export type KlaviyoItem = {
	ProductID: string;
	SKU?: string | null;
	ProductName: string;
	Quantity: number;
	ItemPrice: number;
	RowTotal: number;
	ProductURL: string;
	ImageURL?: string | null;
	ProductCategories?: string[];
};

export function klaviyoTrack(event: string, properties: Record<string, unknown>): void {
	queue()?.push(['track', event, properties]);
}

/** Klaviyo's "recently viewed" feed, alongside the `Viewed Product` event. */
export function klaviyoTrackViewedItem(item: {Title: string; ItemId: string; Categories?: string[]; ImageUrl?: string | null; Url: string; Metadata?: Record<string, unknown>}): void {
	queue()?.push(['trackViewedItem', item]);
}

/** `Viewed Product`, in the property shape Klaviyo's Shopify integration sends. */
export function klaviyoViewedProduct(product: {handle: string; name: string; price: number; compareAt?: number | null; image?: string | null; url: string; categories?: string[]}): void {
	klaviyoTrack('Viewed Product', {
		ProductName: product.name,
		ProductID: product.handle,
		SKU: product.handle,
		Categories: product.categories ?? [],
		ImageURL: product.image ?? null,
		URL: product.url,
		Brand: 'Noro',
		Price: product.price,
		CompareAtPrice: product.compareAt ?? null,
	});
	klaviyoTrackViewedItem({
		Title: product.name,
		ItemId: product.handle,
		Categories: product.categories ?? [],
		ImageUrl: product.image ?? null,
		Url: product.url,
		Metadata: {Brand: 'Noro', Price: product.price, CompareAtPrice: product.compareAt ?? null},
	});
}

/** `Added to Cart`: the item just added plus the whole cart, so the abandoned-cart flow has both. */
export function klaviyoAddedToCart(added: KlaviyoItem, cart: {items: KlaviyoItem[]; value: number; checkoutUrl: string}): void {
	klaviyoTrack('Added to Cart', {
		$value: cart.value,
		AddedItemProductName: added.ProductName,
		AddedItemProductID: added.ProductID,
		AddedItemSKU: added.SKU ?? added.ProductID,
		AddedItemCategories: added.ProductCategories ?? [],
		AddedItemImageURL: added.ImageURL ?? null,
		AddedItemURL: added.ProductURL,
		AddedItemPrice: added.ItemPrice,
		AddedItemQuantity: added.Quantity,
		ItemNames: cart.items.map(i => i.ProductName),
		CheckoutURL: cart.checkoutUrl,
		Items: cart.items,
	});
}

/** `Started Checkout`, with a stable `$event_id` so a reload of the checkout is one event. */
export function klaviyoStartedCheckout(cart: {eventId: string; items: KlaviyoItem[]; value: number; checkoutUrl: string; currency: string}): void {
	klaviyoTrack('Started Checkout', {
		$event_id: cart.eventId,
		$value: cart.value,
		Currency: cart.currency,
		ItemNames: cart.items.map(i => i.ProductName),
		CheckoutURL: cart.checkoutUrl,
		Categories: [...new Set(cart.items.flatMap(i => i.ProductCategories ?? []))],
		Items: cart.items,
	});
}
