import '@/styles/globals.scss';
import '@/styles/shop.scss';

import type {Metadata, Viewport} from 'next';
import type {ReactNode} from 'react';

import {FontVariables} from '@/components/layouts/fonts';
import {APP_DESCRIPTION, APP_NAME} from '@/lib/constants';
import {currentLocale, currentMarket} from '@/modules/markets/request';

import StorefrontProviders from './providers';

/**
 * Root layout for the App Router tree.
 *
 * This is the **root** layout — there is deliberately no `src/app/layout.tsx` above it. The
 * route group `(storefront)` groups without adding a URL segment, so a page at
 * `(storefront)/pages/[handle]` serves `/pages/[handle]`: the public URL is the route, with no
 * rewrite in between.
 *
 * ## Why there is no `[market]` segment
 *
 * The market was meant to be a root dynamic segment — `app/(market)/[market]/…` — read through
 * `next/root-params`, with the proxy rewriting `/pages/x` to `/rs/pages/x` so no public URL
 * changed. That does not work while the Pages Router is still serving traffic. Next.js allows
 * only one name for a dynamic segment at a given path position, and the Pages Router already
 * has one at the root: `src/pages/[slug].tsx`, the landing-page funnel. With both present,
 * every request in the application fails with `You cannot use different slug names for the same
 * dynamic path` — not only the migrated routes, all of them.
 *
 * So the market arrives as a request header from the proxy instead. See
 * `@/modules/markets/request` for the trade-off; the short version is that it costs static
 * prerendering of this frame and nothing else, and it reverses to root params in one file once
 * the funnel migrates.
 */

export async function generateMetadata(): Promise<Metadata> {
	const market = await currentMarket();

	return {
		// Resolves every relative canonical, alternate and OG URL below this layout. Taken from
		// the market rather than the request host so a preview deployment does not emit canonical
		// tags pointing at itself.
		metadataBase: new URL(market.primaryOrigin),
		authors: [{name: APP_NAME}],
		appleWebApp: {title: APP_NAME, capable: true, statusBarStyle: 'black-translucent'},
		twitter: {
			card: 'summary_large_image',
			title: APP_NAME,
			description: APP_DESCRIPTION,
			creator: `@${APP_NAME}`,
		},
	};
}

export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	viewportFit: 'cover',
	themeColor: '#0b0b0b',
};

export default async function StorefrontLayout({children}: {children: ReactNode}) {
	const locale = await currentLocale();

	return (
		<html lang={locale}>
			<body className={FontVariables}>
				<StorefrontProviders>{children}</StorefrontProviders>
			</body>
		</html>
	);
}
