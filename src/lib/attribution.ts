/**
 * Acquisition attribution — where a customer came from, kept from the landing page to the
 * order.
 *
 * Captured on every page load from the URL and persisted in `localStorage`, so a visitor who
 * lands on a product page from an ad, browses, and checks out three pages later still carries
 * the campaign that brought them. Two touches are kept: the **first** (the campaign that won the
 * customer) and the **last** (the one that brought them back for this visit), which is what
 * makes both "which ad acquires customers" and "which ad closes" answerable from the order.
 *
 * Everything here is marketing data. It is attached to the order for the CRM to store and
 * report on, and it never decides anything about price, market or routing.
 *
 * Shape on the order (`attribution` in the submit payload) — flat last-touch keys at the top
 * level for compatibility with what the CRM already stores, plus the two touch records:
 *
 *   utm_source, utm_medium, utm_campaign, utm_content, utm_term,
 *   fbclid, gclid, ttclid, landing, referrer, fbp, fbc, ttp,
 *   first_touch: {...same keys, at}, last_touch: {...same keys, at}
 */

export const ATTRIBUTION_KEY = 'noro_attrib';

export const UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
export const CLICK_ID_PARAMS = ['fbclid', 'gclid', 'ttclid'] as const;
/** Ad-platform ids the landing-page funnel has always read; kept so existing campaigns keep reporting. */
export const AD_PARAMS = ['campaign_id', 'adset_id', 'ad_id', 'aff_id', 'medium'] as const;

export type Touch = {
	utm_source?: string;
	utm_medium?: string;
	utm_campaign?: string;
	utm_content?: string;
	utm_term?: string;
	fbclid?: string;
	gclid?: string;
	ttclid?: string;
	campaign_id?: string;
	adset_id?: string;
	ad_id?: string;
	aff_id?: string;
	medium?: string;
	/** Path of the page the touch landed on. */
	landing?: string;
	referrer?: string | null;
	/** ISO timestamp of the touch. */
	at?: string;
};

export type Attribution = Touch & {
	first_touch?: Touch;
	last_touch?: Touch;
	/** Meta browser id / click id cookies, for Conversions API matching. */
	fbp?: string;
	fbc?: string;
	/** TikTok browser id cookie. */
	ttp?: string;
};

const MAX_VALUE = 500;

function clean(value: string | null): string | undefined {
	if (!value) return undefined;
	const v = value.trim();
	return v ? v.slice(0, MAX_VALUE) : undefined;
}

/** Reads the marketing parameters out of a URL search string. Empty when there are none. */
export function touchFromSearch(search: string, now = new Date()): Touch | null {
	const q = new URLSearchParams(search);
	const touch: Touch = {};
	let any = false;
	for (const key of [...UTM_PARAMS, ...CLICK_ID_PARAMS, ...AD_PARAMS]) {
		const v = clean(q.get(key));
		if (v) { touch[key] = v; any = true; }
	}
	// Landing-page campaigns historically used `utm_*` aliases the funnel understood.
	if (!touch.utm_campaign) { const v = clean(q.get('campaign')); if (v) { touch.utm_campaign = v; any = true; } }
	if (!touch.adset_id) { const v = clean(q.get('utm_adset')); if (v) { touch.adset_id = v; any = true; } }
	if (!touch.ad_id) { const v = clean(q.get('utm_ad')); if (v) { touch.ad_id = v; any = true; } }
	if (!any) return null;
	touch.at = now.toISOString();
	return touch;
}

/** Whether a referrer is external — a click from our own pages is not a new touch. */
function externalReferrer(referrer: string, origin: string): string | null {
	if (!referrer) return null;
	try {
		return new URL(referrer).origin === origin ? null : referrer.slice(0, MAX_VALUE);
	} catch {
		return null;
	}
}

function readCookie(name: string): string | undefined {
	if (typeof document === 'undefined') return undefined;
	const m = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
	return m ? decodeURIComponent(m[1]!).slice(0, MAX_VALUE) : undefined;
}

function load(): Attribution {
	try {
		const raw = localStorage.getItem(ATTRIBUTION_KEY);
		const parsed = raw ? JSON.parse(raw) : {};
		return parsed && typeof parsed === 'object' ? parsed : {};
	} catch {
		return {};
	}
}

function save(attribution: Attribution): void {
	try { localStorage.setItem(ATTRIBUTION_KEY, JSON.stringify(attribution)); } catch {}
}

/**
 * Pure merge: what the stored attribution becomes after a page load with `touch` (the URL's
 * marketing parameters, or null) at `landing` with `referrer`.
 *
 * A touch with parameters replaces the last touch and, when there is none yet, sets the first.
 * A page load without parameters records only the landing page and an external referrer, and
 * never overwrites a campaign that is already known.
 */
export function mergeTouch(existing: Attribution, touch: Touch | null, landing: string, referrer: string | null, now = new Date()): Attribution {
	const next: Attribution = {...existing};
	if (touch) {
		const record: Touch = {...touch, landing, referrer, at: touch.at ?? now.toISOString()};
		if (!next.first_touch) next.first_touch = record;
		next.last_touch = record;
		// Flat keys mirror the last touch so the CRM's existing `utm` column keeps its shape.
		for (const key of [...UTM_PARAMS, ...CLICK_ID_PARAMS, ...AD_PARAMS]) delete next[key];
		Object.assign(next, touch);
		next.landing = landing;
		next.referrer = referrer;
	} else if (!next.landing) {
		next.landing = landing;
		next.referrer = referrer;
		if (!next.first_touch && referrer) next.first_touch = {landing, referrer, at: now.toISOString()};
	}
	return next;
}

/**
 * Records this page load's attribution. Idempotent per page: call it once on mount.
 * Also refreshes the ad-platform cookies, which the pixels set after the page loads.
 */
export function captureAttribution(): void {
	if (typeof window === 'undefined') return;
	const landing = window.location.pathname + (window.location.search ? window.location.search : '');
	const touch = touchFromSearch(window.location.search);
	const referrer = externalReferrer(document.referrer, window.location.origin);
	save(mergeTouch(load(), touch, landing, referrer));
}

/** The attribution to attach to an order or event, including the current ad-platform cookies. */
export function getAttribution(): Attribution {
	if (typeof window === 'undefined') return {};
	const stored = load();
	const fbp = readCookie('_fbp');
	const fbc = readCookie('_fbc') ?? (stored.fbclid ? `fb.1.${Date.now()}.${stored.fbclid}` : undefined);
	const ttp = readCookie('_ttp');
	return {...stored, ...(fbp ? {fbp} : {}), ...(fbc ? {fbc} : {}), ...(ttp ? {ttp} : {})};
}

/** Absolute URL of the page the visitor first landed on, for the order's `landing_page_url`. */
export function landingPageUrl(): string {
	if (typeof window === 'undefined') return '';
	const landing = load().first_touch?.landing ?? load().landing ?? window.location.pathname;
	return window.location.origin + landing;
}
