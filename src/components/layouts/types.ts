import type {NextPage} from 'next';
import type {AppProps} from 'next/app';
import type {ReactElement, ReactNode} from 'react';

export type NextPageWithLayout<P = object, IP = P> = NextPage<P, IP> & {
	getLayout?: (page: ReactElement) => ReactNode;
};

 
export interface AppPropsWithLayout extends Omit<AppProps, 'Component'> {
	Component: AppProps['Component'] & NextPageWithLayout;
	pageProps: Record<string, unknown>;
}

export type LayoutProps = {children: ReactElement};
