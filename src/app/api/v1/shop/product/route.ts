import {type NextRequest} from 'next/server';

import {fetchProduct} from '@/server/integrations/crm';

import {crmFailure, json, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One product with its variants and quantity tiers — what the PDP buy box overlays on its static config. */
export async function GET(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const handle = request.nextUrl.searchParams.get('handle')?.trim() ?? '';
	if (!handle || handle.length > 120) return json({ok: false, error: 'invalid_request'}, requestId, {status: 400});
	const scope = shopScopeOf(request, requestId);
	try {
		return json(await fetchProduct({...scope, handle}), requestId, {cache: 'short'});
	} catch (error) {
		return crmFailure(error, requestId, 'shop.product');
	}
}
