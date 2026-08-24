import {useRef, useState} from 'react';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

const Spark = () => (
	<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--nn-brand-purple)" strokeWidth="2" strokeLinejoin="round">
		<path d="M12 2.5c.9 5 2.6 6.7 7.6 7.6-5 .9-6.7 2.6-7.6 7.6-.9-5-2.6-6.7-7.6-7.6 5-.9 6.7-2.6 7.6-7.6Z" />
	</svg>
);

export default function WhyLove() {
	const c = useShop()?.content_home?.whyLove || HOME_CONTENT.whyLove;
	const videoRef = useRef<HTMLVideoElement>(null);
	const [playing, setPlaying] = useState(false);

	const toggle = () => {
		const v = videoRef.current;
		if (!v) return;
		if (v.paused) v.play();
		else v.pause();
	};

	return (
		<section className="wl">
			<div className="wl-header">
				<span className="wl-eyebrow">INOVACIJA &amp; KVALITET</span>
				<h2 className="wl-h">{c.title}</h2>
				<p className="wl-sub">Jedinstven spoj medicinskog dizajna i vrhunskih materijala.</p>
			</div>

			<div className="wl-card">
				<div className="wl-col">
					<div className="wl-text">
						<Spark />
						<h3>{c.cards[0].title}</h3>
						<p>{c.cards[0].text}</p>
					</div>
					<div className="wl-media wl-video">
						<video
							ref={videoRef}
							src={c.video.src}
							poster={c.video.poster}
							preload="none"
							playsInline
							onClick={toggle}
							onPlay={() => setPlaying(true)}
							onPause={() => setPlaying(false)}
							onEnded={() => setPlaying(false)}
						/>
						{!playing && (
							<button className="wl-play" onClick={toggle} aria-label="Pusti video">
								<svg width="24" height="24" viewBox="0 0 24 24" fill="#fff">
									<path d="M8 5v14l11-7z" />
								</svg>
							</button>
						)}
					</div>
				</div>

				<div className="wl-col wl-mid">
					<img src={c.render} alt="Noro trakica 3D" loading="lazy" />
				</div>

				<div className="wl-col">
					<div className="wl-text">
						<Spark />
						<h3>{c.cards[1].title}</h3>
						<p>{c.cards[1].text}</p>
					</div>
					<div className="wl-media">
						<img src={c.infographic} alt="Noro rezultati" loading="lazy" />
					</div>
				</div>
			</div>

			<style jsx>{`
				.wl {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.wl-header {
					text-align: center;
					max-width: 640px;
					margin: 0 auto var(--nn-space-10);
				}
				.wl-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.wl-h {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 10px;
				}
				.wl-sub {
					font-size: 1.0625rem;
					line-height: 1.55;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.wl-card {
					background: var(--nn-surface-elevated);
					border: 1px solid var(--nn-border);
					border-radius: var(--nn-radius-2xl);
					padding: 32px;
					display: grid;
					grid-template-columns: 1fr 1fr 1fr;
					gap: 28px;
					box-shadow: var(--nn-shadow-sm);
				}
				.wl-col {
					display: flex;
					flex-direction: column;
					gap: 20px;
				}
				.wl-text {
					background: #ffffff;
					border: 1px solid var(--nn-border-subtle);
					border-radius: var(--nn-radius-lg);
					padding: 24px;
					box-shadow: var(--nn-shadow-sm);
				}
				.wl-text h3 {
					font-family: var(--nn-font-display);
					font-size: 1.375rem;
					font-weight: 700;
					margin: 12px 0 8px;
					color: var(--nn-text-primary);
				}
				.wl-text p {
					color: var(--nn-text-secondary);
					margin: 0;
					line-height: 1.6;
					font-size: 0.9375rem;
				}
				.wl-media {
					position: relative;
					border-radius: var(--nn-radius-xl);
					overflow: hidden;
					background: #ffffff;
					border: 1px solid var(--nn-border-subtle);
					flex: none;
					height: 340px;
				}
				.wl-media :global(img) {
					width: 100%;
					height: 100%;
					object-fit: cover;
					display: block;
				}
				.wl-media :global(video) {
					width: 100%;
					height: 100%;
					object-fit: cover;
					display: block;
					cursor: pointer;
				}
				.wl-mid {
					justify-content: center;
					align-items: center;
				}
				.wl-mid :global(img) {
					max-width: 100%;
					max-height: 380px;
					object-fit: contain;
					filter: drop-shadow(0 12px 32px rgba(0, 0, 0, 0.12));
				}
				.wl-play {
					position: absolute;
					inset: 0;
					margin: auto;
					width: 64px;
					height: 64px;
					border-radius: 50%;
					background: rgba(18, 18, 18, 0.8);
					backdrop-filter: blur(8px);
					border: 1px solid rgba(255, 255, 255, 0.2);
					cursor: pointer;
					display: flex;
					align-items: center;
					justify-content: center;
					box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
					transition: transform 0.2s, background-color 0.2s;
				}
				.wl-play:hover {
					transform: scale(1.08);
					background: var(--nn-brand-primary);
				}
				@media (max-width: 900px) {
					.wl {
						padding: var(--nn-space-10) var(--nn-gutter-mobile);
					}
					.wl-header {
						text-align: left;
						margin-bottom: var(--nn-space-6);
					}
					.wl-h {
						font-size: 1.75rem;
					}
					.wl-card {
						grid-template-columns: 1fr;
						gap: 20px;
						padding: 20px;
					}
					.wl-mid {
						order: -1;
					}
					.wl-mid :global(img) {
						max-height: 180px;
					}
					.wl-media {
						height: 220px;
					}
				}
			`}</style>
		</section>
	);
}
