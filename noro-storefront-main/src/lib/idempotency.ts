/**
 * Idempotency keys for order submission.
 *
 * Order intake has no duplicate protection: the only guard is `disabled={busy}`
 * on the submit button, which React applies on the next render and therefore
 * does not prevent two clicks inside the same tick. A network timeout is worse —
 * the request may have succeeded, and a retry creates a second real order with a
 * second real delivery.
 *
 * The key identifies a logical order attempt, not an HTTP request. It is created
 * when the customer first submits and reused for every retry of that same
 * submission, so the server can recognise a repeat. It is discarded once an order
 * is created, so the customer's next order gets a fresh key.
 *
 * This is only half of the mechanism. The CRM must enforce a unique constraint on
 * the key and return the original order on a repeat; until it does, the key is
 * recorded but not acted upon. See docs/architecture/04-commerce-lifecycles.md.
 */

/** Header name. `Idempotency-Key` is the de facto convention (Stripe, IETF draft). */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key';

export function newIdempotencyKey(): string {
	// Available in every browser secure context (localhost included) and in Node 19+.
	if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
		return crypto.randomUUID();
	}

	// Fallback for a non-secure context, e.g. a plain-http preview host.
	if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
		const bytes = crypto.getRandomValues(new Uint8Array(16));
		bytes[6] = (bytes[6] & 0x0f) | 0x40;
		bytes[8] = (bytes[8] & 0x3f) | 0x80;
		const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
		return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
	}

	// Last resort. Not collision-proof, but a duplicate key is a missed dedupe
	// rather than a wrong order, and every supported target has Web Crypto.
	return `fallback-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
