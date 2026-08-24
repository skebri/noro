import {describe, expect, it} from 'vitest';

import {selectQuantityTier, validateQuantityTiers} from './tiers';

/**
 * The tier sets used here are the live ones. Noro sells one, two and three packs of every
 * simple product, so `[1, 2, 3]` with an open top is the shape that has to be right — and
 * "what happens at four" is the question no current call site answers the same way.
 */
const NORO_PACKS = [
	{minQuantity: 1, ref: 'tier:1'},
	{minQuantity: 2, ref: 'tier:2'},
	{minQuantity: 3, ref: 'tier:3'},
];

describe('selectQuantityTier', () => {
	it('selects each tier at its own boundary', () => {
		expect(selectQuantityTier(NORO_PACKS, 1)?.ref).toBe('tier:1');
		expect(selectQuantityTier(NORO_PACKS, 2)?.ref).toBe('tier:2');
		expect(selectQuantityTier(NORO_PACKS, 3)?.ref).toBe('tier:3');
	});

	it('carries an open top tier upwards', () => {
		// `mergeServerPricing` matches `min_qty === pack` exactly, so it finds nothing here
		// and silently keeps the single-unit price for a four-pack order.
		expect(selectQuantityTier(NORO_PACKS, 4)?.ref).toBe('tier:3');
		expect(selectQuantityTier(NORO_PACKS, 40)?.ref).toBe('tier:3');
	});

	it('does not sort its input', () => {
		const shuffled = [NORO_PACKS[2]!, NORO_PACKS[0]!, NORO_PACKS[1]!];
		expect(selectQuantityTier(shuffled, 2)?.ref).toBe('tier:2');
		expect(selectQuantityTier(shuffled, 9)?.ref).toBe('tier:3');
	});

	it('returns null below the lowest tier rather than guessing', () => {
		expect(selectQuantityTier([{minQuantity: 2}], 1)).toBeNull();
	});

	it('honours an upper bound', () => {
		const bounded = [
			{minQuantity: 1, maxQuantity: 1, ref: 'single'},
			{minQuantity: 2, maxQuantity: 3, ref: 'multi'},
		];

		expect(selectQuantityTier(bounded, 1)?.ref).toBe('single');
		expect(selectQuantityTier(bounded, 3)?.ref).toBe('multi');
		// Four is past every bound. Pricing it at the two-to-three rate would undercharge and
		// pricing it at the single rate would overcharge, so neither is this function's call.
		expect(selectQuantityTier(bounded, 4)).toBeNull();
	});

	it('treats an explicit null maximum as unbounded', () => {
		expect(selectQuantityTier([{minQuantity: 3, maxQuantity: null}], 100)?.minQuantity).toBe(3);
	});

	it('refuses a quantity that is not a positive whole number', () => {
		expect(selectQuantityTier(NORO_PACKS, 0)).toBeNull();
		expect(selectQuantityTier(NORO_PACKS, -1)).toBeNull();
		expect(selectQuantityTier(NORO_PACKS, 1.5)).toBeNull();
		expect(selectQuantityTier(NORO_PACKS, Number.NaN)).toBeNull();
	});

	it('returns null for an empty tier set', () => {
		expect(selectQuantityTier([], 1)).toBeNull();
	});

	it('is deterministic when two tiers share a boundary', () => {
		// A configuration error, reported by validateQuantityTiers. Selection still has to be
		// stable, or the same cart prices differently on a retry.
		const duplicated = [{minQuantity: 2, ref: 'first'}, {minQuantity: 2, ref: 'second'}];
		expect(selectQuantityTier(duplicated, 2)?.ref).toBe('first');
		expect(selectQuantityTier(duplicated, 2)?.ref).toBe('first');
	});

	it('keeps the caller’s own price representation', () => {
		// The point of the generic: this module never decides whether a tier price is per unit
		// or per pack, because the CRM and the target schema disagree.
		const withPackTotal = [{minQuantity: 3, packTotalMinor: 479_000}];
		expect(selectQuantityTier(withPackTotal, 3)?.packTotalMinor).toBe(479_000);
	});
});

describe('validateQuantityTiers', () => {
	it('accepts the live Noro tier set', () => {
		expect(validateQuantityTiers(NORO_PACKS)).toEqual([]);
	});

	it('accepts adjacent bounded ranges', () => {
		expect(
			validateQuantityTiers([
				{minQuantity: 1, maxQuantity: 1},
				{minQuantity: 2, maxQuantity: 3},
				{minQuantity: 4, maxQuantity: null},
			]),
		).toEqual([]);
	});

	it('reports a duplicated boundary', () => {
		const problems = validateQuantityTiers([{minQuantity: 2}, {minQuantity: 2}]);
		expect(problems).toHaveLength(1);
		expect(problems[0]!.code).toBe('duplicate_min_quantity');
		expect(problems[0]!.index).toBe(1);
	});

	it('reports overlapping ranges', () => {
		const problems = validateQuantityTiers([
			{minQuantity: 1, maxQuantity: 3},
			{minQuantity: 2, maxQuantity: 5},
		]);
		expect(problems.map(problem => problem.code)).toEqual(['overlapping_range']);
	});

	it('does not call two open tiers an overlap', () => {
		expect(validateQuantityTiers([{minQuantity: 1}, {minQuantity: 3}])).toEqual([]);
	});

	it('reports a maximum below its minimum', () => {
		const problems = validateQuantityTiers([{minQuantity: 3, maxQuantity: 2}]);
		expect(problems.map(problem => problem.code)).toEqual(['max_below_min']);
	});

	it('reports quantities that are not positive whole numbers', () => {
		expect(validateQuantityTiers([{minQuantity: 0}])[0]!.code).toBe('min_quantity_not_positive_integer');
		expect(validateQuantityTiers([{minQuantity: 1.5}])[0]!.code).toBe('min_quantity_not_positive_integer');
		expect(validateQuantityTiers([{minQuantity: 1, maxQuantity: 2.5}])[0]!.code).toBe(
			'max_quantity_not_positive_integer',
		);
	});

	it('reports every problem rather than the first', () => {
		const problems = validateQuantityTiers([{minQuantity: 1}, {minQuantity: 1}, {minQuantity: 0}]);
		expect(problems.map(problem => problem.code)).toEqual([
			'duplicate_min_quantity',
			'min_quantity_not_positive_integer',
		]);
	});
});
