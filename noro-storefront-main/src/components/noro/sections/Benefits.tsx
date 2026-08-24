import TrustBar from '@/components/noro/sections/TrustBar';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

const RowIcon = ({i}: {i: number}) => {
	const common = {
		width: 20,
		height: 20,
		viewBox: '0 0 24 24',
		fill: 'none' as const,
		stroke: 'currentColor',
		strokeWidth: 2,
		strokeLinecap: 'round' as const,
	};
	switch (i) {
		case 0:
			return <svg {...common}><circle cx="9" cy="9" r="5.2"/><circle cx="15" cy="9" r="5.2"/><circle cx="12" cy="14.5" r="5.2"/></svg>;
		case 1:
			return <svg {...common}><path d="M12 3v18M3 12h18M5.8 5.8l12.4 12.4M18.2 5.8L5.8 18.2"/></svg>;
		case 2:
			return <svg {...common}><circle cx="12" cy="12" r="2.4"/><path d="M12 2.8v4M12 17.2v4M2.8 12h4M17.2 12h4M5.5 5.5l2.8 2.8M15.7 15.7l2.8 2.8M18.5 5.5l-2.8 2.8M8.3 15.7l-2.8 2.8"/></svg>;
		case 3:
			return <svg {...common}><circle cx="12" cy="12" r="2.2"/><ellipse cx="12" cy="6" rx="2.6" ry="3.4"/><ellipse cx="12" cy="18" rx="2.6" ry="3.4"/><ellipse cx="6" cy="12" rx="3.4" ry="2.6"/><ellipse cx="18" cy="12" rx="3.4" ry="2.6"/></svg>;
		default:
			return <svg {...common}><circle cx="12" cy="13.5" r="7"/><path d="M12 9.5v4l2.6 1.6M9.5 2.5h5M12 2.5v2.2"/></svg>;
	}
};

export default function Benefits() {
	const c = useShop()?.content_home?.benefits || HOME_CONTENT.benefits;
	return (
		<>
			<TrustBar />

			<section className="bf">
				<div className="bf-header">
					<span className="bf-eyebrow">KLJUČNE PREDNOSTI</span>
					<h2 className="bf-h">{c.title}</h2>
					<p className="bf-sub">Kako svaki Noro proizvod unapređuje tvoje disanje, san i fokus.</p>
				</div>
				<div className="bf-grid">
					{c.cards.map(card => (
						<div className="bf-card" key={card.title} style={{backgroundImage: `url(${card.bg})`}}>
							<div className="bf-card-head">
								<h3>
									{'titleMobile' in card && card.titleMobile ? (
										<>
											<span className="only-d">{card.title}</span>
											<span className="only-m">{card.titleMobile}</span>
										</>
									) : (
										card.title
									)}
								</h3>
								<img src={card.img} alt={card.title} loading="lazy" />
							</div>
							<div className="bf-card-rows">
								{card.rows.map((r, i) => (
									<div className="bf-row" key={r}>
										<span className="only-d">{r}</span>
										<span className="only-m">{card.rowsMobile[i]}</span>
										<span className="bf-ri">
											<RowIcon i={i} />
										</span>
									</div>
								))}
							</div>
						</div>
					))}
				</div>
			</section>

			<style jsx>{`
				.bf {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.bf-header {
					text-align: center;
					max-width: 640px;
					margin: 0 auto var(--nn-space-10);
				}
				.bf-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.bf-h {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 10px;
				}
				.bf-sub {
					font-size: 1.0625rem;
					line-height: 1.55;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.bf-grid {
					display: grid;
					grid-template-columns: repeat(4, 1fr);
					gap: 20px;
				}
				.bf-card {
					border-radius: var(--nn-radius-xl);
					overflow: hidden;
					padding: 36px 20px 44px;
					color: #ffffff;
					background-size: cover;
					background-position: center;
					background-repeat: no-repeat;
					display: flex;
					flex-direction: column;
					justify-content: space-between;
					box-shadow: var(--nn-shadow-md);
					transition: transform 0.25s ease;
				}
				.bf-card:hover {
					transform: translateY(-4px);
				}
				.bf-card-head {
					display: flex;
					align-items: center;
					justify-content: space-between;
					gap: 12px;
					margin-bottom: 24px;
				}
				.bf-card-head h3 {
					font-family: var(--nn-font-display);
					font-size: 1.375rem;
					font-weight: 700;
					margin: 0;
					letter-spacing: -0.01em;
				}
				.bf-card-head :global(img) {
					height: 48px;
					width: auto;
					filter: drop-shadow(0 4px 12px rgba(0, 0, 0, 0.25));
				}
				.bf-card-rows {
					display: flex;
					flex-direction: column;
				}
				.bf-row {
					display: flex;
					align-items: center;
					justify-content: space-between;
					gap: 10px;
					padding: 14px 0;
					border-top: 1px solid rgba(255, 255, 255, 0.35);
					font-size: 0.875rem;
					font-weight: 600;
				}
				.bf-ri {
					display: flex;
					align-items: center;
					opacity: 0.9;
				}
				.only-m {
					display: none;
				}

				@media (max-width: 900px) {
					.bf {
						padding: var(--nn-space-10) var(--nn-gutter-mobile);
					}
					.bf-header {
						text-align: left;
						margin-bottom: var(--nn-space-6);
					}
					.bf-h {
						font-size: 1.75rem;
					}
					.only-d {
						display: none;
					}
					.only-m {
						display: inline;
					}
					.bf-ri {
						display: none;
					}
					.bf-grid {
						grid-template-columns: 1fr 1fr;
						gap: 12px;
					}
					.bf-card {
						padding: 24px 14px 28px;
						border-radius: var(--nn-radius-lg);
					}
					.bf-card-head {
						flex-wrap: wrap;
						margin-bottom: 14px;
					}
					.bf-card-head h3 {
						font-size: 1.05rem;
					}
					.bf-card-head :global(img) {
						height: 40px;
					}
					.bf-row {
						padding: 12px 0;
						font-size: 0.8125rem;
					}
				}
			`}</style>
		</>
	);
}
