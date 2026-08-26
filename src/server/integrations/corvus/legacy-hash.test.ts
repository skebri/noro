import {describe, expect, it} from 'vitest';

import {corvusAmountChangeHash, corvusStatusHash, corvusTransactionHash} from './legacy-hash';

/**
 * The three SHA-1 formulas against the manual's published examples (v5.3.29, §4.1.1,
 * §4.1.9.1, §4.1.10). The keys are the documentation samples printed in the manual — not
 * credentials of any Noro store.
 */
describe('corvusTransactionHash (§4.1.1)', () => {
	it('reproduces the manual example for /complete, /cancel and /refund', () => {
		expect(corvusTransactionHash('2svQwmRIBhiiA9b26Z6SpaSGuFqZ_sFKyA', {orderNumber: '10555', storeId: '44'})).toBe(
			'bee137ad7be972975f815b35e3181d765674d489',
		);
	});

	it('refuses an empty component rather than hashing a shorter string', () => {
		expect(() => corvusTransactionHash('', {orderNumber: '10555', storeId: '44'})).toThrow(/secretKey/);
		expect(() => corvusTransactionHash('k', {orderNumber: '', storeId: '44'})).toThrow(/orderNumber/);
		expect(() => corvusTransactionHash('k', {orderNumber: '1', storeId: ''})).toThrow(/storeId/);
	});
});

describe('corvusAmountChangeHash (§4.1.9.1)', () => {
	it('reproduces the manual example for /partial_complete, /partial_refund and /next_sub_payment with a new amount', () => {
		expect(
			corvusAmountChangeHash('2svQwmRIBhiiA9b26Z6SpaSGuFqZ_sFKyA', {
				orderNumber: '10555',
				storeId: '44',
				version: '1.6',
				newAmount: '123.22',
				currency: 'EUR',
			}),
		).toBe('e0b5f06e109c15bea9a9096f4bcab60eef7d30cb');
	});

	it('changes with the currency and the amount, which the short /complete formula ignores', () => {
		const base = {orderNumber: '10555', storeId: '44', version: '1.6', newAmount: '123.22', currency: 'EUR'};
		const eur = corvusAmountChangeHash('k', base);
		expect(corvusAmountChangeHash('k', {...base, currency: 'RSD'})).not.toBe(eur);
		expect(corvusAmountChangeHash('k', {...base, newAmount: '123.23'})).not.toBe(eur);
		expect(corvusTransactionHash('k', {orderNumber: '10555', storeId: '44'})).not.toBe(eur);
	});
});

describe('corvusStatusHash (§4.1.10)', () => {
	it('reproduces the manual example, including a UTF-8 order number with a diacritic and spaces', () => {
		expect(
			corvusStatusHash('86dVcb59moSoDbkESnGiHsDK9', {
				orderNumber: 'Corvuš WooCommerce - 007',
				storeId: '413',
				currencyCode: '978',
				timestamp: '20190701145139',
				version: '1.6',
			}),
		).toBe('be4b21290602e27abe778c4736d0666259192985');
	});

	it('takes the numeric currency code, never the alpha code', () => {
		const numeric = corvusStatusHash('k', {orderNumber: '1', storeId: '2', currencyCode: '978', timestamp: '20190701145139', version: '1.6'});
		const alpha = corvusStatusHash('k', {orderNumber: '1', storeId: '2', currencyCode: 'EUR', timestamp: '20190701145139', version: '1.6'});
		expect(numeric).not.toBe(alpha);
	});
});
