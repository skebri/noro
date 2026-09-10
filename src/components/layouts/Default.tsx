import type {ReactElement} from 'react';

import Footer from '../modules/Footer';
import Header from '../modules/Header';
import Notify from '../modules/Notify';
import {FontVariables} from './fonts';
import classes from './styles.module.scss';
import {type LayoutProps} from './types';

const DefaultLayout = ({children}: LayoutProps) => (
	<div className={[FontVariables, classes.shell].join(' ').trim()}>
		<a href="#main-content" className={classes.skip}>
			Preskoči na sadržaj
		</a>
		<Notify />
		<Header />
		<main id="main-content" className={classes.main} tabIndex={-1}>
			{children}
		</main>
		<Footer />
	</div>
);

export const getLayout = (page: ReactElement) => <DefaultLayout>{page}</DefaultLayout>;
export default DefaultLayout;
