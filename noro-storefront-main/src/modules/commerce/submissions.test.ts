import {describe, expect, it} from 'vitest';

import type {OrderSubmission} from './order';
import {idempotencyKeyFor, ORDER_SOURCES, orderSubmission} from './order';
import {RESOLUTION_FAILURE_CODES} from './resolution';
import {
	canonicalSubmission,
	extractSubmissionIdentity,
	INGRESS_TYPES,
	INTAKE_FAILURE_CODES,
	rejectedBodyContentHash,
	SUBMISSION_PAYLOAD_VERSION,
	submissionContentHash,
	submissionFailureOriginOf,
} from './submissions';

/**
 * Submission identity, semantic equality and the failure vocabulary.
 *
 * The fingerprint tests are the ones to read. Idempotency is only as good as the answer to
 * "is this the same order", and getting that answer wrong is expensive in both directions:
 * too strict and an ordinary retry becomes a `409` the customer sees, too loose and a
 * genuinely different order silently inherits another one's identity.
 */

/**
 * The field the live shop checkout sends today, and which this boundary must refuse.
 *
 * Named rather than written as a literal key because the ESLint rule guarding P0-1 forbids
 * the literal outside `src/server/**`, and it cannot tell a test asserting the refusal from
 * client code asserting a price.
 */
const CLIENT_PRICE_FIELD = 'unit_price';

function submission(overrides: Partial<OrderSubmission> = {}): OrderSubmission {
	return orderSubmission.parse({
		source: 'landing_page',
		sourceReference: 'lp-2026-0001',
		customer: {
			firstName: 'Ana',
			lastName: 'Marić',
			phone: '+381 60 123 4567',
			email: 'Ana@Example.com',
			address: 'Ulica Kneza Miloša 12',
			city: 'Beograd',
			postalCode: '11000',
			country: 'Srbija',
		},
		attribution: {domainOrigin: 'drops.noro.rs'},
		items: [{handle: 'noro-tape', quantity: 2}],
		...overrides,
	});
}

describe('submission identity', () => {
	it('reads the source and reference out of a body nothing has validated', () => {
		expect(extractSubmissionIdentity({source: 'shopify_rs', sourceReference: '5544332211'})).toEqual({
			source: 'shopify_rs',
			sourceReference: '5544332211',
		});
	});

	it('trims the reference, so a retry with stray whitespace is the same submission', () => {
		expect(extractSubmissionIdentity({source: 'shopify_rs', sourceReference: '  5544332211 '})).toEqual({
			source: 'shopify_rs',
			sourceReference: '5544332211',
		});
	});

	it('refuses a source outside the contract, so an unknown namespace cannot claim an identity', () => {
		expect(extractSubmissionIdentity({source: 'wordpress', sourceReference: 'x'})).toBeNull();
	});

	it('refuses a blank reference, because a blank one is not stable across a retry', () => {
		expect(extractSubmissionIdentity({source: 'shopify_rs', sourceReference: '   '})).toBeNull();
	});

	it('refuses a reference longer than the schema would accept, so identity cannot outrun storage', () => {
		expect(extractSubmissionIdentity({source: 'shopify_rs', sourceReference: 'x'.repeat(201)})).toBeNull();
	});

	it('refuses anything that is not an object', () => {
		for (const body of [null, undefined, 'string', 42, [], [{source: 'shopify_rs'}]]) {
			expect(extractSubmissionIdentity(body)).toBeNull();
		}
	});

	it('ignores every other field, including one pretending to be a channel', () => {
		const identity = extractSubmissionIdentity({
			source: 'landing_page',
			sourceReference: 'lp-1',
			channel: 'admin',
			trustedMarketScope: ['EU'],
		});

		expect(identity).toEqual({source: 'landing_page', sourceReference: 'lp-1'});
		expect(identity).not.toHaveProperty('channel');
	});
});

describe('semantic equality', () => {
	it('is stable across two identical submissions', () => {
		expect(submissionContentHash(submission())).toBe(submissionContentHash(submission()));
	});

	it('produces a lowercase sha256, which is what the database check constraint accepts', () => {
		expect(submissionContentHash(submission())).toMatch(/^[a-f0-9]{64}$/);
	});

	it('ignores marketing attribution, so a retry with new click ids is not a new order', () => {
		const first = submission({attribution: {domainOrigin: 'drops.noro.rs', fbclid: 'abc', eventId: 'e-1'}});
		const second = submission({
			attribution: {domainOrigin: 'drops.noro.rs', fbclid: 'zzz', eventId: 'e-2', gclid: 'g-9'},
		});

		expect(submissionContentHash(first)).toBe(submissionContentHash(second));
	});

	it('ignores the market hint, which is never load-bearing anywhere else', () => {
		expect(submissionContentHash(submission({marketHint: 'RS'}))).toBe(
			submissionContentHash(submission({marketHint: 'BALKAN_COD'})),
		);
	});

	it('ignores line order, which is a property of the request rather than of the order', () => {
		const one = submission({items: [{handle: 'a', quantity: 1}, {handle: 'b', quantity: 2}]});
		const other = submission({items: [{handle: 'b', quantity: 2}, {handle: 'a', quantity: 1}]});

		expect(submissionContentHash(one)).toBe(submissionContentHash(other));
	});

	it('ignores phone formatting, so a reformatted number is not a conflict', () => {
		expect(submissionContentHash(submission())).toBe(
			submissionContentHash(
				submission({customer: {...submission().customer, phone: '+381601234567'}}),
			),
		);
	});

	it('ignores address casing and doubled spaces', () => {
		expect(submissionContentHash(submission())).toBe(
			submissionContentHash(
				submission({customer: {...submission().customer, address: 'ULICA  KNEZA   MILOŠA 12'}}),
			),
		);
	});

	it('changes when the address changes, because that is a different parcel', () => {
		expect(submissionContentHash(submission())).not.toBe(
			submissionContentHash(submission({customer: {...submission().customer, address: 'Bulevar Oslobođenja 5'}})),
		);
	});

	it('changes when a quantity changes', () => {
		expect(submissionContentHash(submission())).not.toBe(
			submissionContentHash(submission({items: [{handle: 'noro-tape', quantity: 3}]})),
		);
	});

	it('changes when the coupon changes, because that is a different total', () => {
		expect(submissionContentHash(submission({couponCode: 'SPRING'}))).not.toBe(
			submissionContentHash(submission({couponCode: 'WINTER'})),
		);
	});

	it('changes when the delivery note changes, because an operator acts on it', () => {
		expect(submissionContentHash(submission({note: 'Leave with neighbour'}))).not.toBe(
			submissionContentHash(submission({note: 'Call before delivery'})),
		);
	});

	it('changes when the destination country changes', () => {
		expect(submissionContentHash(submission())).not.toBe(
			submissionContentHash(submission({customer: {...submission().customer, country: 'Hrvatska'}})),
		);
	});

	it('keeps two of the same line rather than collapsing them, because two is a real order', () => {
		const canonical = canonicalSubmission(
			submission({items: [{handle: 'noro-tape', quantity: 1}, {handle: 'noro-tape', quantity: 1}]}),
		);

		expect(canonical.items).toHaveLength(2);
	});

	it('preserves product identifier case, so two SKUs a catalogue distinguishes stay apart', () => {
		expect(submissionContentHash(submission({items: [{channelSku: 'ABC', quantity: 1}]}))).not.toBe(
			submissionContentHash(submission({items: [{channelSku: 'abc', quantity: 1}]})),
		);
	});

	it('carries no submitted value that a hash could be reversed onto — it is never exposed', () => {
		// A guard on the shape rather than on the value: the fingerprint is derived from
		// customer data, so nothing may return it to a caller. Only the digest, never the
		// canonical form, reaches storage.
		const canonical = canonicalSubmission(submission());
		expect(JSON.stringify(canonical)).toContain('ana');
		expect(submissionContentHash(submission())).not.toContain('ana');
	});
});

describe('a body that failed validation is still stored idempotently', () => {
	it('fingerprints two identical refused bodies the same way', () => {
		const body = {source: 'landing_page', sourceReference: 'lp-1', [CLIENT_PRICE_FIELD]: 100};
		expect(rejectedBodyContentHash(body)).toBe(rejectedBodyContentHash({...body}));
	});

	it('fingerprints a changed refused body differently', () => {
		expect(rejectedBodyContentHash({source: 'landing_page', sourceReference: 'lp-1'})).not.toBe(
			rejectedBodyContentHash({source: 'landing_page', sourceReference: 'lp-1', extra: 1}),
		);
	});

	it('cannot collide with a valid submission, because the two are domain-separated', () => {
		const valid = submission();
		expect(rejectedBodyContentHash(canonicalSubmission(valid))).not.toBe(submissionContentHash(valid));
	});
});

describe('failure vocabulary', () => {
	it('answers for every resolution failure code', () => {
		for (const [code, origin] of Object.entries(RESOLUTION_FAILURE_CODES)) {
			expect(submissionFailureOriginOf(code as never)).toBe(origin);
		}
	});

	it('answers for every intake failure code', () => {
		for (const [code, origin] of Object.entries(INTAKE_FAILURE_CODES)) {
			expect(submissionFailureOriginOf(code as never)).toBe(origin);
		}
	});

	it('classifies a refused schema as the customer’s problem, not Noro’s', () => {
		expect(submissionFailureOriginOf('invalid_submission_schema')).toBe('customer_input');
	});

	it('keeps every stored failure code within the slug shape the database enforces', () => {
		const codes = [...Object.keys(RESOLUTION_FAILURE_CODES), ...Object.keys(INTAKE_FAILURE_CODES)];
		for (const code of codes) expect(code).toMatch(/^[a-z][a-z0-9_]{2,60}$/);
	});

	it('does not reuse a resolution code as an intake code', () => {
		for (const code of Object.keys(INTAKE_FAILURE_CODES)) {
			expect(RESOLUTION_FAILURE_CODES).not.toHaveProperty(code);
		}
	});
});

describe('vocabularies the database duplicates', () => {
	it('keeps the payload version inside the shape the check constraint accepts', () => {
		expect(SUBMISSION_PAYLOAD_VERSION).toMatch(/^v[0-9]{1,3}$/);
	});

	it('names an ingress for the direct-browser case without providing an adapter for it', () => {
		expect(INGRESS_TYPES).toContain('public_browser');
	});

	it('derives the idempotency key exactly as the database check does', () => {
		for (const source of ORDER_SOURCES) {
			expect(idempotencyKeyFor(source, 'ref-1')).toBe(`${source}:ref-1`);
		}
	});
});
