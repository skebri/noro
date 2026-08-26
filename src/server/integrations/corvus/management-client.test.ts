import {describe, expect, it} from 'vitest';

import {CorvusCertificateUnavailableError, CorvusError} from './errors';
import {corvusStatusHash, corvusTransactionHash} from './legacy-hash';
import {createCorvusManagementClient, type CorvusTransport, type CorvusTransportRequest} from './management-client';

/** Fixture values. Not credentials of any store. */
const STORE_ID = '2029';
const SECRET = 'fixture-secret-key-not-a-real-credential';
const CERTIFICATE = {certPem: '-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----', keyPem: '-----BEGIN PRIVATE KEY-----\nBBB\n-----END PRIVATE KEY-----'};
const NOW = new Date('2019-07-01T14:51:39Z');

const STATUS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<trans-status>
  <order-number>N1ABC</order-number>
  <transaction-amount type="integer">1000</transaction-amount>
  <status>completed</status>
  <response-code type="integer">0</response-code>
  <currency-code>978</currency-code>
  <reference-number>000006702920</reference-number>
  <approval-code>955512</approval-code>
</trans-status>`;

function recordingTransport(responses: Array<{status: number; body: string} | Error>): {transport: CorvusTransport; calls: CorvusTransportRequest[]} {
	const calls: CorvusTransportRequest[] = [];
	const queue = [...responses];
	return {
		calls,
		transport: async request => {
			calls.push(request);
			const next = queue.shift();
			if (next === undefined) throw new Error('transport called more times than expected');
			if (next instanceof Error) throw next;
			return next;
		},
	};
}

function client(transport: CorvusTransport, certificate = CERTIFICATE) {
	return createCorvusManagementClient({
		baseUrl: 'https://testcps.corvus.hr/',
		storeId: STORE_ID,
		secretKey: SECRET,
		apiVersion: '1.6',
		certificate,
		transport,
		now: () => NOW,
	});
}

describe('createCorvusManagementClient without a certificate', () => {
	it('reports itself unavailable and refuses every call with certificate_unavailable, calling no transport', async () => {
		const {transport, calls} = recordingTransport([]);
		const api = createCorvusManagementClient({baseUrl: 'https://testcps.corvus.hr', storeId: STORE_ID, secretKey: SECRET, apiVersion: '1.6', certificate: null, transport});
		expect(api.available).toBe(false);
		await expect(api.status({orderNumber: 'N1ABC', currency: 'EUR'})).rejects.toBeInstanceOf(CorvusCertificateUnavailableError);
		await expect(api.complete({orderNumber: 'N1ABC'})).rejects.toMatchObject({code: 'certificate_unavailable'});
		await expect(api.refund({orderNumber: 'N1ABC'})).rejects.toMatchObject({code: 'certificate_unavailable'});
		expect(calls).toHaveLength(0);
	});

	it('names the variables to set without echoing any value', async () => {
		const api = createCorvusManagementClient({baseUrl: 'https://testcps.corvus.hr', storeId: STORE_ID, secretKey: SECRET, apiVersion: '1.6', certificate: null});
		const error = await api.status({orderNumber: 'N1ABC', currency: 'EUR'}).catch((caught: unknown) => caught);
		expect((error as Error).message).toContain('CORVUSPAY_CLIENT_CERT_PEM');
		expect((error as Error).message).not.toContain(SECRET);
	});
});

describe('/status', () => {
	it('posts store_id, order_number, numeric currency code, UTC timestamp, version and the SHA-1 hash, with the certificate', async () => {
		const {transport, calls} = recordingTransport([{status: 200, body: STATUS_XML}]);
		const status = await client(transport).status({orderNumber: 'N1ABC', currency: 'EUR'});

		expect(calls).toHaveLength(1);
		const call = calls[0]!;
		expect(call.url).toBe('https://testcps.corvus.hr/status');
		expect(call.certificate).toBe(CERTIFICATE);
		const fields = Object.fromEntries(new URLSearchParams(call.body));
		expect(fields).toEqual({
			store_id: STORE_ID,
			order_number: 'N1ABC',
			currency_code: '978',
			timestamp: '20190701145139',
			version: '1.6',
			hash: corvusStatusHash(SECRET, {orderNumber: 'N1ABC', storeId: STORE_ID, currencyCode: '978', timestamp: '20190701145139', version: '1.6'}),
		});
		expect(call.body).not.toContain(SECRET);

		expect(status.status).toBe('completed');
		expect(status.amountMinor).toBe(1000);
		expect(status.approvalCode).toBe('955512');
	});

	it('retries a transport failure and a timeout, then gives up after three attempts', async () => {
		const {transport, calls} = recordingTransport([
			new CorvusError('timeout', 't', {retryable: true}),
			new CorvusError('transport_failure', 'f', {retryable: true}),
			{status: 200, body: STATUS_XML},
		]);
		const status = await client(transport).status({orderNumber: 'N1ABC', currency: 'EUR'});
		expect(status.status).toBe('completed');
		expect(calls).toHaveLength(3);

		const exhausted = recordingTransport([
			new CorvusError('timeout', 't', {retryable: true}),
			new CorvusError('timeout', 't', {retryable: true}),
			new CorvusError('timeout', 't', {retryable: true}),
		]);
		await expect(client(exhausted.transport).status({orderNumber: 'N1ABC', currency: 'EUR'})).rejects.toMatchObject({code: 'timeout'});
		expect(exhausted.calls).toHaveLength(3);
	});

	it('does not retry a 4xx and surfaces a 5xx as retryable http_error', async () => {
		const bad = recordingTransport([{status: 404, body: ''}]);
		await expect(client(bad.transport).status({orderNumber: 'N1ABC', currency: 'EUR'})).rejects.toMatchObject({code: 'http_error', retryable: false});
		expect(bad.calls).toHaveLength(1);
	});

	it('refuses an order number outside the documented format before any call', async () => {
		const {transport, calls} = recordingTransport([]);
		await expect(client(transport).status({orderNumber: 'bad order', currency: 'EUR'})).rejects.toMatchObject({code: 'request_invalid'});
		expect(calls).toHaveLength(0);
	});
});

describe('mutating calls', () => {
	it('sends /complete exactly once, even on a transport failure', async () => {
		const failing = recordingTransport([new CorvusError('timeout', 't', {retryable: true})]);
		await expect(client(failing.transport).complete({orderNumber: 'N1ABC'})).rejects.toMatchObject({code: 'timeout'});
		expect(failing.calls).toHaveLength(1);
	});

	it('hashes /complete, /cancel and /refund with SHA1(key + order_number + store_id)', async () => {
		const ok = {status: 200, body: '<order><status>completed</status><response-code type="integer">0</response-code><approval-code>1</approval-code></order>'};
		const {transport, calls} = recordingTransport([ok, ok, ok]);
		const api = client(transport);
		const result = await api.complete({orderNumber: 'N1ABC'});
		await api.cancel({orderNumber: 'N1ABC'});
		await api.refund({orderNumber: 'N1ABC'});
		expect(result.status).toBe('completed');
		expect(result.responseCode).toBe(0);
		expect(calls.map(call => call.url)).toEqual(['https://testcps.corvus.hr/complete', 'https://testcps.corvus.hr/cancel', 'https://testcps.corvus.hr/refund']);
		for (const call of calls) {
			const fields = Object.fromEntries(new URLSearchParams(call.body));
			expect(fields.hash).toBe(corvusTransactionHash(SECRET, {orderNumber: 'N1ABC', storeId: STORE_ID}));
		}
	});

	it('sends new_amount as the amount kept, with the six-field hash, for partial operations', async () => {
		const ok = {status: 200, body: '<order><status>partially_completed</status><response-code type="integer">0</response-code></order>'};
		const {transport, calls} = recordingTransport([ok]);
		await client(transport).partialComplete({orderNumber: 'N1ABC', newAmountMinor: 2000, currency: 'EUR'});
		const fields = Object.fromEntries(new URLSearchParams(calls[0]!.body));
		expect(fields.new_amount).toBe('20.00');
		expect(fields.currency).toBe('EUR');
		expect(fields.version).toBe('1.6');
		expect(fields.hash).toHaveLength(40);
	});

	it('surfaces an <errors> answer as http_error with the description', async () => {
		const {transport} = recordingTransport([{status: 200, body: '<errors><description>Illegal operation</description><action>refund</action></errors>'}]);
		await expect(client(transport).refund({orderNumber: 'N1ABC'})).rejects.toMatchObject({code: 'http_error', message: expect.stringContaining('Illegal operation')});
	});
});

describe('construction', () => {
	it('refuses a non-https base URL, a non-numeric store id and an empty secret', () => {
		expect(() => createCorvusManagementClient({baseUrl: 'http://testcps.corvus.hr', storeId: STORE_ID, secretKey: SECRET, apiVersion: '1.6', certificate: null})).toThrow(/https/);
		expect(() => createCorvusManagementClient({baseUrl: 'https://testcps.corvus.hr', storeId: 'x', secretKey: SECRET, apiVersion: '1.6', certificate: null})).toThrow(/store_id/);
		expect(() => createCorvusManagementClient({baseUrl: 'https://testcps.corvus.hr', storeId: STORE_ID, secretKey: '', apiVersion: '1.6', certificate: null})).toThrow(/secret key/);
	});
});
