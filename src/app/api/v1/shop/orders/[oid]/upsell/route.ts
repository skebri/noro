import {type NextRequest} from 'next/server';

import {applyUpsell} from '@/server/integrations/crm';

import {crmFailure, idempotencyKeyOf, json, parseBody, requestIdOf, upsellSchema} from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ORDER_ID = /^[A-Za-z0-9._-]{4,80}$/;

/**
 * Accepts a post-purchase upsell. Modifies a real order's contents and total, so it carries
 * an idempotency key for the same reason order creation does: applied twice, it ships twice.
 */
export async function POST(request: NextRequest, context: {params: Promise<{oid: string}>}): Promise<Response> {
	const requestId = requestIdOf(request);
	const {oid} = await context.params;
	if (!ORDER_ID.test(oid)) return json({ok: false, error: 'not_found'}, requestId, {status: 404});
	const idempotencyKey = idempotencyKeyOf(request);
	if (!idempotencyKey) return json({ok: false, error: 'idempotency_key_required'}, requestId, {status: 400});
	const parsed = await parseBody(request, upsellSchema, requestId);
	if (!parsed.ok) return parsed.response;
	try {
		const result = await applyUpsell(oid, parsed.body.offer_id, idempotencyKey, requestId);
		// A 409 from the CRM (offer already used or expired) arrives as `bad_request` and is
		// answered below; an `ok: false` with a 200 is passed through as the CRM's own answer.
		return json(result, requestId, {status: result.ok ? 200 : 409});
	} catch (error) {
		return crmFailure(error, requestId, 'orders.upsell');
	}
}
