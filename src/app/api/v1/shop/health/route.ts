import {type NextRequest} from 'next/server';

import {CRM_SERVER_BASE, env} from '@/server/env';
import {corvusConfigurationPresence, isCorvusError, parseCorvusConfiguration} from '@/server/integrations/corvus';
import {crmCircuitState, fetchShopConfig, isCrmError} from '@/server/integrations/crm';

import {json, requestIdOf, shopScopeOf} from '../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Operational health of the storefront's dependencies, for uptime monitoring and for verifying
 * a deployment's CRM connection without reading logs.
 *
 * Reports configuration *presence* and the CRM circuit breakers' state. It never echoes a value:
 * a health endpoint is public by nature and a URL or a key in its body is a leak. With
 * `?probe=1` it also performs one real CRM read (`shop.resolve`) and reports the outcome and
 * latency — opt-in, so a monitor polling every 30 s does not turn into CRM load.
 */
function corvusPresence(): Record<string, boolean | string> {
	try {
		return corvusConfigurationPresence(parseCorvusConfiguration(env));
	} catch (error) {
		return {configured: false, reason: isCorvusError(error) ? error.code : 'unknown'};
	}
}

export async function GET(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const scope = shopScopeOf(request, requestId);
	const body: Record<string, unknown> = {
		ok: true,
		market: scope.market,
		shopSlug: scope.shopSlug,
		// Presence only, read through the validated env module — never the values.
		config: {
			crmApiUrl: Boolean(CRM_SERVER_BASE),
			databaseUrl: Boolean(env.DATABASE_URL),
			internalApiSecret: Boolean(env.INTERNAL_API_SECRET),
			sentryDsn: Boolean(env.SENTRY_DSN),
			klaviyoCompanyId: Boolean(process.env.NEXT_PUBLIC_KLAVIYO_COMPANY_ID),
			googleAds: Boolean(process.env.NEXT_PUBLIC_GOOGLE_ADS_ID && process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL),
		},
		crm: {circuits: crmCircuitState()},
		// Card payments: which accounts are usable and whether the certificate is present.
		// Presence and enum words only — the resolver never returns a value to a caller and
		// this endpoint never echoes one.
		corvuspay: corvusPresence(),
	};

	if (request.nextUrl.searchParams.get('probe') === '1') {
		const startedAt = Date.now();
		try {
			const config = await fetchShopConfig(scope);
			body.crm = {
				...(body.crm as object),
				probe: {ok: true, latencyMs: Date.now() - startedAt, market: config.market.code, currency: config.market.currency, tracking: Object.fromEntries(Object.entries(config.tracking ?? {}).map(([k, v]) => [k, Boolean(v)]))},
			};
		} catch (error) {
			body.ok = false;
			body.crm = {...(body.crm as object), probe: {ok: false, latencyMs: Date.now() - startedAt, kind: isCrmError(error) ? error.kind : 'unknown'}};
		}
	}

	return json(body, requestId, {status: body.ok ? 200 : 503});
}
