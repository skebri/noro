import {useEffect, useRef, useState} from 'react';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function VideoCarousel({videos: videosProp}: {videos?: {id: string; poster: string}[]} = {}) {
	const homeVideos = useShop()?.content_home?.videos || HOME_CONTENT.videos;
	const videos = videosProp && videosProp.length ? videosProp : homeVideos;
	const [playing, setPlaying] = useState<number | null>(null);
	const [page, setPage] = useState(0);
	const [pages, setPages] = useState(14);
	const rowRef = useRef<HTMLDivElement>(null);
	const drag = useRef({down: false, moved: false, startX: 0, startScroll: 0});

	const step = () => {
		const el = rowRef.current;
		if (!el) return 0;
		const a = el.children[0] as HTMLElement;
		const b = el.children[1] as HTMLElement;
		return a && b ? b.offsetLeft - a.offsetLeft : a?.offsetWidth || 0;
	};

	const countPages = () => {
		const el = rowRef.current;
		const s = step();
		if (!el || !s) return;
		setPages(Math.max(1, Math.round((el.scrollWidth - el.clientWidth) / s) + 1));
	};

	useEffect(() => {
		countPages();
		window.addEventListener('resize', countPages);
		return () => window.removeEventListener('resize', countPages);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [videos.length]);

	const onScroll = () => {
		const el = rowRef.current;
		const s = step();
		if (!el || !s) return;
		setPage(Math.max(0, Math.round(el.scrollLeft / s)));
	};

	const goPage = (i: number) => {
		const el = rowRef.current;
		const s = step();
		if (el && s) el.scrollTo({left: i * s, behavior: 'smooth'});
	};

	const onPointerDown = (e: React.PointerEvent) => {
		if (e.pointerType !== 'mouse') return;
		const el = rowRef.current;
		if (!el) return;
		drag.current = {down: true, moved: false, startX: e.clientX, startScroll: el.scrollLeft};
		el.classList.add('dragging');
	};

	const onPointerMove = (e: React.PointerEvent) => {
		const d = drag.current;
		const el = rowRef.current;
		if (!d.down || !el) return;
		const dx = e.clientX - d.startX;
		if (Math.abs(dx) > 5) d.moved = true;
		el.scrollLeft = d.startScroll - dx;
	};

	const endDrag = () => {
		const d = drag.current;
		const el = rowRef.current;
		if (!d.down || !el) return;
		d.down = false;
		el.classList.remove('dragging');
		if (d.moved) {
			const s = step();
			if (s) el.scrollTo({left: Math.round(el.scrollLeft / s) * s, behavior: 'smooth'});
		}
	};

	const onClickCapture = (e: React.MouseEvent) => {
		if (drag.current.moved) {
			e.preventDefault();
			e.stopPropagation();
			drag.current.moved = false;
		}
	};

	return (
		<section className="vc">
			<div className="vc-header">
				<span className="vc-eyebrow">VIDEO UTISCI &amp; KREATORI</span>
				<h2 className="vc-h">Pogledaj Noro u akciji</h2>
				<p className="vc-sub">Preko 100+ sportista, kreatora i svakodnevnih korisnika deli svoja iskrena iskustva.</p>
			</div>

			<div className="vc-wrap">
				<div
					className="vc-row"
					ref={rowRef}
					onScroll={onScroll}
					onPointerDown={onPointerDown}
					onPointerMove={onPointerMove}
					onPointerUp={endDrag}
					onPointerLeave={endDrag}
					onClickCapture={onClickCapture}
					onDragStart={e => e.preventDefault()}
				>
					{videos.map((v: any, i: number) => (
						<div className="vc-card" key={v.id}>
							{playing === i ? (
								<iframe
									src={`https://player.vimeo.com/video/${v.id}?autoplay=1&title=0&byline=0&portrait=0`}
									allow="autoplay; fullscreen"
									allowFullScreen
									title={`Video ${i + 1}`}
								/>
							) : (
								<button className="vc-thumb" onClick={() => setPlaying(i)} aria-label="Pusti video">
									<img src={v.poster} alt="" loading="lazy" draggable={false} />
									<span className="vc-play">
										<svg width="22" height="22" viewBox="0 0 24 24" fill="#fff">
											<path d="M8 5v14l11-7z" />
										</svg>
									</span>
								</button>
							)}
						</div>
					))}
				</div>
			</div>
			<div className="vc-dots">
				{Array.from({length: pages}).map((_, i) => (
					<button
						key={i}
						className={`vc-dot ${i === page ? 'on' : ''}`}
						onClick={() => goPage(i)}
						aria-label={`Strana ${i + 1}`}
					/>
				))}
			</div>

			<style jsx>{`
				.vc {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.vc-header {
					text-align: center;
					max-width: 640px;
					margin: 0 auto var(--nn-space-10);
				}
				.vc-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.vc-h {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 10px;
				}
				.vc-sub {
					font-size: 1.0625rem;
					line-height: 1.55;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.vc-wrap {
					position: relative;
				}
				.vc-row {
					display: flex;
					gap: 20px;
					overflow-x: auto;
					padding: 10px 0 20px;
					scroll-snap-type: x mandatory;
					scrollbar-width: none;
					cursor: grab;
				}
				.vc-row.dragging {
					cursor: grabbing;
					scroll-snap-type: none;
				}
				.vc-row::-webkit-scrollbar {
					display: none;
				}
				.vc-card {
					flex: 0 0 auto;
					width: 240px;
					aspect-ratio: 4 / 5;
					border-radius: var(--nn-radius-xl);
					overflow: hidden;
					background: var(--nn-surface-elevated);
					border: 1px solid var(--nn-border);
					scroll-snap-align: start;
					box-shadow: var(--nn-shadow-sm);
					transition: transform 0.25s ease, box-shadow 0.25s ease;
				}
				.vc-card:hover {
					transform: translateY(-3px);
					box-shadow: var(--nn-shadow-md);
				}
				.vc-card :global(iframe) {
					width: 100%;
					height: 100%;
					border: 0;
					display: block;
				}
				.vc-thumb {
					width: 100%;
					height: 100%;
					border: 0;
					padding: 0;
					cursor: pointer;
					position: relative;
					background: var(--nn-surface-elevated);
				}
				.vc-thumb :global(img) {
					width: 100%;
					height: 100%;
					object-fit: cover;
					display: block;
				}
				.vc-play {
					position: absolute;
					inset: 0;
					margin: auto;
					width: 56px;
					height: 56px;
					border-radius: 50%;
					background: rgba(18, 18, 18, 0.75);
					backdrop-filter: blur(8px);
					display: flex;
					align-items: center;
					justify-content: center;
					transition: transform 0.2s, background-color 0.2s;
				}
				.vc-thumb:hover .vc-play {
					transform: scale(1.1);
					background: var(--nn-brand-primary);
				}
				.vc-dots {
					display: flex;
					gap: 8px;
					justify-content: center;
					flex-wrap: wrap;
					padding: 16px 20px 0;
				}
				.vc-dot {
					width: 8px;
					height: 8px;
					border-radius: 50%;
					border: 0;
					background: var(--nn-border);
					cursor: pointer;
					padding: 0;
					transition: all 0.2s ease;
				}
				.vc-dot.on {
					background: var(--nn-brand-primary);
					width: 24px;
					border-radius: 4px;
				}

				@media (max-width: 900px) {
					.vc {
						padding: var(--nn-space-10) var(--nn-gutter-mobile);
					}
					.vc-header {
						text-align: left;
						margin-bottom: var(--nn-space-6);
					}
					.vc-h {
						font-size: 1.75rem;
					}
					.vc-row {
						gap: 14px;
					}
					.vc-card {
						width: 62vw;
						scroll-snap-align: center;
					}
				}
			`}</style>
		</section>
	);
}
