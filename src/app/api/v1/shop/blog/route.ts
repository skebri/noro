import {type NextRequest} from 'next/server';

import {fetchBlogIndex, fetchBlogPost} from '@/server/integrations/crm';

import {crmFailure, json, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The blog index, or one article when `handle` is given. Same URL shape as the CRM's. */
export async function GET(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const scope = shopScopeOf(request, requestId);
	const handle = request.nextUrl.searchParams.get('handle')?.trim();
	try {
		if (handle) {
			if (handle.length > 200) return json({ok: false, error: 'invalid_request'}, requestId, {status: 400});
			return json(await fetchBlogPost({...scope, handle}), requestId, {cache: 'short'});
		}
		return json(await fetchBlogIndex(scope), requestId, {cache: 'short'});
	} catch (error) {
		return crmFailure(error, requestId, 'shop.blog');
	}
}
