/** Pure orbit geometry, timings, and loop length. Imported by the homepage. No keyframe generator. */
export const HERO_GEOMETRY = {
	smallDiameterToWordmark: 0.284,
	ringRadiusToSmallDiameter: 1,
	carouselDiameterToSmallDiameter: 2,
} as const;

export const HERO_EASINGS = {
	rise: [0.16, 1, 0.3, 1],
	outQuint: [0.22, 1, 0.36, 1],
	softBack: [0.34, 1.3, 0.64, 1],
	inOutCubic: [0.65, 0, 0.35, 1],
	collapse: [0.65, 0, 0.35, 1],
	inQuad: [0.55, 0, 1, 0.45],
} as const;

export const HERO_TIMELINE = {
	imageDecodeTimeout: 1500,
	carousel: {
		period: 1000,
		swing: 350,
		hold: 650,
		fade: 80,
		rotationDeg: -90,
		translatePercent: -35,
		easing: 'outQuint',
	},
	shrink: {
		duration: 400,
		easing: 'inOutCubic',
	},
	centerHold: {
		duration: 400,
	},
	bloom: {
		duration: 1350,
		stagger: 200,
		travel: 550,
		opacityFraction: 0.3,
		easing: 'softBack',
		appearanceEasing: 'outQuint',
	},
	clusterHold: {
		duration: 1400,
	},
	collapse: {
		duration: 800,
		rotationDeg: 90,
		endScale: 0.6,
		fadeFraction: 0.25,
		easing: 'collapse',
		anchorEasing: 'inOutCubic',
	},
	postCollapseHold: {
		duration: 600,
	},
	grow: {
		duration: 500,
		easing: 'softBack',
	},
} as const;

export const HERO_LOOP_FIXED_MS =
	HERO_TIMELINE.carousel.swing
	+ HERO_TIMELINE.shrink.duration
	+ HERO_TIMELINE.centerHold.duration
	+ HERO_TIMELINE.bloom.duration
	+ HERO_TIMELINE.clusterHold.duration
	+ HERO_TIMELINE.collapse.duration
	+ HERO_TIMELINE.postCollapseHold.duration
	+ HERO_TIMELINE.grow.duration;

export const HERO_SLOTS = [
	{id: 0, angleDeg: -85, zIndex: 6},
	{id: 1, angleDeg: -25, zIndex: 2},
	{id: 2, angleDeg: 35, zIndex: 4},
	{id: 3, angleDeg: 95, zIndex: 5},
	{id: 4, angleDeg: 155, zIndex: 3},
	{id: 5, angleDeg: -145, zIndex: 1},
] as const;

export const HERO_BLOOM_ORDER = [5, 4, 3, 1, 2] as const;
export const GEOMETRY = HERO_GEOMETRY;
export const SLOTS = HERO_SLOTS;
export const HERO_SMALL_SCALE = 1 / HERO_GEOMETRY.carouselDiameterToSmallDiameter;
export type HeroTimelineConfig = {carouselCount: number};
export type HeroPhase =
	| 'carousel-hold'
	| 'carousel'
	| 'return-swing'
	| 'shrink'
	| 'center-hold'
	| 'bloom'
	| 'cluster'
	| 'collapse'
	| 'post-collapse-hold'
	| 'grow';

export function timingFor(carouselCount: number) {
	if (!Number.isInteger(carouselCount) || carouselCount < 4 || carouselCount > 8) {
		throw new RangeError('Hero carousel requires 4 to 8 images.');
	}
	const carouselStart = 0;
	const carouselDuration = carouselCount * HERO_TIMELINE.carousel.period;
	const returnSwingStart = carouselStart + carouselDuration;
	const shrinkStart = returnSwingStart + HERO_TIMELINE.carousel.swing;
	const centerHoldStart = shrinkStart + HERO_TIMELINE.shrink.duration;
	const bloomStart = centerHoldStart + HERO_TIMELINE.centerHold.duration;
	const clusterHoldStart = bloomStart + HERO_TIMELINE.bloom.duration;
	const collapseStart = clusterHoldStart + HERO_TIMELINE.clusterHold.duration;
	const postCollapseHoldStart = collapseStart + HERO_TIMELINE.collapse.duration;
	const growStart = postCollapseHoldStart + HERO_TIMELINE.postCollapseHold.duration;
	const loopTotal = growStart + HERO_TIMELINE.grow.duration;

	return {
		carouselStart,
		carouselDuration,
		returnSwingStart,
		shrinkStart,
		centerHoldStart,
		bloomStart,
		clusterHoldStart,
		collapseStart,
		postCollapseHoldStart,
		growStart,
		loopTotal,
		phaseCues: [
			{phase: 'carousel-hold' as HeroPhase, timeMs: 0},
			{phase: 'carousel' as HeroPhase, timeMs: HERO_TIMELINE.carousel.period},
			{phase: 'return-swing' as HeroPhase, timeMs: returnSwingStart},
			{phase: 'shrink' as HeroPhase, timeMs: shrinkStart},
			{phase: 'center-hold' as HeroPhase, timeMs: centerHoldStart},
			{phase: 'bloom' as HeroPhase, timeMs: bloomStart},
			{phase: 'cluster' as HeroPhase, timeMs: clusterHoldStart},
			{phase: 'collapse' as HeroPhase, timeMs: collapseStart},
			{phase: 'post-collapse-hold' as HeroPhase, timeMs: postCollapseHoldStart},
			{phase: 'grow' as HeroPhase, timeMs: growStart},
		] as const,
	};
}

export const loopDuration = (carouselCount: number) => timingFor(carouselCount).loopTotal;

export function phaseCues(carouselCount: number) {
	const timing = timingFor(carouselCount);
	return [
		{label: 'Carousel Hold', timeMs: 0},
		{label: 'Carousel Swap', timeMs: timing.carouselStart + HERO_TIMELINE.carousel.period},
		{label: 'Return', timeMs: timing.returnSwingStart},
		{label: 'Shrink', timeMs: timing.shrinkStart},
		{label: 'Center', timeMs: timing.centerHoldStart},
		{label: 'Bloom', timeMs: timing.bloomStart + HERO_TIMELINE.bloom.duration / 2},
		{label: 'Cluster', timeMs: timing.clusterHoldStart},
		{label: 'Collapse', timeMs: timing.collapseStart + HERO_TIMELINE.collapse.duration / 2},
		{label: 'Grow', timeMs: timing.growStart + HERO_TIMELINE.grow.duration / 2},
	];
}
