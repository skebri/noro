import Script from 'next/script';
import Router from 'next/router';
import {useEffect} from 'react';

import {configureKlaviyo, klaviyoScriptUrl} from '@/lib/klaviyo';
import {captureAttribution, flushTracking, GOOGLE_ADS_ID, trackPageView} from '@/lib/shopTrack';

export type TrackingConfig = {
	fb_pixel?: string | null;
	tiktok_pixel?: string | null;
	ga4_id?: string | null;
	gtm_id?: string | null;
	/** Klaviyo public site id. Falls back to `NEXT_PUBLIC_KLAVIYO_COMPANY_ID`. */
	klaviyo_company_id?: string | null;
};

/** Pixel ids are interpolated into inline scripts; only the characters an id can contain get through. */
const safeId = (value: string | null | undefined): string | null => {
	const v = (value ?? '').trim();
	return v && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null;
};

const KLAVIYO_ENV_ID = process.env.NEXT_PUBLIC_KLAVIYO_COMPANY_ID || '';

/**
 * Injects the shop's configured marketing pixels (per market, ids from the CRM), the Klaviyo
 * onsite script, captures attribution once per page load, and reports virtual page views on
 * client-side navigation — which the pixels' own snippets only do for full loads.
 *
 * `lazy` defers TikTok and Google to `lazyOnload` for the landing-page funnel, where mobile
 * LCP is the number paid traffic is bought against; Meta stays `afterInteractive` there
 * because its `PageView` is what attributes the click.
 */
export default function ShopTracking({tracking, lazy = false}: {tracking?: TrackingConfig | null; lazy?: boolean}) {
	const t = tracking || {};
	const fb = safeId(t.fb_pixel);
	const tt = safeId(t.tiktok_pixel);
	const ga4 = safeId(t.ga4_id);
	const gtm = safeId(t.gtm_id);
	const ads = safeId(GOOGLE_ADS_ID);
	const gtagId = ga4 || ads;
	const klaviyo = safeId(t.klaviyo_company_id) || safeId(KLAVIYO_ENV_ID);

	useEffect(() => { captureAttribution(); }, []);
	useEffect(() => { configureKlaviyo(klaviyo); }, [klaviyo]);
	useEffect(() => {
		// `Router.events` is a static emitter and is safe to subscribe to from either router;
		// it simply never fires under the App Router, whose navigations are full documents here.
		const onRoute = (url: string) => { captureAttribution(); trackPageView(url); };
		try { Router.events.on('routeChangeComplete', onRoute); } catch { return; }
		return () => { try { Router.events.off('routeChangeComplete', onRoute); } catch {} };
	}, []);

	const later = lazy ? 'lazyOnload' : 'afterInteractive';

	return (
		<>
			{fb && (
				<Script id="sf-fb" strategy="afterInteractive" onReady={flushTracking} dangerouslySetInnerHTML={{__html: `
					!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
					n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
					n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
					t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script',
					'https://connect.facebook.net/en_US/fbevents.js');fbq('init','${fb}');fbq('track','PageView');
				`}} />
			)}
			{tt && (
				<Script id="sf-tt" strategy={later} onReady={flushTracking} dangerouslySetInnerHTML={{__html: `
					!function (w, d, t) {w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
					ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];
					ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
					for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
					ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{},ttq._i[e]=[],ttq._i[e]._u=i,ttq._t=ttq._t||{},ttq._t[e]=+new Date,ttq._o=ttq._o||{},ttq._o[e]=n||{};var o=d.createElement("script");o.type="text/javascript",o.async=!0,o.src=i+"?sdkid="+e+"&lib="+t;var a=d.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};
					ttq.load('${tt}');ttq.page();}(window, document, 'ttq');
				`}} />
			)}
			{gtagId && (
				<>
					<Script src={`https://www.googletagmanager.com/gtag/js?id=${gtagId}`} strategy={later} />
					<Script id="sf-ga" strategy={later} onReady={flushTracking} dangerouslySetInnerHTML={{__html: `
						window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
						gtag('js',new Date());${ga4 ? `gtag('config','${ga4}');` : ''}${ads ? `gtag('config','${ads}');` : ''}
					`}} />
				</>
			)}
			{gtm && (
				<Script id="sf-gtm" strategy={later} dangerouslySetInnerHTML={{__html: `
					(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});
					var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;
					j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${gtm}');
				`}} />
			)}
			{klaviyo && <Script id="sf-klaviyo" src={klaviyoScriptUrl(klaviyo)} strategy={later} />}
		</>
	);
}
