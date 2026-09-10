import {describe, expect, it} from 'vitest';

import {buildCorvusCheckoutForm, type CorvusCheckoutFormInput, normalizeCorvusCart} from './checkout-form';
import {CorvusError} from './errors';
import {corvusSignature} from './signature';

/** A fixture key. Not a credential of any store. */
const FIXTURE_KEY = 'fixture-secret-key-not-a-real-credential';
const NOW = new Date('2026-08-26T12:00:00Z');
const RETURN_ORIGINS = ['https://noro.eu'];

function input(overrides: Partial<CorvusCheckoutFormInput> = {}): CorvusCheckoutFormInput {
	return {
		checkoutUrl: 'https://wallet.test.corvuspay.com/checkout/',
		storeId: '2029',
		secretKey: FIXTURE_KEY,
		orderNumber: 'N1ABCDEFGHIJKLMNOPQRSTUVWXYZ12',
		language: 'en',
		currency: 'EUR',
		amountMinor: 1000,
		cart: 'noro-dropsx1',
		requireComplete: false,
		cardholderCountryCode: 'DE',
		successUrl: 'https://noro.eu/api/v1/payments/corvus/return/success',
		cancelUrl: 'https://noro.eu/api/v1/payments/corvus/return/cancel',
		now: NOW,
		...overrides,
	};
}

describe('buildCorvusCheckoutForm', () => {
	it('emits the mandatory fields, API version 1.6, a decimal amount and a signature over all of them', () => {
		const form = buildCorvusCheckoutForm(input(), RETURN_ORIGINS);
		expect(form.action).toBe('https://wallet.test.corvuspay.com/checkout/');
		expect(form.method).toBe('POST');
		expect(form.fields).toMatchObject({
			version: '1.6',
			store_id: '2029',
			order_number: 'N1ABCDEFGHIJKLMNOPQRSTUVWXYZ12',
			language: 'en',
			currency: 'EUR',
			amount: '10.00',
			cart: 'noro-dropsx1',
			require_complete: 'false',
			cardholder_country_code: 'DE',
			success_url: 'https://noro.eu/api/v1/payments/corvus/return/success',
			cancel_url: 'https://noro.eu/api/v1/payments/corvus/return/cancel',
		});
		const {signature, ...rest} = form.fields;
		expect(signature).toBe(corvusSignature(rest, FIXTURE_KEY));
	});

	it('never places the secret key in the form', () => {
		const form = buildCorvusCheckoutForm(input(), RETURN_ORIGINS);
		expect(JSON.stringify(form)).not.toContain(FIXTURE_KEY);
	});

	it('takes the amount from integer minor units, never from a caller-formatted string', () => {
		expect(buildCorvusCheckoutForm(input({amountMinor: 479000, currency: 'RSD'}), RETURN_ORIGINS).fields.amount).toBe('4790.00');
		expect(() => buildCorvusCheckoutForm(input({amountMinor: 0}), RETURN_ORIGINS)).toThrow(RangeError);
		expect(() => buildCorvusCheckoutForm(input({amountMinor: 10.5}), RETURN_ORIGINS)).toThrow(TypeError);
	});

	it('normalises the cart to ASCII without spaces and caps it at 255', () => {
		expect(normalizeCorvusCart('order 256')).toBe('order256');
		expect(normalizeCorvusCart('Noro Drops × 3, Čaj')).toBe('NoroDrops3,Caj');
		expect(normalizeCorvusCart('')).toBe('order');
		expect(normalizeCorvusCart('x'.repeat(300))).toHaveLength(255);
	});

	it('refuses an order number outside the letters-and-digits rule', () => {
		expect(() => buildCorvusCheckoutForm(input({orderNumber: 'order-1'}), RETURN_ORIGINS)).toThrow(CorvusError);
		expect(() => buildCorvusCheckoutForm(input({orderNumber: 'x'.repeat(37)}), RETURN_ORIGINS)).toThrow(/order_number/);
	});

	it('refuses an unsupported language, an unlisted currency and a malformed country', () => {
		expect(() => buildCorvusCheckoutForm(input({language: 'sr-RS'}), RETURN_ORIGINS)).toThrow(/language/);
		expect(() => buildCorvusCheckoutForm(input({currency: 'XXX'}), RETURN_ORIGINS)).toThrow(/currency/);
		expect(() => buildCorvusCheckoutForm(input({cardholderCountryCode: 'Germany'}), RETURN_ORIGINS)).toThrow(/cardholder_country_code/);
	});

	it('accepts rs as a language and uppercases the country and currency', () => {
		const form = buildCorvusCheckoutForm(input({language: 'RS', currency: 'eur', cardholderCountryCode: 'de'}), RETURN_ORIGINS);
		expect(form.fields.language).toBe('rs');
		expect(form.fields.currency).toBe('EUR');
		expect(form.fields.cardholder_country_code).toBe('DE');
	});

	it('refuses return URLs outside the configured origin, non-https, with credentials, or over 200 characters', () => {
		expect(() => buildCorvusCheckoutForm(input({successUrl: 'https://evil.example/return'}), RETURN_ORIGINS)).toThrow(/origin/);
		expect(() => buildCorvusCheckoutForm(input({cancelUrl: 'http://noro.eu/cancel'}), RETURN_ORIGINS)).toThrow(/https/);
		expect(() => buildCorvusCheckoutForm(input({successUrl: 'https://user:pw@noro.eu/x'}), RETURN_ORIGINS)).toThrow(/credentials/);
		expect(() => buildCorvusCheckoutForm(input({successUrl: `https://noro.eu/${'a'.repeat(200)}`}), RETURN_ORIGINS)).toThrow(/200/);
	});

	it('tolerates http for localhost only', () => {
		const local = ['http://localhost:3005'];
		const form = buildCorvusCheckoutForm(
			input({successUrl: 'http://localhost:3005/api/v1/payments/corvus/return/success', cancelUrl: 'http://localhost:3005/api/v1/payments/corvus/return/cancel'}),
			local,
		);
		expect(form.fields.success_url).toContain('localhost');
	});

	it('refuses a checkout URL that is not https or carries a query string', () => {
		expect(() => buildCorvusCheckoutForm(input({checkoutUrl: 'http://wallet.test.corvuspay.com/checkout/'}), RETURN_ORIGINS)).toThrow(/https/);
		expect(() => buildCorvusCheckoutForm(input({checkoutUrl: 'https://wallet.test.corvuspay.com/checkout/?x=1'}), RETURN_ORIGINS)).toThrow(/query/);
	});

	it('bounds best_before to at most 900 seconds ahead and refuses a past value', () => {
		const nowSeconds = Math.floor(NOW.getTime() / 1000);
		expect(buildCorvusCheckoutForm(input({bestBefore: nowSeconds + 900}), RETURN_ORIGINS).fields.best_before).toBe(String(nowSeconds + 900));
		expect(() => buildCorvusCheckoutForm(input({bestBefore: nowSeconds + 901}), RETURN_ORIGINS)).toThrow(/900/);
		expect(() => buildCorvusCheckoutForm(input({bestBefore: nowSeconds}), RETURN_ORIGINS)).toThrow(/future/);
	});

	it('adds subscription=true only when asked, and validates additional_order_number', () => {
		expect(buildCorvusCheckoutForm(input(), RETURN_ORIGINS).fields.subscription).toBeUndefined();
		expect(buildCorvusCheckoutForm(input({subscription: true}), RETURN_ORIGINS).fields.subscription).toBe('true');
		expect(buildCorvusCheckoutForm(input({additionalOrderNumber: 'chk_01'}), RETURN_ORIGINS).fields.additional_order_number).toBe('chk_01');
		expect(() => buildCorvusCheckoutForm(input({additionalOrderNumber: 'has space'}), RETURN_ORIGINS)).toThrow(/additional_order_number/);
	});

	it('prefills cardholder fields when valid and drops them silently when not', () => {
		const good = buildCorvusCheckoutForm(input({cardholder: {name: 'Ana', surname: 'Horvat', email: 'ana@example.com'}}), RETURN_ORIGINS);
		expect(good.fields.cardholder_name).toBe('Ana');
		expect(good.fields.cardholder_surname).toBe('Horvat');
		expect(good.fields.cardholder_email).toBe('ana@example.com');
		const bad = buildCorvusCheckoutForm(input({cardholder: {name: 'x'.repeat(41), email: 'not-an-email'}}), RETURN_ORIGINS);
		expect(bad.fields.cardholder_name).toBeUndefined();
		expect(bad.fields.cardholder_email).toBeUndefined();
	});

	it('returns frozen fields so a caller cannot alter a signed form', () => {
		const form = buildCorvusCheckoutForm(input(), RETURN_ORIGINS);
		expect(Object.isFrozen(form.fields)).toBe(true);
	});
});
