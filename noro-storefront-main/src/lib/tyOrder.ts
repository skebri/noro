// Zajednički model porudžbine za thank-you stranice (LP /thank-you i shop
// /checkouts/thank-you). Primarno se čita iz sessionStorage (upisuje ga tok
// kupovine), a za direktno otvaranje linka postoji fetch po ?oid= (javni CRM
// endpoint; oid je nepogodiv WEB-<ms>-<hex> id).
import {CRM_PUBLIC_BASE} from '@/lib/env.public';

export type TyItem = {title: string; qty: number; lineTotal: number; image?: string | null};
export type TyOrder = {
	oid: string;
	firstName?: string;
	lastName?: string;
	email?: string;
	phone?: string;
	address?: string;
	city?: string;
	zip?: string;
	country?: string;
	currency: string;
	items: TyItem[];
	subtotal: number;
	shipping: number;
	discount?: number;
	total: number;
};

const KEY = 'noro_ty_order';

export function saveTyOrder(o: TyOrder) {
	try {sessionStorage.setItem(KEY, JSON.stringify(o));} catch {}
}

export function loadTyOrder(): TyOrder | null {
	try {
		const raw = sessionStorage.getItem(KEY);
		if (!raw) return null;
		const o = JSON.parse(raw);
		return o && o.oid != null && Array.isArray(o.items) ? o : null;
	} catch { return null; }
}

const COUNTRY_BY_MARKET: Record<string, string> = {RS: 'Serbia', BIH: 'Bosnia and Herzegovina', MNE: 'Montenegro', MK: 'North Macedonia', HR: 'Croatia', SI: 'Slovenia', BG: 'Bulgaria', AL: 'Albania', KS: 'Kosovo'};

// CRM order summary (getOrderForThankYou shape) → TyOrder. Deli ga thank-you
// lookup i thank-you upsell (POST vraća isti shape posle server obračuna).
function mapServerOrder(o: any): TyOrder {
	const items: TyItem[] = (o.items || []).map((i: any) => ({title: i.name, qty: i.quantity || 1, lineTotal: (i.quantity || 1) * (i.unit_price || 0), image: null}));
	const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
	return {
		oid: o.internal_order_id,
		firstName: o.first_name || '', lastName: o.last_name || '',
		email: o.email || '', phone: o.phone || '',
		address: o.address || '', city: o.city || '', zip: o.zip || '',
		country: COUNTRY_BY_MARKET[o.market_code] || o.market_code || '',
		currency: o.currency || 'RSD',
		items, subtotal,
		shipping: o.shipping_amount || 0,
		discount: o.discount_amount || 0,
		total: o.total_amount || 0,
	};
}

export async function fetchTyOrder(oid: string): Promise<TyOrder | null> {
	try {
		const res = await fetch(`${CRM_PUBLIC_BASE}/public/storefront/orders/${encodeURIComponent(oid)}`, {cache: 'no-store'});
		if (!res.ok) return null;
		const d = await res.json();
		return d?.order ? mapServerOrder(d.order) : null;
	} catch { return null; }
}

// ── Thank-you upsell (ponude važe dok porudžbina ne krene ka OMS-u) ──────────
export type TyUpsellOffer = {
	offer_id: number;
	offer_type: 'extra_pack' | 'product';
	name: string;
	currency: string;
	price: number | null; // extra_pack: doplata do sledećeg tiera; product: cena proizvoda
	current_qty?: number;
	next_qty?: number;
	new_total?: number;
	// product ponude — noviji CRM ih šalje; stariji server ih nema (fallback na name).
	product_id?: number;
	handle?: string | null;
	// BUILD runda: slika proizvoda + precrtana (kataloška/regularna) cena;
	// stariji server ih nema → front pada na PKG thumbnail / bez precrtane cene.
	image?: string | null;
	compare_price?: number | null;
};

export async function fetchTyUpsellOffers(oid: string): Promise<TyUpsellOffer[]> {
	try {
		const res = await fetch(`${CRM_PUBLIC_BASE}/public/storefront/orders/${encodeURIComponent(oid)}/upsell-offers`, {cache: 'no-store'});
		if (!res.ok) return [];
		const d = await res.json();
		return Array.isArray(d?.offers) ? d.offers : [];
	} catch { return []; }
}

// Server je jedini autoritet za obračun — odgovor nosi ažuriran order summary
// + preostale ponude. Neuspeh (409 = već iskorišćeno/isteklo) vraća ok:false.
export async function applyTyUpsell(oid: string, offerId: number): Promise<{ok: true; order: TyOrder | null; offers: TyUpsellOffer[]} | {ok: false}> {
	try {
		const res = await fetch(`${CRM_PUBLIC_BASE}/public/storefront/orders/${encodeURIComponent(oid)}/upsell`, {
			method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({offer_id: offerId}),
		});
		const d = await res.json().catch(() => null);
		if (!res.ok || !d?.ok) return {ok: false};
		return {ok: true, order: d.order ? mapServerOrder(d.order) : null, offers: Array.isArray(d.offers) ? d.offers : []};
	} catch { return {ok: false}; }
}

export function isSerbia(country?: string) {
	const c = (country || '').trim().toLowerCase();
	return !c || c === 'serbia' || c === 'srbija' || c === 'rs';
}
