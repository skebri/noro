// Shop marketing tracking — fires standard e-commerce events to whichever
// pixels are configured for the shop's market, and captures UTM attribution.
declare global {
	interface Window { fbq?: any; ttq?: any; gtag?: any; dataLayer?: any[]; }
}

type Item = {id?: string | number; name?: string; price?: number; quantity?: number};
type EventData = {value?: number; currency?: string; items?: Item[]; content_name?: string};

// FB/TikTok/GA4 standard event name mapping.
const MAP: Record<string, {fb: string; tt: string; ga: string}> = {
	view_product:    {fb: 'ViewContent',       tt: 'ViewContent',     ga: 'view_item'},
	add_to_cart:     {fb: 'AddToCart',         tt: 'AddToCart',       ga: 'add_to_cart'},
	begin_checkout:  {fb: 'InitiateCheckout',  tt: 'InitiateCheckout', ga: 'begin_checkout'},
	purchase:        {fb: 'Purchase',          tt: 'CompletePayment', ga: 'purchase'},
};

// Double-mount guard (hydration/StrictMode can run mount effects twice):
// drop an identical event fired within 1.5s of the previous one.
let lastKey = '';
let lastAt = 0;

export function track(event: keyof typeof MAP, data: EventData = {}, eventId?: string) {
	if (typeof window === 'undefined') return;
	const key = event + JSON.stringify(data.items || []) + (eventId || '');
	const now = Date.now();
	if (key === lastKey && now - lastAt < 1500) return;
	lastKey = key; lastAt = now;
	const m = MAP[event];
	const {value, currency = 'RSD', items = [], content_name} = data;
	const contents = items.map(i => ({id: String(i.id ?? i.name ?? ''), quantity: i.quantity ?? 1, item_price: i.price}));
	// eventId dedupes the browser Purchase with the server-side Meta CAPI event.
	try { window.fbq?.('track', m.fb, {value, currency, content_name, contents, content_type: 'product'}, eventId ? {eventID: eventId} : undefined); } catch {}
	try { window.ttq?.track(m.tt, {value, currency, contents: items.map(i => ({content_id: String(i.id ?? ''), content_name: i.name, price: i.price, quantity: i.quantity}))}, eventId ? {event_id: eventId} : undefined); } catch {}
	try { window.gtag?.('event', m.ga, {value, currency, transaction_id: event === 'purchase' ? eventId : undefined, items: items.map(i => ({item_id: String(i.id ?? ''), item_name: i.name, price: i.price, quantity: i.quantity}))}); } catch {}
}

// ── UTM / attribution (captured once, persisted, attached to the order) ──
const KEY = 'noro_attrib';
export function captureAttribution() {
	if (typeof window === 'undefined') return;
	const q = new URLSearchParams(window.location.search);
	const utm: Record<string, string> = {};
	['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'ttclid', 'gclid'].forEach(k => {
		const v = q.get(k); if (v) utm[k] = v;
	});
	if (Object.keys(utm).length) {
		const existing = getAttribution();
		const next = {...utm, landing: existing.landing || window.location.pathname, referrer: existing.referrer || document.referrer || null};
		try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
	} else if (!localStorage.getItem(KEY)) {
		try { localStorage.setItem(KEY, JSON.stringify({landing: window.location.pathname, referrer: document.referrer || null})); } catch {}
	}
}
export function getAttribution(): Record<string, any> {
	if (typeof window === 'undefined') return {};
	try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
}
