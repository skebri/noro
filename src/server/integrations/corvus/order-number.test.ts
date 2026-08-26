import {describe, expect, it} from 'vitest';

import {CORVUS_ORDER_NUMBER_MAX_LENGTH, CORVUS_ORDER_NUMBER_PATTERN, isValidCorvusOrderNumber, newCorvusOrderNumber} from './order-number';

describe('newCorvusOrderNumber', () => {
	it('produces letters and digits only, within 36 characters, with no hyphen, underscore, space or diacritic', () => {
		for (let i = 0; i < 500; i += 1) {
			const value = newCorvusOrderNumber();
			expect(value).toMatch(CORVUS_ORDER_NUMBER_PATTERN);
			expect(value).toMatch(/^[A-Za-z0-9]+$/);
			expect(value.length).toBeLessThanOrEqual(CORVUS_ORDER_NUMBER_MAX_LENGTH);
			expect(value).not.toMatch(/[-_\s]/);
		}
	});

	it('is a marker, a base-36 millisecond stamp and 20 random characters — 29 today, never more than 36', () => {
		const at = new Date('2026-08-26T12:00:00Z');
		const value = newCorvusOrderNumber(at);
		expect(value).toHaveLength(1 + at.getTime().toString(36).length + 20);
		expect(value).toHaveLength(29);
		expect(value.startsWith(`N${at.getTime().toString(36).toUpperCase()}`)).toBe(true);
		// The stamp grows to 9 characters in 2059 and to 10 around 4453; both still fit.
		expect(newCorvusOrderNumber(new Date('2100-01-01T00:00:00Z')).length).toBeLessThanOrEqual(36);
	});

	it('never repeats across a large sample, even inside one millisecond', () => {
		const fixed = new Date('2026-08-26T12:00:00Z');
		const seen = new Set<string>();
		for (let i = 0; i < 20_000; i += 1) seen.add(newCorvusOrderNumber(fixed));
		expect(seen.size).toBe(20_000);
	});

	it('draws from the whole alphabet without an obvious bias', () => {
		const counts = new Map<string, number>();
		for (let i = 0; i < 2_000; i += 1) {
			for (const char of newCorvusOrderNumber().slice(-20)) counts.set(char, (counts.get(char) ?? 0) + 1);
		}
		// 62 symbols × 40 000 draws ≈ 645 each; a skewed modulo would show a symbol at ~2×.
		expect(counts.size).toBe(62);
		for (const count of counts.values()) {
			expect(count).toBeGreaterThan(400);
			expect(count).toBeLessThan(900);
		}
	});
});

describe('isValidCorvusOrderNumber', () => {
	it('accepts the documented shape and refuses everything the acquirers might reject', () => {
		expect(isValidCorvusOrderNumber('N1ABC')).toBe(true);
		expect(isValidCorvusOrderNumber('a'.repeat(36))).toBe(true);
		expect(isValidCorvusOrderNumber('a'.repeat(37))).toBe(false);
		expect(isValidCorvusOrderNumber('')).toBe(false);
		expect(isValidCorvusOrderNumber('order-123')).toBe(false);
		expect(isValidCorvusOrderNumber('order_123')).toBe(false);
		expect(isValidCorvusOrderNumber('order 123')).toBe(false);
		expect(isValidCorvusOrderNumber('Corvuš')).toBe(false);
		expect(isValidCorvusOrderNumber(123)).toBe(false);
		expect(isValidCorvusOrderNumber(null)).toBe(false);
	});
});
