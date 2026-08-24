import {useState} from 'react';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

type FaqItem = {q: string; qMobile?: string; a: string; aMobile?: string; link?: {label: string; href: string}};

export default function Faq({title, sub, items}: {title?: string; sub?: string; items?: FaqItem[]}) {
	const home = useShop()?.content_home?.faq || HOME_CONTENT.faq;
	const c = {title: title ?? home.title, sub: sub ?? home.sub, items: items && items.length ? items : home.items};
	const [open, setOpen] = useState<number | null>(null);

	return (
		<section className="faq">
			<div className="faq-header">
				<span className="faq-eyebrow">ČESTA PITANJA</span>
				<h2 className="faq-h">{c.title}</h2>
				<p className="faq-sub">{c.sub}</p>
			</div>
			<div className="faq-list">
				{c.items.map((it, i) => (
					<div className={`faq-item ${open === i ? 'faq-item--open' : ''}`} key={i}>
						<button
							className="faq-q"
							onClick={() => setOpen(open === i ? null : i)}
							aria-expanded={open === i}
						>
							<span className="faq-q-text">
								{'qMobile' in it && it.qMobile ? (
									<>
										<span className="only-d">{it.q}</span>
										<span className="only-m">{it.qMobile}</span>
									</>
								) : (
									it.q
								)}
							</span>
							<span className="faq-ic">{open === i ? '−' : '+'}</span>
						</button>
						<div className={`faq-a ${open === i ? 'open' : ''}`}>
							<div className="faq-a-in">
								{'aMobile' in it && it.aMobile ? (
									<>
										<span className="only-d">{it.a}</span>
										<span className="only-m">{it.aMobile}</span>
									</>
								) : (
									it.a
								)}
								{'link' in it && it.link && (
									<a className="faq-link" href={it.link.href} target="_blank" rel="noopener noreferrer">
										{it.link.label}
									</a>
								)}
							</div>
						</div>
					</div>
				))}
			</div>

			<style jsx>{`
				.faq {
					max-width: 860px;
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop) var(--nn-space-20);
				}
				.faq-header {
					text-align: center;
					margin-bottom: var(--nn-space-10);
				}
				.faq-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.faq-h {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 10px;
				}
				.faq-sub {
					font-size: 1.0625rem;
					line-height: 1.55;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.faq-list {
					display: flex;
					flex-direction: column;
					gap: 12px;
				}
				.faq-item {
					background: var(--nn-surface-card);
					border: 1px solid var(--nn-border);
					border-radius: var(--nn-radius-lg);
					overflow: hidden;
					transition: border-color var(--nn-transition-fast), box-shadow var(--nn-transition-fast);
				}
				.faq-item--open {
					border-color: var(--nn-brand-primary);
					box-shadow: var(--nn-shadow-sm);
				}
				.faq-q {
					width: 100%;
					display: flex;
					align-items: center;
					justify-content: space-between;
					gap: 16px;
					background: none;
					border: 0;
					padding: 20px 24px;
					cursor: pointer;
					text-align: left;
					color: var(--nn-text-primary);
				}
				.faq-q-text {
					font-family: var(--nn-font-display);
					font-size: 1.125rem;
					font-weight: 700;
					line-height: 1.35;
				}
				.faq-ic {
					flex: none;
					width: 32px;
					height: 32px;
					border-radius: 50%;
					background: var(--nn-surface-muted);
					color: var(--nn-text-primary);
					display: flex;
					align-items: center;
					justify-content: center;
					font-size: 18px;
					font-weight: 700;
					transition: background 0.15s, color 0.15s;
				}
				.faq-item--open .faq-ic {
					background: var(--nn-brand-primary);
					color: #ffffff;
				}
				.faq-a {
					max-height: 0;
					overflow: hidden;
					transition: max-height 0.3s cubic-bezier(0.16, 1, 0.3, 1);
				}
				.faq-a.open {
					max-height: 520px;
				}
				.faq-a-in {
					padding: 0 24px 22px;
					color: var(--nn-text-secondary);
					line-height: 1.65;
					font-size: 0.9375rem;
				}
				.faq-a-in :global(.faq-link) {
					color: var(--nn-brand-primary);
					font-weight: 600;
					text-decoration: underline;
					display: inline-block;
					margin-top: 6px;
				}
				.only-m {
					display: none;
				}

				@media (max-width: 900px) {
					.faq {
						padding: var(--nn-space-10) var(--nn-gutter-mobile);
					}
					.faq-header {
						text-align: left;
						margin-bottom: var(--nn-space-6);
					}
					.faq-h {
						font-size: 1.75rem;
					}
					.faq-q {
						padding: 16px 18px;
					}
					.faq-q-text {
						font-size: 1rem;
					}
					.faq-a-in {
						padding: 0 18px 16px;
					}
					.only-d {
						display: none;
					}
					.only-m {
						display: inline;
					}
				}
			`}</style>
		</section>
	);
}
