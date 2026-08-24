import {type NextRequest} from 'next/server';

import {submitOrder} from '@/server/integrations/crm';
import {logger} from '@/server/logging';

import {clientContext, crmFailure, idempotencyKeyOf, json, orderSchema, parseBody, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Creates an order in the CRM on the customer's behalf.
 *
 * This is the storefront's order path: `/checkouts` and the landing-page funnel both post
 * here, and this handler forwards the same payload shape the CRM's `POST /public/storefront/
 * orders` already accepts — `items[]` for the shop, `lp_id` + `tier_index` for a landing page —
 * through the adapter, so the call gets a timeout, a bounded retry keyed on the idempotency
 * key, a circuit breaker, and a validated response.
 *
 * The idempotency key is **required**. The browser mints one per checkout attempt and reuses
 * it on every retry of that attempt, which is what lets a timeout be retried without a second
 * delivery; a request without one is refused rather than accepted once and unsafe thereafter.
 * The CRM enforces the key behind `STOREFRONT_PUBLIC_IDEMPOTENCY` — see
 * `docs/architecture/14-crm-current-state.md` §O–P — and the storefront sends it regardless so
 * the day that flag is on, nothing here changes.
 *
 * What the server adds: the resolved market (never trusted from the body), the shop slug, and
 * the client address and user agent inside `attribution`, for the CRM's Conversions API
 * events. What the server never adds: a price. The CRM prices every order from its own
 * catalogue, and an amount in this body is refused by the schema.
 */
export async function POST(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const log = logger.child({scope: 'shop-api', endpoint: 'orders.create', requestId});

	const idempotencyKey = idempotencyKeyOf(request);
	if (!idempotencyKey) return json({ok: false, error: 'idempotency_key_required'}, requestId, {status: 400});

	const parsed = await parseBody(request, orderSchema, requestId);
	if (!parsed.ok) return parsed.response;
	const body = parsed.body;
	const scope = shopScopeOf(request, requestId);

	// The honeypot is answered exactly as the CRM answers it — success and no order — so a bot
	// cannot tell it was caught, and no request reaches the CRM.
	if (body.companyName.trim()) {
		log.info('order honeypot tripped');
		return json({ok: true}, requestId);
	}

	const attribution = {...(body.attribution ?? {}), ...clientContext(request), request_id: requestId};
	const payload =
		'items' in body
			? {
					shop_slug: scope.shopSlug,
					source: 'shop',
					market_code: scope.market,
					coupon_code: body.coupon_code || undefined,
					companyName: '',
					cart_token: body.cart_token ?? undefined,
					landing_page_url: body.landing_page_url ?? undefined,
					attribution,
					customer: body.customer,
					items: body.items.map(item => ({handle: item.handle, variant_id: item.variant_id ?? null, qty: item.qty})),
				}
			: {
					lp_id: body.lp_id,
					market_code: body.market_code?.toUpperCase() || scope.market,
					tier_index: body.tier_index,
					coupon_code: body.coupon_code ?? null,
					landing_page_url: body.landing_page_url ?? undefined,
					companyName: '',
					customer: body.customer,
					attribution,
				};

	try {
		const result = await submitOrder(payload, idempotencyKey, requestId);
		if (!result.ok) {
			// The CRM's own refusal — a coupon that expired, an empty cart, a missing field. Its
			// message is customer-facing Serbian copy and is passed through as before.
			log.warn('CRM refused the order', {reason: result.error ?? null});
			return json({ok: false, error: result.error || 'order_rejected'}, requestId, {status: 200});
		}
		log.info('order created', {orderId: result.internal_order_id ?? null, source: 'items' in body ? 'shop' : 'landing_page'});
		return json(
			{ok: true, internal_order_id: result.internal_order_id, total: result.total, currency: result.currency, items: result.items ?? []},
			requestId,
		);
	} catch (error) {
		return crmFailure(error, requestId, 'orders.create');
	}
}
