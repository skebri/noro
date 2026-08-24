import type {NextPage} from 'next';
import type {AppProps} from 'next/app';
import type {ReactElement, ReactNode} from 'react';

export type NextPageWithLayout<P = {}, IP = P> = NextPage<P, IP> & {
	getLayout?: (page: ReactElement) => ReactNode;
};

 
export interface AppPropsWithLayout extends Omit<AppProps, 'Component'> {
	Component: AppProps['Component'] & NextPageWithLayout;
	pageProps: {};
}

export type LayoutProps = {children: ReactElement};
