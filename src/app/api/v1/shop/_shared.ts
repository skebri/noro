import 'server-only';

import {type NextRequest} from 'next/server';
import {z} from 'zod';

import {
	COUNTRY_COOKIE,
	LOCALE_COOKIE,
	MARKET_COOKIE,
	REQUEST_ID_HEADER,
	resolveMarket,
} from '@/modules/markets';
import {isCrmError, shopSlugForMarket, type ShopScope} from '@/server/integrations/crm';
import {logger} from '@/server/logging';
import {reportError} from '@/server/observability';

/**
 * The storefront's own API — the server boundary between the browser and the CRM.
 *
 * Every `/api/v1/shop/*` route is a thin, same-origin front for one CRM endpoint. The browser
 * used to call `crm.noro.rs` directly for the catalogue, the cart price, the order and the
 * thank-you page; that meant no timeout, no retry, no circuit breaker, no response validation,
 * a CRM hostname baked into the bundle, and a future CRM credential with nowhere to live but
 * JavaScript. Routing the same calls through here gives every one of them the adapter in
 * `src/server/integrations/crm` — and keeps the response shapes the storefront already
 * consumes, so the cart, the checkout and the thank-you page did not have to change their
 * contracts to gain the boundary.
 *
 * What this is **not**: a pricing engine. Prices, coupons, tiers and totals are still decided
 * by the CRM (`docs/architecture/14-crm-current-state.md`), and nothing here reads an amount
 * from the browser. The request schemas below carry identity and quantity only.
 *
 * `src/proxy.ts` excludes `/api/` from its matcher, so the market headers it sets on page
 * requests are not present here. The market is resolved the same way — same pure function,
 * same cookies — so a route and the page that called it cannot disagree about the market.
 */

/** Correlation id: reused when the browser or an upstream already assigned one. */
export function requestIdOf(request: Request): string {
	return request.headers.get(REQUEST_ID_HEADER) || crypto.randomUUID();
}

/** Which shop and market a request is for, resolved from host and cookies exactly as pages do. */
export function shopScopeOf(request: NextRequest, requestId: string): ShopScope & {market: string} {
	const resolved = resolveMarket({
		host: request.headers.get('host'),
		pathname: request.nextUrl.pathname,
		cookies: {
			market: request.cookies.get(MARKET_COOKIE)?.value,
			country: request.cookies.get(COUNTRY_COOKIE)?.value,
			locale: request.cookies.get(LOCALE_COOKIE)?.value,
		},
		acceptLanguage: request.headers.get('accept-language'),
	});
	return {shopSlug: shopSlugForMarket(resolved.market), market: resolved.market, requestId};
}

type JsonInit = {status?: number; cache?: 'no-store' | 'short'; headers?: Record<string, string>};

/**
 * `cache: 'short'` is for catalogue-shaped reads: a minute at the CDN edge with a long
 * stale-while-revalidate, so a burst of homepage traffic costs the CRM one request rather than
 * three per visitor. Anything about a cart, an order or a customer is `no-store`.
 */
export function json(body: unknown, requestId: string, init: JsonInit = {}): Response {
	return Response.json(body, {
		status: init.status ?? 200,
		headers: {
			[REQUEST_ID_HEADER]: requestId,
			'cache-control': init.cache === 'short' ? 'public, s-maxage=60, stale-while-revalidate=600' : 'no-store',
			...init.headers,
		},
	});
}

export const MAX_BODY_BYTES = 64 * 1024;

export type ParsedBody<T> = {ok: true; body: T} | {ok: false; response: Response};

/** Reads and validates a JSON body. Every refusal is a JSON envelope, never a framework 500. */
export async function parseBody<TSchema extends z.ZodTypeAny>(
	request: Request,
	schema: TSchema,
	requestId: string,
): Promise<ParsedBody<z.infer<TSchema>>> {
	const declared = Number(request.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
		return {ok: false, response: json({ok: false, error: 'payload_too_large'}, requestId, {status: 413})};
	}
	let raw: string;
	try {
		raw = await request.text();
	} catch {
		return {ok: false, response: json({ok: false, error: 'malformed_request'}, requestId, {status: 400})};
	}
	if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
		return {ok: false, response: json({ok: false, error: 'payload_too_large'}, requestId, {status: 413})};
	}
	let parsed: unknown;
	try {
		parsed = raw ? JSON.parse(raw) : {};
	} catch {
		return {ok: false, response: json({ok: false, error: 'malformed_request'}, requestId, {status: 400})};
	}
	const result = schema.safeParse(parsed);
	if (!result.success) {
		// Paths and codes only — never the submitted values, which on the order route are a
		// customer's name, phone and address.
		const issues = result.error.issues.slice(0, 20).map(issue => ({path: issue.path.join('.'), code: issue.code}));
		return {ok: false, response: json({ok: false, error: 'invalid_request', issues}, requestId, {status: 422})};
	}
	return {ok: true, body: result.data};
}

/**
 * Maps an adapter failure onto an HTTP answer the browser code already knows how to handle.
 *
 * `not_found` is a normal answer (404, no report). A transient failure is a 503 with
 * `Retry-After`, so a client that retries does so politely. Anything else is the CRM
 * contract changing under us, reported at error severity because it will not fix itself.
 */
export function crmFailure(error: unknown, requestId: string, endpoint: string): Response {
	const log = logger.child({scope: 'shop-api', requestId, endpoint});
	if (isCrmError(error)) {
		switch (error.kind) {
			case 'not_found':
				return json({ok: false, error: 'not_found'}, requestId, {status: 404});
			case 'bad_request':
				log.warn('CRM refused the request', {status: error.status});
				return json({ok: false, error: 'bad_request'}, requestId, {status: 400});
			case 'unavailable': {
				log.warn('CRM unavailable', {attempts: error.attempts, status: error.status});
				const retryAfter = Math.max(1, Math.min(30, Math.ceil((error.retryAfterMs ?? 2000) / 1000)));
				return json({ok: false, error: 'crm_unavailable'}, requestId, {
					status: 503,
					headers: {'retry-after': String(retryAfter)},
				});
			}
			case 'unauthorized':
			case 'invalid_response':
				reportError('CRM contract failure behind the storefront API', error, {
					requestId,
					endpoint,
					tags: {integration: 'crm', endpoint, kind: error.kind},
				});
				return json({ok: false, error: 'crm_contract_error'}, requestId, {status: 502});
		}
	}
	reportError('unexpected failure in the storefront API', error, {requestId, endpoint, tags: {endpoint}});
	return json({ok: false, error: 'internal_error'}, requestId, {status: 500});
}

// ── Request schemas ─────────────────────────────────────────────────────────────
//
// Identity and quantity only. There is deliberately no field for a price, a total, a
// currency or a discount amount; a body that carries one is refused by `.strict()` rather
// than silently stripped, so a client that believes it is sending a price finds out.

const handle = z.string().trim().min(1).max(120);
const variantId = z.union([z.string().max(40), z.number().int().nonnegative()]).nullish();

export const cartItemSchema = z
	.object({
		handle,
		variant_id: variantId,
		qty: z.number().int().min(1).max(100),
	})
	.strict();

export const priceCartSchema = z
	.object({
		coupon_code: z.string().trim().max(80).nullish(),
		items: z.array(cartItemSchema).min(1).max(50),
	})
	.strict();

/** What the order route accepts from the browser. Mirrors the two live CRM payload shapes. */
const customerSchema = z
	.object({
		first_name: z.string().trim().min(1).max(100),
		last_name: z.string().trim().max(100).default(''),
		email: z.string().trim().max(320).default(''),
		phone: z.string().trim().min(5).max(40),
		address: z.string().trim().min(1).max(300),
		city: z.string().trim().min(1).max(120),
		zip: z.string().trim().max(20).default(''),
		postal_code: z.string().trim().max(20).optional(),
	})
	.strict();

/**
 * Attribution is free-form marketing data; it never decides anything about money or routing.
 * Flat keys plus the two touch records (`first_touch`, `last_touch`), one level deep.
 */
const attributionValue = z.union([z.string().max(2000), z.number(), z.boolean(), z.null()]);
const attributionSchema = z.record(z.union([attributionValue, z.record(attributionValue)])).optional();

export const shopOrderSchema = z
	.object({
		source: z.literal('shop').default('shop'),
		coupon_code: z.string().trim().max(80).nullish(),
		companyName: z.string().max(200).default(''),
		cart_token: z.string().max(80).nullish(),
		landing_page_url: z.string().max(2000).nullish(),
		attribution: attributionSchema,
		customer: customerSchema,
		items: z.array(cartItemSchema).min(1).max(50),
	})
	.strict();

export const landingOrderSchema = z
	.object({
		lp_id: z.union([z.number().int(), z.string().max(40)]),
		/**
		 * The landing page's market, from its CRM bundle. Identity, not money: the CRM prices
		 * the tier from its own `(landing page, market)` configuration and refuses a market the
		 * page is not published in. Without it a Montenegro landing page served from a Serbian
		 * host would be priced as Serbia.
		 */
		market_code: z.string().trim().min(2).max(3).regex(/^[A-Za-z]+$/).optional(),
		tier_index: z.number().int().min(0).max(20),
		coupon_code: z.string().trim().max(80).nullish(),
		companyName: z.string().max(200).default(''),
		landing_page_url: z.string().max(2000).nullish(),
		attribution: attributionSchema,
		customer: customerSchema,
	})
	.strict();

export const orderSchema = z.union([shopOrderSchema, landingOrderSchema]);

export const contactSchema = z
	.object({
		name: z.string().trim().min(1).max(200),
		email: z.string().trim().email().max(320),
		message: z.string().trim().min(1).max(5000),
		companyName: z.string().max(200).default(''),
	})
	.strict();

export const abandonedCartSchema = z
	.object({
		token: z.string().trim().min(1).max(80),
		customer: z
			.object({
				first_name: z.string().trim().max(100).default(''),
				last_name: z.string().trim().max(100).default(''),
				email: z.string().trim().max(320).default(''),
				phone: z.string().trim().max(40).default(''),
			})
			.strict(),
		items: z.array(cartItemSchema).max(50).default([]),
	})
	.strict();

export const upsellSchema = z.object({offer_id: z.number().int()}).strict();

/**
 * The client address and user agent, forwarded inside the order's attribution for the CRM's
 * server-side conversion events. Meta's Conversions API scores a `Purchase` without
 * `client_ip_address` and `client_user_agent` as low quality; the CRM cannot see either once
 * the browser stops calling it directly, so the storefront passes them along.
 */
export function clientContext(request: Request): {client_ip: string | null; user_agent: string | null} {
	const forwarded = request.headers.get('x-forwarded-for');
	const client_ip = forwarded ? forwarded.split(',')[0]!.trim() || null : request.headers.get('x-real-ip');
	return {client_ip, user_agent: request.headers.get('user-agent')};
}

/** The idempotency key the browser minted for a write that must not happen twice. */
export function idempotencyKeyOf(request: Request): string | null {
	const key = request.headers.get('idempotency-key')?.trim() ?? '';
	return key.length >= 8 && key.length <= 128 ? key : null;
}
