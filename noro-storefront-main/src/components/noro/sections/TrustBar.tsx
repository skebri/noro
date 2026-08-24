import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function TrustBar() {
	const c = useShop()?.content_home?.trust || HOME_CONTENT.trust;
	return (
		<div className="tb">
			<div className="tb-inner tb-desk">
				{c.desktop.map(t => (
					<div className="tb-item" key={t.label}>
						<div className="tb-icon-wrap">
							<img src={t.icon} alt="" />
						</div>
						<span>{t.label}</span>
					</div>
				))}
			</div>
			<div className="tb-inner tb-mob">
				{c.mobile.map(t => (
					<div className="tb-item" key={t.line1}>
						<div className="tb-icon-wrap">
							<img src={t.icon} alt="" />
						</div>
						<span>
							{t.line1}
							<br />
							{t.line2}
						</span>
					</div>
				))}
			</div>
			<style jsx>{`
				.tb {
					background: var(--nn-brand-gradient);
					box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.15);
				}
				.tb-inner {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					display: grid;
					grid-template-columns: repeat(5, 1fr);
					gap: 24px;
					padding: var(--nn-space-12) var(--nn-gutter-desktop);
				}
				.tb-mob {
					display: none;
				}
				.tb-item {
					display: flex;
					flex-direction: column;
					align-items: center;
					text-align: center;
					gap: 14px;
					color: #ffffff;
				}
				.tb-icon-wrap {
					width: 56px;
					height: 56px;
					border-radius: 50%;
					background: rgba(255, 255, 255, 0.12);
					backdrop-filter: blur(8px);
					display: flex;
					align-items: center;
					justify-content: center;
				}
				.tb-item :global(img) {
					height: 32px;
					width: auto;
					filter: brightness(0) invert(1);
				}
				.tb-item span {
					font-family: var(--nn-font-body);
					font-weight: 700;
					font-size: 0.9375rem;
					line-height: 1.35;
				}
				@media (max-width: 900px) {
					.tb-desk {
						display: none;
					}
					.tb-mob {
						display: grid;
						grid-template-columns: 1fr 1fr;
						gap: 20px 12px;
						padding: var(--nn-space-8) var(--nn-gutter-mobile);
					}
					.tb-item {
						gap: 10px;
					}
					.tb-icon-wrap {
						width: 48px;
						height: 48px;
					}
					.tb-item :global(img) {
						height: 26px;
					}
					.tb-item span {
						font-size: 0.875rem;
						line-height: 1.3;
					}
				}
			`}</style>
		</div>
	);
}
