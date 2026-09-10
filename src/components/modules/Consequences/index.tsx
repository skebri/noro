import Image from 'next/image';
import Balancer from 'react-wrap-balancer';

import {Button} from '@/components/elements/Button';
import {useConfig} from '@/lib/config';

import classes from './styles.module.scss';

type Props = {
	executeScroll: () => void;
};

// BUILD 2 (stavka 5): r=11.5 + overflow visible — pun krug r=12 je subpixel
// zaokruživanje seklo uz ivicu viewBox-a (isti fix kao hero Check)
const Check = () => (
	<svg style={{overflow: 'visible'}} width="22" height="22" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
		<circle cx="12" cy="12" r="11.5" fill="#00629A" />
		<path d="M7 12.4l3.2 3.2L17 8.9" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
	</svg>
);

// Prednosti (Grüns-stil): veliki centrirani naslov, slika u kartici levo,
// check-lista desno, zaključak + CTA ispod.
export default function Consequences({executeScroll}: Props) {
	const {CONSEQUENCES_BUTTON, CONSEQUENCES_CONCLUSION, CONSEQUENCES_LIST, CONSEQUENCES_TITLE, CONSEQUENCES_IMAGE, CONSEQUENCES_IMAGE_CAPTION} = useConfig();
	return (
		<section className={classes.conseq}>
			<div className={classes.wrapper}>
				<h2>{CONSEQUENCES_TITLE}</h2>
				<div className={classes.grid}>
					<div className={classes.imgCard}>
						{CONSEQUENCES_IMAGE_CAPTION ? <p className={classes.imgCaption}>{CONSEQUENCES_IMAGE_CAPTION}</p> : null}
						<Image src={CONSEQUENCES_IMAGE} alt="Benefiti Noro Trakica" width={560} height={336} />
					</div>
					<ul className={classes.list}>
						{(CONSEQUENCES_LIST || []).map((item: string, index: number) => (
							<li key={index}>
								<Check />
								<span>{item}</span>
							</li>
						))}
					</ul>
				</div>
				<p className={classes.conclusion}>
					<Balancer>{CONSEQUENCES_CONCLUSION}</Balancer>
				</p>
				<Button size="lg" onClick={executeScroll}>{CONSEQUENCES_BUTTON}</Button>
			</div>
		</section>
	);
}
