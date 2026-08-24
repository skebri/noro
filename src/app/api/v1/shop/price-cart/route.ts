import {type NextRequest} from 'next/server';

import {priceCart} from '@/server/integrations/crm';

import {crmFailure, json, parseBody, priceCartSchema, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Prices a cart.
 *
 * The browser sends product identity, quantity and a coupon code. Every amount in the answer
 * — line totals, discount, shipping, total — is computed by the CRM from its own catalogue
 * and quantity tiers. A price in the request body is refused by the schema.
 */
export async function POST(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const parsed = await parseBody(request, priceCartSchema, requestId);
	if (!parsed.ok) return parsed.response;
	const scope = shopScopeOf(request, requestId);
	try {
		const priced = await priceCart({
			marketCode: scope.market,
			shopSlug: scope.shopSlug,
			couponCode: parsed.body.coupon_code?.trim() || undefined,
			items: parsed.body.items.map(item => ({
				handle: item.handle,
				variant_id: item.variant_id == null ? null : String(item.variant_id),
				qty: item.qty,
			})),
			requestId,
		});
		return json(priced, requestId);
	} catch (error) {
		return crmFailure(error, requestId, 'shop.price-cart');
	}
}
