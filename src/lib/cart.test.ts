import {describe, expect, it} from 'vitest';

import {type CartLine, mergeAdd, normalizeLine} from './cart';

const line = (over: Partial<CartLine>): CartLine => ({
	handle: 'noro-drops', title: 'Noro Drops', image: null, variantId: null, variantName: null,
	qty: 1, quoted: 1990, unitPrice: 1990, compareAt: 3000, type: 'simple', ...over,
});

describe('cart lines', () => {
	it('upgrades a cart stored before `quoted` existed without changing its amounts', () => {
		// 1596.666… × 3 reconstructs 4790 exactly in IEEE-754, which is the only reason the old
		// representation ever displayed the right number.
		const old = normalizeLine({handle: 'noro-drops', title: 'Noro Drops', qty: 3, unitPrice: 4790 / 3, compareAt: 3000, type: 'simple'});
		expect(old).toMatchObject({qty: 3, quoted: 4790});
	});

	it('refuses garbage', () => {
		expect(normalizeLine(null)).toBeNull();
		expect(normalizeLine({title: 'no handle'})).toBeNull();
	});

	it('merges two single packs into the two-pack offer', () => {
		const {lines, line: merged} = mergeAdd([line({qty: 1})], line({qty: 1}));
		expect(lines).toHaveLength(1);
		expect(merged).toMatchObject({qty: 2, quoted: 3590});
	});

	it('keeps a second three-pack as its own line rather than pricing six at full rate', () => {
		const three = line({qty: 3, quoted: 4790});
		const {lines} = mergeAdd([three], three);
		expect(lines).toHaveLength(2);
		expect(lines.map(l => l.quoted)).toEqual([4790, 4790]);
	});

	it('merges bundles linearly', () => {
		const bundle = line({handle: 'noro-sleep-bundle', type: 'bundle', quoted: 2690, compareAt: 5000});
		const {lines} = mergeAdd([bundle], bundle);
		expect(lines).toHaveLength(1);
		expect(lines[0]).toMatchObject({qty: 2, quoted: 5380});
	});

	it('treats a different variant as a different product', () => {
		const {lines} = mergeAdd([line({variantId: 1})], line({variantId: 2}));
		expect(lines).toHaveLength(2);
	});
});
