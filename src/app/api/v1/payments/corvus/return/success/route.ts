import {type NextRequest} from 'next/server';

import {logger} from '@/server/logging';

import {paymentFailure, paymentsRuntime, requestIdOf, resultRedirect, returnParamsOf} from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `success_url` — CorvusPay sends the customer's browser here after an approved payment.
 *
 * POST or GET, as the store is configured (manual v5.3.29, §3.4.1); both are read the same
 * way. The parameters are verified against the store's secret key, the attempt moves to
 * `pending_confirmation`, the provider is asked for the truth when it can be, and the
 * browser is sent to the result page with an opaque attempt id. Nothing about the
 * outcome travels in the redirect: the result page asks the status endpoint.
 *
 * A return that verifies for no attempt, or fails verification, is sent to the result page
 * with `outcome=invalid` and no id. Both are recorded.
 */
async function handle(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const log = logger.child({scope: 'payments-api', endpoint: 'return.success', requestId});

	try {
		const payments = await paymentsRuntime();
		const deps = payments.paymentDependencies({requestId});

		const params = await returnParamsOf(request);
		if (params === null) {
			log.warn('success return with an unreadable parameter set');
			return resultRedirect(deps.config, null, requestId);
		}

		const outcome = await payments.handleSuccessReturn(params, deps);
		if (outcome.outcome === 'unknown_order' || outcome.outcome === 'rejected') {
			return resultRedirect(deps.config, null, requestId);
		}
		return resultRedirect(deps.config, outcome.attemptId, requestId);
	} catch (error) {
		// A redirect to a generic failure page would hide the cause; a 5xx is what the
		// provider's operator sees in the portal and what a customer can retry from.
		return paymentFailure(error, requestId, 'return.success');
	}
}

export const POST = handle;
export const GET = handle;
