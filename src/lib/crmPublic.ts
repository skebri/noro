import {IDEMPOTENCY_HEADER} from './idempotency';

/**
 * The storefront's own API, called from the browser.
 *
 * Every function here is a same-origin `fetch` to `/api/v1/shop/*`, the server boundary in
 * `src/app/api/v1/shop`. Each route forwards to exactly one CRM endpoint through the adapter
 * in `src/server/integrations/crm` — with a timeout, bounded retries, a circuit breaker and a
 * validated response — and answers in the shape the CRM answers, so the components that
 * consume these calls did not change when the browser stopped talking to `crm.noro.rs`.
 *
 * Nothing that looks like a price ever leaves the browser. `priceCart` and `submitOrder` send
 * product identity and quantity; the server refuses a body that carries an amount.
 *
 * Reads return `null` on failure rather than throwing, because every caller has a static
 * fallback and renders it — that behaviour is load-bearing for a CRM outage (see the
 * fallback copy in `lib/products.ts` and `lib/homeContent.ts`). Writes throw, because a
 * customer must be told that an order did not go through.
 */

export const SHOP_API = '/api/v1/shop';

type Query = Record<string, string | number | boolean | null | undefined>;

function queryString(params: Query): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value != null && value !== '') search.set(key, String(value));
	}
	const s = search.toString();
	return s ? `?${s}` : '';
}

async function read(path: string, params: Query = {}): Promise<any> {
	try {
		const response = await fetch(`${SHOP_API}/${path}${queryString(params)}`, {cache: 'no-store'});
		if (!response.ok) return null;
		return await response.json();
	} catch {
		return null;
	}
}

/** Why an order or a coupon did not go through, in the customer's language. */
export class ShopApiError extends Error {
	readonly status: number;
	readonly code: string;
	constructor(message: string, status: number, code: string) {
		super(message);
		this.name = 'ShopApiError';
		this.status = status;
		this.code = code;
	}
}

const CUSTOMER_MESSAGES: Record<string, string> = {
	crm_unavailable: 'Sistem za porudžbine trenutno nije dostupan. Pokušaj ponovo za nekoliko sekundi — tvoja korpa je sačuvana.',
	crm_contract_error: 'Došlo je do greške na našoj strani. Pokušaj ponovo ili nam piši na podrska@noro.rs.',
	internal_error: 'Došlo je do greške na našoj strani. Pokušaj ponovo ili nam piši na podrska@noro.rs.',
	invalid_request: 'Proveri unete podatke i pokušaj ponovo.',
	idempotency_key_required: 'Osveži stranicu i pokušaj ponovo.',
};

async function write(path: string, body: unknown, headers: Record<string, string> = {}): Promise<any> {
	let response: Response;
	try {
		response = await fetch(`${SHOP_API}/${path}`, {
			method: 'POST',
			headers: {'Content-Type': 'application/json', ...headers},
			body: JSON.stringify(body),
		});
	} catch {
		throw new ShopApiError('Nema veze sa serverom. Proveri internet konekciju i pokušaj ponovo.', 0, 'network');
	}
	const data = await response.json().catch(() => ({}));
	if (!response.ok) {
		const code = typeof data?.error === 'string' ? data.error : 'internal_error';
		throw new ShopApiError(CUSTOMER_MESSAGES[code] || CUSTOMER_MESSAGES.internal_error!, response.status, code);
	}
	return data;
}

/** Shop configuration: market, tracking ids, upsell rules and CMS content blobs. */
export const resolveShop = () => read('resolve');
export const shopCatalog = (params: {collection?: string} = {}) => read('catalog', params);
export const shopProduct = (params: {handle: string}) => read('product', params);
export const shopBlog = (params: {handle?: string} = {}) => read('blog', params);

export type CartItemRef = {handle: string; variant_id?: string | number | null; qty: number};

/**
 * Prices a cart.
 *
 * The server computes every amount from its own catalog — variants, quantity tiers, bundle
 * explosion and the coupon. The browser sends identity and quantity, and nothing that looks
 * like a price. Returns `null` when the price could not be obtained; the caller falls back to
 * the amounts quoted at add-to-cart time until the next successful reprice.
 */
export async function priceCart(payload: {coupon_code?: string | null; items: CartItemRef[]}): Promise<any> {
	try {
		const response = await fetch(`${SHOP_API}/price-cart`, {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({coupon_code: payload.coupon_code || undefined, items: payload.items}),
			cache: 'no-store',
		});
		if (!response.ok) return null;
		return await response.json();
	} catch {
		return null;
	}
}

/**
 * Records an abandoned cart.
 *
 * Fire and forget, with `keepalive` so it survives the navigation that usually triggers it.
 * Failures are swallowed on purpose: this is a marketing signal, and a customer must never
 * see a checkout error because a remarketing capture did not land.
 */
export function recordAbandoned(payload: {
	token: string;
	customer: {first_name?: string; last_name?: string; email?: string; phone?: string};
	items: CartItemRef[];
}): void {
	try {
		fetch(`${SHOP_API}/abandoned-cart`, {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify(payload),
			keepalive: true,
		}).catch(() => {});
	} catch {
		// `fetch` itself can throw synchronously if the page is being torn down.
	}
}

export type ShopOrderPayload = {
	source?: 'shop';
	coupon_code?: string | null;
	companyName?: string;
	cart_token?: string | null;
	landing_page_url?: string | null;
	attribution?: Record<string, unknown>;
	customer: {first_name: string; last_name?: string; email?: string; phone: string; address: string; city: string; zip?: string; postal_code?: string};
	items: CartItemRef[];
};

export type LandingOrderPayload = {
	lp_id: number | string;
	market_code?: string | null;
	tier_index: number;
	coupon_code?: string | null;
	companyName?: string;
	landing_page_url?: string | null;
	attribution?: Record<string, unknown>;
	customer: ShopOrderPayload['customer'];
};

export type OrderResult = {
	ok: true;
	internal_order_id?: string | null;
	total?: number | null;
	currency?: string | null;
	items?: {id?: string | null; name?: string | null; price?: number | null; quantity?: number | null}[];
};

/**
 * Submits an order.
 *
 * `idempotencyKey` identifies the logical attempt, so a retry after a timeout cannot create
 * a second order. The caller holds it stable across retries and mints a new one only for a
 * genuinely new attempt. Required: the server refuses a submission without one.
 *
 * The order endpoint answers `{ok: false, error}` with a 200 status for a refusal the CRM
 * decided (an expired coupon, a missing field), so success is checked on the flag and not on
 * the status alone. Transport and server failures throw a `ShopApiError` whose message is
 * safe to show the customer.
 */
export async function submitOrder(payload: ShopOrderPayload | LandingOrderPayload, idempotencyKey: string): Promise<OrderResult> {
	const data = await write('orders', payload, {[IDEMPOTENCY_HEADER]: idempotencyKey});
	if (!data?.ok) throw new ShopApiError(data?.error || 'Porudžbina nije prošla. Pokušaj ponovo.', 200, 'order_rejected');
	return data as OrderResult;
}

export async function submitContact(payload: {name: string; email: string; message: string; companyName?: string}): Promise<void> {
	const data = await write('contact', payload);
	if (!data?.ok) throw new ShopApiError(data?.error || 'Slanje nije uspelo, pokušaj ponovo.', 200, 'contact_rejected');
}

/** Order lookup for the thank-you page. `null` when the order is unknown or unreachable. */
export const fetchOrderSummary = (oid: string) => read(`orders/${encodeURIComponent(oid)}`);
export const fetchOrderUpsellOffers = (oid: string) => read(`orders/${encodeURIComponent(oid)}/upsell-offers`);

export async function applyOrderUpsell(oid: string, offerId: number, idempotencyKey: string): Promise<any> {
	try {
		const response = await fetch(`${SHOP_API}/orders/${encodeURIComponent(oid)}/upsell`, {
			method: 'POST',
			headers: {'Content-Type': 'application/json', [IDEMPOTENCY_HEADER]: idempotencyKey},
			body: JSON.stringify({offer_id: offerId}),
		});
		const data = await response.json().catch(() => null);
		if (!response.ok || !data?.ok) return null;
		return data;
	} catch {
		return null;
	}
}
