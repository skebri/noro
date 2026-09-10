import {useRef, useState} from 'react';

import {useConfig} from '@/lib/config';

import classes from './styles.module.scss';

const Star = ({size = 17}: {size?: number}) => (
	<svg width={size} height={size} viewBox="0 0 24 24" fill="#FFB300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<path d="M12 2l2.95 6.36 6.96.83-5.14 4.77 1.36 6.88L12 17.4l-6.13 3.44 1.36-6.88L2.09 9.19l6.96-.83L12 2z" />
	</svg>
);

const Stars = ({size}: {size?: number}) => (
	<span className={classes.stars}>
		<Star size={size} /><Star size={size} /><Star size={size} /><Star size={size} /><Star size={size} />
	</span>
);

type Review = {title: string; text: string; name: string};
type Tab = {label: string; reviews: Review[]};

// Testimonijali (Grüns-stil): tabovi po temi menjaju recenzije + video kartice
export default function Trust() {
	const c = useConfig();
	const tabs: Tab[] = Array.isArray(c.TESTI_TABS) ? c.TESTI_TABS : [];
	const videos: {id: string; label: string}[] = Array.isArray(c.TESTI_VIDEOS) ? c.TESTI_VIDEOS : [];
	const [active, setActive] = useState(0);
	const [playing, setPlaying] = useState<number | null>(null);
	const pillsRef = useRef<HTMLDivElement>(null);
	const reviews = tabs[active]?.reviews || [];

	const moveTab = (from: number, dir: 1 | -1) => {
		if (!tabs.length) return;
		const next = (from + dir + tabs.length) % tabs.length;
		setActive(next);
		pillsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${next}"]`)?.focus();
	};

	return (
		<section className={classes.trust}>
			<div className={classes.wrapper}>
				<div className={classes.head} aria-label="Ocena 4,97 od 5">
					<Stars size={16} />
					<strong>4,97</strong>
				</div>
				<h2>{c.TRUST_NASLOV_ZADOVOLJNI_KUPCI}</h2>

				{tabs.length > 0 ? (
					<div className={classes.pills} role="tablist" aria-label="Teme utisaka" ref={pillsRef}>
						{tabs.map((t, i) => (
							<button
								key={t.label}
								type="button"
								role="tab"
								id={`trust-tab-${i}`}
								data-tab={i}
								aria-selected={i === active}
								aria-controls="trust-panel"
								tabIndex={i === active ? 0 : -1}
								className={i === active ? `${classes.pill} ${classes.pillActive}` : classes.pill}
								onClick={() => setActive(i)}
								onKeyDown={e => {
									if (e.key === 'ArrowRight') {
										e.preventDefault();
										moveTab(i, 1);
									} else if (e.key === 'ArrowLeft') {
										e.preventDefault();
										moveTab(i, -1);
									} else if (e.key === 'Home') {
										e.preventDefault();
										setActive(0);
										pillsRef.current?.querySelector<HTMLButtonElement>('[data-tab="0"]')?.focus();
									} else if (e.key === 'End') {
										e.preventDefault();
										const last = tabs.length - 1;
										setActive(last);
										pillsRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${last}"]`)?.focus();
									}
								}}
							>
								{t.label}
							</button>
						))}
					</div>
				) : null}

				<div className={classes.reviews} role="tabpanel" id="trust-panel" aria-labelledby={`trust-tab-${active}`}>
					{reviews.map((r, i) => (
						<article key={`${active}-${i}`} className={classes.review}>
							<Stars size={15} />
							<h3>{r.title}</h3>
							<p>{r.text}</p>
							<span className={classes.rname}>{r.name}</span>
						</article>
					))}
				</div>

				<div className={classes.videos}>
					{videos.map((v, i) => (
						<div key={v.id} className={classes.vcard}>
							{playing === i ? (
								<iframe
									src={`https://player.vimeo.com/video/${v.id}?autoplay=1&title=0&byline=0&portrait=0&dnt=1&playsinline=1&transparent=0`}
									allow="autoplay; fullscreen"
									allowFullScreen
									title={`Video utisak ${i + 1}`}
								/>
							) : (
								<button type="button" className={classes.vposter} onClick={() => setPlaying(i)} aria-label={`Pusti video utisak ${i + 1}`}>
									{ }
									{/* vumbnail .jpg je 640×360 — dimenzije protiv CLS-a (CSS ih rasteže na 100%) */}
									<img src={`https://vumbnail.com/${v.id}.jpg`} alt="" width={640} height={360} loading="lazy" draggable={false} />
									<span className={classes.vlabel}>{v.label}</span>
									<span className={classes.vplay}>
										<svg width="20" height="20" viewBox="0 0 24 24" fill="#fff" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
											<path d="M8 5.5v13l11-6.5-11-6.5z" />
										</svg>
									</span>
								</button>
							)}
						</div>
					))}
				</div>

			</div>
		</section>
	);
}
