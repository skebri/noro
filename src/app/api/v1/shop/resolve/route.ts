import {type NextRequest} from 'next/server';

import {fetchShopConfig} from '@/server/integrations/crm';

import {crmFailure, json, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Shop configuration: market, tracking ids, upsell rules and CMS content blobs.
 *
 * Read by every page through `useShop()`. Cached briefly at the edge because it changes when
 * an operator edits copy in the CRM, not per visitor.
 */
export async function GET(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const scope = shopScopeOf(request, requestId);
	try {
		return json(await fetchShopConfig(scope), requestId, {cache: 'short'});
	} catch (error) {
		return crmFailure(error, requestId, 'shop.resolve');
	}
}
