import Link from 'next/link';
import {Fragment} from 'react';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function Hero() {
	const c = useShop()?.content_home?.hero || HOME_CONTENT.hero;
	return (
		<section className="nn-hero">
			{/* Background Imagery with cinematic gradient scrim */}
			<div className="nn-hero__media-wrap">
				<img className="nn-hero__bg nn-hero__bg--d" src={c.imgDesktop} alt="Noro Performance" />
				<img className="nn-hero__bg nn-hero__bg--m" src={c.imgMobile} alt="Noro Performance" />
				<div className="nn-hero__overlay" />
			</div>

			<div className="nn-hero__container">
				<div className="nn-hero__content">
					<div className="nn-hero__badge">
						<span className="nn-hero__badge-dot" />
						<span>{c.eyebrow || '75,000+ Zadovoljnih Korisnika'}</span>
					</div>

					<h1 className="nn-hero__title">
						{c.titleLines.map((l: string, i: number) => (
							<Fragment key={i}>
								{i > 0 && <br />}
								{l}
							</Fragment>
						))}
					</h1>

					<p className="nn-hero__sub">
						{c.sub || 'Diši Bolje, Spavaj Bolje, Živi Bolje.'}
					</p>

					<div className="nn-hero__actions">
						<Link href={c.ctaHref || '/collections/shop'} className="nn-hero__btn-primary">
							<span>{c.cta || 'POGLEDAJ PONUDU'}</span>
							<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
						</Link>
						<Link href="#rutine" className="nn-hero__btn-secondary">
							Istraži Rutine
						</Link>
					</div>

					{/* Trust highlights under hero */}
					<div className="nn-hero__trust">
						<div className="nn-hero__trust-item">
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
							<span>100% Prirodno</span>
						</div>
						<div className="nn-hero__trust-item">
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
							<span>Laboratorijski ispitano</span>
						</div>
						<div className="nn-hero__trust-item">
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>
							<span>Isporuka 1-3 dana</span>
						</div>
					</div>
				</div>
			</div>

			<style jsx>{`
				.nn-hero {
					position: relative;
					min-height: 740px;
					display: flex;
					align-items: center;
					overflow: hidden;
					background: #0f1115;
				}

				.nn-hero__media-wrap {
					position: absolute;
					inset: 0;
					width: 100%;
					height: 100%;
					z-index: 0;
				}

				.nn-hero__bg {
					width: 100%;
					height: 100%;
					object-fit: cover;
					object-position: right center;
				}

				.nn-hero__bg--m {
					display: none;
				}

				/* Cinematic overlay for crystal clear text readability */
				.nn-hero__overlay {
					position: absolute;
					inset: 0;
					background: linear-gradient(
						90deg,
						rgba(15, 17, 21, 0.88) 0%,
						rgba(15, 17, 21, 0.65) 45%,
						rgba(15, 17, 21, 0.15) 100%
					);
				}

				.nn-hero__container {
					position: relative;
					z-index: 2;
					max-width: var(--nn-content-width-wide);
					width: 100%;
					margin: 0 auto;
					padding: var(--nn-space-12) var(--nn-gutter-desktop);
				}

				.nn-hero__content {
					max-width: 680px;
					display: flex;
					flex-direction: column;
					align-items: flex-start;
					color: #ffffff;
				}

				.nn-hero__badge {
					display: inline-flex;
					align-items: center;
					gap: 8px;
					padding: 6px 14px;
					background: rgba(255, 255, 255, 0.12);
					backdrop-filter: blur(12px);
					border: 1px solid rgba(255, 255, 255, 0.15);
					border-radius: var(--nn-radius-full);
					font-size: 0.75rem;
					font-weight: 700;
					letter-spacing: 0.05em;
					text-transform: uppercase;
					color: #ffffff;
					margin-bottom: var(--nn-space-4);
				}

				.nn-hero__badge-dot {
					width: 6px;
					height: 6px;
					border-radius: 50%;
					background: #4ade80;
					box-shadow: 0 0 8px #4ade80;
				}

				.nn-hero__title {
					font-family: var(--nn-font-display);
					font-size: 3.75rem;
					font-weight: 800;
					letter-spacing: -0.04em;
					line-height: 1.05;
					color: #ffffff;
					margin: 0 0 var(--nn-space-4);
					text-shadow: 0 2px 20px rgba(0, 0, 0, 0.3);
				}

				.nn-hero__sub {
					font-size: 1.25rem;
					font-weight: 500;
					line-height: 1.5;
					color: rgba(255, 255, 255, 0.9);
					margin: 0 0 var(--nn-space-8);
					max-width: 540px;
				}

				.nn-hero__actions {
					display: flex;
					align-items: center;
					gap: 16px;
					flex-wrap: wrap;
				}

				.nn-hero :global(.nn-hero__btn-primary) {
					display: inline-flex;
					align-items: center;
					justify-content: center;
					gap: 10px;
					padding: 16px 36px;
					background: linear-gradient(135deg, #00629A 0%, #7F3F98 100%);
					color: #ffffff !important;
					border-radius: 9999px;
					font-family: Inter, sans-serif;
					font-weight: 700;
					font-size: 1rem;
					letter-spacing: 0.03em;
					text-transform: uppercase;
					text-decoration: none;
					box-shadow: 0 10px 30px rgba(0, 98, 154, 0.4);
					transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), filter 0.2s;
				}

				.nn-hero :global(.nn-hero__btn-primary:hover) {
					transform: translateY(-2px);
					filter: brightness(1.08);
					box-shadow: 0 14px 40px rgba(0, 98, 154, 0.5);
				}

				.nn-hero :global(.nn-hero__btn-secondary) {
					display: inline-flex;
					align-items: center;
					justify-content: center;
					padding: 15px 28px;
					background: rgba(255, 255, 255, 0.08);
					backdrop-filter: blur(8px);
					color: #ffffff !important;
					border: 1px solid rgba(255, 255, 255, 0.2);
					border-radius: 9999px;
					font-family: Inter, sans-serif;
					font-weight: 600;
					font-size: 0.9375rem;
					text-decoration: none;
					transition: background 0.2s, border-color 0.2s;
				}

				.nn-hero :global(.nn-hero__btn-secondary:hover) {
					background: rgba(255, 255, 255, 0.16);
					border-color: rgba(255, 255, 255, 0.4);
				}

				.nn-hero__trust {
					display: flex;
					gap: 24px;
					margin-top: var(--nn-space-10);
					padding-top: var(--nn-space-6);
					border-top: 1px solid rgba(255, 255, 255, 0.12);
					flex-wrap: wrap;
				}

				.nn-hero__trust-item {
					display: flex;
					align-items: center;
					gap: 8px;
					font-size: 0.8125rem;
					font-weight: 600;
					color: rgba(255, 255, 255, 0.85);

					svg {
						color: #4ade80;
					}
				}

				@media (max-width: 900px) {
					.nn-hero {
						min-height: 580px;
					}
					.nn-hero__bg--d {
						display: none;
					}
					.nn-hero__bg--m {
						display: block;
						object-position: center top;
					}
					.nn-hero__overlay {
						background: linear-gradient(
							180deg,
							rgba(15, 17, 21, 0.2) 0%,
							rgba(15, 17, 21, 0.7) 50%,
							rgba(15, 17, 21, 0.95) 100%
						);
					}
					.nn-hero__container {
						padding: var(--nn-space-8) var(--nn-gutter-mobile);
						align-self: flex-end;
					}
					.nn-hero__title {
						font-size: 2.25rem;
						letter-spacing: -0.03em;
					}
					.nn-hero__sub {
						font-size: 1rem;
						margin-bottom: var(--nn-space-6);
					}
					.nn-hero__actions {
						width: 100%;
						flex-direction: column;
						align-items: stretch;
						gap: 10px;
					}
					.nn-hero :global(.nn-hero__btn-primary) {
						width: 100%;
						padding: 14px 24px;
					}
					.nn-hero :global(.nn-hero__btn-secondary) {
						width: 100%;
					}
					.nn-hero__trust {
						margin-top: var(--nn-space-6);
						gap: 14px;
					}
				}
			`}</style>
		</section>
	);
}
