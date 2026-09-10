import {type NextRequest} from 'next/server';

import {cardCheckoutRequestSchema} from '@/modules/payments';
import {logger} from '@/server/logging';

import {idempotencyKeyOf, parseBody} from '../../../shop/_shared';
import {json, paymentFailure, paymentsRuntime, requestIdOf, requestMarketOf} from '../../_shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * `POST /api/v1/payments/corvus/checkout` — starts a card checkout.
 *
 * The browser sends identity and quantity, a coupon code, the customer's details and the
 * destination country, with an `Idempotency-Key` it minted for this checkout. It receives
 * a server-signed hosted-form to submit to CorvusPay, or a refusal with a stable code.
 * It never receives a price it can alter, a secret, or a store credential; the signed
 * fields are public by construction and `store_id` is the one identifier Corvus requires
 * in them.
 *
 * Contract: docs/integrations/corvuspay/FRONTEND_CONTRACT.md. Behaviour:
 * `src/modules/payments/checkout-service.ts`. Nothing here decides anything.
 */
export async function POST(request: NextRequest): Promise<Response> {
	const requestId = requestIdOf(request);
	const log = logger.child({scope: 'payments-api', endpoint: 'checkout.create', requestId});

	const idempotencyKey = idempotencyKeyOf(request);
	if (!idempotencyKey) return json({ok: false, error: 'idempotency_key_required'}, requestId, {status: 400});

	const parsed = await parseBody(request, cardCheckoutRequestSchema, requestId);
	if (!parsed.ok) return parsed.response;
	const body = parsed.body;

	// The honeypot is answered as the COD path answers it — success and nothing created —
	// so a bot cannot tell it was caught.
	if (body.companyName.trim()) {
		log.info('card checkout honeypot tripped');
		return json({ok: true}, requestId);
	}

	const market = requestMarketOf(request);

	try {
		const payments = await paymentsRuntime();
		const result = await payments.createCardCheckout(
			{idempotencyKey, request: body, market, requestId},
			payments.paymentDependencies({requestId}),
		);
		if (result.ok) return json(result.body, requestId);
		return json(
			{
				ok: false,
				error: result.error,
				...(result.detail ? {detail: result.detail} : {}),
				...(result.paymentAttemptId ? {paymentAttemptId: result.paymentAttemptId} : {}),
			},
			requestId,
			{status: result.status},
		);
	} catch (error) {
		return paymentFailure(error, requestId, 'checkout.create');
	}
}
