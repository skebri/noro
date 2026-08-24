import '../styles/globals.scss';
import '../styles/shop.scss';

import Head from 'next/head';
import Script from 'next/script';

import {type AppPropsWithLayout} from '@/components/layouts/types';
import {ConfigProvider} from '@/lib/config';
import {CartProvider} from '@/lib/cart';
import {APP_NAME, APP_DESCRIPTION} from '@/lib/constants';

function MyApp({Component, pageProps}: AppPropsWithLayout) {
	const getLayout = Component.getLayout ?? (page => page);
	const config = (pageProps as any).config || {};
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
			</Head>

			{tracking.fb_pixel && (
				<Script id="fb-pixel" strategy="afterInteractive" dangerouslySetInnerHTML={{__html: `
					!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
					n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
					n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
					t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script',
					'https://connect.facebook.net/en_US/fbevents.js');fbq('init','${tracking.fb_pixel}');fbq('track','PageView');
				`}} />
			)}
			{/* TikTok/GA4 na lazyOnload (LP LCP na mobilnom); FB ostaje afterInteractive
			    zbog PageView atribucije plaćenog saobraćaja */}
			{tracking.tiktok_pixel && (
				<Script id="tt-pixel" strategy="lazyOnload" dangerouslySetInnerHTML={{__html: `
					!function (w, d, t) {w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
					ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];
					ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
					for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
					ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=d.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};
					ttq.load('${tracking.tiktok_pixel}');ttq.page();}(window, document, 'ttq');
				`}} />
			)}
			{tracking.ga4_id && (
				<>
					<Script src={`https://www.googletagmanager.com/gtag/js?id=${tracking.ga4_id}`} strategy="lazyOnload" />
					<Script id="ga4" strategy="lazyOnload" dangerouslySetInnerHTML={{__html: `
						window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
						gtag('js',new Date());gtag('config','${tracking.ga4_id}');
					`}} />
				</>
			)}

			{getLayout(<Component {...pageProps} />)}
		</ConfigProvider></CartProvider>
	);
}

export default MyApp;
