import {Button} from '@/components/elements/Button';
import {useConfig} from '@/lib/config';
import {scrollToOffer} from '@/lib/tierSelection';
import {formatMoney} from '@/lib/utils/money';

import classes from './styles.module.scss';

// Mini blok ponude (#26b, LP audit runda 2): sažeta kartica tiera 2 između
// testimonijala (Trust) i prednosti (Consequences). SVE cifre dolaze iz
// PRICE_CONFIG (server-authoritative tieri iz CRM-a) — ništa hardkodovano.
export default function OfferMini() {
	const {CURRENCY, PRICE_CONFIG, PRICES} = useConfig();
	const idx = PRICES.length > 1 ? 1 : 0;
	const priceKey: string | undefined = PRICES[idx];
	const tier = priceKey ? PRICE_CONFIG[priceKey] : null;
	if (!priceKey || !tier) return null;

	const money = (n: number) => formatMoney(n, CURRENCY);
	const qty = tier.quantity || 1;
	const nights = qty * 30;
	const perNight = Math.round(Number(priceKey) / nights);

	return (
		<section className={classes.offerMini}>
			<h2>Ponuda koju bira najviše kupaca</h2>
			<div className={classes.card}>
				<span className={classes.badge}>NAJPOPULARNIJE</span>
				<div className={classes.name}>{nights} noći ({qty} {qty === 1 ? 'pakovanje' : 'pakovanja'})</div>
				<div className={classes.prices}>
					<span className={classes.anchor}>{money(tier.noDiscountPrice)}</span>
					<strong className={classes.price}>{money(Number(priceKey))}</strong>
				</div>
				<div className={classes.perNight}>{money(perNight)} po noći</div>
				<div className={tier.shipping > 0 ? classes.ship : `${classes.ship} ${classes.shipFree}`}>
					{tier.shipping > 0 ? `+${money(tier.shipping)} dostava` : 'Besplatna dostava'}
				</div>
				<div className={classes.proof}>★ 4,97 · 100.000+ kupaca</div>
				<Button size="lg" onClick={scrollToOffer}>PORUČI — PLAĆAŠ KAD STIGNE</Button>
			</div>
		</section>
	);
}
