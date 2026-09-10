import dynamic from 'next/dynamic';
import {useRef} from 'react';

import FloatingOrderButton from '../elements/FloatingOrderButton';
import Consequences from '../modules/Consequences';
import FinalCta from '../modules/FinalCta';
import Hero from '../modules/Hero';
import LookAtProduct from '../modules/LookAtProduct';
import Trust from '../modules/Trust';
import classes from './styles.module.scss';
import {useConfig} from '@/lib/config';
import {defaultTierIndex, TierSelectionProvider} from '@/lib/tierSelection';

const Form = dynamic(() => import('../modules/Form'));
const Faq = dynamic(() => import('../modules/Faq'));
const OfferMini = dynamic(() => import('../modules/OfferMini'));
const IgFeed = dynamic(() => import('../noro/sections/IgFeed'));

export default function IndexTemplate() {
	const formId = useRef<null | HTMLFormElement>(null);
	const cfg = useConfig();
	const {FLAG_OFFER_MINI} = cfg;

	const executeScroll = () => {
		const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		formId.current?.scrollIntoView({behavior: reduce ? 'auto' : 'smooth'});
	};

	return (
		<TierSelectionProvider defaultIndex={defaultTierIndex(cfg)}>
			{/* VIZUELNA runda: zajednički wrapper plave zone — azurni base coat
			    ispod hero + LookAtProduct spojeva (detalji u styles.module.scss) */}
			<div className={classes.blueZone}>
				<Hero executeScroll={executeScroll} />
				{/* BUILD runda: PROBLEMI/REŠENJE kartica vraćena u B1 (LookAtProduct) */}
				<LookAtProduct executeScroll={executeScroll} />
			</div>
			<Trust />
			{/* #26b: mini blok ponude između testimonijala i prednosti (A/B: flags.offerMini) */}
			{FLAG_OFFER_MINI ? <OfferMini /> : null}
			<Consequences executeScroll={executeScroll} />
			<Form id={formId} />
			<Faq />
			<FinalCta executeScroll={executeScroll} />
			<IgFeed />
			<FloatingOrderButton />
		</TierSelectionProvider>
	);
}
