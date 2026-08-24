import dynamic from 'next/dynamic';
import {useRef} from 'react';

import FloatingOrderButton from '../elements/FloatingOrderButton';
import Consequences from '../modules/Consequences';
import Hero from '../modules/Hero';
import LookAtProduct from '../modules/LookAtProduct';
import OfferMini from '../modules/OfferMini';
import Trust from '../modules/Trust';
import IgFeed from '../noro/sections/IgFeed';
import classes from './styles.module.scss';
import {useConfig} from '@/lib/config';
import {defaultTierIndex, TierSelectionProvider} from '@/lib/tierSelection';

const Form = dynamic(() => import('../modules/Form'));
const Faq = dynamic(() => import('../modules/Faq'));

export default function IndexTemplate() {
	const formId = useRef<null | HTMLFormElement>(null);
	const cfg = useConfig();
	const {FLAG_OFFER_MINI} = cfg;

	const executeScroll = () => formId.current?.scrollIntoView({behavior: 'smooth'});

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
			<IgFeed />
			<FloatingOrderButton />
		</TierSelectionProvider>
	);
}
