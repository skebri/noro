import {describe, expect, it} from 'vitest';

import {crmCurrencyMatches, crmDecimalToMoney} from './crm-money';

/**
 * Everything here is a value the CRM can actually put on the wire.
 *
 * `storefront.db` stores prices as SQLite `REAL`, an admin types shipping fees and fixed
 * coupon values into that column by hand, and `noro_orders` returns `NUMERIC(14,2)` through a
 * driver that hands it back as a double. The question this boundary answers is not "is this a
 * number" but "is this a number of dinars".
 */

const RSD = 'RSD';

describe('accepts what the CRM legitimately sends', () => {
	it.each([
		[1890, 189_000],
		[4790, 479_000],
		[0, 0],
		[1596.67, 159_667],
		[29.99, 2_999],
		[0.01, 1],
	])('converts %s to %s minor units', (value, expected) => {
		const outcome = crmDecimalToMoney(value, RSD, 'price');
		expect(outcome.ok).toBe(true);
		expect(outcome.ok && outcome.money).toEqual({amountMinor: expected, currency: 'RSD'});
	});

	it('uppercases the currency so two spellings cannot make one amount look like two', () => {
		const outcome = crmDecimalToMoney(10, 'eur', 'price');
		expect(outcome.ok && outcome.money.currency).toBe('EUR');
	});

	it('honours a non-default exponent', () => {
		const outcome = crmDecimalToMoney(1890, 'JPY', 'price', {exponent: 0});
		expect(outcome.ok && outcome.money).toEqual({amountMinor: 1890, currency: 'JPY'});
	});
});

describe('refuses what would silently become the wrong price', () => {
	it('rejects NaN, which passes every typeof check and poisons every sum', () => {
		const outcome = crmDecimalToMoney(Number.NaN, RSD, 'total');
		expect(outcome).toMatchObject({ok: false, problem: 'not_a_number'});
	});

	it('rejects Infinity', () => {
		expect(crmDecimalToMoney(Number.POSITIVE_INFINITY, RSD, 'total')).toMatchObject({
			ok: false,
			problem: 'not_finite',
		});
		expect(crmDecimalToMoney(Number.NEGATIVE_INFINITY, RSD, 'total')).toMatchObject({
			ok: false,
			problem: 'not_finite',
		});
	});

	it('rejects a non-number, including the string a JSON payload might carry', () => {
		expect(crmDecimalToMoney('1890', RSD, 'total')).toMatchObject({ok: false, problem: 'not_a_number'});
		expect(crmDecimalToMoney(null, RSD, 'total')).toMatchObject({ok: false, problem: 'not_a_number'});
		expect(crmDecimalToMoney(undefined, RSD, 'total')).toMatchObject({ok: false, problem: 'not_a_number'});
	});

	it('rejects a third decimal place rather than rounding it away', () => {
		// 4790 ÷ 3. The CRM would derive this as a unit price; accepting it and rounding is
		// exactly how a pack total stops reconciling with its lines.
		expect(crmDecimalToMoney(1596.6666666666667, RSD, 'unit')).toMatchObject({
			ok: false,
			problem: 'excess_precision',
		});
		expect(crmDecimalToMoney(10.005, 'EUR', 'unit')).toMatchObject({ok: false, problem: 'excess_precision'});
	});

	it('rejects a float artefact, because it is evidence of arithmetic upstream', () => {
		expect(crmDecimalToMoney(0.1 + 0.2, 'EUR', 'discount')).toMatchObject({
			ok: false,
			problem: 'excess_precision',
		});
	});

	it('rejects a negative amount by default', () => {
		expect(crmDecimalToMoney(-10, RSD, 'line_total')).toMatchObject({ok: false, problem: 'negative'});
	});

	it('permits a negative amount only when the caller asks for one', () => {
		const outcome = crmDecimalToMoney(-10, RSD, 'adjustment', {allowNegative: true});
		expect(outcome.ok && outcome.money.amountMinor).toBe(-1_000);
	});

	it('rejects an amount too large for exact integer arithmetic', () => {
		expect(crmDecimalToMoney(1e15, RSD, 'total')).toMatchObject({ok: false, problem: 'out_of_range'});
	});

	it('names the field in the detail and never the value', () => {
		const outcome = crmDecimalToMoney(Number.NaN, RSD, 'lines[2].line_total');
		expect(outcome.ok).toBe(false);
		expect(outcome.ok === false && outcome.detail).toContain('lines[2].line_total');
	});
});

describe('crmCurrencyMatches', () => {
	it('compares case- and whitespace-insensitively', () => {
		expect(crmCurrencyMatches('rsd', 'RSD')).toBe(true);
		expect(crmCurrencyMatches(' EUR ', 'eur')).toBe(true);
	});

	it('refuses a missing currency rather than assuming the expected one', () => {
		expect(crmCurrencyMatches(null, 'RSD')).toBe(false);
		expect(crmCurrencyMatches(undefined, 'RSD')).toBe(false);
	});

	it('refuses a mismatch', () => {
		// The bug: a EUR price list applied to a Macedonian order. Every internal sum stays
		// consistent and the customer is charged sixty times too little.
		expect(crmCurrencyMatches('EUR', 'MKD')).toBe(false);
	});
});
