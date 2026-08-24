// Shop marketing tracking — fires standard ecommerce events to whichever pixels are configured
// for the shop's market (Meta, TikTok, GA4/Google Ads, Klaviyo), and captures attribution.
//
// Every destination is optional and every call is safe before the destination's script has
// loaded: events are buffered per destination and flushed the moment the pixel exists. That
// matters because the pixels are injected after hydration, and a `useEffect` on a product
// page runs at the same moment — without the buffer, `ViewContent` on a direct landing was
// dropped on the floor while `PageView`, fired from inside the pixel snippet, went through.
//
// Nothing here is authoritative for money. Values are what the customer saw; the CRM prices
// the order.

import {captureAttribution, getAttribution, landingPageUrl} from './attribution';
import {klaviyoAddedToCart, type KlaviyoItem, klaviyoStartedCheckout, klaviyoViewedProduct} from './klaviyo';

export {captureAttribution, getAttribution, landingPageUrl};

type PixelFn = (...args: unknown[]) => void;
declare global {
	interface Window {
		fbq?: PixelFn;
		ttq?: {track: PixelFn; page: PixelFn} & Record<string, unknown>;
		gtag?: PixelFn;
		dataLayer?: unknown[];
	}
}

export type Item = {id?: string | number; name?: string; price?: number; quantity?: number; image?: string | null; url?: string};
export type EventData = {value?: number; currency?: string; items?: Item[]; content_name?: string; list_name?: string; method?: string};

/** The public Google Ads ids, when a purchase conversion should be reported to Google Ads. */
export const GOOGLE_ADS_ID = process.env.NEXT_PUBLIC_GOOGLE_ADS_ID || '';
export const GOOGLE_ADS_PURCHASE_LABEL = process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL || '';

/**
 * Standard event names per destination. `fb`/`tt` `null` means the destination has no standard
 * event for it; `fbCustom` sends a Meta custom event so the signal is not lost entirely.
 */
const MAP: Record<string, {fb: string | null; fbCustom?: string; tt: string | null; ga: string}> = {
	view_collection: {fb: null, fbCustom: 'ViewCollection', tt: null, ga: 'view_item_list'},
	view_product: {fb: 'ViewContent', tt: 'ViewContent', ga: 'view_item'},
	add_to_cart: {fb: 'AddToCart', tt: 'AddToCart', ga: 'add_to_cart'},
	remove_from_cart: {fb: null, fbCustom: 'RemoveFromCart', tt: null, ga: 'remove_from_cart'},
	view_cart: {fb: null, fbCustom: 'ViewCart', tt: null, ga: 'view_cart'},
	begin_checkout: {fb: 'InitiateCheckout', tt: 'InitiateCheckout', ga: 'begin_checkout'},
	add_contact_info: {fb: null, tt: 'AddPaymentInfo', ga: 'add_shipping_info'},
	purchase: {fb: 'Purchase', tt: 'CompletePayment', ga: 'purchase'},
	lead: {fb: 'Lead', tt: 'SubmitForm', ga: 'generate_lead'},
	contact: {fb: 'Contact', tt: 'Contact', ga: 'contact'},
};

export type TrackEvent = keyof typeof MAP;

// Double-mount guard (hydration/StrictMode can run mount effects twice):
// drop an identical event fired within 1.5s of the previous one.
let lastKey = '';
let lastAt = 0;

type Destination = 'fb' | 'tt' | 'ga';
const pending: Record<Destination, Array<() => void>> = {fb: [], tt: [], ga: []};
let flushTimer: ReturnType<typeof setInterval> | null = null;
const FLUSH_DEADLINE_MS = 20_000;
let flushStartedAt = 0;

function ready(dest: Destination): boolean {
	if (typeof window === 'undefined') return false;
	if (dest === 'fb') return typeof window.fbq === 'function';
	if (dest === 'tt') return !!window.ttq && typeof window.ttq.track === 'function';
	return typeof window.gtag === 'function' || Array.isArray(window.dataLayer);
}

const DESTINATIONS: Destination[] = ['fb', 'tt', 'ga'];

function stopPolling(): void {
	if (flushTimer) { clearInterval(flushTimer); flushTimer = null; }
}

/** Runs `fn` now if the destination exists, else once it does (polled, bounded). */
function dispatch(dest: Destination, fn: () => void): void {
	if (typeof window === 'undefined') return;
	if (ready(dest)) { try { fn(); } catch {} return; }
	pending[dest].push(fn);
	if (!flushTimer) {
		flushStartedAt = Date.now();
		flushTimer = setInterval(() => {
			flushTracking();
			// Stop polling after the deadline — a page with no pixels configured has nothing
			// to wait for. Draining stops it from inside `flushTracking`.
			if (Date.now() - flushStartedAt > FLUSH_DEADLINE_MS) stopPolling();
		}, 200);
	}
}

/** Flushes buffered events to every destination that now exists. Called by the pixel loaders. */
export function flushTracking(): void {
	for (const dest of DESTINATIONS) {
		if (!ready(dest) || !pending[dest].length) continue;
		const queued = pending[dest].splice(0);
		for (const fn of queued) { try { fn(); } catch {} }
	}
	if (DESTINATIONS.every(d => pending[d].length === 0)) stopPolling();
}

function gtag(..._args: unknown[]): void {
	if (typeof window.gtag === 'function') { window.gtag(..._args); return; }
	// gtag.js drains `dataLayer` on load, and it recognises a queued command only as an
	// `Arguments` object — an array is ignored — so this is the one place `arguments` is right.
	window.dataLayer = window.dataLayer || [];
	// eslint-disable-next-line prefer-rest-params
	window.dataLayer.push(arguments);
}

export function track(event: TrackEvent, data: EventData = {}, eventId?: string) {
	if (typeof window === 'undefined') return;
	const key = event + JSON.stringify(data.items || []) + (eventId || '');
	const now = Date.now();
	if (key === lastKey && now - lastAt < 1500) return;
	lastKey = key; lastAt = now;
	const m = MAP[event];
	const {value, currency = 'RSD', items = [], content_name, list_name} = data;
	const contents = items.map(i => ({id: String(i.id ?? i.name ?? ''), quantity: i.quantity ?? 1, item_price: i.price}));
	const ids = items.map(i => String(i.id ?? ''));

	// eventId dedupes the browser Purchase with the server-side Meta CAPI event the CRM sends.
	dispatch('fb', () => {
		const payload = {value, currency, content_name, contents, content_ids: ids, content_type: 'product', num_items: items.reduce((n, i) => n + (i.quantity ?? 1), 0)};
		const options = eventId ? {eventID: eventId} : undefined;
		if (m.fb) window.fbq?.('track', m.fb, payload, options);
		else if (m.fbCustom) window.fbq?.('trackCustom', m.fbCustom, payload, options);
	});
	dispatch('tt', () => {
		if (!m.tt) return;
		window.ttq?.track(m.tt, {
			value, currency,
			content_type: 'product',
			contents: items.map(i => ({content_id: String(i.id ?? ''), content_name: i.name, price: i.price, quantity: i.quantity ?? 1})),
		}, eventId ? {event_id: eventId} : undefined);
	});
	dispatch('ga', () => {
		gtag('event', m.ga, {
			value, currency,
			transaction_id: event === 'purchase' ? eventId : undefined,
			item_list_name: list_name,
			items: items.map(i => ({item_id: String(i.id ?? ''), item_name: i.name, price: i.price, quantity: i.quantity ?? 1})),
		});
		if (event === 'purchase' && GOOGLE_ADS_ID && GOOGLE_ADS_PURCHASE_LABEL) {
			gtag('event', 'conversion', {send_to: `${GOOGLE_ADS_ID}/${GOOGLE_ADS_PURCHASE_LABEL}`, value, currency, transaction_id: eventId});
		}
	});
}

/** A virtual page view on client-side navigation. Initial loads are reported by the pixel snippets. */
export function trackPageView(path: string): void {
	dispatch('fb', () => window.fbq?.('track', 'PageView'));
	dispatch('tt', () => window.ttq?.page());
	dispatch('ga', () => gtag('event', 'page_view', {page_path: path}));
}

// ── Klaviyo bridge ──────────────────────────────────────────────────────────────

const productUrl = (handle: string) => (typeof window === 'undefined' ? '' : `${window.location.origin}/collections/shop/products/${handle}`);

export function klaviyoItemFrom(line: {handle: string; title: string; qty: number; quoted: number; image?: string | null; type?: string}): KlaviyoItem {
	return {
		ProductID: line.handle,
		SKU: line.handle,
		ProductName: line.title,
		Quantity: line.qty,
		ItemPrice: line.qty > 0 ? Math.round((line.quoted / line.qty) * 100) / 100 : line.quoted,
		RowTotal: line.quoted,
		ProductURL: productUrl(line.handle),
		ImageURL: line.image ?? null,
		ProductCategories: [line.type === 'bundle' ? 'Bundle' : 'Product'],
	};
}

export function trackViewedProduct(product: {handle: string; name: string; price: number; compareAt?: number | null; image?: string | null; currency?: string}): void {
	track('view_product', {value: product.price, currency: product.currency ?? 'RSD', content_name: product.name, items: [{id: product.handle, name: product.name, price: product.price, quantity: 1}]});
	klaviyoViewedProduct({...product, url: productUrl(product.handle)});
}

export function trackAddedToCart(
	added: {handle: string; title: string; qty: number; quoted: number; image?: string | null; type?: string},
	cart: {lines: Array<{handle: string; title: string; qty: number; quoted: number; image?: string | null; type?: string}>; subtotal: number; currency?: string},
): void {
	const unit = added.qty > 0 ? Math.round((added.quoted / added.qty) * 100) / 100 : added.quoted;
	track('add_to_cart', {value: added.quoted, currency: cart.currency ?? 'RSD', content_name: added.title, items: [{id: added.handle, name: added.title, price: unit, quantity: added.qty}]});
	klaviyoAddedToCart(klaviyoItemFrom(added), {items: cart.lines.map(klaviyoItemFrom), value: cart.subtotal, checkoutUrl: `${window.location.origin}/checkouts`});
}

export function trackStartedCheckout(cart: {token: string; lines: Array<{handle: string; title: string; qty: number; quoted: number; image?: string | null; type?: string}>; subtotal: number; currency?: string}): void {
	const currency = cart.currency ?? 'RSD';
	track('begin_checkout', {value: cart.subtotal, currency, items: cart.lines.map(l => ({id: l.handle, name: l.title, price: l.qty > 0 ? Math.round((l.quoted / l.qty) * 100) / 100 : l.quoted, quantity: l.qty}))});
	klaviyoStartedCheckout({eventId: `${cart.token || 'cart'}:${cart.lines.map(l => `${l.handle}x${l.qty}`).join(',')}`, items: cart.lines.map(klaviyoItemFrom), value: cart.subtotal, checkoutUrl: `${window.location.origin}/checkouts`, currency});
}
