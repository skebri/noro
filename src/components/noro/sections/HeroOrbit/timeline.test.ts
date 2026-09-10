import {readFileSync} from 'node:fs';
import path from 'node:path';

import {describe, expect, it} from 'vitest';

import {
	clusterState,
	ease,
	generateCSS,
	HERO_BLOOM_ORDER,
	HERO_GEOMETRY,
	HERO_LOOP_FIXED_MS,
	HERO_SLOTS,
	HERO_SMALL_SCALE,
	HERO_TIMELINE,
	loopDuration,
	REST_STATE,
	stateAt,
	timingFor,
} from './timeline';

const six = {carouselCount: 6};
const eight = {carouselCount: 8};

function keyframeBlocks(css: string, name: string) {
	const match = css.match(new RegExp(`@keyframes ${name}\\{([^}]*)\\}`));
	if (!match) throw new Error(`Missing @keyframes ${name}`);
	return [...match[1].matchAll(/[0-9%. ,]+\{/g)].length;
}

describe('orbit geometry and phase boundaries', () => {
	it.each([4, 5, 6, 7, 8])('derives a seamless %i-image loop from its carousel count', carouselCount => {
		const expected = HERO_LOOP_FIXED_MS + carouselCount * 1000;
		expect(loopDuration(carouselCount)).toBe(expected);
		expect(stateAt(0, {carouselCount})).toEqual(stateAt(expected, {carouselCount}));
		expect(stateAt(0, {carouselCount})).toEqual(stateAt(expected * 17, {carouselCount}));
		expect(stateAt(-1, {carouselCount})).toEqual(stateAt(expected - 1, {carouselCount}));
	});

	it('uses the centred-collapse loop total of 13800ms for eight images', () => {
		expect(HERO_LOOP_FIXED_MS).toBe(5800);
		expect(loopDuration(8)).toBe(13800);
	});

	it.each([0, 3, 9, 6.5, NaN, Infinity])('rejects unsupported carousel count %s', carouselCount => {
		expect(() => stateAt(0, {carouselCount})).toThrow(RangeError);
	});

	it('rejects non-finite clocks instead of producing invalid transforms', () => {
		expect(() => stateAt(Infinity, six)).toThrow(RangeError);
	});

	it('preserves the reference proportions, six angles and fixed stack order', () => {
		expect(HERO_GEOMETRY).toEqual({smallDiameterToWordmark: 0.284, ringRadiusToSmallDiameter: 1, carouselDiameterToSmallDiameter: 2});
		expect(HERO_SLOTS.map(slot => slot.angleDeg)).toEqual([-85, -25, 35, 95, 155, -145]);
		expect(HERO_SLOTS.map(slot => slot.zIndex)).toEqual([6, 2, 4, 5, 3, 1]);
		for (const time of [0, 1000, 6000, 8000, 9500, 11000, 13000]) {
			const state = stateAt(time, eight);
			expect([state.anchor, ...state.satellites].map(pose => pose.zIndex)).toEqual([6, 2, 4, 5, 3, 1]);
		}
	});

	it('mounts in Carousel Hold on SSR (disc D visible at scale 1) and reduced motion holds a settled cluster', () => {
		expect(REST_STATE.carousel.opacity).toBe(1);
		expect(REST_STATE.carousel.scaleX).toBe(1);
		expect(REST_STATE.carousel.scaleY).toBe(1);
		expect(REST_STATE.carousel.x).toBe(0);
		expect(REST_STATE.carousel.y).toBe(0);
		expect(REST_STATE.layers[0].opacity).toBe(1);
		expect(REST_STATE.anchor).toMatchObject({x: 0, y: 0, radius: 0, scaleX: 2, scaleY: 2, opacity: 1});
		expect(REST_STATE.satellites.every(s => s.opacity === 0 && s.radius === 0)).toBe(true);

		const cluster = clusterState(eight);
		expect([cluster.anchor, ...cluster.satellites].filter(pose => pose.opacity === 1)).toHaveLength(6);
		expect(cluster.carousel.scaleX).toBe(HERO_SMALL_SCALE);
		expect(cluster.carousel.opacity).toBe(1);
		expect(cluster.anchor.radius).toBe(1);
	});

	it.each(HERO_BLOOM_ORDER)('births S%i at C behind the travelling anchor in the staggered clockwise sequence', slotId => {
		const timing = timingFor(8);
		const birth = timing.bloomStart + HERO_BLOOM_ORDER.indexOf(slotId) * 200;
		const before = stateAt(birth - 0.1, eight).satellites[slotId - 1];
		const state = stateAt(birth, eight);
		const satellite = state.satellites[slotId - 1];
		expect(before.opacity).toBe(0);
		expect(satellite.x).toBeCloseTo(0, 12);
		expect(satellite.y).toBeCloseTo(0, 12);
		expect(satellite.radius).toBe(0);
		expect(satellite.scaleX).toBe(0.6);
		expect(satellite.opacity).toBe(0);
		expect(stateAt(birth + 10, eight).satellites[slotId - 1].angleDeg).toBeGreaterThan(-85);
		expect(stateAt(birth + 165, eight).satellites[slotId - 1].opacity).toBe(1);
	});

	it('sends the first satellite clockwise along the long arc from C and retains soft overshoot', () => {
		const timing = timingFor(8);
		const satellite = stateAt(timing.bloomStart + 250, eight).satellites[4];
		expect(satellite.radius).toBeGreaterThan(0);
		expect(satellite.angleDeg).toBeGreaterThan(-85);
		expect(satellite.angleDeg).toBeLessThan(215);
		expect(stateAt(timing.bloomStart + 400, eight).satellites[4].angleDeg).toBeGreaterThan(215);
		expect(ease('softBack', 0.75)).toBeGreaterThan(1);
	});

	it('moves the anchor from C to S0 during the first 550ms of bloom', () => {
		const timing = timingFor(8);
		const start = stateAt(timing.bloomStart, eight);
		const mid = stateAt(timing.bloomStart + 275, eight);
		const end = stateAt(timing.bloomStart + 550, eight);
		expect(start.anchor.radius).toBe(0);
		expect(start.carousel.x).toBe(0);
		expect(mid.anchor.radius).toBeGreaterThan(0);
		expect(end.anchor.radius).toBeCloseTo(1, 8);
		expect(end.anchor.scaleX).toBe(1);
		expect(end.carousel.scaleX).toBe(HERO_SMALL_SCALE);
	});

	it('lands every satellite within one pixel of the prescribed slot at bloom end', () => {
		const d = 190;
		const timing = timingFor(8);
		const state = stateAt(timing.clusterHoldStart, eight);
		for (const [index, slot] of HERO_SLOTS.slice(1).entries()) {
			const satellite = state.satellites[index];
			const x = d * Math.cos(slot.angleDeg * Math.PI / 180);
			const y = d * Math.sin(slot.angleDeg * Math.PI / 180);
			expect(Math.hypot(satellite.x * d - x, satellite.y * d - y)).toBeLessThan(1);
			expect(satellite.scaleX).toBe(1);
			expect(satellite.opacity).toBe(1);
		}
		const anchor = state.anchor;
		const s0 = HERO_SLOTS[0];
		expect(Math.hypot(
			anchor.x * d - d * Math.cos(s0.angleDeg * Math.PI / 180),
			anchor.y * d - d * Math.sin(s0.angleDeg * Math.PI / 180),
		)).toBeLessThan(1);
	});

	it('collapses all six discs into C, with the anchor on top and satellites fading in the last quarter', () => {
		const timing = timingFor(8);
		const start = stateAt(timing.collapseStart, eight);
		const middle = stateAt(timing.collapseStart + 400, eight);
		const fadeStart = stateAt(timing.collapseStart + 600, eight);
		const faded = stateAt(timing.collapseStart + 700, eight);
		const end = stateAt(timing.postCollapseHoldStart, eight);
		expect(start.anchor.radius).toBe(1);
		expect(middle.anchor.radius).toBeGreaterThan(0);
		expect(middle.anchor.radius).toBeLessThan(1);
		expect(end.anchor.radius).toBeCloseTo(0, 8);
		expect(end.anchor.x).toBeCloseTo(0, 8);
		expect(end.anchor.y).toBeCloseTo(0, 8);
		expect(end.carousel.scaleX).toBe(HERO_SMALL_SCALE);
		for (const [index, slot] of HERO_SLOTS.slice(1).entries()) {
			expect(middle.satellites[index].angleDeg).toBeCloseTo(slot.angleDeg + 45, 8);
			expect(middle.satellites[index].radius).toBeCloseTo(0.5, 8);
			expect(fadeStart.satellites[index].opacity).toBe(1);
			expect(faded.satellites[index].opacity).toBeLessThan(1);
			expect(end.satellites[index]).toMatchObject({radius: 0, angleDeg: slot.angleDeg + 90, scaleX: 0.6, scaleY: 0.6, opacity: 0});
			expect(Math.hypot(end.satellites[index].x, end.satellites[index].y)).toBe(0);
			expect(end.satellites[index].zIndex).toBeLessThan(end.anchor.zIndex);
		}
	});

	it('shrinks D to d at C, holds, then grows d to D at C with no squash', () => {
		const timing = timingFor(8);
		expect(timing.shrinkStart).toBe(8000 + HERO_TIMELINE.carousel.swing);
		expect(stateAt(timing.shrinkStart, eight).carousel).toMatchObject({x: 0, y: 0, scaleX: 1, opacity: 1});
		expect(stateAt(timing.centerHoldStart, eight).carousel).toMatchObject({x: 0, y: 0, scaleX: HERO_SMALL_SCALE, opacity: 1});
		expect(stateAt(timing.growStart, eight).carousel).toMatchObject({x: 0, y: 0, scaleX: HERO_SMALL_SCALE, opacity: 1});
		expect(stateAt(timing.loopTotal, eight).carousel.scaleX).toBe(1);
		expect(stateAt(timing.growStart - 1, eight).layers[0].opacity).toBe(1);
	});

	it('swaps carousel images every 1000ms with a 350ms swing and 80ms fade, then returns to image 0', () => {
		for (let k = 0; k < 8; k++) {
			const cue = k * 1000;
			const state = stateAt(cue + 350, eight);
			expect(state.carouselIndex).toBe(k);
			expect(state.layers[k].opacity).toBe(1);
			expect(state.layers[k].rotationDeg).toBe(0);
			expect(state.layers[k].translateXPercent).toBe(0);
			expect(state.layers[k].pointerEvents).toBe('auto');
		}
		const returning = stateAt(8000 + 175, eight);
		expect(returning.incomingIndex).toBe(0);
		expect(returning.layers[0].opacity).toBeGreaterThan(0);
		expect(returning.layers[0].pointerEvents).toBe('none');
		expect(stateAt(8350, eight).carouselIndex).toBe(0);
		expect(stateAt(8350, eight).layers[0].opacity).toBe(1);
	});

	it('keeps pointer-events off during bloom and on during cluster hold', () => {
		const timing = timingFor(8);
		expect(stateAt(timing.bloomStart + 200, eight).layers[0].pointerEvents).toBe('none');
		expect(stateAt(timing.clusterHoldStart + 100, eight).layers[0].pointerEvents).toBe('auto');
		expect(stateAt(timing.collapseStart + 100, eight).layers[0].pointerEvents).toBe('none');
	});

	it('keeps motion segments at three keyframe stops and matches the checked-in stylesheet', () => {
		const generated = generateCSS(8);
		for (const name of [
			'ringRotation', 'anchorRadial', 'anchorScale',
			'satelliteRotator1', 'satelliteRadial1', 'satelliteCounter1', 'satelliteDisc1', 'satelliteFade1',
			'satelliteRotator5', 'satelliteRadial5', 'satelliteCounter5', 'satelliteDisc5',
		]) {
			expect(keyframeBlocks(generated, name), name).toBeLessThanOrEqual(3);
		}
		const file = path.join(process.cwd(), 'src/components/noro/sections/HeroOrbit/HeroOrbit.keyframes.scss');
		expect(readFileSync(file, 'utf8')).toBe(generated);
	});

	it('homepage HeroOrbit does not import the keyframe generator', () => {
		const source = readFileSync(path.join(process.cwd(), 'src/components/noro/sections/HeroOrbit/index.tsx'), 'utf8');
		expect(source).not.toMatch(/from ['"]\.\/timeline['"]/);
		expect(source).toMatch(/from ['"]\.\/constants['"]/);
	});
});
