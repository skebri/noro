import Image from 'next/image';
import {useRef, useState} from 'react';

import {Button} from '@/components/elements/Button';
import {useConfig} from '@/lib/config';
import {formatMoney} from '@/lib/utils/money';

import classes from './styles.module.scss';

type Props = {
	executeScroll: () => void;
};

const Star = () => (
	<svg width="18" height="18" viewBox="0 0 24 24" fill="#FFB300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<path d="M12 2l2.95 6.36 6.96.83-5.14 4.77 1.36 6.88L12 17.4l-6.13 3.44 1.36-6.88L2.09 9.19l6.96-.83L12 2z" />
	</svg>
);

const MiniStar = () => (
	<svg width="11" height="11" viewBox="0 0 24 24" fill="#b183cf" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<path d="M12 2l2.95 6.36 6.96.83-5.14 4.77 1.36 6.88L12 17.4l-6.13 3.44 1.36-6.88L2.09 9.19l6.96-.83L12 2z" />
	</svg>
);

// BUILD 2 (stavka 5): krug r=11.5 (margina u viewBox-u) + overflow visible —
// krug pun r=12 je dodirivao ivicu viewBox-a pa ga je subpixel zaokruživanje
// seklo (spljoštena leva ivica na frakcionim pozicijama layouta)
const Check = () => (
	<svg className={classes.checkIcon} style={{overflow: 'visible'}} width="21" height="21" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<circle cx="12" cy="12" r="11.5" fill="#00629A" />
		<path d="M7 12.4l3.2 3.2L17 8.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
	</svg>
);

// Garancija ikonica (Grüns stil): ljubičast krug sa belom kvačicom, 21px
// (veća od starog 16px shield-a)
const GuaranteeCheck = () => (
	<svg style={{overflow: 'visible'}} width="21" height="21" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<circle cx="12" cy="12" r="11.5" fill="#7f3f98" />
		<path d="M7 12.4l3.2 3.2L17 8.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
	</svg>
);

// Bogatija ilustracija poklona (3 kutije sa mašnama, à la Grüns)
const Gifts = () => (
	<svg width="52" height="26" viewBox="0 0 60 30" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<rect x="3" y="14" width="14" height="13" rx="1.6" fill="#b183cf" />
		<rect x="2.4" y="10.6" width="15.2" height="4.4" rx="1.3" fill="#ffffff" />
		<rect x="8.9" y="10.6" width="2.2" height="16.4" fill="#5f2d75" />
		<rect x="21" y="7.5" width="18" height="19.5" rx="1.8" fill="#ffffff" />
		<rect x="20.2" y="3.6" width="19.6" height="5.6" rx="1.5" fill="#e9e2f2" />
		<rect x="28.6" y="3.6" width="2.8" height="23.4" fill="#7f3f98" />
		<path d="M30 3.4c-2.2-3.3-5.8-3.7-6-1.4-.2 2.1 3.2 2.3 6 1.4zM30 3.4c2.2-3.3 5.8-3.7 6-1.4.2 2.1-3.2 2.3-6 1.4z" stroke="#7f3f98" strokeWidth="1.4" fill="none" />
		<rect x="43" y="15" width="13" height="12" rx="1.6" fill="#7f3f98" />
		<rect x="42.4" y="11.8" width="14.2" height="4.2" rx="1.3" fill="#ffffff" />
		<rect x="48.5" y="11.8" width="2" height="15.2" fill="#b183cf" />
	</svg>
);

// Preklopljeni avatari kupaca (skinuti sa žive noro.rs/pages/utisci-kupaca)
const AVATARS = ['/images/avatars/av1.jpg', '/images/avatars/av2.jpg', '/images/avatars/av3.jpg'];

export default function Hero({executeScroll}: Props) {
	const {HERO_H1, HERO_SUBTITLE, HERO_P, HERO_BUTTON, HERO_ICONS, HERO_IMAGE, HERO_VIDEO, HERO_BADGE, HERO_CTA_BADGE, HERO_CHECKS, HERO_RATING_LINE2, PRICES, PRICE_CONFIG, CURRENCY, FLAG_HERO_TEASER} = useConfig();
	const badge: string[] = Array.isArray(HERO_BADGE) ? HERO_BADGE : [];
	// Check lista: eksplicitne stavke iz configa (BUILD runda — tačno 3); fallback
	// za LP-ove bez hero.checks = rečenice iz opisa (bez lookbehind regexa zbog
	// starijih Safarija)
	const explicitChecks: string[] = Array.isArray(HERO_CHECKS) ? HERO_CHECKS.filter(Boolean) : [];
	const sentences = (String(HERO_P || '').match(/[^.!?]+[.!?]*/g) || [])
		.map(s => s.trim())
		.filter(s => s.length > 2)
		.slice(0, 4);
	const checks = explicitChecks.length ? explicitChecks : (sentences.length >= 2 ? sentences : null);

	// Drugi red rating bloka — brojevi („100.000+", „10M+") boldovani
	const line2Parts = String(HERO_RATING_LINE2 || '').split(/(\d[\d.,]*[A-Za-z]*\+)/g);

	// Podnaslov u 2 reda (BUILD 2): eksplicitan prelom posle prve rečenice —
	// split po ". " u RENDERU (radi i sa CRM hero.subtitle vrednošću iz DB;
	// tekst u bazi se ne menja). Bez tačke-razmaka podnaslov ostaje jedan red.
	const subtitle = String(HERO_SUBTITLE || '');
	const subSplit = subtitle.match(/^(.*?[.!?])\s+(\S[\s\S]*)$/);

	// Naslov dvobojan à la Grüns: split na prvoj crtici (" - "/" – ") ILI na
	// kraju prve rečenice (". ") — prvi deo navy (UKLJUČUJUĆI crticu/tačku),
	// ostatak u brend ljubičastoj; bez separatora ceo naslov ostaje navy.
	const h1 = String(HERO_H1 || '');
	const sep = h1.match(/\s[-–]\s|\.\s+/);
	const h1Pre = sep && sep.index != null ? h1.slice(0, sep.index + sep[0].length) : h1;
	const h1Accent = sep && sep.index != null ? h1.slice(sep.index + sep[0].length) : '';

	// Sticker: iz "Do 35% popusta" izvlačimo procenat kao glavni broj
	const mainTxt = String(badge[1] || '');
	const pct = mainTxt.match(/(\d+\s*%)/);
	const stPre = pct && pct.index != null ? mainTxt.slice(0, pct.index).trim() : '';
	const stBig = pct ? pct[1] : '';
	const stPost = pct && pct.index != null ? mainTxt.slice(pct.index + pct[1].length).trim() : (pct ? '' : mainTxt);

	// Cenovni teaser (#26a) — SVI iznosi IZRAČUNATI iz PRICE_CONFIG (tieri iz
	// CRM-a, server-authoritative), ništa hardkodovano. Deo o besplatnoj
	// dostavi se prikazuje samo ako tier 2 stvarno nema dostavu.
	const t1Key: string | undefined = PRICES[0];
	const t1Cfg = t1Key ? PRICE_CONFIG[t1Key] : null;
	const t2Key: string | undefined = PRICES[1];
	const t2Cfg = t2Key ? PRICE_CONFIG[t2Key] : null;
	const perNight1 = t1Key && t1Cfg ? Math.round(Number(t1Key) / ((t1Cfg.quantity || 1) * 30)) : 0;
	const teaser = t1Key && t1Cfg
		? `Od ${formatMoney(Number(t1Key), CURRENCY)} · ${formatMoney(perNight1, CURRENCY)} po noći${t2Cfg && !t2Cfg.shipping ? ' · besplatna dostava na 2+ pakovanja' : ''}`
		: '';

	const videoRef = useRef<HTMLVideoElement>(null);
	const [videoPaused, setVideoPaused] = useState(false);
	const toggleHeroVideo = () => {
		const el = videoRef.current;
		if (!el) return;
		if (el.paused) {
			void el.play();
			setVideoPaused(false);
			return;
		}
		el.pause();
		setVideoPaused(true);
	};

	return (
		<section className={classes.hero} data-hero>
			<div className={classes.wrapper}>
				<div className={classes.content}>
					{/* Grüns-stil rating blok: avatari + zvezdice + ocena, ispod brojke */}
					<div className={classes.rating} aria-label="Ocena 4,97 od 5">
						<div className={classes.ratingTop}>
							<span className={classes.avatars} aria-hidden="true">
								{AVATARS.map(src => (
									<Image key={src} src={src} alt="" width={30} height={30} />
								))}
							</span>
							<span className={classes.stars}>
								<Star /><Star /><Star /><Star /><Star />
							</span>
							<strong>4,97</strong>
						</div>
						{line2Parts.some(p => p) ? (
							<p className={classes.ratingSub}>
								{line2Parts.map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>))}
							</p>
						) : null}
					</div>

					<h1>
						{h1Pre}
						{h1Accent ? <span className={classes.h1Accent}>{h1Accent}</span> : null}
					</h1>

					{HERO_SUBTITLE ? (
						<p className={classes.subtitle}>
							{subSplit ? (
								<>
									{subSplit[1]}
									<br />
									{subSplit[2]}
								</>
							) : (
								subtitle
							)}
						</p>
					) : null}

					{checks ? (
						<ul className={classes.checks}>
							{checks.map((item, i) => (
								<li key={i}>
									<Check />
									<span>{item}</span>
								</li>
							))}
						</ul>
					) : (
						<p className={classes.desc}>{HERO_P}</p>
					)}

					<div className={classes.ctaWrap}>
						<span className={classes.ctaBadge}>{HERO_CTA_BADGE}</span>
						<Button size="lg" onClick={executeScroll}>{HERO_BUTTON}</Button>
						{/* Garancija red u ctaWrap-u: centriran ispod dugmeta, bez pilule
						    (Grüns "Try It Risk-Free" stil) — ikonica + bold navy tekst */}
						<p className={classes.guarantee}>
							<GuaranteeCheck />
							{HERO_ICONS[0]}
						</p>
					</div>

					{/* A/B: flags.heroTeaser po LP-u (default = ISKLJUČENO; pali se kroz CRM) */}
					{FLAG_HERO_TEASER && teaser ? <p className={classes.priceTeaser}>{teaser}</p> : null}
				</div>

				<div className={classes.visual}>
					{HERO_VIDEO ? (
						// Autoplay loop video (1920×1920, kvadratan izvor) — kartica ga
						// CSS-om kropuje na 1 / 0.7 (15% gore + 15% dole odsečeno), pa su
						// radius/senka/overflow na .videoCard wrapperu. width/height
						// atributi prate prikazani odnos (540×378 = 1/0.7) — bez CLS-a;
						// poster = postojeća hero slika (prefers-reduced-motion / fail
						// fallback), isti cover krop kao video kadar
						<div className={classes.videoCard}>
							<video
								ref={videoRef}
								poster={HERO_IMAGE}
								width={540}
								height={378}
								autoPlay
								muted
								loop
								playsInline
								preload="metadata"
								aria-label="Noro Trakice za Nos"
							>
								<source src={HERO_VIDEO} type="video/mp4" media="(prefers-reduced-motion: no-preference)" />
							</video>
							<button
								type="button"
								className={classes.videoToggle}
								onClick={toggleHeroVideo}
								aria-label={videoPaused ? 'Pusti video' : 'Pauziraj video'}
							>
								{videoPaused ? (
									<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
										<path d="M8 5.5v13l11-6.5-11-6.5z" />
									</svg>
								) : (
									<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
										<rect x="6" y="5" width="4" height="14" rx="1" />
										<rect x="14" y="5" width="4" height="14" rx="1" />
									</svg>
								)}
							</button>
						</div>
					) : (
						<Image
							src={HERO_IMAGE}
							alt="Noro Trakice za Nos"
							width={430}
							height={430}
							priority
							sizes="(max-width: 900px) 400px, 600px"
						/>
					)}
					{badge.length > 0 && (
						<div className={classes.ribbon} aria-hidden="true">
							<span className={classes.ribbonStars}>
								<MiniStar /><MiniStar /><MiniStar />
							</span>
							{stPre ? <span className={classes.ribbonPre}>{stPre}</span> : null}
							{stBig ? <span className={classes.ribbonBig}>{stBig}</span> : null}
							{stPost ? <span className={classes.ribbonPost}>{stPost}</span> : null}
							{badge[2] ? <span className={classes.ribbonSub}>{badge[2]}</span> : null}
							<span className={classes.ribbonGifts}><Gifts /></span>
							{badge[0] ? <span className={classes.ribbonBanner}>{badge[0]}</span> : null}
						</div>
					)}
				</div>
			</div>
		</section>
	);
}
