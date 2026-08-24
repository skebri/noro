import {useRef, useState} from 'react';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function Problems() {
	const c = useShop()?.content_home?.problems || HOME_CONTENT.problems;
	const trackRef = useRef<HTMLDivElement>(null);
	const [page, setPage] = useState(0);

	const step = () => {
		const el = trackRef.current;
		if (!el) return 0;
		const a = el.children[0] as HTMLElement;
		const b = el.children[1] as HTMLElement;
		return a && b ? b.offsetLeft - a.offsetLeft : a?.offsetWidth || 0;
	};

	const onScroll = () => {
		const el = trackRef.current;
		const s = step();
		if (!el || !s) return;
		setPage(Math.max(0, Math.min(c.cards.length - 1, Math.round(el.scrollLeft / s))));
	};

	const next = () => {
		const el = trackRef.current;
		const s = step();
		if (!el || !s) return;
		const last = page >= c.cards.length - 1;
		el.scrollTo({left: last ? 0 : (page + 1) * s, behavior: 'smooth'});
	};

	const goTo = (i: number) => {
		const el = trackRef.current;
		const s = step();
		if (el && s) el.scrollTo({left: i * s, behavior: 'smooth'});
	};

	return (
		<section className="pr">
			<div className="pr-header">
				<span className="pr-eyebrow">DIJAGNOSTIKA DISANJA</span>
				<h2 className="pr-h">
					{c.titleTop}
					<br />
					{c.titleBottomPre}
					<span>{c.titleAccent}</span>
				</h2>
				<p className="pr-sub">{c.sub}</p>
			</div>

			<div className="pr-carousel">
				<div className="pr-grid" ref={trackRef} onScroll={onScroll}>
					{c.cards.map(card => (
						<div className="pr-card" key={card.title}>
							<div className="pr-img">
								<img src={card.img} alt={card.title} loading="lazy" />
							</div>
							<div className="pr-card-body">
								<div className="pr-label">{c.label}</div>
								<h3>
									{'titleMobile' in card && card.titleMobile ? (
										<>
											<span className="pr-td">{card.title}</span>
											<span className="pr-tm">{card.titleMobile}</span>
										</>
									) : (
										card.title
									)}
								</h3>
								<p className="pr-desc">{card.desc}</p>
							</div>
						</div>
					))}
				</div>
				<button className="pr-next" onClick={next} aria-label="Sledeća kartica">
					<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
						<path d="M5 12h14M13 6l6 6-6 6" />
					</svg>
				</button>
			</div>

			<div className="pr-dots">
				{c.cards.map((_, i) => (
					<button
						key={i}
						className={`pr-dot ${i === page ? 'on' : ''}`}
						onClick={() => goTo(i)}
						aria-label={`Kartica ${i + 1}`}
					/>
				))}
			</div>

			<style jsx>{`
				.pr {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.pr-header {
					text-align: center;
					max-width: 760px;
					margin: 0 auto var(--nn-space-10);
				}
				.pr-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.pr-h {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 14px;
				}
				.pr-h span {
					color: var(--nn-brand-purple);
				}
				.pr-sub {
					font-size: 1.0625rem;
					line-height: 1.6;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.pr-carousel {
					position: relative;
				}
				.pr-grid {
					display: grid;
					grid-template-columns: repeat(5, 1fr);
					gap: 20px;
				}
				.pr-card {
					background: var(--nn-surface-card);
					border: 1px solid var(--nn-border);
					border-radius: var(--nn-radius-lg);
					overflow: hidden;
					display: flex;
					flex-direction: column;
					transition: transform 0.25s ease, box-shadow 0.25s ease;
				}
				.pr-card:hover {
					transform: translateY(-3px);
					box-shadow: var(--nn-shadow-md);
				}
				.pr-img {
					aspect-ratio: 1;
					overflow: hidden;
					background: var(--nn-surface-elevated);
				}
				.pr-img :global(img) {
					width: 100%;
					height: 100%;
					object-fit: cover;
					transition: transform 0.35s ease;
				}
				.pr-card:hover .pr-img :global(img) {
					transform: scale(1.04);
				}
				.pr-card-body {
					padding: 18px 16px;
					display: flex;
					flex-direction: column;
					flex: 1;
				}
				.pr-label {
					font-size: 0.6875rem;
					font-weight: 700;
					letter-spacing: 0.05em;
					color: var(--nn-brand-primary);
					text-transform: uppercase;
					margin-bottom: 6px;
				}
				.pr-card h3 {
					font-family: var(--nn-font-display);
					font-size: 1.125rem;
					font-weight: 700;
					line-height: 1.25;
					color: var(--nn-text-primary);
					margin: 0 0 6px;
				}
				.pr-desc {
					font-size: 0.875rem;
					line-height: 1.45;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.pr-tm {
					display: none;
				}
				.pr-next {
					display: none;
				}
				.pr-dots {
					display: none;
				}

				@media (max-width: 900px) {
					.pr {
						padding: var(--nn-space-10) 0;
					}
					.pr-header {
						text-align: left;
						padding: 0 var(--nn-gutter-mobile);
						margin-bottom: var(--nn-space-6);
					}
					.pr-h {
						font-size: 1.875rem;
					}
					.pr-td {
						display: none;
					}
					.pr-tm {
						display: inline;
					}
					.pr-grid {
						display: flex;
						overflow-x: auto;
						scroll-snap-type: x mandatory;
						gap: 16px;
						padding: 0 var(--nn-gutter-mobile);
						scroll-padding-left: var(--nn-gutter-mobile);
						scrollbar-width: none;
					}
					.pr-grid::-webkit-scrollbar {
						display: none;
					}
					.pr-card {
						flex: 0 0 82vw;
						scroll-snap-align: start;
					}
					.pr-next {
						display: flex;
						position: absolute;
						right: 24px;
						top: 41vw;
						transform: translateY(-50%);
						width: 44px;
						height: 44px;
						border-radius: 50%;
						background: #111;
						border: 0;
						align-items: center;
						justify-content: center;
						cursor: pointer;
						box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
						z-index: 2;
					}
					.pr-dots {
						display: flex;
						justify-content: center;
						gap: 8px;
						margin-top: 18px;
					}
					.pr-dot {
						width: 8px;
						height: 8px;
						border-radius: 50%;
						border: 0;
						background: #d4d4d8;
						cursor: pointer;
						padding: 0;
					}
					.pr-dot.on {
						background: #111;
						width: 24px;
						border-radius: 4px;
					}
				}
			`}</style>
		</section>
	);
}
