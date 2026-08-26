import {type NextRequest} from 'next/server';

import {logger} from '@/server/logging';

import {paymentFailure, paymentsRuntime, requestIdOf, resultRedirect, returnParamsOf} from '../../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `cancel_url` — CorvusPay sends the customer's browser here when they leave the hosted
 * form without paying.
 *
 * The cancel return carries `order_number` and `language` and **no signature** (manual
 * v5.3.29, §3.4.1), so it proves nothing. It is recorded as a signal on the attempt — the
 * result page can say "you cancelled" — and changes no payment state. Reconciliation
 * settles the attempt from the provider's own answer, and a retry from the same checkout
 * gets a fresh attempt.
 */
async function handle(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const log = logger.child({scope: 'payments-api', endpoint: 'return.cancel', requestId});

	try {
		const payments = await paymentsRuntime();
		const deps = payments.paymentDependencies({requestId});

		const params = await returnParamsOf(request);
		if (params === null) {
			log.warn('cancel return with an unreadable parameter set');
			return resultRedirect(deps.config, null, requestId);
		}

		const outcome = await payments.handleCancelReturn(params, deps);
		return resultRedirect(deps.config, outcome.outcome === 'signalled' ? outcome.attemptId : null, requestId);
	} catch (error) {
		return paymentFailure(error, requestId, 'return.cancel');
	}
}

export const POST = handle;
export const GET = handle;
