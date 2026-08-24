import {describe, expect, it} from 'vitest';

import {IDEMPOTENCY_HEADER, newIdempotencyKey} from './idempotency';

describe('newIdempotencyKey', () => {
	it('returns a v4 UUID', () => {
		expect(newIdempotencyKey()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
	});

	it('returns a distinct key on every call', () => {
		const keys = new Set(Array.from({length: 1000}, newIdempotencyKey));
		expect(keys.size).toBe(1000);
	});

	it('uses the conventional header name', () => {
		// Stripe and the IETF draft both use this spelling; a CRM implementing
		// either will match without configuration.
		expect(IDEMPOTENCY_HEADER).toBe('Idempotency-Key');
	});
});
