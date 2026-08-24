import type {IntakeAuthFailureCode} from './ingress';
import type {SubmissionState} from './intake';
import type {OrderIntakeResult, SubmissionIssue} from './intake-service';
import type {ResolutionFailureOrigin} from './resolution';
import type {SubmissionFailureCode} from './submissions';
import {submissionFailureOriginOf} from './submissions';

/**
 * Transport mapping for the versioned intake endpoint.
 *
 * Pure functions, no framework. The route handler is the thin part — read the body,
 * authenticate, call the service, serialise — and everything that has to be *decided* about
 * status codes and response shapes is here, where it can be tested without standing up
 * Next.js.
 *
 * ## The distinction the status codes exist to make
 *
 * ```text
 * HTTP accepted        !=        commercial order accepted
 * ```
 *
 * Noro can be certain it *received and retained* a submission long before it knows whether
 * it can *sell* it. Collapsing the two produces one of the two lies the lifecycle was
 * designed to avoid: a 4xx on a perfectly good order that Noro's own incomplete
 * configuration cannot price, or a 200 that reads as an accepted sale nothing downstream can
 * honour.
 *
 * So `202 Accepted` is the workhorse. It says exactly what is true of a `needs_operator`
 * submission: Noro has it, Noro has not finished with it, and the caller need do nothing.
 * `201 Created` is reserved for `order_accepted`, and `orderAccepted` in the body says the
 * same thing again so that a client which ignores status codes still cannot misread it.
 *
 * | Situation | Status | Why not something else |
 * | --- | --- | --- |
 * | body is not JSON, or exceeds the limit | `400` / `413` | nothing to store; no identity exists |
 * | no `source` / `sourceReference` | `400` | there is nothing to be idempotent about |
 * | no or bad credential | `401` | |
 * | credential disabled, or channel refused | `403` | authenticated, not permitted |
 * | schema refused, or the customer must correct something | `422` | the request was understood and cannot be processed as submitted; the submission **is** stored |
 * | held for a Noro configuration problem | `202` | retained, unaccepted, nothing for the caller to do |
 * | accepted | `201` | the only status that accompanies a commercial commitment |
 * | replay of an identity already recorded | `200` | nothing was created by this request |
 * | same identity, different order | `409` | |
 * | rate limited | `429` | |
 * | nothing could be stored | `503` | the one case where data would be lost; the caller must retry |
 *
 * ## What never appears in a response
 *
 * No stack trace, no exception message, no database error, no SQL, no credential identity,
 * no secret, no OMS provider or route, no `detail` string from resolution or authentication,
 * and no echo of submitted customer data. What a caller gets is: an identifier Noro minted,
 * a lifecycle state, a failure code from a closed vocabulary, and — for a schema refusal —
 * the *paths and key names* it got wrong, never the values.
 */

/**
 * The one public URL.
 *
 * Version in the path, before the domain: `/api/v1/...` versions the whole commerce API
 * surface at once, so a second resource does not have to invent its own scheme. `commerce`
 * names the domain rather than the storefront, which is the point — the contract must
 * survive the storefront UI changing, and a landing page integrating against it must not
 * have to care that Noro's own checkout was rebuilt.
 *
 * Exactly one route. No alias, no unversioned form, no trailing-slash variant: two URLs that
 * do the same thing become two behaviours the day one of them is patched.
 */
export const INTAKE_ENDPOINT_PATH = '/api/v1/commerce/orders';
export const INTAKE_ENDPOINT_METHOD = 'POST';

/**
 * The largest body intake will read.
 *
 * A hundred lines with every optional identifier populated is a few kilobytes; 64 KiB is
 * generous for a real order and small enough that a body cannot be used to occupy a function
 * instance. Enforced twice — on `Content-Length` before reading, so an oversized body is
 * refused without being buffered, and on the actual bytes after, because `Content-Length` is
 * a claim.
 */
export const MAX_INTAKE_BODY_BYTES = 64 * 1024;

// ── Response bodies ──────────────────────────────────────────────────────────────

export type IntakeSubmissionBody = {
	readonly submissionId: string;
	readonly state: SubmissionState;
	/** The caller's own reference, echoed so it can correlate without storing our id. */
	readonly reference: string;
	/**
	 * Whether Noro has made a commercial commitment.
	 *
	 * True for exactly one state. A client that reads nothing else still cannot mistake a
	 * retained submission for a sale.
	 */
	readonly orderAccepted: boolean;
	/** True when this identity was already recorded and this request created nothing. */
	readonly replay: boolean;
	readonly failure?: {readonly code: SubmissionFailureCode; readonly origin: ResolutionFailureOrigin};
	/** Present only for a schema refusal. Paths and key names; never values. */
	readonly issues?: readonly SubmissionIssue[];
};

export type IntakeErrorBody = {
	readonly error: {
		readonly code: string;
		/** A fixed sentence chosen by code. Never an exception message. */
		readonly message: string;
		/** Present on a conflict, so an operator can be pointed at the original. */
		readonly submissionId?: string;
		readonly reference?: string;
	};
};

export type IntakeResponseBody = IntakeSubmissionBody | IntakeErrorBody;

export type IntakeHttpResponse = {
	readonly status: number;
	readonly body: IntakeResponseBody;
	readonly headers?: Readonly<Record<string, string>>;
};

function error(status: number, code: string, message: string, extra?: Record<string, string>): IntakeHttpResponse {
	return {status, body: {error: {code, message, ...extra}}};
}

// ── Body reading ─────────────────────────────────────────────────────────────────

export type IntakeBodyParse =
	| {readonly outcome: 'parsed'; readonly body: unknown}
	| {readonly outcome: 'too_large'}
	| {readonly outcome: 'unparseable'};

/**
 * Refuses an oversized body from its declared length, before it is read.
 *
 * A separate check from {@link parseIntakeBody} because the point is to avoid buffering.
 * A missing or unparseable header is not a refusal — it is a claim that was not made — and
 * the byte check afterwards is the one that actually holds.
 */
export function intakeContentLengthExceeded(contentLength: string | null | undefined): boolean {
	if (!contentLength) return false;
	const declared = Number(contentLength);
	return Number.isFinite(declared) && declared > MAX_INTAKE_BODY_BYTES;
}

export function parseIntakeBody(rawBody: string): IntakeBodyParse {
	if (new TextEncoder().encode(rawBody).length > MAX_INTAKE_BODY_BYTES) return {outcome: 'too_large'};

	try {
		const body: unknown = JSON.parse(rawBody);
		// A top-level array or scalar is valid JSON and cannot carry an identity. Refusing
		// here keeps the rest of the pipeline free of "is it an object" checks.
		if (typeof body !== 'object' || body === null || Array.isArray(body)) return {outcome: 'unparseable'};
		return {outcome: 'parsed', body};
	} catch {
		// The parser's message quotes the offending input, which is the customer's data.
		return {outcome: 'unparseable'};
	}
}

export const MALFORMED_BODY_RESPONSE: IntakeHttpResponse = error(
	400,
	'malformed_request',
	'The request body must be a JSON object.',
);

export const BODY_TOO_LARGE_RESPONSE: IntakeHttpResponse = error(
	413,
	'payload_too_large',
	`The request body exceeds ${MAX_INTAKE_BODY_BYTES} bytes.`,
);

export const METHOD_NOT_ALLOWED_RESPONSE: IntakeHttpResponse = error(
	405,
	'method_not_allowed',
	`Only ${INTAKE_ENDPOINT_METHOD} is supported on ${INTAKE_ENDPOINT_PATH}.`,
);

export function rateLimitedResponse(retryAfterSeconds: number): IntakeHttpResponse {
	return {
		...error(429, 'rate_limited', 'Too many submissions. Retry after the interval in the Retry-After header.'),
		headers: {'retry-after': String(Math.max(1, Math.trunc(retryAfterSeconds)))},
	};
}

// ── Authentication ───────────────────────────────────────────────────────────────

/**
 * The status an authentication failure earns, and nothing more.
 *
 * The *code* is returned because a provisioned partner debugging a signature needs to tell
 * "stale clock" from "wrong secret", and neither answer helps someone who does not already
 * hold a key id. The `detail` string is not returned: it is written for Noro's logs and
 * names configuration.
 *
 * Two of these are Noro's problem rather than the caller's, and get `503` accordingly — a
 * caller told `401` for a secret this deployment cannot resolve would rotate a perfectly
 * good credential.
 */
export function authenticationFailureResponse(code: IntakeAuthFailureCode): IntakeHttpResponse {
	switch (code) {
		case 'credential_disabled':
			return error(403, code, 'This credential is not permitted to submit orders.');
		case 'channel_not_permitted':
			return error(403, code, 'This credential may not act for the requested channel.');
		case 'credential_secret_unavailable':
		case 'ingress_not_configured':
			return error(503, 'intake_unavailable', 'This intake path is not available on this deployment.');
		default:
			return error(401, code, 'The request could not be authenticated.');
	}
}

// ── Service result ───────────────────────────────────────────────────────────────

/**
 * Maps a service outcome onto a response.
 *
 * Total over the outcome type, so a new outcome cannot reach the wire without someone
 * deciding what it means to a caller.
 */
export function intakeResponseFor(result: OrderIntakeResult): IntakeHttpResponse {
	switch (result.outcome) {
		case 'untrusted_context':
			// A context that no adapter issued means Noro's own code called the service wrongly.
			// The caller learns nothing, because there is nothing about their request to fix.
			return error(500, 'internal_error', 'The request could not be processed.');

		case 'unidentifiable':
			return error(
				400,
				'submission_unidentifiable',
				'A submission must carry a known source and a stable sourceReference.',
			);

		case 'persistence_unavailable':
			return error(
				503,
				'intake_unavailable',
				'The submission could not be recorded and has not been retained. Please retry.',
			);

		case 'idempotency_conflict':
			return error(
				409,
				'idempotency_conflict',
				'This sourceReference has already been used for a different order. Use a new reference, or resubmit the original order unchanged.',
				{submissionId: result.record.id, reference: result.record.sourceReference},
			);

		case 'recorded': {
			const {record, replay, issues} = result;

			const body: IntakeSubmissionBody = {
				submissionId: record.id,
				state: record.state,
				reference: record.sourceReference,
				orderAccepted: record.commercialCommitment,
				replay,
				...(record.failureCode === null
					? {}
					: {failure: {code: record.failureCode, origin: submissionFailureOriginOf(record.failureCode)}}),
				...(issues.length === 0 ? {} : {issues}),
			};

			// A replay created nothing, whatever it is replaying. Saying so with `200` is what
			// distinguishes "you already sent this" from "this just happened".
			if (replay) return {status: 200, body};

			switch (record.state) {
				case 'order_accepted':
					return {status: 201, body};
				case 'submission_rejected':
					return {status: 422, body};
				case 'needs_operator':
				case 'submission_received':
					// Retained, unaccepted, and nothing for the caller to do. `submission_received`
					// reaches here when resolution could not be completed; the submission is
					// durable and the next retry finishes it.
					return {status: 202, body};
			}
		}
	}
}
