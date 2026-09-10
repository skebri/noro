/** Keyframe generator and stateAt. Import from tests and /ui-lab only — not the homepage. */
export {
	GEOMETRY,
	HERO_BLOOM_ORDER,
	HERO_EASINGS,
	HERO_GEOMETRY,
	HERO_LOOP_FIXED_MS,
	HERO_SLOTS,
	HERO_SMALL_SCALE,
	HERO_TIMELINE,
	SLOTS,
	loopDuration,
	phaseCues,
	timingFor,
} from './constants';
export type {HeroPhase, HeroTimelineConfig} from './constants';

import {
	HERO_BLOOM_ORDER,
	HERO_EASINGS,
	HERO_SLOTS,
	HERO_SMALL_SCALE,
	HERO_TIMELINE,
	timingFor,
	type HeroPhase,
	type HeroTimelineConfig,
} from './constants';

export type HeroPose = {
	x: number;
	y: number;
	scaleX: number;
	scaleY: number;
	opacity: number;
	zIndex: number;
	angleDeg: number;
	radius: number;
	imageIndex: number;
};

export type HeroImageLayer = {
	imageIndex: number;
	rotationDeg: number;
	translateXPercent: number;
	translateYPercent: number;
	opacity: number;
	zIndex: number;
	pointerEvents: 'auto' | 'none';
};

export type HeroState = {
	phase: HeroPhase;
	anchor: HeroPose;
	satellites: HeroPose[];
	carousel: HeroPose;
	carouselIndex: number | null;
	incomingIndex: number | null;
	layers: HeroImageLayer[];
};

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const mix = (from: number, to: number, progress: number) => progress === 0 ? from : progress === 1 ? to : from + (to - from) * progress;
const progress = (time: number, start: number, duration: number) => clamp((time - start) / duration);
const degrees = (angle: number) => angle * Math.PI / 180;
const bezierComponent = (u: number, a: number, b: number) => 3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3;

function bezierParameter(name: keyof typeof HERO_EASINGS, value: number): number {
	const [x1, , x2] = HERO_EASINGS[name];
	let low = 0;
	let high = 1;
	for (let iteration = 0; iteration < 40; iteration++) {
		const middle = (low + high) / 2;
		if (bezierComponent(middle, x1, x2) < value) low = middle;
		else high = middle;
	}
	return (low + high) / 2;
}

/** Solve x(u)=progress, then evaluate y(u), just as CSS cubic-bezier does. */
export function ease(name: keyof typeof HERO_EASINGS, value: number): number {
	const p = clamp(value);
	if (p === 0 || p === 1) return p;
	const [, y1, , y2] = HERO_EASINGS[name];
	return bezierComponent(bezierParameter(name, p), y1, y2);
}

function polarPose(angleDeg: number, radius: number, scale: number, opacity: number, zIndex: number, imageIndex: number): HeroPose {
	const x = radius === 0 ? 0 : Math.cos(degrees(angleDeg)) * radius;
	const y = radius === 0 ? 0 : Math.sin(degrees(angleDeg)) * radius;
	return {x, y, angleDeg, radius, scaleX: scale, scaleY: scale, opacity, zIndex, imageIndex};
}

function clockwiseArc(fromDeg: number, toDeg: number) {
	return (toDeg - fromDeg + 360) % 360;
}

function satelliteAt(time: number, slot: (typeof HERO_SLOTS)[number], timing: ReturnType<typeof timingFor>): HeroPose {
	const order = HERO_BLOOM_ORDER.indexOf(slot.id as (typeof HERO_BLOOM_ORDER)[number]);
	const birth = timing.bloomStart + order * HERO_TIMELINE.bloom.stagger;
	const endAngle = slot.angleDeg + HERO_TIMELINE.collapse.rotationDeg;
	const startAngle = HERO_SLOTS[0].angleDeg;
	const arc = clockwiseArc(startAngle, slot.angleDeg);

	if (time < birth || time >= timing.postCollapseHoldStart) {
		return polarPose(endAngle, 0, HERO_TIMELINE.collapse.endScale, 0, slot.zIndex, slot.id);
	}
	if (time < birth + HERO_TIMELINE.bloom.travel) {
		const p = progress(time, birth, HERO_TIMELINE.bloom.travel);
		const eased = ease(HERO_TIMELINE.bloom.easing, p);
		return polarPose(
			startAngle + arc * eased,
			eased,
			mix(0.6, 1, eased),
			ease(HERO_TIMELINE.bloom.appearanceEasing, clamp(p / HERO_TIMELINE.bloom.opacityFraction)),
			slot.zIndex,
			slot.id,
		);
	}
	if (time < timing.collapseStart) {
		return polarPose(slot.angleDeg, 1, 1, 1, slot.zIndex, slot.id);
	}
	const p = progress(time, timing.collapseStart, HERO_TIMELINE.collapse.duration);
	const eased = ease(HERO_TIMELINE.collapse.easing, p);
	const fade = clamp((p - (1 - HERO_TIMELINE.collapse.fadeFraction)) / HERO_TIMELINE.collapse.fadeFraction);
	return polarPose(
		slot.angleDeg + HERO_TIMELINE.collapse.rotationDeg * eased,
		1 - eased,
		mix(1, HERO_TIMELINE.collapse.endScale, eased),
		1 - ease(HERO_TIMELINE.collapse.easing, fade),
		slot.zIndex,
		slot.id,
	);
}

function hiddenLayer(index: number): HeroImageLayer {
	const {rotationDeg, translatePercent} = HERO_TIMELINE.carousel;
	return {
		imageIndex: index,
		rotationDeg,
		translateXPercent: translatePercent,
		translateYPercent: translatePercent,
		opacity: 0,
		zIndex: index + 2,
		pointerEvents: 'none',
	};
}

function restLayer(index: number, visible: boolean, pointerEvents: 'auto' | 'none'): HeroImageLayer {
	return {
		imageIndex: index,
		rotationDeg: 0,
		translateXPercent: 0,
		translateYPercent: 0,
		opacity: visible ? 1 : 0,
		zIndex: index + 2,
		pointerEvents: visible ? pointerEvents : 'none',
	};
}

function imageLayersAt(time: number, carouselCount: number, timing: ReturnType<typeof timingFor>) {
	const {period, swing, fade, easing, rotationDeg, translatePercent} = HERO_TIMELINE.carousel;

	if (time >= timing.returnSwingStart + swing) {
		const holding = (
			time >= timing.centerHoldStart && time < timing.bloomStart
			|| time >= timing.clusterHoldStart && time < timing.collapseStart
			|| time >= timing.postCollapseHoldStart && time < timing.growStart
		);
		return {
			layers: Array.from({length: carouselCount}, (_, index) => restLayer(index, index === 0, holding ? 'auto' : 'none')),
			current: 0,
			incoming: null as number | null,
		};
	}

	if (time >= timing.returnSwingStart) {
		const p = ease(easing, progress(time, timing.returnSwingStart, swing));
		const fadeP = ease(easing, progress(time, timing.returnSwingStart, fade));
		return {
			layers: Array.from({length: carouselCount}, (_, index) => {
				if (index === 0) {
					return {
						imageIndex: 0,
						rotationDeg: mix(rotationDeg, 0, p),
						translateXPercent: mix(translatePercent, 0, p),
						translateYPercent: mix(translatePercent, 0, p),
						opacity: fadeP,
						zIndex: 2,
						pointerEvents: 'none' as const,
					};
				}
				if (index === carouselCount - 1) return restLayer(index, true, 'none');
				return hiddenLayer(index);
			}),
			current: carouselCount - 1,
			incoming: 0,
		};
	}

	const slot = Math.min(carouselCount - 1, Math.floor(time / period));
	const cue = slot * period;
	const swapping = slot > 0 && time < cue + swing;
	const current = swapping ? slot - 1 : slot;
	const holding = !swapping;

	const layers: HeroImageLayer[] = Array.from({length: carouselCount}, (_, index) => {
		const incoming = swapping && index === slot;
		const p = incoming ? ease(easing, progress(time, cue, swing)) : 1;
		const isCurrent = index === current;
		return {
			imageIndex: index,
			rotationDeg: incoming ? mix(rotationDeg, 0, p) : 0,
			translateXPercent: incoming ? mix(translatePercent, 0, p) : 0,
			translateYPercent: incoming ? mix(translatePercent, 0, p) : 0,
			opacity: incoming ? ease(easing, progress(time, cue, fade)) : isCurrent ? 1 : 0,
			zIndex: index + 2,
			pointerEvents: holding && isCurrent ? 'auto' as const : 'none',
		};
	});

	return {layers, current, incoming: swapping ? slot : null};
}

function unifiedDiscAt(time: number, timing: ReturnType<typeof timingFor>): HeroPose {
	const slot = HERO_SLOTS[0];
	let radius = 0;
	let scaleD = 1;

	if (time < timing.shrinkStart) {
		scaleD = 1;
		radius = 0;
	} else if (time < timing.centerHoldStart) {
		const p = ease(HERO_TIMELINE.shrink.easing, progress(time, timing.shrinkStart, HERO_TIMELINE.shrink.duration));
		scaleD = mix(1, HERO_SMALL_SCALE, p);
		radius = 0;
	} else if (time < timing.bloomStart) {
		scaleD = HERO_SMALL_SCALE;
		radius = 0;
	} else if (time < timing.bloomStart + HERO_TIMELINE.bloom.travel) {
		const p = ease(HERO_TIMELINE.bloom.easing, progress(time, timing.bloomStart, HERO_TIMELINE.bloom.travel));
		scaleD = HERO_SMALL_SCALE;
		radius = p;
	} else if (time < timing.collapseStart) {
		scaleD = HERO_SMALL_SCALE;
		radius = 1;
	} else if (time < timing.postCollapseHoldStart) {
		const p = ease(HERO_TIMELINE.collapse.anchorEasing, progress(time, timing.collapseStart, HERO_TIMELINE.collapse.duration));
		scaleD = HERO_SMALL_SCALE;
		radius = mix(1, 0, p);
	} else if (time < timing.growStart) {
		scaleD = HERO_SMALL_SCALE;
		radius = 0;
	} else {
		const p = ease(HERO_TIMELINE.grow.easing, progress(time, timing.growStart, HERO_TIMELINE.grow.duration));
		scaleD = mix(HERO_SMALL_SCALE, 1, p);
		radius = 0;
	}

	return polarPose(slot.angleDeg, radius, scaleD, 1, slot.zIndex, 0);
}

/** Loop-relative mathematical model. Starts in CAROUSEL HOLD state at t=0 for instant SSR LCP. */
export function stateAt(tMs: number, config: HeroTimelineConfig): HeroState {
	if (!Number.isFinite(tMs)) throw new RangeError('Hero time must be finite.');
	const timing = timingFor(config.carouselCount);
	const time = ((tMs % timing.loopTotal) + timing.loopTotal) % timing.loopTotal;
	const carousel = unifiedDiscAt(time, timing);
	const anchor = polarPose(
		carousel.angleDeg,
		carousel.radius,
		carousel.scaleX / HERO_SMALL_SCALE,
		carousel.opacity,
		carousel.zIndex,
		0,
	);
	const satellites = HERO_SLOTS.slice(1).map(slot => satelliteAt(time, slot, timing));
	const {layers, current, incoming} = imageLayersAt(time, config.carouselCount, timing);

	let phase: HeroPhase = 'carousel-hold';
	for (const cue of timing.phaseCues) {
		if (time >= cue.timeMs) phase = cue.phase;
	}

	return {
		phase,
		anchor,
		satellites,
		carousel,
		carouselIndex: current,
		incomingIndex: incoming,
		layers,
	};
}

/** The SSR initial rest state: Carousel Hold at t=0 showing Image 0. */
export const REST_STATE: HeroState = stateAt(0, {carouselCount: 8});

/** The reduced motion settled cluster state: 6 discs in orbit. */
export function clusterState(config: HeroTimelineConfig): HeroState {
	const timing = timingFor(config.carouselCount);
	return stateAt(timing.clusterHoldStart + 100, config);
}

export function animationNames(carouselCount: number) {
	timingFor(carouselCount);
	const prefix = `noro-orbit-${carouselCount}`;
	return {
		anchorRadial: `${prefix}-anchor-radial`,
		anchorScale: `${prefix}-anchor-scale`,
		satelliteMotion: HERO_SLOTS.slice(1).map(slot => `${prefix}-satellite-${slot.id}-motion`),
		satelliteAppearance: HERO_SLOTS.slice(1).map(slot => `${prefix}-satellite-${slot.id}-appearance`),
		layers: Array.from({length: carouselCount}, (_, index) => `${prefix}-image-${index}`),
	};
}

const easingCSS = (name: keyof typeof HERO_EASINGS) => `cubic-bezier(${HERO_EASINGS[name].map(n => String(n).replace(/^0\./, '.')).join(',')})`;

function keyframe(name: string, stops: string[]): string {
	return `@keyframes ${name}{${stops.join('')}}`;
}

/** Generates compact 2-stop / 3-stop keyframes without path sampling. */
export function generateCSS(carouselCount: number): string {
	const timing = timingFor(carouselCount);
	const total = timing.loopTotal;
	const pct = (ms: number) => `${Number((ms / total * 100).toFixed(2))}%`;
	const lines: string[] = [];
	const anchorAngle = HERO_SLOTS[0].angleDeg;
	const bloomSettled = timing.bloomStart + HERO_TIMELINE.bloom.travel;
	const {period, swing, fade, rotationDeg, translatePercent, easing} = HERO_TIMELINE.carousel;

	lines.push(keyframe('ringRotation', [
		`0%,${pct(timing.collapseStart)}{transform:rotate(0deg);animation-timing-function:${easingCSS(HERO_TIMELINE.collapse.easing)}}`,
		`${pct(timing.postCollapseHoldStart)},100%{transform:rotate(90deg)}`,
	]));

	lines.push(keyframe('anchorRadial', [
		`0%,${pct(timing.bloomStart)}{transform:translateX(0);animation-timing-function:${easingCSS(HERO_TIMELINE.bloom.easing)}}`,
		`${pct(bloomSettled)},${pct(timing.collapseStart)}{transform:translateX(var(--r));animation-timing-function:${easingCSS(HERO_TIMELINE.collapse.anchorEasing)}}`,
		`${pct(timing.postCollapseHoldStart)},100%{transform:translateX(0)}`,
	]));

	lines.push(keyframe('anchorScale', [
		`0%,${pct(timing.shrinkStart)}{transform:scale(1);animation-timing-function:${easingCSS(HERO_TIMELINE.shrink.easing)}}`,
		`${pct(timing.centerHoldStart)},${pct(timing.growStart)}{transform:scale(${HERO_SMALL_SCALE});animation-timing-function:${easingCSS(HERO_TIMELINE.grow.easing)}}`,
		`100%{transform:scale(1)}`,
	]));

	for (const slot of HERO_SLOTS.slice(1)) {
		const order = HERO_BLOOM_ORDER.indexOf(slot.id as (typeof HERO_BLOOM_ORDER)[number]);
		const birth = timing.bloomStart + order * HERO_TIMELINE.bloom.stagger;
		const settled = birth + HERO_TIMELINE.bloom.travel;
		const targetAngle = anchorAngle + clockwiseArc(anchorAngle, slot.angleDeg);
		const opacityEnd = birth + HERO_TIMELINE.bloom.travel * HERO_TIMELINE.bloom.opacityFraction;
		const fadeStart = timing.collapseStart + HERO_TIMELINE.collapse.duration * (1 - HERO_TIMELINE.collapse.fadeFraction);

		lines.push(keyframe(`satelliteRotator${slot.id}`, [
			`0%,${pct(birth)}{transform:rotate(${anchorAngle}deg);animation-timing-function:${easingCSS(HERO_TIMELINE.bloom.easing)}}`,
			`${pct(settled)},100%{transform:rotate(${targetAngle}deg)}`,
		]));

		lines.push(keyframe(`satelliteRadial${slot.id}`, [
			`0%,${pct(birth)}{transform:translateX(0);animation-timing-function:${easingCSS(HERO_TIMELINE.bloom.easing)}}`,
			`${pct(settled)},${pct(timing.collapseStart)}{transform:translateX(var(--r));animation-timing-function:${easingCSS(HERO_TIMELINE.collapse.easing)}}`,
			`${pct(timing.postCollapseHoldStart)},100%{transform:translateX(0)}`,
		]));

		lines.push(keyframe(`satelliteCounter${slot.id}`, [
			`0%,${pct(birth)}{transform:rotate(${-anchorAngle}deg);animation-timing-function:${easingCSS(HERO_TIMELINE.bloom.easing)}}`,
			`${pct(settled)},${pct(timing.collapseStart)}{transform:rotate(${-targetAngle}deg);animation-timing-function:${easingCSS(HERO_TIMELINE.collapse.easing)}}`,
			`${pct(timing.postCollapseHoldStart)},100%{transform:rotate(${-targetAngle - 90}deg)}`,
		]));

		lines.push(keyframe(`satelliteDisc${slot.id}`, [
			`0%,${pct(birth)}{transform:scale(.6);animation-timing-function:${easingCSS(HERO_TIMELINE.bloom.easing)}}`,
			`${pct(settled)},${pct(timing.collapseStart)}{transform:scale(1);animation-timing-function:${easingCSS(HERO_TIMELINE.collapse.easing)}}`,
			`${pct(timing.postCollapseHoldStart)},100%{transform:scale(.6)}`,
		]));

		lines.push(keyframe(`satelliteFade${slot.id}`, [
			`0%,${pct(birth)}{opacity:0;animation-timing-function:${easingCSS(HERO_TIMELINE.bloom.appearanceEasing)}}`,
			`${pct(opacityEnd)},${pct(fadeStart)}{opacity:1;animation-timing-function:${easingCSS(HERO_TIMELINE.collapse.easing)}}`,
			`${pct(timing.postCollapseHoldStart)},100%{opacity:0}`,
		]));
	}

	lines.push(keyframe('satelliteHit', [
		`0%,${pct(timing.clusterHoldStart)}{pointer-events:none}`,
		`${pct(timing.clusterHoldStart)},${pct(timing.collapseStart)}{pointer-events:auto}`,
		`${pct(timing.collapseStart)},100%{pointer-events:none}`,
	]));

	for (let k = 0; k < carouselCount; k++) {
		const cue = k * period;
		if (k === 0) {
			lines.push(keyframe(`carouselLayer${k}`, [
				`0%,${pct(period)}{transform:rotate(0deg) translate(0,0);opacity:1}`,
				`${pct(period + swing)}{transform:rotate(0deg) translate(0,0);opacity:0}`,
				`${pct(timing.returnSwingStart)}{transform:rotate(${rotationDeg}deg) translate(${translatePercent}%,${translatePercent}%);opacity:0}`,
				`${pct(timing.returnSwingStart + fade)}{opacity:1}`,
				`${pct(timing.returnSwingStart + swing)},100%{transform:rotate(0deg) translate(0,0);opacity:1;animation-timing-function:${easingCSS(easing)}}`,
			]));
			lines.push(keyframe(`carouselHit${k}`, [
				`0%,${pct(period)}{pointer-events:auto}`,
				`${pct(period)},${pct(timing.centerHoldStart)}{pointer-events:none}`,
				`${pct(timing.centerHoldStart)},${pct(timing.bloomStart)}{pointer-events:auto}`,
				`${pct(timing.bloomStart)},${pct(timing.clusterHoldStart)}{pointer-events:none}`,
				`${pct(timing.clusterHoldStart)},${pct(timing.collapseStart)}{pointer-events:auto}`,
				`${pct(timing.collapseStart)},${pct(timing.postCollapseHoldStart)}{pointer-events:none}`,
				`${pct(timing.postCollapseHoldStart)},${pct(timing.growStart)}{pointer-events:auto}`,
				`${pct(timing.growStart)},100%{pointer-events:none}`,
			]));
		} else {
			const holdEnd = cue + period;
			const swingOutEnd = k < carouselCount - 1 ? cue + period + swing : timing.returnSwingStart + swing;
			lines.push(keyframe(`carouselLayer${k}`, [
				`0%,${pct(cue)}{transform:rotate(${rotationDeg}deg) translate(${translatePercent}%,${translatePercent}%);opacity:0}`,
				`${pct(cue + fade)}{opacity:1}`,
				`${pct(cue + swing)}{transform:rotate(0deg) translate(0,0);opacity:1;animation-timing-function:${easingCSS(easing)}}`,
				`${pct(holdEnd)}{transform:rotate(0deg) translate(0,0);opacity:1}`,
				`${pct(swingOutEnd)}{transform:rotate(0deg) translate(0,0);opacity:0}`,
				`100%{transform:rotate(${rotationDeg}deg) translate(${translatePercent}%,${translatePercent}%);opacity:0}`,
			]));
			lines.push(keyframe(`carouselHit${k}`, [
				`0%,${pct(cue + swing)}{pointer-events:none}`,
				`${pct(cue + swing)},${pct(holdEnd)}{pointer-events:auto}`,
				`${pct(holdEnd)},100%{pointer-events:none}`,
			]));
		}
	}

	return lines.join('\n');
}
