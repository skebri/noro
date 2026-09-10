import Link from 'next/link';
import {type CSSProperties, type ReactNode, useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {flushSync} from 'react-dom';
import {getHeroOrbitContent, type HeroDisc, type HeroOrbitContent} from '@/lib/heroOrbitContent';
import {HOME_CONTENT} from '@/lib/homeContent';
import {useShop} from '@/lib/useShop';
import {HERO_GEOMETRY, HERO_SLOTS, HERO_TIMELINE, loopDuration, type HeroPhase} from './constants';
import styles from './HeroOrbit.module.scss';

export interface HeroOrbitPreview {
	/** Loop-relative milliseconds. A negative value selects Rest. */
	timeMs?: number;
	phase?: HeroPhase | null;
	reducedMotion?: boolean;
	paused?: boolean;
	speed?: number;
}

export interface HeroOrbitProps {
	content?: HeroOrbitContent;
	preview?: HeroOrbitPreview;
}

type HeroStyle = CSSProperties & Record<`--${string}`, string | number>;
const SMALL_SIZES = '(max-width: 767px) 25vw, 21vw';
const CAROUSEL_SIZES = '(max-width: 767px) 50vw, 42vw';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const ANCHOR_ANGLE = HERO_SLOTS[0].angleDeg;

function subscribeReducedMotion(callback: () => void) {
	const media = window.matchMedia(REDUCED_MOTION);
	media.addEventListener('change', callback);
	return () => media.removeEventListener('change', callback);
}

function reducedMotionSnapshot() {
	return window.matchMedia(REDUCED_MOTION).matches;
}

function serverMotionSnapshot() {
	return false;
}

function scheduleIdle(callback: () => void, timeout: number) {
	const win = window as Window & {
		requestIdleCallback?: (cb: () => void, opts?: {timeout: number}) => number;
		cancelIdleCallback?: (id: number) => void;
	};
	if (win.requestIdleCallback) {
		return {id: win.requestIdleCallback(callback, {timeout}), cancel: (id: number) => win.cancelIdleCallback?.(id)};
	}
	return {id: window.setTimeout(callback, timeout), cancel: (id: number) => window.clearTimeout(id)};
}

function decodeImage(image: HTMLImageElement | null, timeoutMs: number) {
	if (!image) return Promise.resolve();
	return Promise.race([
		image.decode().then(() => undefined, () => undefined),
		new Promise<void>(resolve => {
			window.setTimeout(resolve, timeoutMs);
		}),
	]);
}

function discImage(disc: HeroDisc, {carousel = false, carouselIndex = 0} = {}) {
	const isHeroLcp = carousel && carouselIndex === 0;
	const src = carousel ? disc.carouselSrc || disc.src : disc.src;
	return (
		// Pre-sized WebPs: the optimizer round-trip was on the LCP path and dropped `sizes` when unoptimized.
		// eslint-disable-next-line @next/next/no-img-element
		<img
			src={src}
			alt={disc.alt}
			width={carousel ? 1024 : 512}
			height={carousel ? 1024 : 512}
			fetchPriority={isHeroLcp ? 'high' : undefined}
			loading="eager"
			decoding={isHeroLcp ? 'sync' : 'async'}
			sizes={carousel ? CAROUSEL_SIZES : SMALL_SIZES}
			className={disc.mode === 'packshot' ? styles.packshot : styles.photo}
			data-hero-cluster-image={!carousel ? '' : undefined}
			data-hero-carousel-image={carousel && !isHeroLcp ? '' : undefined}
		/>
	);
}

function DiscLink({
	href,
	name,
	tabIndex,
	className,
	tint,
	discId,
	carouselIndex,
	ariaHidden,
	children,
}: {
	href: string;
	name: string;
	tabIndex: 0 | -1;
	className: string;
	tint?: HeroDisc['tint'];
	discId?: number;
	carouselIndex?: number;
	ariaHidden?: boolean;
	children: ReactNode;
}) {
	return (
		<Link
			href={href}
			className={className}
			tabIndex={tabIndex}
			aria-label={name}
			aria-hidden={ariaHidden === true ? true : undefined}
			data-tint={tint}
			data-index={carouselIndex}
		>
			<span className={styles.discFace} data-hero-disc={discId !== undefined ? discId : undefined} data-tint={tint}>
				{children}
			</span>
			<span className={styles.namePill} aria-hidden="true">{name}</span>
		</Link>
	);
}

/** Original four glyph paths from the approved logo; only the paint is monochrome. */
function Wordmark({wordmark}: {wordmark: HeroOrbitContent['wordmark']}) {
	if (wordmark.kind === 'text') {
		return <span className={styles.textMark} data-testid="hero-orbit-wordmark" aria-hidden="true">{wordmark.text}</span>;
	}
	return (
		<svg role="img" aria-label={wordmark.label} data-testid="hero-orbit-wordmark" data-source={wordmark.src} width="1617" height="422" viewBox="0 0 1617 422" fill="currentColor">
			<path d="M485.939 212.514C485.939 90.7427 574.637 3.10352 696.9 3.10352C819.163 3.10352 907.861 90.7427 907.861 212.514C907.861 334.286 816.809 421.925 696.9 421.925C576.991 421.925 485.939 335.043 485.939 212.514ZM696.9 351.39C772.385 351.39 828.428 296.294 828.428 212.514C828.428 128.735 772.385 73.6387 696.9 73.6387C621.416 73.6387 565.372 131.081 565.372 212.514C565.372 293.948 621.416 351.39 696.9 351.39Z" />
			<path d="M960.639 13.1697H1037.72V97.706H1054.04C1065.74 58.8814 1103.1 6.20703 1184.05 6.20703V89.2296H1157.63C1076.67 89.2296 1038.55 146.596 1038.55 211.001V411.936H960.715V13.1697H960.639Z" />
			<path d="M1194.15 212.514C1194.15 90.7427 1282.93 3.10352 1405.12 3.10352C1527.3 3.10352 1616.08 90.7427 1616.08 212.514C1616.08 334.286 1525.02 421.925 1405.12 421.925C1285.21 421.925 1194.15 335.043 1194.15 212.514ZM1405.04 351.39C1480.52 351.39 1536.57 296.294 1536.57 212.514C1536.57 128.735 1480.52 73.6387 1405.04 73.6387C1329.56 73.6387 1273.51 131.081 1273.51 212.514C1273.51 293.948 1329.56 351.39 1405.04 351.39Z" />
			<path d="M414.328 110.722C388.28 58.1991 338.16 2.11908 243.083 2.11908C243.083 2.11908 164.03 -4.69226 111.783 51.4634L43.2857 0L0 64.1779L59.6128 107.77C59.6128 107.77 9.7203 183.679 9.7203 271.242C9.7203 358.806 62.2707 418.821 141.02 418.821C219.77 418.821 264.574 355.854 264.574 282.216C264.574 208.578 191.52 121.242 170.181 106.787C170.181 106.787 184.838 81.5847 240.198 81.5847C302.013 81.5847 357.297 143.568 359.195 202.448C361.474 272.151 358.892 342.383 358.892 412.161H441.514V232.418C441.514 190.339 433.009 148.411 414.328 110.722ZM180.205 279.946C180.205 279.946 189.926 339.583 139.198 339.583C88.4699 339.583 88.4699 271.242 88.4699 271.242C88.4699 215.162 118.314 165.742 118.314 165.742C167.599 207.367 180.205 280.022 180.205 280.022V279.946Z" />
		</svg>
	);
}

export default function HeroOrbit({content, preview}: HeroOrbitProps = {}) {
	const shop = useShop();
	const copy = shop?.content_home?.hero || HOME_CONTENT.hero;
	const orbit = content || getHeroOrbitContent(shop?.market?.code === 'EU' ? 'EU' : 'RS');
	const count = orbit.carousel.length;
	const labMode = preview !== undefined;
	const sectionRef = useRef<HTMLElement>(null);
	const [started, setStarted] = useState(labMode);
	const [inView, setInView] = useState(labMode);
	const [tabVisible, setTabVisible] = useState(true);
	const [userPaused, setUserPaused] = useState(false);
	const [motionOverride, setMotionOverride] = useState(false);
	const [mountedCarouselCount, setMountedCarouselCount] = useState(labMode ? count : 1);
	const [clusterImagesMounted, setClusterImagesMounted] = useState(labMode);
	const systemReduced = useSyncExternalStore(subscribeReducedMotion, reducedMotionSnapshot, serverMotionSnapshot);
	const previewReduced = preview?.reducedMotion === true;
	const reduced = systemReduced || previewReduced || motionOverride;
	const previewTime = preview?.timeMs;
	const hasPreviewTime = previewTime !== undefined && Number.isFinite(previewTime);
	const restPreview = hasPreviewTime && previewTime < 0;
	const active = !reduced && !restPreview && (started || hasPreviewTime);
	const paused = userPaused || (preview?.paused ?? hasPreviewTime) || !inView || !tabVisible;
	const speed = Math.max(0.1, Math.min(4, preview?.speed || 1));
	const motionState = reduced ? 'static' : !active ? 'rest' : paused ? 'paused' : 'running';
	const previewPhase = preview?.phase ?? null;
	const linksInteractive = reduced || userPaused || preview?.paused === true;
	const clusterTabIndex: 0 | -1 = linksInteractive ? 0 : -1;
	const reducedRef = useRef(reduced);

	useEffect(() => {
		reducedRef.current = reduced;
	}, [reduced]);

	useEffect(() => {
		const section = sectionRef.current;
		if (!section) return;
		const observer = new MutationObserver(() => {
			setMotionOverride(section.dataset.heroMotion === 'off' && !systemReduced && !previewReduced);
		});
		observer.observe(section, {attributes: true, attributeFilter: ['data-hero-motion']});
		return () => observer.disconnect();
	}, [previewReduced, systemReduced]);

	useEffect(() => {
		const section = sectionRef.current;
		if (!section) return;

		let disposed = false;
		let enoughInView = labMode;
		let idleReady = labMode;
		let loadReady = labMode || document.readyState === 'complete';
		let decodeStarted = labMode;
		let idleHandle: {id: number; cancel: (id: number) => void} | null = null;

		const carouselImg = (index: number) =>
			section.querySelector<HTMLImageElement>(`[data-hero-carousel] [data-index="${index}"] img`);

		const runDeferredImages = async () => {
			if (labMode || disposed || decodeStarted) return;
			decodeStarted = true;

			if (reducedRef.current) {
				flushSync(() => setClusterImagesMounted(true));
				if (disposed) return;
				const clusterImages = section.querySelectorAll<HTMLImageElement>('[data-hero-cluster-image]');
				await Promise.allSettled(Array.from(clusterImages, image => decodeImage(image, HERO_TIMELINE.imageDecodeTimeout)));
				return;
			}

			if (count > 1) {
				flushSync(() => setMountedCarouselCount(2));
				if (disposed) return;
				await decodeImage(carouselImg(1), HERO_TIMELINE.imageDecodeTimeout);
				if (disposed) return;
			}

			setStarted(true);

			for (let index = 2; index < count; index++) {
				if (disposed) return;
				flushSync(() => setMountedCarouselCount(index + 1));
				if (disposed) return;
				await decodeImage(carouselImg(index), HERO_TIMELINE.imageDecodeTimeout);
			}

			if (disposed) return;
			flushSync(() => setClusterImagesMounted(true));
			if (disposed) return;
			const clusterImages = section.querySelectorAll<HTMLImageElement>('[data-hero-cluster-image]');
			await Promise.allSettled(Array.from(clusterImages, image => decodeImage(image, HERO_TIMELINE.imageDecodeTimeout)));
		};

		const tryStart = () => {
			if (!labMode && !disposed && enoughInView && idleReady && loadReady && !document.hidden) {
				void runDeferredImages();
			}
		};

		const onVisibility = () => {
			setTabVisible(!document.hidden);
			tryStart();
		};

		const observer = new IntersectionObserver(([entry]) => {
			if (!entry) return;
			const ratio = entry.intersectionRatio;
			const heightRatio = entry.boundingClientRect.height > 0
				? window.innerHeight / entry.boundingClientRect.height
				: 1;
			const threshold = Math.min(0.5, Math.max(0.25, heightRatio));
			enoughInView = entry.isIntersecting && ratio >= threshold;
			setInView(entry.isIntersecting && ratio >= 0.1);
			tryStart();
		}, {threshold: [0, 0.1, 0.25, 0.5]});

		observer.observe(section);
		document.addEventListener('visibilitychange', onVisibility);

		const onWindowReady = () => {
			loadReady = true;
			idleHandle = scheduleIdle(() => {
				if (disposed) return;
				idleReady = true;
				tryStart();
			}, HERO_TIMELINE.imageDecodeTimeout);
		};

		if (!labMode) {
			if (document.readyState === 'complete') {
				onWindowReady();
			} else {
				window.addEventListener('load', onWindowReady, {once: true});
			}
		}

		return () => {
			disposed = true;
			observer.disconnect();
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('load', onWindowReady);
			if (idleHandle) idleHandle.cancel(idleHandle.id);
		};
	}, [count, labMode]);

	// Native animation clocks support scrubbing/rate changes without frame-driven React renders.
	useEffect(() => {
		const section = sectionRef.current;
		if (!section || !active) return;
		const animations = section.getAnimations({subtree: true});
		for (const animation of animations) {
			animation.updatePlaybackRate(speed);
			if (paused) {
				try { animation.pause(); } catch {}
			} else {
				try { animation.play(); } catch {}
			}
		}
	}, [active, paused, speed]);

	useEffect(() => {
		if (!active || !hasPreviewTime) return;
		for (const animation of sectionRef.current?.getAnimations({subtree: true}) || []) {
			animation.currentTime = previewTime;
		}
	}, [active, hasPreviewTime, previewTime]);

	const sectionStyle: HeroStyle = {
		'--small-ratio': HERO_GEOMETRY.smallDiameterToWordmark,
		'--carousel-ratio': HERO_GEOMETRY.carouselDiameterToSmallDiameter,
		'--hero-play-state': paused ? 'paused' : 'running',
		'--hero-loop': `${loopDuration(count)}ms`,
		'--slot-rotator': `rotate(${ANCHOR_ANGLE}deg)`,
		'--slot-counter': `rotate(${-ANCHOR_ANGLE}deg)`,
	};

	return (
		<section
			ref={sectionRef}
			className={styles.hero}
			style={sectionStyle}
			data-testid="hero-orbit"
			data-hero-state={motionState}
			data-hero-phase={previewPhase || (reduced ? 'static' : !active ? 'rest' : 'running')}
			data-hero-motion={motionOverride ? 'off' : 'on'}
			aria-label="Noro hero"
		>
			<div className={styles.canvas} data-testid="hero-orbit-canvas">
				<div className={styles.stage} data-testid="hero-orbit-stage">
					<div className={styles.wordmark}>
						<Wordmark wordmark={orbit.wordmark} />
					</div>

					<div className={styles.discs} data-testid="hero-orbit-discs" aria-hidden={linksInteractive ? undefined : true}>
						<div
							className={styles.carouselPosition}
							data-hero-carousel=""
							data-hero-slot="0"
							style={{zIndex: HERO_SLOTS[0].zIndex}}
						>
							<div className={styles.anchorRotator}>
								<div className={`${styles.radial} ${styles.anchorRadial}`}>
									<div className={styles.anchorCounter}>
										<div className={styles.anchorScale}>
											<div className={styles.disc}>
												{orbit.carousel.map((item, index) => (
													<DiscLink
														key={item.handle}
														href={item.href}
														name={item.alt}
														tabIndex={index === 0 ? clusterTabIndex : -1}
														ariaHidden={index !== 0}
														className={`${styles.discLink} ${styles.carouselLayer} ${styles[`carouselLayer${index}`]} ${styles[`carouselHit${index}`]}`}
														tint={item.tint}
														discId={index === 0 ? 0 : undefined}
														carouselIndex={index}
													>
														{index < mountedCarouselCount ? discImage(item, {carousel: true, carouselIndex: index}) : null}
													</DiscLink>
												))}
											</div>
										</div>
									</div>
								</div>
							</div>
						</div>

						<div className={styles.ring}>
							{HERO_SLOTS.slice(1).map((slot) => {
								const satellite = orbit.satellites[slot.id - 1];
								return (
									<div
										key={slot.id}
										className={styles.satelliteSlot}
										data-hero-slot={slot.id}
										style={{
											'--slot-rotator': `rotate(${slot.angleDeg}deg)`,
											'--slot-counter': `rotate(${-slot.angleDeg}deg)`,
											zIndex: slot.zIndex,
										} as HeroStyle}
									>
										<div className={`${styles.rotator} ${styles[`satelliteRotator${slot.id}`]}`}>
											<div className={`${styles.radial} ${styles[`satelliteRadial${slot.id}`]}`}>
												<div className={`${styles.counterRotator} ${styles[`satelliteCounter${slot.id}`]}`}>
													<div className={`${styles.discWrapper} ${styles[`satelliteDisc${slot.id}`]} ${styles[`satelliteFade${slot.id}`]}`}>
														<DiscLink
															href={satellite.href}
															name={satellite.alt}
															tabIndex={clusterTabIndex}
															className={`${styles.discLink} ${styles[`satelliteHit${slot.id}`]}`}
															tint={satellite.tint}
															discId={slot.id}
														>
															{clusterImagesMounted ? discImage(satellite, {carousel: false}) : null}
														</DiscLink>
													</div>
												</div>
											</div>
										</div>
									</div>
								);
							})}
						</div>
					</div>
				</div>

				<div className={styles.microRow} data-testid="hero-orbit-micro-row">
					<div className={styles.trust}>
						<p>{copy.eyebrow}</p>
					</div>

					<div className={styles.sub}>
						<h1 className={styles.srOnly}>{copy.titleLines?.join(' ')}</h1>
						<p>{copy.sub}</p>
					</div>

					<div className={styles.actions}>
						<Link href={copy.ctaHref || '/collections/shop'} className={styles.cta}>
							<span>{copy.cta}</span>
							<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
								<line x1="5" y1="12" x2="19" y2="12" />
								<polyline points="12 5 19 12 12 19" />
							</svg>
						</Link>

						<button
							type="button"
							className={styles.motionControl}
							aria-label={userPaused ? copy.playLabel || 'Pokreni animaciju' : copy.pauseLabel || 'Pauziraj animaciju'}
							aria-pressed={userPaused}
							disabled={reduced}
							onClick={() => setUserPaused(!userPaused)}
						>
							{userPaused ? (
								<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
									<polygon points="5 3 19 12 5 21 5 3" />
								</svg>
							) : (
								<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
									<rect x="6" y="4" width="4" height="16" />
									<rect x="14" y="4" width="4" height="16" />
								</svg>
							)}
						</button>
					</div>
				</div>
			</div>
		</section>
	);
}
