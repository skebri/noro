import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {z} from 'zod';

import {crmRequest, resetCrmCircuits} from './client';
import {CrmError} from './errors';

/**
 * Transport behaviour: timeouts, retries, and what does and does not get retried.
 *
 * These are the properties that fail silently in production and never in development,
 * where the CRM is on localhost and answers instantly. The retry policy in particular is a
 * correctness question rather than a performance one — retrying an order POST creates a
 * second order — so it is asserted rather than assumed.
 *
 * Sentry is stubbed out because `reportError` would otherwise initialise the SDK for every
 * expected failure below.
 */

vi.mock('../../observability', () => ({
	reportError: vi.fn(),
	reportEvent: vi.fn(),
}));

const schema = z.object({ok: z.boolean()});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: {'content-type': 'application/json', ...headers},
	});
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
	resetCrmCircuits();
	fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function get() {
	return crmRequest({endpoint: 'test.get', path: '/test', schema});
}

describe('happy path', () => {
	it('returns the parsed body', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ok: true}));
		await expect(get()).resolves.toEqual({ok: true});
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('strips unknown fields rather than rejecting them', async () => {
		// The CRM adding a field must never break this application.
		fetchMock.mockResolvedValue(jsonResponse({ok: true, addedLater: 'x'}));
		await expect(get()).resolves.toEqual({ok: true});
	});

	it('omits empty query parameters instead of sending them blank', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ok: true}));

		await crmRequest({
			endpoint: 'test.get',
			path: '/test',
			query: {slug: 'noro-rs', market: undefined, collection: '', limit: 5},
			schema,
		});

		const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
		expect(url.searchParams.get('slug')).toBe('noro-rs');
		expect(url.searchParams.has('market')).toBe(false);
		// `?collection=` reads as a literal empty collection to some handlers.
		expect(url.searchParams.has('collection')).toBe(false);
		expect(url.searchParams.get('limit')).toBe('5');
	});

	it('forwards the correlation id so CRM logs can be joined to ours', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ok: true}));

		await crmRequest({endpoint: 'test.get', path: '/test', schema, requestId: 'req_1'});

		const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
		expect(headers['x-request-id']).toBe('req_1');
	});
});

describe('failure classification', () => {
	it('maps 404 to not_found, which is an answer rather than an incident', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 404));

		const error = await get().catch((e: unknown) => e);
		expect(error).toBeInstanceOf(CrmError);
		expect((error as CrmError).kind).toBe('not_found');
		expect((error as CrmError).isTransient).toBe(false);
	});

	it('maps 401 and 403 to unauthorized', async () => {
		for (const status of [401, 403]) {
			resetCrmCircuits();
			fetchMock.mockResolvedValue(jsonResponse({}, status));
			const error = await get().catch((e: unknown) => e);
			expect((error as CrmError).kind).toBe('unauthorized');
		}
	});

	it('maps 400 to bad_request', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 400));
		const error = await get().catch((e: unknown) => e);
		expect((error as CrmError).kind).toBe('bad_request');
	});

	it('maps 500 to a transient failure, so callers can serve stale content', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));
		const error = await get().catch((e: unknown) => e);
		expect((error as CrmError).kind).toBe('unavailable');
		expect((error as CrmError).isTransient).toBe(true);
	});

	it('treats a non-JSON body as unavailable, not as bad data', async () => {
		// Typically an HTML error page from a proxy, meaning the CRM was never reached.
		fetchMock.mockResolvedValue(new Response('<html>502</html>', {status: 200}));
		const error = await get().catch((e: unknown) => e);
		expect((error as CrmError).kind).toBe('unavailable');
	});

	it('reports a shape mismatch as invalid_response', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ok: 'yes'}));
		const error = await get().catch((e: unknown) => e);
		expect((error as CrmError).kind).toBe('invalid_response');
	});

	it('throws instead of returning null, so an outage cannot read as "not found"', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 503));
		await expect(get()).rejects.toBeInstanceOf(CrmError);
	});
});

describe('retries', () => {
	it('retries a 500 and succeeds on a later attempt', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse({}, 500))
			.mockResolvedValueOnce(jsonResponse({ok: true}));

		await expect(get()).resolves.toEqual({ok: true});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('gives up after three attempts', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));

		const error = await get().catch((e: unknown) => e);
		expect(fetchMock).toHaveBeenCalledTimes(3);
		expect((error as CrmError).attempts).toBe(3);
	});

	it('retries a network failure', async () => {
		fetchMock
			.mockRejectedValueOnce(new TypeError('fetch failed'))
			.mockResolvedValueOnce(jsonResponse({ok: true}));

		await expect(get()).resolves.toEqual({ok: true});
	});

	it('retries a timeout', async () => {
		const timeout = new Error('The operation was aborted due to timeout');
		timeout.name = 'TimeoutError';
		fetchMock.mockRejectedValueOnce(timeout).mockResolvedValueOnce(jsonResponse({ok: true}));

		await expect(get()).resolves.toEqual({ok: true});
	});

	it('retries 429 and 408', async () => {
		for (const status of [429, 408]) {
			resetCrmCircuits();
			fetchMock.mockReset();
			fetchMock.mockResolvedValueOnce(jsonResponse({}, status)).mockResolvedValueOnce(jsonResponse({ok: true}));
			await expect(get()).resolves.toEqual({ok: true});
			expect(fetchMock).toHaveBeenCalledTimes(2);
		}
	});

	it('does not retry a 4xx, because the same request stays wrong', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 400));
		await expect(get()).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('does not retry a 404', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 404));
		await expect(get()).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('does not retry a validation failure', async () => {
		// Same request, same unexpected shape. This needs a human, not another attempt.
		fetchMock.mockResolvedValue(jsonResponse({ok: 'yes'}));
		await expect(get()).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('honours Retry-After without waiting the whole header value', async () => {
		fetchMock
			.mockResolvedValueOnce(jsonResponse({}, 429, {'retry-after': '120'}))
			.mockResolvedValueOnce(jsonResponse({ok: true}));

		const startedAt = Date.now();
		await expect(get()).resolves.toEqual({ok: true});
		// Capped: a two-minute wait cannot be obeyed inside a request.
		expect(Date.now() - startedAt).toBeLessThan(4_000);
	});
});

describe('writes', () => {
	function post(idempotencyKey?: string) {
		return crmRequest({
			endpoint: 'test.post',
			path: '/test',
			method: 'POST',
			body: {a: 1},
			idempotencyKey,
			schema,
		});
	}

	it('attempts a POST without an idempotency key exactly once', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));

		await expect(post()).rejects.toThrow();
		// The invariant: a retry here could create a second order.
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('retries a POST that carries an idempotency key', async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse({}, 500)).mockResolvedValueOnce(jsonResponse({ok: true}));

		await expect(post('key-1')).resolves.toEqual({ok: true});
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('sends the same key on every attempt, which is what makes the retry safe', async () => {
		fetchMock.mockResolvedValueOnce(jsonResponse({}, 500)).mockResolvedValueOnce(jsonResponse({ok: true}));

		await post('key-1');

		const keys = fetchMock.mock.calls.map(call => (call[1]?.headers as Record<string, string>)['Idempotency-Key']);
		expect(keys).toEqual(['key-1', 'key-1']);
	});

	it('serialises the body as JSON with a matching content type', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ok: true}));

		await post('key-1');

		const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
		expect(init.body).toBe('{"a":1}');
		expect((init.headers as Record<string, string>)['content-type']).toBe('application/json');
	});

	it('always passes an abort signal, so no request can hang indefinitely', async () => {
		fetchMock.mockResolvedValue(jsonResponse({ok: true}));

		await crmRequest({endpoint: 'r', path: '/test', schema});

		// The regression this guards: the previous implementation passed no signal at all,
		// so a CRM that accepted the connection and never answered held the function open
		// until the platform killed it.
		expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
	});
});

describe('circuit breaker', () => {
	it('stops calling the CRM within the first logical call', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));

		await expect(get()).rejects.toThrow();

		// Three attempts, three consecutive failures, circuit opens. The point of counting
		// attempts rather than logical calls: protection arrives after three requests, not
		// after nine.
		expect(fetchMock).toHaveBeenCalledTimes(3);

		await expect(get()).rejects.toThrow();
		expect(fetchMock).toHaveBeenCalledTimes(3);
	});

	it('reports the skipped call as transient, so callers still serve a fallback', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));
		await expect(get()).rejects.toThrow();

		const error = await get().catch((e: unknown) => e);
		expect((error as CrmError).kind).toBe('unavailable');
		expect((error as CrmError).message).toMatch(/circuit is open/);
	});

	it('is not opened by 404s', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 404));

		for (let i = 0; i < 5; i += 1) {
			await expect(get()).rejects.toThrow();
		}

		// Five missing products must not stop the sixth real one from loading.
		fetchMock.mockResolvedValue(jsonResponse({ok: true}));
		await expect(get()).resolves.toEqual({ok: true});
	});

	it('keeps read and write circuits separate', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}, 500));

		// Trip the read circuit.
		await expect(get()).rejects.toThrow();
		await expect(get()).rejects.toThrow();

		fetchMock.mockResolvedValue(jsonResponse({ok: true}));

		// A dead catalog must not stop an order from being submitted.
		await expect(
			crmRequest({endpoint: 'test.post', path: '/test', method: 'POST', body: {}, schema, idempotencyKey: 'k'}),
		).resolves.toEqual({ok: true});
	});
});
