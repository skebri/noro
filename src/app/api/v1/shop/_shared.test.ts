import {describe, expect, it} from 'vitest';

import {abandonedCartSchema, contactSchema, landingOrderSchema, orderSchema, priceCartSchema, shopOrderSchema} from './_shared';

const customer = {first_name: 'Ana', last_name: 'Marić', phone: '0601234567', address: 'Kneza Miloša 12', city: 'Beograd', zip: '11000', email: 'ana@example.com'};

describe('storefront API request schemas', () => {
	it('accepts identity and quantity for a cart', () => {
		expect(priceCartSchema.safeParse({coupon_code: 'TEST10', items: [{handle: 'noro-drops', qty: 3}]}).success).toBe(true);
	});

	it('refuses a price anywhere in a cart or order, rather than stripping it', () => {
		// The lint rule that bans `unit_price` in client code is what this test proves the server
		// enforces too; the literal is here precisely to be refused.
		// eslint-disable-next-line no-restricted-syntax
		for (const item of [{handle: 'noro-drops', qty: 3, unit_price: 1}, {handle: 'noro-drops', qty: 3, price: 1}, {handle: 'noro-drops', qty: 3, line_total: 1}]) {
			expect(priceCartSchema.safeParse({items: [item]}).success).toBe(false);
		}
		expect(shopOrderSchema.safeParse({customer, items: [{handle: 'noro-drops', qty: 1}], total: 1}).success).toBe(false);
		expect(shopOrderSchema.safeParse({customer, items: [{handle: 'noro-drops', qty: 1}], market_code: 'RS'}).success).toBe(false);
	});

	it('bounds quantities and sizes', () => {
		expect(priceCartSchema.safeParse({items: [{handle: 'noro-drops', qty: 0}]}).success).toBe(false);
		expect(priceCartSchema.safeParse({items: [{handle: 'noro-drops', qty: 101}]}).success).toBe(false);
		expect(priceCartSchema.safeParse({items: [{handle: 'noro-drops', qty: 1.5}]}).success).toBe(false);
		expect(priceCartSchema.safeParse({items: []}).success).toBe(false);
	});

	it('accepts both live order shapes through the union', () => {
		const shop = orderSchema.safeParse({source: 'shop', customer, items: [{handle: 'noro-drops', qty: 3}], attribution: {utm_source: 'facebook', first_touch: {utm_source: 'facebook', at: 'x'}}, cart_token: 'c_1'});
		expect(shop.success).toBe(true);
		const landing = orderSchema.safeParse({lp_id: 7, market_code: 'RS', tier_index: 1, customer, attribution: {utm: 'fb', campaign_id: 'c1'}});
		expect(landing.success).toBe(true);
		expect(landingOrderSchema.safeParse({lp_id: 7, tier_index: 1, customer, items: [{handle: 'x', qty: 1}]}).success).toBe(false);
	});

	it('requires the fields a courier needs', () => {
		expect(shopOrderSchema.safeParse({customer: {...customer, phone: ''}, items: [{handle: 'noro-drops', qty: 1}]}).success).toBe(false);
		expect(shopOrderSchema.safeParse({customer: {...customer, address: ''}, items: [{handle: 'noro-drops', qty: 1}]}).success).toBe(false);
	});

	it('validates the contact form and the abandoned-cart capture', () => {
		expect(contactSchema.safeParse({name: 'Ana', email: 'not-an-email', message: 'hi'}).success).toBe(false);
		expect(contactSchema.safeParse({name: 'Ana', email: 'ana@example.com', message: 'hi'}).success).toBe(true);
		expect(abandonedCartSchema.safeParse({token: 'c_1', customer: {email: 'ana@example.com'}, items: [{handle: 'noro-drops', qty: 1}]}).success).toBe(true);
		// eslint-disable-next-line no-restricted-syntax
		expect(abandonedCartSchema.safeParse({token: 'c_1', customer: {email: 'a'}, items: [{handle: 'noro-drops', qty: 1, unit_price: 5}]}).success).toBe(false);
	});
});
