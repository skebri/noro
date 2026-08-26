import {describe, expect, it} from 'vitest';

import {cardCheckoutRequestSchema, paymentAttemptIdSchema} from './request';

const VALID = {
	items: [{handle: 'noro-drops', variant_id: null, qty: 2}],
	customer: {
		first_name: 'Ana',
		last_name: 'Horvat',
		email: 'ana@example.com',
		phone: '+385911234567',
		address: 'Ilica 1',
		city: 'Zagreb',
		zip: '10000',
		country: 'hr',
	},
};

describe('cardCheckoutRequestSchema', () => {
	it('accepts identity, quantity, a coupon code and the customer, and uppercases the country', () => {
		const parsed = cardCheckoutRequestSchema.parse({...VALID, coupon_code: 'WELCOME'});
		expect(parsed.customer.country).toBe('HR');
		expect(parsed.payment_type).toBe('one_time');
		expect(parsed.items[0]).toEqual({handle: 'noro-drops', variant_id: null, qty: 2});
	});

	it('refuses any monetary field anywhere in the body', () => {
		// The line-level price keys are built from JSON text: the repository's ESLint rule
		// refuses a `unit_price` property literal in client-side code, which is the same
		// invariant this test proves the server enforces.
		const pricedLine = (json: string) => ({...VALID, items: [{...VALID.items[0], ...(JSON.parse(json) as object)}]});
		for (const body of [
			{...VALID, amount: '10.00'},
			{...VALID, total: 1000},
			{...VALID, currency: 'EUR'},
			pricedLine('{"unit_price": 10}'),
			pricedLine('{"price": 10}'),
			pricedLine('{"line_total": 10}'),
			{...VALID, discount: 5},
			{...VALID, market_code: 'EU'},
		]) {
			expect(cardCheckoutRequestSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
		}
	});

	it('requires an email, a two-letter country and at least one line', () => {
		expect(cardCheckoutRequestSchema.safeParse({...VALID, customer: {...VALID.customer, email: 'nope'}}).success).toBe(false);
		expect(cardCheckoutRequestSchema.safeParse({...VALID, customer: {...VALID.customer, country: 'Croatia'}}).success).toBe(false);
		expect(cardCheckoutRequestSchema.safeParse({...VALID, items: []}).success).toBe(false);
		expect(cardCheckoutRequestSchema.safeParse({...VALID, items: [{...VALID.items[0], qty: 0}]}).success).toBe(false);
	});

	it('accepts a subscription only with explicit consent shape', () => {
		expect(cardCheckoutRequestSchema.safeParse({...VALID, payment_type: 'subscription', subscription_consent: {accepted: true, version: '2026-08'}}).success).toBe(true);
		expect(cardCheckoutRequestSchema.safeParse({...VALID, payment_type: 'subscription', subscription_consent: {accepted: false, version: '2026-08'}}).success).toBe(false);
		expect(cardCheckoutRequestSchema.safeParse({...VALID, payment_type: 'weekly'}).success).toBe(false);
	});
});

describe('paymentAttemptIdSchema', () => {
	it('accepts only a UUID', () => {
		expect(paymentAttemptIdSchema.safeParse('123e4567-e89b-42d3-a456-426614174000').success).toBe(true);
		expect(paymentAttemptIdSchema.safeParse('N1ABC').success).toBe(false);
		expect(paymentAttemptIdSchema.safeParse('../status').success).toBe(false);
	});
});
