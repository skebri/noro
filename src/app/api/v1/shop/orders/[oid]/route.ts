import {type NextRequest} from 'next/server';

import {fetchOrder} from '@/server/integrations/crm';

import {crmFailure, json, requestIdOf} from '../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ORDER_ID = /^[A-Za-z0-9._-]{4,80}$/;

/**
 * The thank-you page's order lookup, keyed on the CRM's unguessable `WEB-<ms>-<hex>` id.
 *
 * Never cached: the answer is a customer's name and address.
 */
export async function GET(request: NextRequest, context: {params: Promise<{oid: string}>}): Promise<Response> {
	const requestId = requestIdOf(request);
	const {oid} = await context.params;
	if (!ORDER_ID.test(oid)) return json({ok: false, error: 'not_found'}, requestId, {status: 404});
	try {
		return json(await fetchOrder(oid, requestId), requestId);
	} catch (error) {
		return crmFailure(error, requestId, 'orders.get');
	}
}
