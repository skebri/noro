import {type NextRequest} from 'next/server';

import {fetchCatalog} from '@/server/integrations/crm';

import {crmFailure, json, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The product cards: handle, title, image, price, compare-at, type. */
export async function GET(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const scope = shopScopeOf(request, requestId);
	const collection = request.nextUrl.searchParams.get('collection') || undefined;
	try {
		return json(await fetchCatalog({...scope, collection}), requestId, {cache: 'short'});
	} catch (error) {
		return crmFailure(error, requestId, 'shop.catalog');
	}
}
