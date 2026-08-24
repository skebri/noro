import {useEffect, useState} from 'react';

import {useConfig} from '@/lib/config';
import {scrollToOffer, useTierSelection} from '@/lib/tierSelection';
import {formatMoney} from '@/lib/utils/money';

import {Button} from '../Button';
import classes from './styles.module.scss';

// Sticky CTA v2 (LP audit runda 2): dvozonski bar — levo cena trenutno
// izabranog tiera (deljeno stanje kroz TierSelectionProvider) + red dostave,
// desno dugme. Pojavljuje se tek posle hero sekcije; sakriva se tek kad je
// SAMO submit dugme u viewportu. Sve preko IntersectionObserver-a (bez
// scroll+getBoundingClientRect layout read-ova). Klik skroluje na blok
// "Izaberi ponudu:" (anchor), ne na vrh forme.
export default function FloatingOrderButton() {
	const {CURRENCY, PRICES, PRICE_CONFIG} = useConfig();
	const {tierIndex} = useTierSelection();
	const [pastHero, setPastHero] = useState(false);
	const [submitVisible, setSubmitVisible] = useState(false);

	useEffect(() => {
		const hero = document.querySelector('[data-hero]');
		if (!hero) return;
		const io = new IntersectionObserver(([entry]) => {
			if (!entry) return;
			setPastHero(!entry.isIntersecting && entry.boundingClientRect.bottom < 0);
		});
		io.observe(hero);
		return () => io.disconnect();
	}, []);

	// Submit dugme stiže kasnije (Form je dynamic import) — retry dok se ne pojavi
	useEffect(() => {
		let io: IntersectionObserver | null = null;
		let timer: ReturnType<typeof setTimeout> | null = null;
		let cancelled = false;
		const attach = () => {
			if (cancelled) return;
			const btn = document.querySelector('[data-submit-btn]');
			if (!btn) {
				timer = setTimeout(attach, 400);
				return;
			}
			io = new IntersectionObserver(([entry]) => {
				if (!entry) return;
				setSubmitVisible(entry.isIntersecting);
			});
			io.observe(btn);
		};
		attach();
		return () => {
			cancelled = true;
			if (timer) clearTimeout(timer);
			io?.disconnect();
		};
	}, []);

	const priceKey: string | undefined = PRICES[tierIndex] || PRICES[0];
	const tier = priceKey ? PRICE_CONFIG[priceKey] : null;
	const freeShipping = !tier || !(tier.shipping > 0);
	const isVisible = pastHero && !submitVisible;

	return (
		<div className={`${classes.floatingButton} ${isVisible ? classes.visible : classes.hidden}`}>
			<div className={classes.bar}>
				<div className={classes.priceZone}>
					<strong>{priceKey ? formatMoney(Number(priceKey), CURRENCY) : ''}</strong>
					<span className={freeShipping ? `${classes.ship} ${classes.shipFree}` : classes.ship}>
						{freeShipping ? 'Besplatna dostava' : `+${formatMoney(tier.shipping, CURRENCY)} dostava`}
					</span>
				</div>
				<Button onClick={scrollToOffer} size="lg" className={classes.button}>
					PORUČI SADA — PLAĆAŠ KAD STIGNE
				</Button>
			</div>
		</div>
	);
}
