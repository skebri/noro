import {type NextRequest} from 'next/server';

import {submitContactMessage} from '@/server/integrations/crm';
import {logger} from '@/server/logging';

import {contactSchema, crmFailure, json, parseBody, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The contact form on `/pages/kontakt`. Honeypot answered as success, like the CRM does. */
export async function POST(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const parsed = await parseBody(request, contactSchema, requestId);
	if (!parsed.ok) return parsed.response;
	if (parsed.body.companyName.trim()) {
		logger.child({scope: 'shop-api', endpoint: 'shop.contact', requestId}).info('contact honeypot tripped');
		return json({ok: true}, requestId);
	}
	const scope = shopScopeOf(request, requestId);
	try {
		const result = await submitContactMessage(
			{shopSlug: scope.shopSlug, name: parsed.body.name, email: parsed.body.email, message: parsed.body.message},
			requestId,
		);
		return json(result, requestId);
	} catch (error) {
		return crmFailure(error, requestId, 'shop.contact');
	}
}
