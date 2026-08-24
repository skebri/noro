import {type NextRequest} from 'next/server';

import {recordAbandonedCart} from '@/server/integrations/crm';
import {logger} from '@/server/logging';

import {abandonedCartSchema, json, parseBody, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Records an abandoned cart for remarketing.
 *
 * A marketing signal, so it is never allowed to fail loudly: whatever the CRM answers, the
 * browser gets `{ok: true}`. The value of the cart is deliberately not sent — the CRM used to
 * accept a client-supplied `unit_price` here (§V.13 in the CRM audit) and the storefront
 * declines to feed it one; the CRM has the handles and quantities to price it itself.
 */
export async function POST(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const parsed = await parseBody(request, abandonedCartSchema, requestId);
	if (!parsed.ok) return parsed.response;
	const scope = shopScopeOf(request, requestId);
	try {
		await recordAbandonedCart(
			{
				token: parsed.body.token,
				shop_slug: scope.shopSlug,
				market_code: scope.market,
				customer: parsed.body.customer,
				items: parsed.body.items.map(item => ({handle: item.handle, variant_id: item.variant_id ?? null, qty: item.qty})),
			},
			requestId,
		);
	} catch (error) {
		logger.child({scope: 'shop-api', endpoint: 'shop.abandoned-cart', requestId}).warn('abandoned cart not recorded', {err: error});
	}
	return json({ok: true}, requestId);
}
