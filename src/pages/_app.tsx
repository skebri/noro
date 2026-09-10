import '../styles/globals.scss';
import '../styles/shop.scss';

import Head from 'next/head';

import {type AppPropsWithLayout} from '@/components/layouts/types';
import {ConfigProvider} from '@/lib/config';
import {CartProvider} from '@/lib/cart';
import {APP_NAME, APP_DESCRIPTION} from '@/lib/constants';
import ShopTracking from '@/components/shop/ShopTracking';

function MyApp({Component, pageProps}: AppPropsWithLayout) {
	const getLayout = Component.getLayout ?? (page => page);
	const config = (pageProps as any).config || {};
	const isLandingPage = !!config.__meta;
	const tracking = config.__meta?.tracking || {};
	// Per-LP SEO iz configa (buildConfig setuje HERO_TITLE/SEO_DESCRIPTION);
	// shop rute nemaju config pa padaju na statične vrednosti kao do sada.
	const seoTitle = config.HERO_TITLE || config.APP_NAME || 'Noro';
	const seoDesc = config.SEO_DESCRIPTION || APP_DESCRIPTION;

	return (
		<CartProvider><ConfigProvider value={config}>
			<Head>
				<title>{seoTitle}</title>
				<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
				{/* description/OG su ovde (ne u _document) da bi stranice mogle da ih
				    pregaze preko istih key-eva bez dupliranja */}
				<meta name="description" content={seoDesc} key="description" />
				<meta property="og:title" content={config.HERO_TITLE || APP_NAME} key="og:title" />
				<meta property="og:description" content={seoDesc} key="og:description" />
				<meta name="twitter:card" content="summary_large_image" key="twitter:card" />
				<meta name="twitter:title" content={seoTitle} key="twitter:title" />
				<meta name="twitter:description" content={seoDesc} key="twitter:description" />
			</Head>

			{/* Landing pages carry their own pixel ids in the CRM bundle; shop routes render
			    ShopTracking from NoroLayout with the shop's ids instead. `lazy` keeps TikTok and
			    Google off the LP's critical path (mobile LCP); Meta stays afterInteractive for
			    PageView attribution of paid traffic. */}
			{isLandingPage && <ShopTracking tracking={tracking} lazy />}

			{getLayout(<Component {...pageProps} />)}
		</ConfigProvider></CartProvider>
	);
}

export default MyApp;
