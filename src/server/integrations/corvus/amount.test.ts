import {describe, expect, it} from 'vitest';

import {corvusNumericCurrencyCode, formatCorvusAmount, isCorvusCurrency, parseCorvusMajorAmount, parseCorvusMinorAmount} from './amount';

describe('formatCorvusAmount', () => {
	it('writes integer minor units as a decimal with a point', () => {
		expect(formatCorvusAmount(1000)).toBe('10.00');
		expect(formatCorvusAmount(1)).toBe('0.01');
		expect(formatCorvusAmount(479000)).toBe('4790.00');
		expect(formatCorvusAmount(12322)).toBe('123.22');
	});

	it('honours the currency exponent', () => {
		expect(formatCorvusAmount(1000, 0)).toBe('1000');
		expect(formatCorvusAmount(1000, 3)).toBe('1.000');
	});

	it('never uses a float, so 1.005-style rounding errors cannot occur', () => {
		expect(formatCorvusAmount(100_005, 2)).toBe('1000.05');
		expect(formatCorvusAmount(9_007_199_254_740_991 - 1, 2)).toMatch(/^\d+\.\d{2}$/);
	});

	it('refuses zero, negatives and non-integers', () => {
		expect(() => formatCorvusAmount(0)).toThrow(RangeError);
		expect(() => formatCorvusAmount(-1)).toThrow(RangeError);
		expect(() => formatCorvusAmount(10.5)).toThrow(TypeError);
		expect(() => formatCorvusAmount(Number.NaN)).toThrow(TypeError);
	});
});

describe('parseCorvusMinorAmount', () => {
	it('reads the integer minor units /status reports', () => {
		expect(parseCorvusMinorAmount('1000')).toBe(1000);
		expect(parseCorvusMinorAmount(' 1964 ')).toBe(1964);
	});

	it('returns null for anything that is not a plain integer', () => {
		expect(parseCorvusMinorAmount('10.00')).toBeNull();
		expect(parseCorvusMinorAmount('-1')).toBeNull();
		expect(parseCorvusMinorAmount('')).toBeNull();
		expect(parseCorvusMinorAmount(null)).toBeNull();
	});
});

describe('parseCorvusMajorAmount', () => {
	it('reads a decimal string into minor units', () => {
		expect(parseCorvusMajorAmount('10.00')).toBe(1000);
		expect(parseCorvusMajorAmount('10')).toBe(1000);
		expect(parseCorvusMajorAmount('10.5')).toBe(1050);
		expect(parseCorvusMajorAmount('0.01')).toBe(1);
	});

	it('refuses more fraction digits than the exponent allows and any comma', () => {
		expect(parseCorvusMajorAmount('10.005')).toBeNull();
		expect(parseCorvusMajorAmount('10,00')).toBeNull();
	});
});

describe('currency codes', () => {
	it('maps the currencies the manual lists to their ISO 4217 numeric codes', () => {
		expect(corvusNumericCurrencyCode('EUR')).toBe('978');
		expect(corvusNumericCurrencyCode('rsd')).toBe('941');
		expect(corvusNumericCurrencyCode('BAM')).toBe('977');
		expect(corvusNumericCurrencyCode('MKD')).toBe('807');
		expect(isCorvusCurrency('EUR')).toBe(true);
	});

	it('refuses to invent a code for an unlisted currency', () => {
		expect(isCorvusCurrency('XXX')).toBe(false);
		expect(() => corvusNumericCurrencyCode('XXX')).toThrow(RangeError);
	});
});
