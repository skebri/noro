import {describe, expect, it} from 'vitest';

import {
	add,
	allocate,
	applyBasisPoints,
	compare,
	CurrencyMismatchError,
	equals,
	format,
	formatAmount,
	fromMajor,
	money,
	multiply,
	subtract,
	sum,
	taxIncludedIn,
	toMajor,
	zero,
} from './money';

describe('money construction', () => {
	it('rejects a fractional minor unit', () => {
		// The signal that a float leaked into the arithmetic. Rounding it silently would hide
		// where it came from.
		expect(() => money(1.5, 'EUR')).toThrow(TypeError);
	});

	it('normalises the currency code to uppercase', () => {
		expect(money(100, 'eur').currency).toBe('EUR');
	});

	it('allows negative amounts, for discounts and refunds', () => {
		expect(money(-500, 'RSD').amountMinor).toBe(-500);
	});
});

describe('fromMajor', () => {
	it('converts the values the CRM actually sends', () => {
		expect(fromMajor(1890, 'RSD').amountMinor).toBe(189_000);
		expect(fromMajor(29.99, 'EUR').amountMinor).toBe(2999);
		expect(fromMajor(0, 'EUR').amountMinor).toBe(0);
	});

	it('survives the float values that break naive multiplication', () => {
		// 1.005 * 100 is 100.49999999999999 in IEEE-754, so a plain Math.round gives 100.
		expect(fromMajor(1.005, 'EUR').amountMinor).toBe(101);
		expect(fromMajor(1.015, 'EUR').amountMinor).toBe(102);
		expect(fromMajor(8.165, 'EUR').amountMinor).toBe(817);
	});

	it('rounds half away from zero, symmetrically', () => {
		// Math.round would give -0 here, so a discount of exactly half a minor unit would
		// disagree with the line it applies to.
		expect(fromMajor(-1.005, 'EUR').amountMinor).toBe(-101);
		expect(fromMajor(0.005, 'EUR').amountMinor).toBe(1);
		expect(fromMajor(-0.005, 'EUR').amountMinor).toBe(-1);
	});

	it('honours a non-default exponent', () => {
		expect(fromMajor(1890, 'JPY', 0).amountMinor).toBe(1890);
		expect(fromMajor(1.234, 'BHD', 3).amountMinor).toBe(1234);
	});

	it('refuses a value that is not a number', () => {
		expect(() => fromMajor(Number.NaN, 'EUR')).toThrow(TypeError);
		expect(() => fromMajor(Number.POSITIVE_INFINITY, 'EUR')).toThrow(TypeError);
	});

	it('round-trips through toMajor', () => {
		for (const value of [0, 0.01, 1, 29.99, 1890, 12_345.67]) {
			expect(toMajor(fromMajor(value, 'EUR'))).toBe(value);
		}
	});
});

describe('arithmetic', () => {
	it('adds and subtracts exactly where floats would drift', () => {
		// 0.1 + 0.2 !== 0.3 in float arithmetic. In minor units it is just 10 + 20.
		const total = add(fromMajor(0.1, 'EUR'), fromMajor(0.2, 'EUR'));
		expect(total.amountMinor).toBe(30);
		expect(toMajor(total)).toBe(0.3);

		expect(subtract(fromMajor(1, 'EUR'), fromMajor(0.9, 'EUR')).amountMinor).toBe(10);
	});

	it('multiplies by a quantity without rounding', () => {
		expect(multiply(fromMajor(29.99, 'EUR'), 3).amountMinor).toBe(8997);
	});

	it('refuses a fractional quantity', () => {
		expect(() => multiply(fromMajor(10, 'EUR'), 1.5)).toThrow(TypeError);
	});

	it('refuses to combine currencies', () => {
		// The failure this prevents: an RSD amount added to a EUR one produces a plausible
		// number in neither currency.
		expect(() => add(money(100, 'EUR'), money(100, 'RSD'))).toThrow(CurrencyMismatchError);
		expect(() => subtract(money(100, 'EUR'), money(100, 'RSD'))).toThrow(CurrencyMismatchError);
		expect(() => compare(money(100, 'EUR'), money(100, 'RSD'))).toThrow(CurrencyMismatchError);
	});

	it('sums a list', () => {
		const lines = [fromMajor(29.99, 'EUR'), fromMajor(15.5, 'EUR'), fromMajor(4.51, 'EUR')];
		expect(sum(lines).amountMinor).toBe(5000);
	});

	it('needs a currency to sum an empty list', () => {
		expect(sum([], 'EUR')).toEqual(zero('EUR'));
		expect(() => sum([])).toThrow(TypeError);
	});
});

describe('percentages', () => {
	it('applies basis points', () => {
		expect(applyBasisPoints(fromMajor(100, 'EUR'), 2000).amountMinor).toBe(2000);
		expect(applyBasisPoints(fromMajor(29.99, 'EUR'), 1000).amountMinor).toBe(300);
	});

	it('extracts tax from a tax-inclusive price', () => {
		// €30.00 at 19 % inclusive is €4.79 of tax, not €5.70.
		expect(taxIncludedIn(fromMajor(30, 'EUR'), 1900).amountMinor).toBe(479);

		// RS: 20 % inclusive on 1,890 RSD.
		expect(taxIncludedIn(fromMajor(1890, 'RSD'), 2000).amountMinor).toBe(31_500);
	});

	it('keeps net plus tax equal to gross', () => {
		for (const gross of [1, 29.99, 30, 1890, 12_345.67]) {
			for (const rate of [1900, 2000, 2100, 2500]) {
				const total = fromMajor(gross, 'EUR');
				const tax = taxIncludedIn(total, rate);
				const net = subtract(total, tax);
				expect(add(net, tax).amountMinor).toBe(total.amountMinor);
			}
		}
	});

	it('refuses a fractional rate', () => {
		expect(() => applyBasisPoints(money(100, 'EUR'), 19.5)).toThrow(TypeError);
		expect(() => taxIncludedIn(money(100, 'EUR'), 19.5)).toThrow(TypeError);
	});
});

describe('allocate', () => {
	it('distributes the remainder rather than losing it', () => {
		// The canonical case: 5 cents across 3 lines cannot divide evenly.
		const shares = allocate(money(5, 'EUR'), [1, 1, 1]);
		expect(shares.map(share => share.amountMinor)).toEqual([2, 2, 1]);
		expect(sum(shares).amountMinor).toBe(5);
	});

	it('weights by line value', () => {
		const shares = allocate(money(1000, 'EUR'), [3000, 1000, 1000]);
		expect(shares.map(share => share.amountMinor)).toEqual([600, 200, 200]);
	});

	it('keeps a discount consistent with the lines it applies to', () => {
		// 10 % off three lines of €3.33: rounding each line independently gives €0.99 against
		// a €1.00 discount, and the order total then disagrees with the sum of its lines.
		const lines = [fromMajor(3.33, 'EUR'), fromMajor(3.33, 'EUR'), fromMajor(3.33, 'EUR')];
		const orderTotal = sum(lines);
		const discount = applyBasisPoints(orderTotal, 1000);

		const perLine = allocate(
			discount,
			lines.map(line => line.amountMinor),
		);

		expect(sum(perLine).amountMinor).toBe(discount.amountMinor);
		expect(perLine.map(share => share.amountMinor)).toEqual([34, 33, 33]);
	});

	it('preserves the total for any weights', () => {
		const cases: Array<[number, number[]]> = [
			[100, [1]],
			[7, [1, 1, 1, 1, 1]],
			[9999, [17, 3, 5, 11]],
			[1, [1, 1, 1, 1, 1, 1, 1]],
			[123_456, [1, 2, 3, 4, 5, 6, 7, 8, 9]],
		];

		for (const [total, weights] of cases) {
			const shares = allocate(money(total, 'EUR'), weights);
			expect(sum(shares).amountMinor).toBe(total);
			expect(shares).toHaveLength(weights.length);
		}
	});

	it('preserves a negative total', () => {
		const shares = allocate(money(-5, 'EUR'), [1, 1, 1]);
		expect(shares.map(share => share.amountMinor)).toEqual([-2, -2, -1]);
		expect(sum(shares).amountMinor).toBe(-5);
	});

	it('spreads evenly when every weight is zero', () => {
		// A cart of free items still has to absorb a shipping charge somewhere.
		const shares = allocate(money(10, 'EUR'), [0, 0, 0, 0]);
		expect(shares.map(share => share.amountMinor)).toEqual([3, 3, 2, 2]);
		expect(sum(shares).amountMinor).toBe(10);
	});

	it('is deterministic when remainders tie', () => {
		const first = allocate(money(5, 'EUR'), [1, 1, 1]);
		const second = allocate(money(5, 'EUR'), [1, 1, 1]);
		expect(first).toEqual(second);
	});

	it('rejects nonsense weights', () => {
		expect(() => allocate(money(100, 'EUR'), [])).toThrow(TypeError);
		expect(() => allocate(money(100, 'EUR'), [1, -1])).toThrow(TypeError);
		expect(() => allocate(money(100, 'EUR'), [1, Number.NaN])).toThrow(TypeError);
	});
});

describe('format', () => {
	it('reproduces the live noro.rs output byte for byte', () => {
		// Parity requirement, not a preference: `money()` in the old shopApi renders exactly
		// this, and the pilot route is compared against a capture of the live page.
		expect(format(fromMajor(1890, 'RSD'))).toBe('1,890.00 RSD');
		expect(format(fromMajor(0, 'RSD'))).toBe('0.00 RSD');
		expect(format(fromMajor(12_345.5, 'RSD'))).toBe('12,345.50 RSD');
	});

	it('always shows the minor units, even when they are zero', () => {
		expect(format(money(100_000, 'RSD'))).toBe('1,000.00 RSD');
	});

	it('puts the code first when asked, for the checkout layout', () => {
		expect(format(fromMajor(29.99, 'EUR'), {position: 'prefix'})).toBe('EUR 29.99');
	});

	it('omits the currency for adjacent amounts that share one label', () => {
		expect(format(fromMajor(29.99, 'EUR'), {omitCurrency: true})).toBe('29.99');
	});

	it('formats a negative amount', () => {
		expect(format(money(-2999, 'EUR'))).toBe('-29.99 EUR');
	});

	it('follows the locale when one is given', () => {
		expect(format(fromMajor(1890, 'EUR'), {locale: 'de-DE'})).toBe('1.890,00 EUR');
	});

	it('honours a zero-decimal currency', () => {
		expect(format(money(1890, 'JPY'), {exponent: 0})).toBe('1,890 JPY');
	});
});

describe('formatAmount', () => {
	it('matches the old shopApi formatter exactly', () => {
		// The function being replaced, reproduced here as the parity oracle:
		//   `${new Intl.NumberFormat('en-US', {minimumFractionDigits: 2,
		//     maximumFractionDigits: 2}).format(n || 0)} ${currency}`
		const legacy = (amount: number, currency = 'RSD') =>
			`${new Intl.NumberFormat('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(
				amount || 0,
			)} ${currency}`;

		for (const amount of [0, 1, 1.5, 29.99, 1890, 12_345.67, 1_000_000]) {
			expect(formatAmount(amount)).toBe(legacy(amount));
			expect(formatAmount(amount, 'EUR')).toBe(legacy(amount, 'EUR'));
		}
	});

	it('renders a missing amount as zero, as the old formatter did', () => {
		// `n || 0` in the original. Cart code passes undefined for a line with no price, and
		// the storefront has always shown 0.00 rather than NaN.
		expect(formatAmount(undefined as unknown as number)).toBe('0.00 RSD');
		expect(formatAmount(Number.NaN)).toBe('0.00 RSD');
	});
});

describe('comparison', () => {
	it('compares equality by amount and currency together', () => {
		expect(equals(money(100, 'EUR'), money(100, 'EUR'))).toBe(true);
		expect(equals(money(100, 'EUR'), money(100, 'RSD'))).toBe(false);
		expect(equals(money(100, 'EUR'), money(101, 'EUR'))).toBe(false);
	});

	it('sorts ascending', () => {
		const sorted = [money(300, 'EUR'), money(100, 'EUR'), money(200, 'EUR')].sort(compare);
		expect(sorted.map(item => item.amountMinor)).toEqual([100, 200, 300]);
	});
});
