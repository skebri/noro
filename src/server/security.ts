import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * Primitives for authenticating machine-to-machine requests.
 *
 * Three things reach this application without a browser session: the Vercel cron
 * that drains the outbox, n8n calling back after processing an event, and PSP
 * webhooks. Each is a request that performs privileged writes on the strength of a
 * shared secret or a signature, so each needs comparison that does not leak the
 * secret through timing, and replay protection that does not depend on the caller
 * behaving well.
 *
 * `verifySecret` and `verifyHmac` both take **the whole comparison** rather than
 * exposing a "compute the digest" helper, because the mistake this module exists to
 * prevent is `computed === received`. That comparison returns as soon as two bytes
 * differ, so the time it takes reveals how much of a guess was correct, and a secret
 * can be recovered a byte at a time. `timingSafeEqual` always reads both buffers to
 * the end.
 *
 * No `server-only` import: `src/proxy.ts` is a legitimate caller and runs outside the
 * React Server Component graph, where `server-only` throws. Nothing here reads
 * configuration, so there is no secret to leak by importing it — the caller passes the
 * secret in.
 */

/**
 * Constant-time string comparison.
 *
 * Returns false for a length mismatch before comparing, which does leak the length of
 * the expected value. That is unavoidable — `timingSafeEqual` throws on unequal
 * lengths — and harmless: secret length is not the secret.
 */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
	if (typeof a !== 'string' || typeof b !== 'string') return false;

	const left = Buffer.from(a, 'utf8');
	const right = Buffer.from(b, 'utf8');
	if (left.length !== right.length) return false;

	return timingSafeEqual(left, right);
}

/**
 * Verifies a bearer token or a shared-secret header against the expected value.
 *
 * Returns false when `expected` is missing rather than treating an unconfigured
 * secret as a wildcard. A deployment with no `INTERNAL_API_SECRET` set should reject
 * every internal request, not accept every one.
 */
export function verifySecret(presented: string | null | undefined, expected: string | null | undefined): boolean {
	if (!expected) return false;
	return safeEqual(presented, expected);
}

/** Strips the `Bearer ` prefix from an `Authorization` header. Case-insensitive per RFC 7235. */
export function bearerToken(header: string | null | undefined): string | null {
	if (!header) return null;
	const match = /^Bearer[ ]+(.+)$/i.exec(header.trim());
	return match?.[1] ?? null;
}

export type HmacOptions = {
	/** Raw request body, exactly as received. */
	payload: string;
	/** Signature from the request header, hex-encoded. */
	signature: string | null | undefined;
	secret: string | null | undefined;
	/** Unix seconds from the request, if the sender provides one. */
	timestamp?: string | number | null | undefined;
	/** How old a signed request may be. Zero disables the check. */
	toleranceSeconds?: number;
	algorithm?: 'sha256' | 'sha512';
};

export type HmacResult = {valid: true} | {valid: false; reason: 'no_secret' | 'no_signature' | 'stale' | 'mismatch'};

/**
 * Verifies an HMAC signature over a raw request body.
 *
 * The body must be the **raw** text. Re-serialising parsed JSON changes key order and
 * whitespace, so the digest no longer matches and every webhook fails verification —
 * the single most common way this goes wrong.
 *
 * When a timestamp is signed alongside the body, it is checked against
 * `toleranceSeconds`. Without that, a captured request stays valid forever, and a
 * replayed `payment_succeeded` marks a second order paid.
 */
export function verifyHmac(options: HmacOptions): HmacResult {
	const {payload, signature, secret, timestamp, toleranceSeconds = 300, algorithm = 'sha256'} = options;

	if (!secret) return {valid: false, reason: 'no_secret'};
	if (!signature) return {valid: false, reason: 'no_signature'};

	if (timestamp !== undefined && timestamp !== null && toleranceSeconds > 0) {
		const sent = Number(timestamp);
		if (!Number.isFinite(sent)) return {valid: false, reason: 'stale'};
		const skew = Math.abs(Date.now() / 1000 - sent);
		if (skew > toleranceSeconds) return {valid: false, reason: 'stale'};
	}

	// The timestamp is part of the signed material when present; signing the body
	// alone would let an attacker keep a valid signature and move the timestamp
	// forward.
	const signedPayload = timestamp === undefined || timestamp === null ? payload : `${timestamp}.${payload}`;
	const expected = createHmac(algorithm, secret).update(signedPayload, 'utf8').digest('hex');

	return safeEqual(expected, signature.trim().toLowerCase()) ? {valid: true} : {valid: false, reason: 'mismatch'};
}

/**
 * Authorizes a request to an internal endpoint.
 *
 * Accepts the secret as `Authorization: Bearer …` or as `x-internal-secret`. Vercel
 * cron cannot set an `Authorization` header on a scheduled invocation, which is why
 * the second form exists.
 */
export const INTERNAL_SECRET_HEADER = 'x-internal-secret';

export function isAuthorizedInternalRequest(headers: Headers, expected: string | null | undefined): boolean {
	if (!expected) return false;

	const bearer = bearerToken(headers.get('authorization'));
	if (bearer && safeEqual(bearer, expected)) return true;

	return safeEqual(headers.get(INTERNAL_SECRET_HEADER), expected);
}

// Idempotency keys are deliberately not here. They live in `src/lib/idempotency.ts`
// because the browser mints them too — the key identifies a customer's order attempt and
// has to survive a retry of the same submission, so it cannot be generated per request on
// the server. Two implementations of the same key format is the kind of divergence this
// migration is removing, not adding.
