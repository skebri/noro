import * as Accordion from '@radix-ui/react-accordion';
import React from 'react';

import {useConfig} from '@/lib/config';

import {AccordionContent} from './content';
import classes from './styles.module.scss';
import {AccordionTrigger} from './trigger';

const Faq = () => {
	const {FAQ_ITEMS, FAQ_TITLE} = useConfig();
	return (
		<section className={classes.faq} id="faq">
			<div className={classes.wrapper}>
				<h2 className={classes.title}>{FAQ_TITLE}</h2>
				<Accordion.Root collapsible className={classes.AccordionRoot} type="single">
					{(FAQ_ITEMS || []).map((item: {q: string; a: string}, i: number) => (
						<Accordion.Item className={classes.AccordionItem} value={`item-${i + 1}`} key={i}>
							<AccordionTrigger>{item.q}</AccordionTrigger>
							<AccordionContent>{item.a}</AccordionContent>
						</Accordion.Item>
					))}
				</Accordion.Root>
			</div>
		</section>
	);
};

export default Faq;
