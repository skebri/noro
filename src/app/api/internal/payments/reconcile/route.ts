import {type NextRequest} from 'next/server';

import {env} from '@/server/env';
import {logger} from '@/server/logging';
import {isAuthorizedInternalRequest} from '@/server/security';

import {json, paymentFailure, paymentsRuntime, requestIdOf} from '../../../v1/payments/_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `POST|GET /api/internal/payments/reconcile` — one reconciliation pass.
 *
 * Meant for a scheduler: a Vercel cron, or any caller holding `INTERNAL_API_SECRET`
 * (`Authorization: Bearer …` or `x-internal-secret`). GET is accepted because a Vercel
 * cron invocation is a GET; there is nothing idempotency-sensitive about a pass, which
 * is itself safe to run any number of times concurrently.
 *
 * `?requeue=1` first puts parked attempts back on the schedule — the operator action for
 * the day the client certificate arrives.
 *
 * The report names attempt ids and state words only.
 */
async function handle(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const log = logger.child({scope: 'payments-api', endpoint: 'reconcile', requestId});

	if (!isAuthorizedInternalRequest(request.headers, env.INTERNAL_API_SECRET)) {
		log.warn('reconcile refused: unauthorized');
		return json({ok: false, error: 'unauthorized'}, requestId, {status: 401});
	}

	try {
		const payments = await paymentsRuntime();
		const deps = payments.paymentDependencies({requestId});
		const requeued = request.nextUrl.searchParams.get('requeue') === '1' ? await payments.requeueParkedPayments(deps) : 0;
		const report = await payments.reconcileDuePayments(deps, {owner: `reconcile-${requestId}`});
		return json({ok: true, requeued, ...report}, requestId);
	} catch (error) {
		return paymentFailure(error, requestId, 'reconcile');
	}
}

export const POST = handle;
export const GET = handle;
