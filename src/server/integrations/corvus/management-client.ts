import {Agent, request as httpsRequest} from 'node:https';

import {corvusNumericCurrencyCode, formatCorvusAmount} from './amount';
import {CorvusCertificateUnavailableError, CorvusError} from './errors';
import {corvusAmountChangeHash, corvusStatusHash, corvusTransactionHash} from './legacy-hash';
import {isValidCorvusOrderNumber} from './order-number';
import type {CorvusTransactionStatus} from './status';
import {corvusStatusTimestamp, parseCorvusStatusResponse} from './status';
import {child, leafValues, parseCorvusXml} from './xml';

/**
 * CorvusPay management API client (manual v5.3.29, §4.1).
 *
 * Every call is an HTTPS POST with `application/x-www-form-urlencoded` parameters,
 * authenticated by the merchant's client certificate (§2.1, §4.1), answered with XML.
 * The transport is Node's `https` module with an `Agent` holding the PEM certificate and
 * key — `fetch` cannot present a client certificate, and this must run on the Node.js
 * runtime, never Edge.
 *
 * Retries: only `/status` is retried, and only on transport failures and timeouts. The
 * mutating calls are attempted exactly once — Corvus answers a repeat with
 * `1824 Transaction already processed`, but a repeat that *did* get through after a
 * timeout would be a second refund, and no retry policy is worth that.
 *
 * Nothing here logs. The caller decides what is logged, with the response reduced to
 * codes and statuses; a raw response body carries the cardholder's name, masked PAN and
 * approval code.
 */

export type CorvusClientCertificate = {
	certPem: string;
	keyPem: string;
	passphrase?: string | undefined;
};

export type CorvusManagementClientOptions = {
	/** e.g. `https://testcps.corvus.hr` — no trailing slash. */
	baseUrl: string;
	storeId: string;
	secretKey: string;
	apiVersion: string;
	certificate: CorvusClientCertificate | null;
	timeoutMs?: number;
	/** Test seam. Defaults to the real HTTPS transport. */
	transport?: CorvusTransport;
	now?: () => Date;
};

export type CorvusTransportRequest = {
	url: string;
	body: string;
	timeoutMs: number;
	certificate: CorvusClientCertificate;
};

export type CorvusTransportResponse = {status: number; body: string};

export type CorvusTransport = (request: CorvusTransportRequest) => Promise<CorvusTransportResponse>;

export type CorvusManagementResult = {
	/** `order` leaf values as returned, secrets never present. */
	status: string | null;
	responseCode: number | null;
	responseMessage: string | null;
	approvalCode: string | null;
	rrn: string | null;
	raw: Readonly<Record<string, string | null>>;
};

export interface CorvusManagementClient {
	readonly available: boolean;
	status(input: {orderNumber: string; currency: string}): Promise<CorvusTransactionStatus>;
	complete(input: {orderNumber: string; subscription?: {accountId: string}}): Promise<CorvusManagementResult>;
	partialComplete(input: {orderNumber: string; newAmountMinor: number; currency: string; exponent?: number}): Promise<CorvusManagementResult>;
	cancel(input: {orderNumber: string}): Promise<CorvusManagementResult>;
	refund(input: {orderNumber: string}): Promise<CorvusManagementResult>;
	/** `newAmountMinor` is the amount the merchant **keeps** (§4.1.7), not the amount returned. */
	partialRefund(input: {orderNumber: string; newAmountMinor: number; currency: string; exponent?: number}): Promise<CorvusManagementResult>;
}

const DEFAULT_TIMEOUT_MS = 15_000;
const STATUS_ATTEMPTS = 3;

/** The real transport: mutual TLS with the merchant certificate, bounded by a timeout. */
export const httpsCorvusTransport: CorvusTransport = ({url, body, timeoutMs, certificate}) =>
	new Promise<CorvusTransportResponse>((resolve, reject) => {
		const agent = new Agent({
			cert: certificate.certPem,
			key: certificate.keyPem,
			passphrase: certificate.passphrase,
			keepAlive: false,
		});
		const target = new URL(url);
		const request = httpsRequest(
			target,
			{
				method: 'POST',
				agent,
				timeout: timeoutMs,
				headers: {
					'content-type': 'application/x-www-form-urlencoded',
					'content-length': Buffer.byteLength(body, 'utf8'),
					accept: 'application/xml, text/xml',
				},
			},
			response => {
				const chunks: Buffer[] = [];
				response.on('data', (chunk: Buffer) => chunks.push(chunk));
				response.on('end', () => resolve({status: response.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8')}));
				response.on('error', reject);
			},
		);
		request.on('timeout', () => request.destroy(new CorvusError('timeout', `CorvusPay did not answer within ${timeoutMs} ms.`, {retryable: true})));
		request.on('error', error => {
			if (error instanceof CorvusError) reject(error);
			else reject(new CorvusError('transport_failure', 'CorvusPay could not be reached.', {retryable: true, cause: error}));
		});
		request.end(body);
	});

function encodeForm(fields: Record<string, string>): string {
	return new URLSearchParams(fields).toString();
}

function parseManagementResponse(body: string): CorvusManagementResult {
	const root = parseCorvusXml(body);
	if (root.name === 'errors') {
		const description = child(root, 'description')?.text ?? 'unspecified error';
		throw new CorvusError('http_error', `CorvusPay refused the operation: ${description}`);
	}
	if (root.name !== 'order') throw new CorvusError('response_unparseable', `Unexpected CorvusPay response root <${root.name}>.`);
	const values = leafValues(root);
	const get = (name: string) => values[name] ?? null;
	const code = get('response-code');
	return {
		status: get('status')?.toLowerCase() ?? null,
		responseCode: code !== null && /^-?\d+$/.test(code) ? Number.parseInt(code, 10) : null,
		responseMessage: get('response-message'),
		approvalCode: get('approval-code'),
		rrn: get('reference-number'),
		raw: values,
	};
}

export function createCorvusManagementClient(options: CorvusManagementClientOptions): CorvusManagementClient {
	const transport = options.transport ?? httpsCorvusTransport;
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const now = options.now ?? (() => new Date());
	const baseUrl = options.baseUrl.replace(/\/+$/, '');
	if (!/^https:\/\//.test(baseUrl)) throw new CorvusError('configuration_invalid', 'The CorvusPay management API base URL must be https.');
	if (!/^\d+$/.test(options.storeId)) throw new CorvusError('configuration_invalid', 'CorvusPay store_id must be an integer.');
	if (options.secretKey.length === 0) throw new CorvusError('configuration_invalid', 'CorvusPay secret key is empty.');

	const certificate = options.certificate;

	async function post(path: string, fields: Record<string, string>, attempts: number): Promise<string> {
		if (!certificate) throw new CorvusCertificateUnavailableError();
		let lastError: unknown;
		for (let attempt = 1; attempt <= attempts; attempt += 1) {
			try {
				const response = await transport({url: `${baseUrl}${path}`, body: encodeForm(fields), timeoutMs, certificate});
				if (response.status < 200 || response.status >= 300) {
					throw new CorvusError('http_error', `CorvusPay answered HTTP ${response.status} on ${path}.`, {
						retryable: response.status >= 500 || response.status === 429,
					});
				}
				return response.body;
			} catch (error) {
				lastError = error;
				const retryable = error instanceof CorvusError && error.retryable;
				if (!retryable || attempt === attempts) break;
			}
		}
		if (lastError instanceof CorvusError) throw lastError;
		throw new CorvusError('transport_failure', `CorvusPay call to ${path} failed.`, {retryable: true, cause: lastError});
	}

	function orderNumberOf(value: string): string {
		if (!isValidCorvusOrderNumber(value)) throw new CorvusError('request_invalid', 'order_number must be 1–36 letters or digits.');
		return value;
	}

	return {
		available: certificate !== null,

		async status({orderNumber, currency}) {
			const order = orderNumberOf(orderNumber);
			const currencyCode = corvusNumericCurrencyCode(currency);
			const timestamp = corvusStatusTimestamp(now());
			const fields = {
				store_id: options.storeId,
				order_number: order,
				currency_code: currencyCode,
				timestamp,
				version: options.apiVersion,
				hash: corvusStatusHash(options.secretKey, {
					orderNumber: order,
					storeId: options.storeId,
					currencyCode,
					timestamp,
					version: options.apiVersion,
				}),
			};
			return parseCorvusStatusResponse(await post('/status', fields, STATUS_ATTEMPTS));
		},

		async complete({orderNumber, subscription}) {
			const order = orderNumberOf(orderNumber);
			const fields: Record<string, string> = {
				store_id: options.storeId,
				order_number: order,
				hash: corvusTransactionHash(options.secretKey, {orderNumber: order, storeId: options.storeId}),
			};
			if (subscription) {
				fields.subscription = 'true';
				fields.account_id = subscription.accountId;
			}
			return parseManagementResponse(await post('/complete', fields, 1));
		},

		async partialComplete({orderNumber, newAmountMinor, currency, exponent}) {
			const order = orderNumberOf(orderNumber);
			const newAmount = formatCorvusAmount(newAmountMinor, exponent ?? 2);
			const upper = currency.toUpperCase();
			return parseManagementResponse(
				await post(
					'/partial_complete',
					{
						store_id: options.storeId,
						order_number: order,
						hash: corvusAmountChangeHash(options.secretKey, {
							orderNumber: order,
							storeId: options.storeId,
							version: options.apiVersion,
							newAmount,
							currency: upper,
						}),
						new_amount: newAmount,
						currency: upper,
						version: options.apiVersion,
					},
					1,
				),
			);
		},

		async cancel({orderNumber}) {
			const order = orderNumberOf(orderNumber);
			return parseManagementResponse(
				await post(
					'/cancel',
					{store_id: options.storeId, order_number: order, hash: corvusTransactionHash(options.secretKey, {orderNumber: order, storeId: options.storeId})},
					1,
				),
			);
		},

		async refund({orderNumber}) {
			const order = orderNumberOf(orderNumber);
			return parseManagementResponse(
				await post(
					'/refund',
					{store_id: options.storeId, order_number: order, hash: corvusTransactionHash(options.secretKey, {orderNumber: order, storeId: options.storeId})},
					1,
				),
			);
		},

		async partialRefund({orderNumber, newAmountMinor, currency, exponent}) {
			const order = orderNumberOf(orderNumber);
			const newAmount = formatCorvusAmount(newAmountMinor, exponent ?? 2);
			const upper = currency.toUpperCase();
			return parseManagementResponse(
				await post(
					'/partial_refund',
					{
						store_id: options.storeId,
						order_number: order,
						hash: corvusAmountChangeHash(options.secretKey, {
							orderNumber: order,
							storeId: options.storeId,
							version: options.apiVersion,
							newAmount,
							currency: upper,
						}),
						new_amount: newAmount,
						currency: upper,
						version: options.apiVersion,
					},
					1,
				),
			);
		},
	};
}
