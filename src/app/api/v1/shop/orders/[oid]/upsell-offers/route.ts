import {type NextRequest} from 'next/server';

import {fetchUpsellOffers} from '@/server/integrations/crm';

import {crmFailure, json, requestIdOf} from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ORDER_ID = /^[A-Za-z0-9._-]{4,80}$/;

/** Post-purchase offers still open on an order. */
export async function GET(request: NextRequest, context: {params: Promise<{oid: string}>}): Promise<Response> {
	const requestId = requestIdOf(request);
	const {oid} = await context.params;
	if (!ORDER_ID.test(oid)) return json({ok: false, error: 'not_found'}, requestId, {status: 404});
	try {
		return json(await fetchUpsellOffers(oid, requestId), requestId);
	} catch (error) {
		return crmFailure(error, requestId, 'orders.upsell-offers');
	}
}
