import {existsSync, statSync} from 'node:fs';
import path from 'node:path';

import sharp from 'sharp';
import {describe, expect, it} from 'vitest';

import {getHeroOrbitContent} from './heroOrbitContent';
import {productHref} from './productHref';
import {SELLABLE_HANDLES, STATIC_CATALOG} from './products';

describe('hero orbit content', () => {
	const content = getHeroOrbitContent('RS');
	const discs = [content.anchor, ...content.satellites, ...content.carousel];

	it('uses only canonical products and catalog names without commerce data', () => {
		for (const disc of discs) {
			expect(SELLABLE_HANDLES).toContain(disc.handle);
			expect(disc.alt).toBe(STATIC_CATALOG.find(product => product.handle === disc.handle)?.title);
			expect(disc.href).toBe(productHref(disc.handle));
			expect(disc).not.toHaveProperty('price');
			expect(disc).not.toHaveProperty('currency');
		}
	});

	it('points every cluster disc and carousel layer at the ProductCard PDP helper', () => {
		for (const disc of [content.anchor, ...content.satellites, ...content.carousel]) {
			expect(disc.href).toBe(productHref(disc.handle));
		}
	});

	it('assigns noro-trakice-za-disanje as anchor and five distinct remaining products', () => {
		expect(content.anchor.handle).toBe('noro-trakice-za-disanje');
		expect(content.satellites.map(disc => disc.handle)).toEqual([
			'noro-fokus-bundle',
			'noro-drops',
			'noro-earplugs',
			'noro-mouth-tape',
			'noro-sleep-bundle',
		]);
		expect(new Set([content.anchor, ...content.satellites].map(disc => disc.handle)).size).toBe(6);
	});

	it('includes the whole carousel once, anchor first, and shares current market catalog', () => {
		expect(content.carousel.length).toBe(8);
		expect(content.carousel.map(disc => disc.handle)).toEqual(SELLABLE_HANDLES);
		expect(getHeroOrbitContent('EU')).toEqual(content);
	});

	it('uses existing local images and the original vector wordmark', async () => {
		const sources = new Set(discs.flatMap(disc => [disc.src, disc.carouselSrc!]));
		let bytes = 0;
		for (const src of sources) {
			expect(src).toMatch(/^\/images\/shop\/hero\/[a-z0-9-]+-(512|1024)\.webp$/);
			const file = path.join(process.cwd(), 'public', src);
			expect(existsSync(file), src).toBe(true);
			const dimension = src.endsWith('-512.webp') ? 512 : 1024;
			const metadata = await sharp(file).metadata();
			expect(metadata.format).toBe('webp');
			expect([metadata.width, metadata.height]).toEqual([dimension, dimension]);
			const size = statSync(file).size;
			expect(size).toBeLessThanOrEqual(dimension === 512 ? 60_000 : 140_000);
			bytes += size;
		}
		expect(sources.size).toBeLessThanOrEqual(16);
		expect(bytes).toBeLessThanOrEqual(1_600_000);
		expect(content.wordmark.kind).toBe('svg');
		if (content.wordmark.kind === 'svg') {
			expect(existsSync(path.join(process.cwd(), 'public', content.wordmark.src))).toBe(true);
		}
	});
});
