import {describe, expect, it} from 'vitest';

import {INTAKE_AUTH_FAILURE_CODES} from './ingress';
import type {IntakeErrorBody, IntakeSubmissionBody} from './intake-http';
import {
	authenticationFailureResponse,
	BODY_TOO_LARGE_RESPONSE,
	INTAKE_ENDPOINT_METHOD,
	INTAKE_ENDPOINT_PATH,
	intakeContentLengthExceeded,
	intakeResponseFor,
	MALFORMED_BODY_RESPONSE,
	MAX_INTAKE_BODY_BYTES,
	parseIntakeBody,
	rateLimitedResponse,
} from './intake-http';
import type {OrderIntakeResult} from './intake-service';
import type {SubmissionFailureCode} from './submissions';
import type {OrderSubmissionRecord} from './submissions';

/**
 * The transport contract.
 *
 * Two things are being pinned down. The first is that a caller can tell the four outcomes
 * apart from the status code alone — retained-and-held, retained-and-rejected, accepted, and
 * nothing-was-stored — because a client that cannot will eventually treat one as another. The
 * second is that a response never carries anything a caller should not have: no stack, no
 * driver message, no credential, no customer data.
 */

function record(overrides: Partial<OrderSubmissionRecord> = {}): OrderSubmissionRecord {
	return {
		id: '40000000-0000-4000-8000-000000000001',
		source: 'landing_page',
		sourceReference: 'lp-2026-0001',
		idempotencyKey: 'landing_page:lp-2026-0001',
		contentHash: 'a'.repeat(64),
		ingressType: 'server_integration',
		trustedChannel: 'custom_lp',
		credentialIdentity: 'lp_drops_01',
		trustedDomain: null,
		trustedMarketScope: null,
		reportedDomainOrigin: 'drops.noro.rs',
		payloadVersion: 'v1',
		state: 'needs_operator',
		failureCode: 'price_list_unavailable',
		failureOrigin: 'configuration',
		commercialCommitment: false,
		countryIso2: 'RS',
		marketId: null,
		marketCode: 'RS',
		marketCountryId: null,
		currency: null,
		paymentMethod: null,
		canonicalOrderId: null,
		receivedAt: new Date('2026-08-15T10:00:00Z'),
		resolvedAt: new Date('2026-08-15T10:00:00Z'),
		...overrides,
	};
}

function result(overrides: Partial<Extract<OrderIntakeResult, {outcome: 'recorded'}>> = {}): OrderIntakeResult {
	return {outcome: 'recorded', record: record(), replay: false, issues: [], ...overrides};
}

function asSubmission(body: unknown): IntakeSubmissionBody {
	return body as IntakeSubmissionBody;
}

function asError(body: unknown): IntakeErrorBody {
	return body as IntakeErrorBody;
}

describe('the endpoint', () => {
	it('is one versioned URL, with the version before the domain', () => {
		expect(INTAKE_ENDPOINT_PATH).toBe('/api/v1/commerce/orders');
		expect(INTAKE_ENDPOINT_METHOD).toBe('POST');
	});
});

describe('reading a body', () => {
	it('accepts a JSON object', () => {
		expect(parseIntakeBody('{"source":"landing_page"}')).toEqual({
			outcome: 'parsed',
			body: {source: 'landing_page'},
		});
	});

	it('refuses malformed JSON without echoing what was sent', () => {
		const parsed = parseIntakeBody('{"source": ');
		expect(parsed.outcome).toBe('unparseable');
		expect(JSON.stringify(parsed)).not.toContain('source');
	});

	it('refuses a top-level array or scalar, neither of which can carry an identity', () => {
		for (const raw of ['[]', '"hello"', '42', 'null', 'true']) {
			expect(parseIntakeBody(raw).outcome).toBe('unparseable');
		}
	});

	it('refuses a body over the limit', () => {
		const oversized = JSON.stringify({note: 'x'.repeat(MAX_INTAKE_BODY_BYTES)});
		expect(parseIntakeBody(oversized).outcome).toBe('too_large');
	});

	it('measures bytes rather than characters, so multi-byte text cannot exceed the limit unnoticed', () => {
		// Each `š` is two bytes. A string of half the byte limit in characters is at the limit.
		const multiByte = JSON.stringify({note: 'š'.repeat(MAX_INTAKE_BODY_BYTES / 2)});
		expect(parseIntakeBody(multiByte).outcome).toBe('too_large');
	});

	it('refuses an oversized body from its declared length, before reading it', () => {
		expect(intakeContentLengthExceeded(String(MAX_INTAKE_BODY_BYTES + 1))).toBe(true);
		expect(intakeContentLengthExceeded(String(MAX_INTAKE_BODY_BYTES))).toBe(false);
	});

	it('treats a missing or nonsense Content-Length as no claim, leaving the byte check to hold', () => {
		expect(intakeContentLengthExceeded(null)).toBe(false);
		expect(intakeContentLengthExceeded('not-a-number')).toBe(false);
	});

	it('answers 400 for a malformed body and 413 for an oversized one', () => {
		expect(MALFORMED_BODY_RESPONSE.status).toBe(400);
		expect(BODY_TOO_LARGE_RESPONSE.status).toBe(413);
	});
});

describe('authentication failures', () => {
	it('answers 401 for anything the caller could have got wrong', () => {
		for (const code of ['no_credential_presented', 'unknown_credential', 'signature_invalid', 'signature_stale', 'signature_missing', 'signature_replayed'] as const) {
			expect(authenticationFailureResponse(code).status, code).toBe(401);
		}
	});

	it('answers 403 when the caller authenticated and is not permitted', () => {
		expect(authenticationFailureResponse('credential_disabled').status).toBe(403);
		expect(authenticationFailureResponse('channel_not_permitted').status).toBe(403);
	});

	it('answers 503 when the failure is Noro’s configuration, so a partner does not rotate a good key', () => {
		expect(authenticationFailureResponse('credential_secret_unavailable').status).toBe(503);
		expect(authenticationFailureResponse('ingress_not_configured').status).toBe(503);
	});

	it('never reveals which secret, store or channel was involved', () => {
		for (const code of INTAKE_AUTH_FAILURE_CODES) {
			const body = JSON.stringify(authenticationFailureResponse(code).body);
			for (const leak of ['secret', 'vault:', 'env:', 'INTERNAL_API_SECRET', 'admin']) {
				expect(body.toLowerCase(), `${code}/${leak}`).not.toContain(leak.toLowerCase());
			}
		}
	});

	it('answers every failure code, so a new one cannot reach the wire undecided', () => {
		for (const code of INTAKE_AUTH_FAILURE_CODES) {
			expect(authenticationFailureResponse(code).status, code).toBeGreaterThanOrEqual(400);
		}
	});
});

describe('status codes tell the four outcomes apart', () => {
	it('answers 201 only for an accepted order', () => {
		const response = intakeResponseFor(
			result({record: record({state: 'order_accepted', failureCode: null, failureOrigin: null, commercialCommitment: true})}),
		);

		expect(response.status).toBe(201);
		expect(asSubmission(response.body).orderAccepted).toBe(true);
	});

	it('answers 202 for a submission Noro retained and cannot yet sell', () => {
		const response = intakeResponseFor(result());

		expect(response.status).toBe(202);
		expect(asSubmission(response.body).state).toBe('needs_operator');
		expect(asSubmission(response.body).orderAccepted).toBe(false);
	});

	it('answers 202 for a submission whose resolution could not be completed', () => {
		const response = intakeResponseFor(
			result({record: record({state: 'submission_received', failureCode: null, failureOrigin: null, resolvedAt: null})}),
		);

		expect(response.status).toBe(202);
		expect(asSubmission(response.body).orderAccepted).toBe(false);
	});

	it('answers 422 for something the customer must correct, and still returns the submission id', () => {
		const response = intakeResponseFor(
			result({record: record({state: 'submission_rejected', failureCode: 'unknown_country', failureOrigin: 'customer_input'})}),
		);

		expect(response.status).toBe(422);
		expect(asSubmission(response.body).submissionId).toBeTruthy();
	});

	it('answers 200 for a replay, because the request created nothing', () => {
		for (const state of ['order_accepted', 'needs_operator', 'submission_rejected'] as const) {
			const failureCode: SubmissionFailureCode | null = state === 'order_accepted' ? null : 'unknown_country';
			const response = intakeResponseFor(
				result({
					replay: true,
					record: record({
						state,
						failureCode,
						failureOrigin: failureCode === null ? null : 'customer_input',
						commercialCommitment: state === 'order_accepted',
					}),
				}),
			);

			expect(response.status, state).toBe(200);
			expect(asSubmission(response.body).replay, state).toBe(true);
		}
	});

	it('answers 409 for a reused reference carrying a different order, and names the original', () => {
		const response = intakeResponseFor({outcome: 'idempotency_conflict', record: record()});

		expect(response.status).toBe(409);
		expect(asError(response.body).error.code).toBe('idempotency_conflict');
		expect(asError(response.body).error.submissionId).toBe(record().id);
	});

	it('answers 400 when there is no identity to store the submission under', () => {
		expect(intakeResponseFor({outcome: 'unidentifiable'}).status).toBe(400);
	});

	it('answers 503 when nothing was retained, which is the one case a caller must retry', () => {
		const response = intakeResponseFor({outcome: 'persistence_unavailable'});

		expect(response.status).toBe(503);
		expect(asError(response.body).error.message).toContain('retry');
	});

	it('answers 500 without explanation when Noro’s own code passed an untrusted context', () => {
		const response = intakeResponseFor({outcome: 'untrusted_context'});

		expect(response.status).toBe(500);
		expect(asError(response.body).error.code).toBe('internal_error');
	});

	it('answers 429 with a Retry-After header', () => {
		const response = rateLimitedResponse(42);

		expect(response.status).toBe(429);
		expect(response.headers?.['retry-after']).toBe('42');
	});
});

describe('a response never leaks', () => {
	it('carries no stack trace, no SQL and no exception message', () => {
		const responses = [
			intakeResponseFor({outcome: 'untrusted_context'}),
			intakeResponseFor({outcome: 'persistence_unavailable'}),
			intakeResponseFor({outcome: 'unidentifiable'}),
			intakeResponseFor({outcome: 'idempotency_conflict', record: record()}),
			intakeResponseFor(result()),
		];

		for (const response of responses) {
			const body = JSON.stringify(response.body);
			for (const leak of ['at Object.', '.ts:', 'select ', 'insert into', 'Error:', 'stack']) {
				expect(body.toLowerCase(), leak).not.toContain(leak.toLowerCase());
			}
		}
	});

	it('carries no credential identity, trusted scope or content fingerprint', () => {
		const body = JSON.stringify(intakeResponseFor(result()).body);

		expect(body).not.toContain('lp_drops_01');
		expect(body).not.toContain('contentHash');
		expect(body).not.toContain('a'.repeat(64));
		expect(body).not.toContain('trustedMarketScope');
	});

	it('carries no OMS provider, route or credentials pointer', () => {
		const body = JSON.stringify(intakeResponseFor(result()).body).toLowerCase();

		for (const leak of ['topoms', 'trackify', 'ecomsoft', 'credentialsreference', 'secret:', 'env:']) {
			expect(body, leak).not.toContain(leak);
		}
	});

	it('returns no tracking number, because no fulfilment happened', () => {
		const accepted = intakeResponseFor(
			result({record: record({state: 'order_accepted', failureCode: null, failureOrigin: null, commercialCommitment: true})}),
		);

		expect(JSON.stringify(accepted.body).toLowerCase()).not.toContain('tracking');
	});

	it('names the fields a schema refusal got wrong without echoing what was in them', () => {
		const response = intakeResponseFor(
			result({
				record: record({state: 'submission_rejected', failureCode: 'invalid_submission_schema', failureOrigin: 'customer_input'}),
				issues: [{path: 'items.0', code: 'unrecognized_keys', keys: ['unit_price']}],
			}),
		);

		const body = JSON.stringify(response.body);
		expect(body).toContain('unit_price');
		expect(body).toContain('items.0');
		// The value is what must not be here. `2990` was never put in an issue.
		expect(body).not.toContain('2990');
	});

	it('reports the failure code and origin, and never the resolver’s operator-facing detail', () => {
		const body = asSubmission(intakeResponseFor(result()).body);

		expect(body.failure).toEqual({code: 'price_list_unavailable', origin: 'configuration'});
		expect(JSON.stringify(body)).not.toContain('may not be taken from the client');
	});
});
