import 'server-only';

import {type NextRequest} from 'next/server';

import {COUNTRY_COOKIE, LOCALE_COOKIE, MARKET_COOKIE, type MarketCode, normalizeHost, resolveMarket} from '@/modules/markets';
import {env} from '@/server/env';
import type {CorvusConfiguration, CorvusReturnParams} from '@/server/integrations/corvus';
import {corvusReturnParamsFrom, isCorvusError} from '@/server/integrations/corvus';
import {logger} from '@/server/logging';
import {reportError} from '@/server/observability';

import {json, requestIdOf} from '../shop/_shared';

/**
 * Shared pieces of the payment routes.
 *
 * `/api/v1/payments/*` is the storefront's own payment boundary. The browser starts a card
 * checkout here, polls here, and is sent back here by the provider; the provider is never
 * addressed by the browser except through the signed form these routes issue. Every route
 * runs on the Node.js runtime — the management API needs a client certificate, which the
 * Edge runtime cannot present — and none is ever cached.
 */

export {json, requestIdOf};

/** The payment boundary needs Postgres; a deployment without one answers 503, not 500. */
export class PaymentsUnavailableError extends Error {
	constructor() {
		super('DATABASE_URL is not set; the payment boundary has nowhere to record a checkout.');
		this.name = 'PaymentsUnavailableError';
	}
}

/**
 * Production wiring, loaded on first request rather than at module load, for the reason
 * `src/app/api/v1/commerce/orders/route.ts` gives: `@/modules/payments/server` reaches the
 * database client, and a build must not need a database.
 */
export async function paymentsRuntime() {
	if (!env.DATABASE_URL) throw new PaymentsUnavailableError();
	return import('@/modules/payments/server');
}

export type RequestMarket = {code: MarketCode; locale: string; host: string | null};

/** The market this request is in, resolved exactly as pages resolve it. Never from the body. */
export function requestMarketOf(request: NextRequest): RequestMarket {
	const host = request.headers.get('host');
	const resolved = resolveMarket({
		host,
		pathname: request.nextUrl.pathname,
		cookies: {
			market: request.cookies.get(MARKET_COOKIE)?.value,
			country: request.cookies.get(COUNTRY_COOKIE)?.value,
			locale: request.cookies.get(LOCALE_COOKIE)?.value,
		},
		acceptLanguage: request.headers.get('accept-language'),
	});
	return {code: resolved.market, locale: resolved.locale, host: host ? normalizeHost(host) : null};
}

/**
 * A payment failure that is not the customer's: the provider is not configured, the
 * database is unreachable, a contract broke. Reported, and answered without detail.
 */
export function paymentFailure(error: unknown, requestId: string, endpoint: string): Response {
	const log = logger.child({scope: 'payments-api', requestId, endpoint});
	if (error instanceof PaymentsUnavailableError) {
		log.warn('payments refused: no database configured');
		return json({ok: false, error: 'payments_unavailable'}, requestId, {status: 503});
	}
	if (isCorvusError(error) && error.code === 'configuration_invalid') {
		log.error('CorvusPay configuration refused', {code: error.code});
		return json({ok: false, error: 'payment_provider_unconfigured'}, requestId, {status: 503});
	}
	reportError('unexpected failure in the payments API', error, {requestId, endpoint, tags: {integration: 'corvuspay', endpoint}});
	return json({ok: false, error: 'internal_error'}, requestId, {status: 500});
}

/** Return parameters from a GET query or a POST form body; `null` when the request is not a return at all. */
export async function returnParamsOf(request: NextRequest): Promise<CorvusReturnParams | null> {
	if (request.method === 'GET') return corvusReturnParamsFrom(request.nextUrl.searchParams.entries());
	const type = request.headers.get('content-type') ?? '';
	if (!/application\/x-www-form-urlencoded|multipart\/form-data/i.test(type)) return null;
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return null;
	}
	const entries: [string, string][] = [];
	for (const [name, value] of form.entries()) {
		if (typeof value !== 'string') return null;
		entries.push([name, value]);
	}
	return corvusReturnParamsFrom(entries);
}

/**
 * Sends the browser to the storefront's result page with **only** an opaque attempt id.
 *
 * No order number, no amount, no outcome. The result page asks the status endpoint; the
 * redirect is not evidence of anything. The target is the configured return origin plus
 * the configured result path, so a provider-side misconfiguration cannot send the browser
 * anywhere else.
 */
export function resultRedirect(config: CorvusConfiguration, attemptId: string | null, requestId: string): Response {
	const origin = new URL(config.returnBaseUrl).origin;
	const target = new URL(config.resultPath, origin);
	if (attemptId !== null) target.searchParams.set('attempt', attemptId);
	else target.searchParams.set('outcome', 'invalid');
	return new Response(null, {
		status: 303,
		headers: {
			location: target.toString(),
			'cache-control': 'no-store',
			'x-request-id': requestId,
		},
	});
}
