import {type NextRequest} from 'next/server';

import {paymentAttemptIdSchema} from '@/modules/payments';

import {json, paymentFailure, paymentsRuntime, requestIdOf} from '../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `GET /api/v1/payments/{paymentAttemptId}/status` — what the browser may know.
 *
 * `{paymentAttemptId, status, terminal, orderId, messageCode}` and nothing else. The
 * attempt id is the only credential: it is an unguessable UUID minted by the server, and
 * knowing it reveals a status word, not an amount, a name or an order number. Read-only —
 * this endpoint never asks the provider; the return route and the reconciliation worker
 * do that, on their own schedule, so polling cannot be turned into provider load.
 */
export async function GET(request: NextRequest, context: {params: Promise<{paymentAttemptId: string}>}): Promise<Response> {
	const requestId = requestIdOf(request);
	const {paymentAttemptId} = await context.params;

	const id = paymentAttemptIdSchema.safeParse(paymentAttemptId);
	if (!id.success) return json({ok: false, error: 'not_found'}, requestId, {status: 404});

	try {
		const payments = await paymentsRuntime();
		const status = await payments.publicPaymentStatus(id.data, payments.paymentDependencies({requestId}));
		if (status === null) return json({ok: false, error: 'not_found'}, requestId, {status: 404});
		return json(status, requestId);
	} catch (error) {
		return paymentFailure(error, requestId, 'status.read');
	}
}
