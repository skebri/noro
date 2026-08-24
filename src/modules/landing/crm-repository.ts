import {CrmError, resolveLandingPage} from '@/server/integrations/crm';

import type {LandingBundle, LandingRepository, LandingScope} from './types';

/**
 * The landing port, backed by the CRM.
 *
 * What changes versus the `lib/crmApi.ts` call it replaces: the response is validated
 * against `landingBundleResponse`, the call is subject to a timeout, bounded retries and the
 * circuit breaker, and a failure is distinguishable from a missing page.
 *
 * That last distinction is the one that matters commercially. The old helper returned `null`
 * for any non-2xx, so a CRM timeout on a live funnel rendered a 404 — an ad campaign paying
 * for traffic to a page that reports it does not exist, with nothing in the logs to say the
 * CRM was the cause. Now only `not_found` becomes a 404; a timeout throws and is reported.
 */
export const crmLandingRepository: LandingRepository = {
	async resolve(slug: string, scope: LandingScope = {}): Promise<LandingBundle | null> {
		try {
			return await resolveLandingPage({
				slug,
				market: scope.market ?? undefined,
				preview: scope.preview ?? false,
				abRender: scope.abRender ?? false,
				requestId: scope.requestId,
			});
		} catch (error) {
			if (error instanceof CrmError && error.kind === 'not_found') return null;
			throw error;
		}
	},
};
