import {createHmac} from 'node:crypto';

import {describe, expect, it} from 'vitest';

import {corvusSignature, corvusSignedMessage, hexDigestsEqual, verifyCorvusSignature} from './signature';

/**
 * The hosted-form signature against the manual's own worked example (v5.3.29, §3.2.2.1).
 *
 * The key and parameters below are the **documentation sample**, printed in the public
 * integration manual. They are not a Noro credential and never were one.
 *
 * One thing the example teaches that the prose does not: the manual lists the cart as
 * `order 256` (with a space) and prints the sorted string as `cartorder256` (without), and
 * only the second reproduces the published digest. This adapter therefore never sends a
 * space in `cart` — see `normalizeCorvusCart` — and this test pins the digest so the
 * decision is not silently reversed.
 */
const MANUAL_EXAMPLE_KEY = 'UNV3-i2otJw0rUWzA2lpcNRqTOYRWdAeTw';
const MANUAL_EXAMPLE_FIELDS = {
	version: '1.6',
	store_id: '2029',
	order_number: '1537270065109',
	amount: '10.00',
	currency: 'EUR',
	cart: 'order256',
	require_complete: 'false',
	language: 'hr',
	cardholder_country_code: 'HR',
};
const MANUAL_EXAMPLE_SIGNATURE = 'cd22a5132907a9f551777bb6c1de78129039e364c822ce94d3df362f269ab139';

describe('corvusSignedMessage', () => {
	it('sorts parameters by name and concatenates name+value with no separator', () => {
		expect(corvusSignedMessage(MANUAL_EXAMPLE_FIELDS)).toBe(
			'amount10.00cardholder_country_codeHRcartorder256currencyEURlanguagehrorder_number1537270065109require_completefalsestore_id2029version1.6',
		);
	});

	it('sorts in code-unit order, so cardholder_country_code precedes cart as the manual shows', () => {
		const message = corvusSignedMessage({cart: 'x', cardholder_country_code: 'HR'});
		expect(message).toBe('cardholder_country_codeHRcartx');
	});

	it('excludes the signature parameter itself and nothing else', () => {
		expect(corvusSignedMessage({b: '2', signature: 'abc', a: '1'})).toBe('a1b2');
	});

	it('keeps spaces inside a value', () => {
		expect(corvusSignedMessage({cart: 'order 256'})).toBe('cartorder 256');
	});

	it('is insensitive to the object key order the caller used', () => {
		const reversed = Object.fromEntries(Object.entries(MANUAL_EXAMPLE_FIELDS).reverse());
		expect(corvusSignedMessage(reversed)).toBe(corvusSignedMessage(MANUAL_EXAMPLE_FIELDS));
	});
});

describe('corvusSignature', () => {
	it('reproduces the manual’s published example digest', () => {
		expect(corvusSignature(MANUAL_EXAMPLE_FIELDS, MANUAL_EXAMPLE_KEY)).toBe(MANUAL_EXAMPLE_SIGNATURE);
	});

	it('documents that the example only reproduces without the space in cart', () => {
		const withSpace = corvusSignature({...MANUAL_EXAMPLE_FIELDS, cart: 'order 256'}, MANUAL_EXAMPLE_KEY);
		expect(withSpace).not.toBe(MANUAL_EXAMPLE_SIGNATURE);
	});

	it('is HMAC-SHA256 over the sorted message, hex, lowercase', () => {
		const fields = {version: '1.6', store_id: '1', order_number: 'N1', amount: '1.00'};
		const expected = createHmac('sha256', 'k').update(corvusSignedMessage(fields), 'utf8').digest('hex');
		expect(corvusSignature(fields, 'k')).toBe(expected);
		expect(corvusSignature(fields, 'k')).toMatch(/^[0-9a-f]{64}$/);
	});

	it('signs UTF-8 bytes, so a diacritic changes the digest deterministically', () => {
		const a = corvusSignature({cart: 'Corvuš'}, 'k');
		const b = corvusSignature({cart: 'Corvus'}, 'k');
		expect(a).not.toBe(b);
		expect(a).toBe(createHmac('sha256', 'k').update('cartCorvuš', 'utf8').digest('hex'));
	});

	it('refuses to sign with an empty key', () => {
		expect(() => corvusSignature(MANUAL_EXAMPLE_FIELDS, '')).toThrow(/secret key/);
	});
});

describe('hexDigestsEqual', () => {
	it('compares case-insensitively, as the manual requires', () => {
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, MANUAL_EXAMPLE_SIGNATURE.toUpperCase())).toBe(true);
	});

	it('rejects a different digest of the same length', () => {
		const flipped = MANUAL_EXAMPLE_SIGNATURE.replace(/.$/, MANUAL_EXAMPLE_SIGNATURE.endsWith('9') ? '8' : '9');
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, flipped)).toBe(false);
	});

	it('rejects a length mismatch, a non-hex value, and a missing value without throwing', () => {
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, MANUAL_EXAMPLE_SIGNATURE.slice(0, 63))).toBe(false);
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, 'z'.repeat(64))).toBe(false);
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, null)).toBe(false);
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, undefined)).toBe(false);
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, '')).toBe(false);
	});

	it('tolerates surrounding whitespace on the presented value', () => {
		expect(hexDigestsEqual(MANUAL_EXAMPLE_SIGNATURE, ` ${MANUAL_EXAMPLE_SIGNATURE}\n`)).toBe(true);
	});

	it('goes through the constant-time primitive rather than string equality', () => {
		// Odd-length hex cannot be decoded into bytes; a `===` implementation would happily
		// compare it. The wrapper must refuse it *before* reaching `timingSafeEqual`, which
		// throws on unequal buffer lengths — so this doubles as the "never throws" check.
		expect(hexDigestsEqual('abc', 'abc')).toBe(false);
		expect(hexDigestsEqual('abcd', 'abcd')).toBe(true);
	});
});

describe('verifyCorvusSignature', () => {
	it('accepts the manual example with its own signature attached', () => {
		expect(verifyCorvusSignature({...MANUAL_EXAMPLE_FIELDS, signature: MANUAL_EXAMPLE_SIGNATURE}, MANUAL_EXAMPLE_KEY)).toBe(true);
		expect(verifyCorvusSignature({...MANUAL_EXAMPLE_FIELDS, signature: MANUAL_EXAMPLE_SIGNATURE.toUpperCase()}, MANUAL_EXAMPLE_KEY)).toBe(true);
	});

	it('rejects when any parameter changed after signing', () => {
		expect(verifyCorvusSignature({...MANUAL_EXAMPLE_FIELDS, amount: '10.01', signature: MANUAL_EXAMPLE_SIGNATURE}, MANUAL_EXAMPLE_KEY)).toBe(false);
	});

	it('rejects when a parameter was added after signing', () => {
		expect(verifyCorvusSignature({...MANUAL_EXAMPLE_FIELDS, extra: '1', signature: MANUAL_EXAMPLE_SIGNATURE}, MANUAL_EXAMPLE_KEY)).toBe(false);
	});

	it('rejects a missing or empty signature and a wrong key', () => {
		expect(verifyCorvusSignature(MANUAL_EXAMPLE_FIELDS, MANUAL_EXAMPLE_KEY)).toBe(false);
		expect(verifyCorvusSignature({...MANUAL_EXAMPLE_FIELDS, signature: ''}, MANUAL_EXAMPLE_KEY)).toBe(false);
		expect(verifyCorvusSignature({...MANUAL_EXAMPLE_FIELDS, signature: MANUAL_EXAMPLE_SIGNATURE}, `${MANUAL_EXAMPLE_KEY}x`)).toBe(false);
	});
});
