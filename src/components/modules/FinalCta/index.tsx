import {Button} from '@/components/elements/Button';
import {useConfig} from '@/lib/config';

import classes from './styles.module.scss';

type Props = {
	executeScroll: () => void;
};

export default function FinalCta({executeScroll}: Props) {
	const {HERO_BUTTON, HERO_ICONS, PRODUCT_NAME} = useConfig();

	return (
		<section className={classes.finalCta} aria-labelledby="final-cta-title">
			<h2 id="final-cta-title">Poruči {PRODUCT_NAME}</h2>
			{HERO_ICONS[0] ? <p>{HERO_ICONS[0]}</p> : null}
			<Button size="lg" onClick={executeScroll}>{HERO_BUTTON}</Button>
		</section>
	);
}
