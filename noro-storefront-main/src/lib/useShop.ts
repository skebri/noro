// Shared shop context (one resolve call per session): market, tracking pixels,
// cart-upsell rules, shipping thresholds. Module-level cache + sessionStorage so
// the header/drawer/checkout don't re-fetch on every navigation.
import {useEffect, useState} from 'react';
import {CRM_PUBLIC_BASE} from './crmPublic';

export type ShopGlobalContent = {
	announce?: string;
	nav?: {label: string; href: string}[];
	footer?: {
		columns?: {title: string; links: {label: string; href: string; mobileOnly?: boolean}[]}[];
		company_desktop?: string;
		company_mobile?: string;
		email_label?: string;
		email?: string;
		pib?: string;
		hours_label?: string;
		hours?: string;
		copyright?: string;
		logo?: string;
		payments_img?: string;
		socials?: {network: string; href: string}[];
	};
};

export type ShopInfo = {
	shop?: {id: number; name: string; slug: string};
	market?: {code: string; currency: string; shipping_fee: number; free_shipping_threshold: number | null; gift_threshold?: number | null};
	tracking?: {fb_pixel?: string | null; tiktok_pixel?: string | null; ga4_id?: string | null; gtm_id?: string | null};
	upsells?: {trigger_handle: string | null; position: number; offer: any}[];
	content_global?: ShopGlobalContent | null;
	// shop_content('home') JSON — CRM seed stiže u misiji B; do tada su sekcije na
	// fallback konstantama iz lib/homeContent.ts (ista struktura).
	content_home?: Partial<import('./homeContent').HomeContent> | null;
	// shop_content('shop-lista') JSON — hero naslov/podnaslov /collections/shop;
	// null kad nema reda → stranica pada na SHOPLISTA_CONTENT konstantu.
	content_shoplista?: Partial<import('./shopListaContent').ShopListaContent> | null;
	// shop_content('pdp:noro-trakice-za-disanje') JSON — sav editabilni PDP copy;
	// null kad nema reda → PdpTrakice pada na PDP_TRAKICE_CONTENT konstantu.
	content_pdp_trakice?: import('./pdpTrakiceContent').PdpTrakiceContent | null;
	// shop_content('pdp:noro-mouth-tape') JSON — sav editabilni mouth-tape PDP copy;
	// null kad nema reda → PdpProduct pada na PDP_MOUTHTAPE_CONTENT konstantu.
	content_pdp_mouthtape?: import('./pdpMouthtapeContent').PdpMouthtapeContent | null;
	// shop_content('pdp:noro-drops') JSON — sav editabilni drops PDP copy (uklj. saleBanner
	// + buy-box subheading); null kad nema reda → PdpProduct pada na PDP_DROPS_CONTENT.
	content_pdp_drops?: import('./pdpDropsContent').PdpDropsContent | null;
	// shop_content('pdp:noro-earplugs') JSON — sav editabilni earplugs PDP copy (uklj. boje
	// buy-boxa); null kad nema reda → PdpProduct pada na PDP_EARPLUGS_CONTENT.
	content_pdp_earplugs?: import('./pdpEarplugsContent').PdpEarplugsContent | null;
	// shop_content('pdp:noro-sleep-bundle') JSON — sav editabilni sleep bundle PDP copy
	// (PRVI BUNDLE); null kad nema reda → PdpProduct pada na PDP_SLEEP_CONTENT.
	content_pdp_sleep?: import('./pdpSleepBundleContent').PdpSleepBundleContent | null;
	// shop_content('pdp:noro-fokus-bundle') JSON — sav editabilni fokus bundle PDP copy
	// (DRUGI BUNDLE); null kad nema reda → PdpProduct pada na PDP_FOKUS_CONTENT.
	content_pdp_fokus?: import('./pdpFokusBundleContent').PdpFokusBundleContent | null;
	// shop_content('pdp:noro-deep-sleep-bundle') JSON — sav editabilni deep bundle PDP copy
	// (TRECI BUNDLE); null kad nema reda → PdpProduct pada na PDP_DEEP_CONTENT.
	content_pdp_deep?: import('./pdpDeepBundleContent').PdpDeepBundleContent | null;
	// shop_content('pdp:noro-ultimate-focus-bundle') JSON — sav editabilni ultra bundle PDP
	// copy (CETVRTI/POSLEDNJI BUNDLE); null kad nema reda → PdpProduct pada na PDP_ULTRA_CONTENT.
	content_pdp_ultra?: import('./pdpUltraBundleContent').PdpUltraBundleContent | null;
};

const KEY = 'noro_shop_resolve_v1';
let cache: ShopInfo | null = null;
let inflight: Promise<ShopInfo | null> | null = null;

async function fetchResolve(): Promise<ShopInfo | null> {
	try {
		const res = await fetch(`${CRM_PUBLIC_BASE}/public/storefront/shop/resolve?slug=noro-rs&market=RS`, {cache: 'no-store'});
		if (!res.ok) return null;
		const data = await res.json();
		cache = data;
		try {sessionStorage.setItem(KEY, JSON.stringify(data));} catch {}
		return data;
	} catch {return null;}
}

export function useShop(): ShopInfo | null {
	const [info, setInfo] = useState<ShopInfo | null>(cache);
	useEffect(() => {
		if (cache) {setInfo(cache); return;}
		try {
			const raw = sessionStorage.getItem(KEY);
			if (raw) {cache = JSON.parse(raw); setInfo(cache); return;}
		} catch {}
		if (!inflight) inflight = fetchResolve();
		inflight.then(d => {if (d) setInfo(d);});
	}, []);
	return info;
}
