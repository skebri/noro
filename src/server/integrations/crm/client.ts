import type {z} from 'zod';

import {IDEMPOTENCY_HEADER} from '@/lib/idempotency';

import {env} from '../../env';
import {logger} from '../../logging';
import {reportError} from '../../observability';
import {assertServerRuntime} from '../../runtime';
import {CircuitBreaker, CircuitOpenError} from './circuit-breaker';
import {CrmError, type CrmErrorKind} from './errors';

/**
 * The one place this application talks to the CRM.
 *
 * Every call gets a timeout, bounded retries, a circuit breaker and schema validation.
 * The current code has none of those: `fetch(url).then(r => r.ok ? r.json() : null)`,
 * with no timeout — so a CRM that accepts a connection and never answers holds the
 * request open until the platform kills it — and `any` all the way to the JSX, so a
 * renamed field becomes `undefined` in the markup rather than an error anywhere.
 *
 * Server-side only, and the assertion below enforces it. This module reads `env`, holds
 * circuit state that would be meaningless per browser tab, and its retry logic would turn one
 * user's flaky connection into three times the requests. Client code that needs CRM data goes
 * through a Server Component, a Server Action or a Route Handler. See `src/server/runtime.ts`
 * for why the guarantee is an assertion rather than `import 'server-only'`.
 */

assertServerRuntime('src/server/integrations/crm/client.ts');

/** Requests hold a serverless function open, so the ceiling has to be well under its limit. */
const DEFAULT_TIMEOUT_MS = 5_000;

/**
 * Longer budget for writes.
 *
 * Order intake does real work on the CRM side — pricing, stock, persistence — and giving
 * up at five seconds on a request that is about to succeed loses an order. A read that
 * takes this long should have failed over to cache instead.
 */
const WRITE_TIMEOUT_MS = 12_000;

/**
 * Three attempts total.
 *
 * Two retries clear the overwhelmingly common transient case — a connection reset, one
 * instance restarting behind a load balancer — and more than that turns a slow
 * dependency into a self-inflicted load test while the user waits for the sum of every
 * attempt.
 */
const MAX_ATTEMPTS = 3;
const BASE_BACKOFF_MS = 150;

/** Over this, a call is worth a log line even when it succeeds. */
const SLOW_CALL_MS = 1_500;

/**
 * Retries are grouped, not per URL.
 *
 * One breaker per endpoint would let a healthy `/product` mask a dead `/orders`, and a
 * breaker per URL never accumulates enough failures to trip because product URLs are
 * unique per handle. Reads and writes are separated because they fail independently and
 * because opening the write circuit must never stop the catalog rendering.
 */
const breakers = {
	read: new CircuitBreaker('crm.read'),
	write: new CircuitBreaker('crm.write', {
		// Writes are the customer's order. Tolerate more before refusing outright, and
		// recover faster, because the fallback for a write is "the sale did not happen".
		failureThreshold: 5,
		resetAfterMs: 5_000,
	}),
};

export type QueryValue = string | number | boolean | null | undefined;

export type CrmRequest<TSchema extends z.ZodTypeAny> = {
	/** Path below the API base, starting with a slash. */
	path: string;
	/** A stable label for logs, metrics and the circuit — not the interpolated path. */
	endpoint: string;
	schema: TSchema;
	method?: 'GET' | 'POST';
	query?: Record<string, QueryValue>;
	body?: unknown;
	timeoutMs?: number;
	/**
	 * Makes a write safely retryable. Without one, a POST is attempted exactly once,
	 * because a retry after a timeout would create a second order.
	 */
	idempotencyKey?: string;
	/** Correlation id from the inbound request, so CRM logs can be joined to ours. */
	requestId?: string;
};

function buildUrl(path: string, query: Record<string, QueryValue> | undefined): string {
	const url = new URL(`${env.CRM_API_URL}${path}`);
	for (const [key, value] of Object.entries(query ?? {})) {
		// Skips empties rather than sending `?market=`, which some handlers read as a
		// literal empty market rather than as absent.
		if (value === null || value === undefined || value === '') continue;
		url.searchParams.set(key, String(value));
	}
	return url.toString();
}

function kindForStatus(status: number): CrmErrorKind {
	if (status === 404) return 'not_found';
	if (status === 401 || status === 403) return 'unauthorized';
	if (status === 429 || status >= 500) return 'unavailable';
	return 'bad_request';
}

/**
 * Whether another attempt could plausibly succeed.
 *
 * 429 and 408 are retryable and the rest of the 4xx range is not: a malformed request
 * stays malformed, and retrying it only multiplies the error rate.
 */
function isRetryableStatus(status: number): boolean {
	return status === 429 || status === 408 || status >= 500;
}

/** Exponential backoff with full jitter, so parallel renders do not retry in lockstep. */
function backoffMs(attempt: number): number {
	const ceiling = BASE_BACKOFF_MS * 2 ** (attempt - 1);
	return Math.round(Math.random() * ceiling);
}

function sleep(ms: number): Promise<void> {
	return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Honours `Retry-After` when the CRM sends one.
 *
 * Guessing when a dependency has explicitly said when to come back is how a 429 becomes
 * a retry storm. Capped, because a header asking for a two-minute wait cannot be obeyed
 * inside a request.
 */
function retryAfterMs(response: Response): number | null {
	const header = response.headers.get('retry-after');
	if (!header) return null;

	const seconds = Number(header);
	if (Number.isFinite(seconds)) return Math.min(seconds * 1000, 3_000);

	const date = Date.parse(header);
	if (Number.isFinite(date)) return Math.min(Math.max(date - Date.now(), 0), 3_000);

	return null;
}

/**
 * One HTTP attempt. Throws `CrmError` on any failure.
 *
 * Throwing rather than returning a result object is what lets the circuit breaker wrap a
 * single attempt: the breaker judges by whether the operation threw. Wrapping the whole
 * retry loop instead would mean nine HTTP requests reach a dead CRM — three logical calls
 * of three attempts — before the circuit opens, and each of those waits out the full
 * timeout. Counting attempts opens it on the first logical call.
 */
async function attemptOnce<TSchema extends z.ZodTypeAny>(
	request: CrmRequest<TSchema>,
	url: string,
	attempt: number,
): Promise<z.infer<TSchema>> {
	const {endpoint, method = 'GET', body, idempotencyKey, requestId, schema} = request;
	const timeoutMs = request.timeoutMs ?? (method === 'GET' ? DEFAULT_TIMEOUT_MS : WRITE_TIMEOUT_MS);

	const headers: Record<string, string> = {accept: 'application/json'};
	if (body !== undefined) headers['content-type'] = 'application/json';
	if (idempotencyKey) headers[IDEMPOTENCY_HEADER] = idempotencyKey;
	if (requestId) headers['x-request-id'] = requestId;

	const startedAt = Date.now();
	let response: Response;

	try {
		response = await fetch(url, {
			method,
			headers,
			body: body === undefined ? undefined : JSON.stringify(body),
			// Caching is the caller's decision, made with a tagged cache where it applies.
			// A default here would silently cache a price.
			cache: 'no-store',
			signal: AbortSignal.timeout(timeoutMs),
		});
	} catch (cause) {
		// A timeout and a DNS failure arrive the same way and are both worth retrying.
		const timedOut = cause instanceof Error && (cause.name === 'TimeoutError' || cause.name === 'AbortError');
		throw new CrmError(
			'unavailable',
			timedOut ? `${endpoint} timed out after ${timeoutMs}ms` : `${endpoint} could not be reached`,
			{endpoint, attempts: attempt, cause},
		);
	}

	const durationMs = Date.now() - startedAt;

	if (!response.ok) {
		// `unavailable` is the retryable kind, so a status that should not be retried has to
		// be classified as something else — which `kindForStatus` already does. The one case
		// where the two disagree is a 5xx that is somehow not retryable, and there is none.
		const kind = isRetryableStatus(response.status) ? 'unavailable' : kindForStatus(response.status);
		throw new CrmError(kind, `${endpoint} returned ${response.status}`, {
			endpoint,
			status: response.status,
			attempts: attempt,
			retryAfterMs: retryAfterMs(response) ?? undefined,
		});
	}

	let payload: unknown;
	try {
		payload = await response.json();
	} catch (cause) {
		// Valid HTTP, unparseable body — typically an HTML error page from a proxy in
		// front of the CRM, which means the CRM itself was never reached.
		throw new CrmError('unavailable', `${endpoint} returned a body that is not JSON`, {
			endpoint,
			status: response.status,
			attempts: attempt,
			cause,
		});
	}

	const parsed = schema.safeParse(payload);
	if (!parsed.success) {
		// `invalid_response` is not retryable: the same request produces the same unexpected
		// shape. This is a deploy-time incompatibility and it needs a human.
		throw new CrmError('invalid_response', `${endpoint} returned a response that failed validation`, {
			endpoint,
			status: response.status,
			attempts: attempt,
			cause: parsed.error,
		});
	}

	if (durationMs > SLOW_CALL_MS) {
		logger.child({scope: 'crm', requestId}).warn('CRM call was slow', {endpoint, durationMs, attempt});
	}

	return parsed.data;
}

/**
 * Performs a validated CRM call.
 *
 * Throws `CrmError` on failure rather than returning null, so a caller has to decide what
 * an outage means for its route. Returning null is what let the current code treat every
 * failure as "not found".
 */
export async function crmRequest<TSchema extends z.ZodTypeAny>(request: CrmRequest<TSchema>): Promise<z.infer<TSchema>> {
	const {endpoint, method = 'GET', idempotencyKey, requestId} = request;
	const url = buildUrl(request.path, request.query);

	// A POST without an idempotency key is attempted once. Retrying it could create a
	// second order, and no amount of availability is worth that.
	const isWrite = method !== 'GET';
	const maxAttempts = isWrite && !idempotencyKey ? 1 : MAX_ATTEMPTS;
	const breaker = isWrite ? breakers.write : breakers.read;

	// A 404 or a rejected request is a healthy answer and must not count against the
	// circuit; only genuine unavailability does.
	const countsAgainstCircuit = (error: unknown): boolean => error instanceof CrmError && error.isTransient;

	let lastError: unknown;

	for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
		try {
			return await breaker.run(() => attemptOnce(request, url, attempt), countsAgainstCircuit);
		} catch (error) {
			lastError = error;

			// The circuit opened, possibly on an earlier attempt of this same call. Retrying
			// would only collect more CircuitOpenErrors.
			if (error instanceof CircuitOpenError) break;

			const retryable = error instanceof CrmError && error.isRetryable;
			if (!retryable || attempt === maxAttempts) break;

			await sleep(error instanceof CrmError ? (error.retryAfterMs ?? backoffMs(attempt)) : backoffMs(attempt));
		}
	}

	const failure = toCrmError(lastError, endpoint);

	// A 404 is an answer, not an incident. Reporting it would train people to ignore the
	// alerts that matter.
	if (failure.kind !== 'not_found') {
		reportError('CRM call failed', failure, {
			scope: 'crm',
			requestId,
			severity: failure.isTransient ? 'warning' : 'error',
			tags: {integration: 'crm', endpoint, kind: failure.kind},
		});
	}

	throw failure;
}

function toCrmError(error: unknown, endpoint: string): CrmError {
	if (error instanceof CrmError) return error;

	if (error instanceof CircuitOpenError) {
		return new CrmError('unavailable', `${endpoint} skipped: the CRM circuit is open`, {endpoint, cause: error});
	}

	return new CrmError('unavailable', `${endpoint} failed unexpectedly`, {endpoint, cause: error});
}

/** Test seam, so one suite's tripped circuit cannot fail the next. */
export function resetCrmCircuits(): void {
	breakers.read.reset();
	breakers.write.reset();
}

export function crmCircuitState(): {read: string; write: string} {
	return {read: breakers.read.currentState, write: breakers.write.currentState};
}
