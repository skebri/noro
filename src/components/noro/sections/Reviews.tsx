import Link from 'next/link';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function Reviews({
	imgs,
	cols,
	showCta,
	surface,
	eyebrow,
	title,
	cta,
	ctaHref,
}: {
	imgs?: string[];
	cols?: string[][];
	showCta?: boolean;
	surface?: 'purple';
	eyebrow?: string;
	title?: string;
	cta?: string;
	ctaHref?: string;
}) {
	const c = useShop()?.content_home?.utisci || HOME_CONTENT.utisci;
	const desk = imgs && imgs.length ? imgs : c.cardsDesktop;
	const mob = imgs && imgs.length ? imgs : c.cardsMobile;
	const showCtaBtn = showCta !== false;

	return (
		<section className={`rv ${surface === 'purple' ? 'rv-purple' : ''} ${cols ? 'rv-cols' : ''}`}>
			<div className="rv-header">
				<span className="rv-eyebrow">{eyebrow ?? c.eyebrow}</span>
				<h2 className="rv-h">{title ?? c.title}</h2>
				<p className="rv-sub">Stvarna iskustva korisnika koji su promenili način na koji spavaju i dišu.</p>
			</div>

			{cols ? (
				<div className="rv-colgrid">
					{cols.map((col, i) => (
						<div className="rv-col" key={i}>
							{col.map(src => (
								<img key={src} src={src} alt="Utisak kupca" loading="lazy" />
							))}
						</div>
					))}
				</div>
			) : (
				<>
					<div className="rv-grid rv-desk">
						{desk.map(src => (
							<div className="rv-card" key={src}>
								<img src={src} alt="Utisak kupca" loading="lazy" />
							</div>
						))}
					</div>
					<div className="rv-grid rv-mob">
						{mob.map(src => (
							<div className="rv-card" key={src}>
								<img src={src} alt="Utisak kupca" loading="lazy" />
							</div>
						))}
					</div>
				</>
			)}

			{showCtaBtn && (
				<div className="rv-cta-wrap">
					<Link href={ctaHref ?? c.ctaHref} className="rv-cta">
						<span>{cta ?? c.cta}</span>
						<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
					</Link>
				</div>
			)}

			<style jsx>{`
				.rv {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.rv-header {
					text-align: center;
					max-width: 640px;
					margin: 0 auto var(--nn-space-10);
				}
				.rv-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.rv-h {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 10px;
				}
				.rv-sub {
					font-size: 1.0625rem;
					line-height: 1.55;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.rv-grid {
					display: grid;
					grid-template-columns: repeat(3, 1fr);
					gap: 24px;
				}
				.rv-mob {
					display: none;
				}
				.rv-card {
					background: var(--nn-surface-card);
					border: 1px solid var(--nn-border);
					border-radius: var(--nn-radius-xl);
					padding: 12px;
					overflow: hidden;
					box-shadow: var(--nn-shadow-sm);
					transition: transform 0.25s ease, box-shadow 0.25s ease;
				}
				.rv-card:hover {
					transform: translateY(-3px);
					box-shadow: var(--nn-shadow-md);
				}
				.rv-card :global(img) {
					width: 100%;
					height: auto;
					object-fit: contain;
					border-radius: var(--nn-radius-md);
					display: block;
				}
				.rv-cta-wrap {
					text-align: center;
					margin-top: var(--nn-space-10);
				}
				.rv :global(.rv-cta) {
					display: inline-flex;
					align-items: center;
					justify-content: center;
					gap: 10px;
					background: var(--nn-brand-gradient);
					color: #ffffff !important;
					font-weight: 700;
					font-size: 1rem;
					letter-spacing: 0.03em;
					padding: 16px 36px;
					border-radius: 9999px;
					text-transform: uppercase;
					text-decoration: none;
					box-shadow: 0 8px 24px rgba(0, 98, 154, 0.28);
					transition: transform 0.2s, filter 0.2s;
				}
				.rv :global(.rv-cta:hover) {
					transform: translateY(-2px);
					filter: brightness(1.08);
				}

				@media (max-width: 900px) {
					.rv {
						padding: var(--nn-space-10) var(--nn-gutter-mobile);
					}
					.rv-header {
						text-align: left;
						margin-bottom: var(--nn-space-6);
					}
					.rv-h {
						font-size: 1.75rem;
					}
					.rv-desk {
						display: none;
					}
					.rv-mob {
						display: flex;
						overflow-x: auto;
						scroll-snap-type: x mandatory;
						gap: 16px;
						padding-bottom: 12px;
						scrollbar-width: none;
					}
					.rv-mob::-webkit-scrollbar {
						display: none;
					}
					.rv-mob .rv-card {
						flex: 0 0 80vw;
						scroll-snap-align: start;
					}
					.rv :global(.rv-cta) {
						width: 100%;
						padding: 14px 20px;
						font-size: 0.9375rem;
					}
				}
			`}</style>
		</section>
	);
}
