import {createHmac} from 'node:crypto';

import {describe, expect, it} from 'vitest';

import {
	bearerToken,
	INTERNAL_SECRET_HEADER,
	isAuthorizedInternalRequest,
	safeEqual,
	verifyHmac,
	verifySecret,
} from './security';

const SECRET = 'a'.repeat(48);

function sign(payload: string, secret = SECRET, timestamp?: number): string {
	const material = timestamp === undefined ? payload : `${timestamp}.${payload}`;
	return createHmac('sha256', secret).update(material, 'utf8').digest('hex');
}

describe('safeEqual', () => {
	it('accepts identical strings', () => {
		expect(safeEqual('abc', 'abc')).toBe(true);
	});

	it('rejects different strings of equal length', () => {
		expect(safeEqual('abc', 'abd')).toBe(false);
	});

	it('rejects different lengths without throwing', () => {
		expect(safeEqual('abc', 'abcd')).toBe(false);
	});

	it('rejects null and undefined rather than treating them as empty', () => {
		expect(safeEqual(null, null)).toBe(false);
		expect(safeEqual(undefined, undefined)).toBe(false);
		expect(safeEqual('', undefined)).toBe(false);
	});

	it('compares by bytes, so multi-byte characters cannot collide', () => {
		expect(safeEqual('é', 'é')).toBe(true);
		expect(safeEqual('é', 'e')).toBe(false);
	});
});

describe('verifySecret', () => {
	it('accepts the expected value', () => {
		expect(verifySecret(SECRET, SECRET)).toBe(true);
	});

	it('rejects everything when no secret is configured', () => {
		// The dangerous default: an unconfigured secret must not become a wildcard.
		expect(verifySecret('anything', undefined)).toBe(false);
		expect(verifySecret('', '')).toBe(false);
	});
});

describe('bearerToken', () => {
	it('extracts the token', () => {
		expect(bearerToken('Bearer abc123')).toBe('abc123');
	});

	it('is case-insensitive on the scheme, per RFC 7235', () => {
		expect(bearerToken('bearer abc123')).toBe('abc123');
		expect(bearerToken('BEARER abc123')).toBe('abc123');
	});

	it('tolerates extra whitespace', () => {
		expect(bearerToken('  Bearer   abc123  ')).toBe('abc123');
	});

	it('returns null for a missing or malformed header', () => {
		expect(bearerToken(null)).toBeNull();
		expect(bearerToken('abc123')).toBeNull();
		expect(bearerToken('Basic abc123')).toBeNull();
		expect(bearerToken('Bearer')).toBeNull();
	});
});

describe('verifyHmac', () => {
	const payload = '{"event":"order.created","id":"ord_1"}';

	it('accepts a correct signature', () => {
		expect(verifyHmac({payload, signature: sign(payload), secret: SECRET})).toEqual({valid: true});
	});

	it('rejects a tampered payload', () => {
		const signature = sign(payload);
		const tampered = payload.replace('ord_1', 'ord_2');
		expect(verifyHmac({payload: tampered, signature, secret: SECRET})).toEqual({
			valid: false,
			reason: 'mismatch',
		});
	});

	it('rejects a signature made with another secret', () => {
		expect(verifyHmac({payload, signature: sign(payload, 'b'.repeat(48)), secret: SECRET})).toEqual({
			valid: false,
			reason: 'mismatch',
		});
	});

	it('distinguishes a missing secret from a missing signature', () => {
		expect(verifyHmac({payload, signature: sign(payload), secret: undefined})).toEqual({
			valid: false,
			reason: 'no_secret',
		});
		expect(verifyHmac({payload, signature: null, secret: SECRET})).toEqual({
			valid: false,
			reason: 'no_signature',
		});
	});

	it('accepts an uppercase hex signature', () => {
		expect(verifyHmac({payload, signature: sign(payload).toUpperCase(), secret: SECRET})).toEqual({valid: true});
	});

	it('accepts a fresh timestamped signature', () => {
		const timestamp = Math.floor(Date.now() / 1000);
		expect(
			verifyHmac({payload, signature: sign(payload, SECRET, timestamp), secret: SECRET, timestamp}),
		).toEqual({valid: true});
	});

	it('rejects a replayed request outside the tolerance window', () => {
		const timestamp = Math.floor(Date.now() / 1000) - 600;
		expect(
			verifyHmac({payload, signature: sign(payload, SECRET, timestamp), secret: SECRET, timestamp}),
		).toEqual({valid: false, reason: 'stale'});
	});

	it('rejects a future timestamp as readily as a past one', () => {
		const timestamp = Math.floor(Date.now() / 1000) + 600;
		expect(
			verifyHmac({payload, signature: sign(payload, SECRET, timestamp), secret: SECRET, timestamp}),
		).toEqual({valid: false, reason: 'stale'});
	});

	it('rejects a non-numeric timestamp', () => {
		expect(verifyHmac({payload, signature: sign(payload), secret: SECRET, timestamp: 'yesterday'})).toEqual({
			valid: false,
			reason: 'stale',
		});
	});

	it('signs the timestamp along with the body, so it cannot be moved forward', () => {
		// Signature over the body alone, presented with a timestamp: must not verify.
		const timestamp = Math.floor(Date.now() / 1000);
		expect(verifyHmac({payload, signature: sign(payload), secret: SECRET, timestamp})).toEqual({
			valid: false,
			reason: 'mismatch',
		});
	});

	it('honours a disabled tolerance for senders that do not timestamp', () => {
		const timestamp = Math.floor(Date.now() / 1000) - 100_000;
		expect(
			verifyHmac({
				payload,
				signature: sign(payload, SECRET, timestamp),
				secret: SECRET,
				timestamp,
				toleranceSeconds: 0,
			}),
		).toEqual({valid: true});
	});
});

describe('isAuthorizedInternalRequest', () => {
	it('accepts the secret as a bearer token', () => {
		const headers = new Headers({authorization: `Bearer ${SECRET}`});
		expect(isAuthorizedInternalRequest(headers, SECRET)).toBe(true);
	});

	it('accepts the header form, which is what Vercel cron can set', () => {
		const headers = new Headers({[INTERNAL_SECRET_HEADER]: SECRET});
		expect(isAuthorizedInternalRequest(headers, SECRET)).toBe(true);
	});

	it('rejects a wrong secret in either position', () => {
		expect(isAuthorizedInternalRequest(new Headers({authorization: 'Bearer nope'}), SECRET)).toBe(false);
		expect(isAuthorizedInternalRequest(new Headers({[INTERNAL_SECRET_HEADER]: 'nope'}), SECRET)).toBe(false);
	});

	it('rejects an unauthenticated request', () => {
		expect(isAuthorizedInternalRequest(new Headers(), SECRET)).toBe(false);
	});

	it('rejects every request when the secret is not configured', () => {
		expect(isAuthorizedInternalRequest(new Headers({[INTERNAL_SECRET_HEADER]: 'x'}), undefined)).toBe(false);
	});
});
