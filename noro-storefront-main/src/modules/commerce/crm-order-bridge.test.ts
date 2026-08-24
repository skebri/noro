import {describe, expect, it} from 'vitest';

import {
	CRM_CANONICAL_ORDER_ID_SOURCE,
	CRM_IDEMPOTENCY_HEADER,
	CRM_SOURCE_REFERENCE_PATTERN,
	CRM_SOURCE_SYSTEM,
	crmSourceReference,
	PURCHASE_EVENT_OWNER,
} from './crm-order-bridge';
import {IDEMPOTENCY_HEADER} from '@/lib/idempotency';

/**
 * The bridge is designed and not built. What can be tested now is the identity, because it
 * becomes production data in `noro_orders.orders` the moment the bridge is switched on and
 * cannot be reshaped afterwards without a migration over live orders.
 *
 * The CRM validates the same rules on its side — see
 * `server/storefront/order-idempotency.js` and its tests. These assertions exist so that a
 * change here that would be refused there fails at build time rather than at runtime.
 */

describe('crmSourceReference', () => {
	const submission = {id: '7c0f1f2e-9a3b-4c5d-8e6f-0a1b2c3d4e5f'};

	it('is the submission id, so every retry of one submission carries one reference', () => {
		expect(crmSourceReference(submission)).toBe(submission.id);
		expect(crmSourceReference(submission)).toBe(crmSourceReference(submission));
	});

	it('trims, because a trailing newline from a spreadsheet row is not a different order', () => {
		expect(crmSourceReference({id: ` ${submission.id}\n`})).toBe(submission.id);
	});

	it('refuses anything that is not a submission UUID', () => {
		// The CRM pins this namespace to a UUID. Sending anything else earns a 400 there;
		// failing here instead means the mistake is visible before it reaches the network.
		for (const bad of ['', '   ', 'ORD-1001', 'nx:shop:1001', 'marko@example.com', '+381601234567']) {
			expect(() => crmSourceReference({id: bad})).toThrow(TypeError);
		}
	});

	it('cannot express a composite key', () => {
		// §7: an idempotency key must never be built out of PII. A colon is not in the CRM's
		// reference charset at all, so `phone:total` is unrepresentable rather than discouraged.
		expect(CRM_SOURCE_REFERENCE_PATTERN.test('381601234567:4790')).toBe(false);
	});
});

describe('the namespace', () => {
	it('is the one the CRM reserves for this repository', () => {
		expect(CRM_SOURCE_SYSTEM).toBe('noro_commerce');
	});

	it('carries no prefix, because the namespace is already a column', () => {
		// A `nx:` prefix inside the reference would be the namespace written twice, in two
		// places free to disagree. Reconciliation reads `WHERE source_system = 'noro_commerce'`.
		expect(crmSourceReference({id: '7c0f1f2e-9a3b-4c5d-8e6f-0a1b2c3d4e5f'}).startsWith('nx:')).toBe(false);
	});
});

describe('the idempotency header', () => {
	it('is the one this repository already sends', () => {
		expect(CRM_IDEMPOTENCY_HEADER).toBe(IDEMPOTENCY_HEADER);
	});
});

describe('the canonical order link', () => {
	it('points at the immutable CRM identifier, not the serial primary key', () => {
		// `order_submissions.canonical_order_id` has to hold something that survives a
		// database rebuild and is already the join key elsewhere: the Meta event_id, the
		// thank-you lookup, the OMS order_id, `coupon_usages.order_internal_id`.
		expect(CRM_CANONICAL_ORDER_ID_SOURCE).toBe('orders.internal_order_id');
	});
});

describe('purchase event ownership', () => {
	it('is the CRM for the whole transitional period', () => {
		// The CRM fires Klaviyo and Meta CAPI itself. Those calls are now gated on
		// `created === true`, so a replay emits nothing — but the emitter is still the CRM,
		// and Meta dedupe uses `event_id = internal_order_id`, minted inside `createOrder`.
		expect(PURCHASE_EVENT_OWNER).toBe('crm');
	});
});
