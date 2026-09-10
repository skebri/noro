import {useEffect, useState} from 'react';

import {useConfig} from '@/lib/config';

import classes from './styles.module.scss';

// Countdown u petlji (Grüns-stil promo bar): kreće od 9 h 22 min, kad padne na
// 3 h 30 min resetuje se na 9 h 22 min. Vezan za REALNO vreme (Date.now()), ne
// za mount — refresh stranice ne resetuje tajmer. SSR placeholder ("00") do
// mounta sprečava hydration mismatch.
type T = {h: number; m: number; sec: number};

const PERIOD_MS = 21_120_000; // 5 h 52 min (9h22m − 3h30m)
const CEILING_MS = 33_720_000; // 9 h 22 min

function loopCountdown(): T {
	// Prikaz je uvek u opsegu (3h30m, 9h22m]
	const s = Math.floor((CEILING_MS - (Date.now() % PERIOD_MS)) / 1000);
	return {h: Math.floor(s / 3600), m: Math.floor((s % 3600) / 60), sec: s % 60};
}

const pad = (n: number) => String(n).padStart(2, '0');

// Padež za sate: 2–4 → "SATA", ostalo → "SATI" (prikaz je uvek u opsegu 3–9 h)
const hourLabel = (h: number) => (h >= 2 && h <= 4 ? 'SATA' : 'SATI');

export default function Notify() {
	const {NOTIFY_SALE} = useConfig();
	const [t, setT] = useState<T | null>(null);

	useEffect(() => {
		setT(loopCountdown());
		const iv = setInterval(() => setT(loopCountdown()), 1000);
		return () => clearInterval(iv);
	}, []);

	const segs = [
		{v: t ? pad(t.h) : '00', l: t ? hourLabel(t.h) : 'SATI'},
		{v: t ? pad(t.m) : '00', l: 'MIN'},
		{v: t ? pad(t.sec) : '00', l: 'SEK'},
	];

	return (
		<aside className={classes.notify} aria-label="Aktuelna ponuda">
			<div className={classes.inner}>
				<p className={classes.texts}>
					<span className={classes.gift} aria-hidden>🎁</span>
					<strong>{NOTIFY_SALE}</strong>
				</p>
				<div className={classes.timer} role="timer" aria-label="Ponuda ističe za">
					{segs.map((s, i) => (
						<span key={s.l} className={classes.seg}>
							{i > 0 && <span className={classes.colon}>:</span>}
							<strong>{s.v}</strong>
							<small>{s.l}</small>
						</span>
					))}
				</div>
			</div>
		</aside>
	);
}
