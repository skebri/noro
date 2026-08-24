import {CRM_PUBLIC_BASE} from './env.public';
import {IDEMPOTENCY_HEADER} from './idempotency';

/**
 * The CRM, called from the browser.
 *
 * **This file is scheduled for deletion.** Every function in it is a fetch issued from a
 * Client Component, and each one becomes a Server Action or a Route Handler in Phase 2 —
 * at which point the browser stops talking to `crm.noro.rs` entirely and this module goes
 * away. Server-side reads already go through `src/server/integrations/crm` and the domain
 * repositories in `src/modules/*`; nothing new should be added here.
 *
 * What it does buy now is the end of the divergence it replaces. `lib/shopApi.ts` and
 * `lib/crmApi.ts` each computed their own base URL, and because there were two expressions
 * to keep in step, one of them drifted: `shopApi.ts` hardcoded `https://crm.noro.rs/api`
 * for every non-localhost hostname, so no deployed environment could be pointed anywhere
 * else, and nobody noticed because the other file looked correct. There is now one base URL,
 * validated at build time in `env.public.ts`, in one file.
 *
 * Responses are deliberately untyped. Validating them here would mean shipping zod to the
 * browser to check payloads that are about to stop being fetched in the browser at all; the
 * schemas that matter live server-side in `src/server/integrations/crm/schemas.ts`, where
 * they cost nothing and where these calls are heading.
 */

const SHOP_API = `${CRM_PUBLIC_BASE}/public/storefront/shop`;

type Query = Record<string, string | number | boolean | null | undefined>;

function queryString(params: Query): string {
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params)) {
		if (value != null && value !== '') search.set(key, String(value));
	}
	return search.toString();
}

async function read(path: string, params: Query): Promise<any> {
	const response = await fetch(`${SHOP_API}/${path}?${queryString(params)}`, {cache: 'no-store'});
	// `null` rather than a throw: every caller of these reads has a static fallback and
	// renders it on failure. That behaviour is load-bearing — see the fallback copy in
	// `lib/products.ts` and `lib/homeContent.ts`.
	if (!response.ok) return null;
	return response.json();
}

export type ShopRef = {slug?: string; hostname?: string; market?: string};

export const resolveShop = (ref: ShopRef) => read('resolve', ref);
export const shopCatalog = (ref: ShopRef & {collection?: string}) => read('catalog', ref);
export const shopProduct = (ref: ShopRef & {handle: string}) => read('product', ref);
export const shopReviews = (ref: ShopRef & {product?: string; limit?: number}) => read('reviews', ref);
export const shopBlog = (ref: ShopRef & {handle?: string}) => read('blog', ref);

/**
 * Prices a cart.
 *
 * The server computes every amount from its own catalog — variants, quantity tiers, bundle
 * explosion and the coupon. The browser sends identity and quantity, and nothing that looks
 * like a price.
 */
export async function priceCart(payload: {
	market_code?: string;
	coupon_code?: string;
	items: {handle: string; variant_id?: string | null; qty: number}[];
}): Promise<any> {
	const response = await fetch(`${SHOP_API}/price-cart`, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify(payload),
		cache: 'no-store',
	});
	if (!response.ok) return null;
	return response.json();
}

/**
 * Records an abandoned cart.
 *
 * Fire and forget, with `keepalive` so it survives the navigation that usually triggers it.
 * Failures are swallowed on purpose: this is a marketing signal, and a customer must never
 * see a checkout error because a remarketing capture did not land.
 */
export function recordAbandoned(payload: unknown): void {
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

/**
 * Submits an order.
 *
 * `idempotencyKey` identifies the logical attempt, so a retry after a timeout cannot create
 * a second order. The caller holds it stable across retries and mints a new one only for a
 * genuinely new attempt. Sent as a header so a CRM that does not read it yet is unaffected.
 *
 * The order endpoint answers `{ok: false}` with a 200 status, so success is checked on the
 * flag and not on the status alone.
 */
export async function submitOrder(payload: unknown, idempotencyKey?: string): Promise<any> {
	const headers: Record<string, string> = {'Content-Type': 'application/json'};
	if (idempotencyKey) headers[IDEMPOTENCY_HEADER] = idempotencyKey;

	const response = await fetch(`${CRM_PUBLIC_BASE}/public/storefront/orders`, {
		method: 'POST',
		headers,
		body: JSON.stringify(payload),
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok || !data.ok) throw new Error(data.error || 'Order failed');
	return data;
}

export async function submitContact(payload: {
	shop_slug: string;
	name: string;
	email: string;
	message: string;
	companyName?: string;
}): Promise<void> {
	const response = await fetch(`${SHOP_API}/contact`, {
		method: 'POST',
		headers: {'Content-Type': 'application/json'},
		body: JSON.stringify(payload),
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok || !data.ok) throw new Error(data.error || 'Slanje nije uspelo, pokušaj ponovo.');
}

export {CRM_PUBLIC_BASE};
