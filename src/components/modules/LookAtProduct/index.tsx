import Image from 'next/image';
import {type ReactNode} from 'react';

import {Button} from '@/components/elements/Button';
import TopChoice from '@/components/noro/sections/TopChoice';
import {useConfig} from '@/lib/config';

import classes from './styles.module.scss';

type Props = {
	executeScroll: () => void;
};

// Tekst bloka: linije koje počinju sa "-" postaju check-bulleti, ostalo pasusi
// BUILD 2 (stavka 5): r=11.5 + overflow visible — pun krug r=12 je subpixel
// zaokruživanje seklo uz ivicu viewBox-a (isti fix kao hero Check)
const BlockCheck = () => (
	<svg style={{overflow: 'visible'}} width="19" height="19" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<circle cx="12" cy="12" r="11.5" fill="#00629A" />
		<path d="M7 12.4l3.2 3.2L17 8.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
	</svg>
);

const BlockText = ({text}: {text: string}) => {
	const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
	const out: ReactNode[] = [];
	let bullets: string[] = [];
	const flush = (k: number | string) => {
		if (!bullets.length) return;
		out.push(
			<ul key={`u${k}`} className={classes.blockList}>
				{bullets.map((b, j) => (
					<li key={j}>
						<BlockCheck />
						<span>{b}</span>
					</li>
				))}
			</ul>,
		);
		bullets = [];
	};
	lines.forEach((l, i) => {
		if (/^[-–•]\s*/.test(l)) bullets.push(l.replace(/^[-–•]\s*/, ''));
		else {
			flush(i);
			out.push(<p key={`p${i}`}>{l}</p>);
		}
	});
	flush('end');
	return <div className={classes.blockText}>{out}</div>;
};

// Ikonice "Moć disanja" sekcije (mesec, munja, meta, puls)
const POWER_ICONS = [
	<svg key="i0" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>,
	<svg key="i1" viewBox="0 0 24 24" width="26" height="26" fill="#fff" aria-hidden="true"><path d="M13 2 3 14h7l-1 8 10-12h-7l1-8z" /></svg>,
	<svg key="i2" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="#fff" /></svg>,
	<svg key="i3" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M22 12h-4l-3 8L9 4l-3 8H2" /></svg>,
];

type LookStep = {title: string; desc: string; image?: string};

export default function LookAtProduct({executeScroll}: Props) {
	const c = useConfig();
	const {LOOK_IMAGE_1, LOOK_IMAGE_2, LOOK_IMAGE_3} = c;
	const steps: LookStep[] = Array.isArray(c.LOOK_STEPS) ? c.LOOK_STEPS : [];
	const stepStats: {v: string; l: string}[] = Array.isArray(c.LOOK_STEPS_STATS) ? c.LOOK_STEPS_STATS : [];
	// Prva reč naslova u zlatnoj (kao Grüns akcenat)
	const headWords = String(c.LOOK_HEADLINE || '').trim().split(/\s+/);
	const headFirst = headWords[0] || '';
	const headRest = headWords.slice(1).join(' ');
	const powerItems: {title: string; desc: string}[] = Array.isArray(c.POWER_ITEMS) ? c.POWER_ITEMS : [];

	return (
		<section className={classes.look}>
			<div className={classes.band}>
				<Image src="/images/omot-trakice.png" alt="" width={200} height={200} className={classes.bandFloat1} />
				<Image src="/images/omot-trakice.png" alt="" width={140} height={140} className={classes.bandFloat2} />
				<Image src="/images/omot-trakice.png" alt="" width={110} height={110} className={classes.bandFloat3} />
				{/* bandFloat4 uklonjen (VIZUELNA runda): instanca gore-levo kraj naslova
				    prijavljena sa vidljivom tamnom pozadinom na svetloj azurnoj */}
				<Image src="/images/omot-trakice.png" alt="" width={125} height={125} className={classes.bandFloat5} />
				{/* bandFloat6 uklonjen (MIKRO runda): najmanja instanca (85px) — fiksni
				    drop-shadow(0 22px 28px) se na njoj odvajao kao vidljiv taman oblak
				    na plavoj (jedina sa upadljivom senkom) */}
				<Image src="/images/trakica-slojevi.webp" alt="" width={250} height={250} className={classes.bandFloatR} />
				{/* h2 (ne h1) — jedini h1 na LP-u je Hero naslov (SEO higijena) */}
				<h2>
					<em>{headFirst}</em>
					{headRest ? ` ${headRest}` : ''}
				</h2>
			</div>

			<div className={classes.power}>
				<h2>
					{c.POWER_TITLE_1}
					<br />
					{c.POWER_TITLE_2}
				</h2>
				<p className={classes.powerSub}>{c.POWER_SUBTITLE}</p>
				<div className={classes.powerGrid}>
					<div className={classes.powerCol}>
						{powerItems.slice(0, 2).map((it, i) => (
							<div key={i} className={classes.powerItem}>
								<span className={classes.powerIcon}>{POWER_ICONS[i]}</span>
								<h3>{it.title}</h3>
								<p>{it.desc}</p>
							</div>
						))}
					</div>
					<div className={classes.powerImg}>
						<Image src={c.POWER_IMAGE || '/images/moc-disanja.jpg'} alt="Noro Trakice za Nos" width={460} height={469} sizes="(max-width: 900px) 290px, 430px" />
					</div>
					<div className={classes.powerCol}>
						{powerItems.slice(2, 4).map((it, i) => (
							<div key={i} className={classes.powerItem}>
								<span className={classes.powerIcon}>{POWER_ICONS[i + 2]}</span>
								<h3>{it.title}</h3>
								<p>{it.desc}</p>
							</div>
						))}
					</div>
				</div>
			</div>

			<div className={classes.rest}>
				<div className={classes.wrapper}>
					<div className={classes.look__container}>
					<div className={[classes.look__section, classes.look__section__reverse].join(' ')}>
						<div className={classes.look__item}>
							<h3>{c.LOOK_B1_TITLE}</h3>
							<BlockText text={c.LOOK_B1_TEXT} />
							<Button onClick={executeScroll}>{c.LOOK_B1_BUTTON}</Button>
						</div>
						{/* BUILD runda: PROBLEMI/REŠENJE kartica vraćena kao vizual B1 bloka
						    (brojke i dalje postoje u LOOK_STEPS_STATS na dnu koraka) */}
						<div className={classes.blockImgCard}>
							<Image src={LOOK_IMAGE_1} alt={c.LOOK_B1_TITLE || 'Problemi koje Noro trakice rešavaju'} width={500} height={500} sizes="(max-width: 900px) 100vw, 500px" />
						</div>
					</div>
					<div className={classes.look__section}>
						<div className={classes.blockImgCard}>
							<Image src={LOOK_IMAGE_2} alt={c.LOOK_B2_TITLE || 'Prednost Noro trakica'} width={500} height={500} sizes="(max-width: 900px) 100vw, 500px" />
						</div>
						<div className={classes.look__item}>
							<h3>{c.LOOK_B2_TITLE}</h3>
							<BlockText text={c.LOOK_B2_TEXT} />
							<Button onClick={executeScroll}>{c.LOOK_B2_BUTTON}</Button>
						</div>
					</div>
					<div className={[classes.look__section, classes.look__section__reverse].join(' ')}>
						<div className={classes.look__item}>
							<h3>{c.LOOK_B3_TITLE}</h3>
							<BlockText text={c.LOOK_B3_TEXT} />
							<Button onClick={executeScroll}>{c.LOOK_B3_BUTTON}</Button>
						</div>
						<div className={classes.blockImgCard}>
							<Image src={LOOK_IMAGE_3} alt={c.LOOK_B3_TITLE || 'Noro trakice u upotrebi'} width={500} height={500} sizes="(max-width: 900px) 100vw, 500px" />
						</div>
					</div>
				</div>
			</div>
			{/* Marquee sa influenserima (ista traka kao na shop stranama) */}
			<div className={classes.tcBleed}>
				<TopChoice bare />
			</div>
			{/* Koraci upotrebe: sve 3 kartice odjednom (bez slajdera) + statistike */}
			<section className={classes.steps}>
				<h2 className={classes.stepsTitle}>{c.LOOK_SLIDER_TITLE}</h2>
				{c.LOOK_STEPS_SUB ? <p className={classes.stepsSub}>{c.LOOK_STEPS_SUB}</p> : null}
				<div className={classes.stepsGrid}>
					{steps.map((s, i) => (
						<div key={i} className={classes.stepCard}>
							<span className={classes.stepImgWrap}>
								<Image src={s.image || `/images/kako-${(i % 3) + 1}.jpg`} alt={s.title || ''} width={132} height={132} />
								<span className={classes.stepNum}>{i + 1}</span>
							</span>
							<h3>{s.title}</h3>
							<p>{s.desc}</p>
						</div>
					))}
				</div>
				{stepStats.length > 0 && (
					<div className={classes.stepsStats}>
						{stepStats.map((st, i) => (
							<div key={i} className={classes.stepsStat}>
								<strong>{st.v}</strong>
								<span>{st.l}</span>
							</div>
						))}
					</div>
				)}
			</section>
			</div>
		</section>
	);
}
