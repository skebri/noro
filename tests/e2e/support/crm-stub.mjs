/**
 * A stand-in for the CRM's public API, for end-to-end tests and local development.
 *
 * The suite needs a CRM because most of what it asserts is about what the storefront does with
 * CRM data: that prose is in the server-rendered HTML, that a handle the CRM does not have
 * returns a real 404, that the browser never talks to the CRM itself, and — since the purchase
 * flow moved behind the storefront's own server boundary — that a cart is priced, an order is
 * created exactly once, and the thank-you page can read it back. Pointing the tests at the live
 * CRM would make them fail on someone else's deploy and would let a test create production
 * orders, so they get this instead.
 *
 * It simulates the documented behaviour of `crm.noro.rs` (`docs/architecture/14-crm-current-
 * state.md`) rather than an idealised API, on purpose: quantity tiers are matched on the exact
 * quantity, the coupon is market-wide, free shipping is compared against the pre-discount
 * subtotal, order intake answers `{ok: false}` with a 200, and a replayed `Idempotency-Key`
 * returns the original order. A test that passes here and fails against the real CRM should
 * be a CRM contract change, not a stub convenience.
 *
 * Every endpoint the storefront consumes is answered. Anything else returns 404 so a test that
 * quietly depends on an endpoint nobody stubbed fails rather than receiving an empty object.
 *
 *   node tests/e2e/support/crm-stub.mjs --port 4310
 *
 * Inspection endpoints for tests, never part of the real CRM:
 *   GET  /__stub/health   readiness
 *   GET  /__stub/state    every order, abandoned cart, contact message and request seen
 *   POST /__stub/reset    clear that state
 */

import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';

const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 4310);

// ── Content ─────────────────────────────────────────────────────────────────────

/**
 * CMS pages keyed by handle.
 *
 * Bodies are over 100 characters deliberately. `hasSubstantiveBody` treats anything shorter as
 * one of the CRM's placeholder rows and renders the local fallback instead — a threshold that has
 * been deciding which of the two renders in production for the life of the project. Short
 * fixtures here would have made the suite assert the fallback while appearing to assert the CRM
 * path, which is how the first version of this file wasted an afternoon.
 *
 * Each body carries a marker phrase no local fallback contains, so "the CRM body rendered" and
 * "the fallback rendered" can be told apart.
 */
const PAGES = {
	'uslovi-poslovanja': {
		title: 'Uslovi poslovanja',
		body_html:
			'<h2>Predmet ugovora</h2><p>Ovim uslovima uređuje se prodaja Noro proizvoda preko ovog sajta, ' +
			'prava i obaveze kupca i prodavca, kao i postupak reklamacije. Tekst dolazi iz CRM-a.</p>',
		seo_title: null,
		seo_desc: 'Uslovi poslovanja Noro Srbija.',
	},
	'politika-dostave': {
		title: 'Politika dostave',
		body_html:
			'<h2>Rokovi dostave</h2><p>Porudžbine poslate radnim danima do 14 časova šaljemo isti dan, ' +
			'a kurirska služba isporučuje u roku od dva do četiri radna dana. Tekst dolazi iz CRM-a.</p>',
		seo_title: null,
		seo_desc: null,
	},
	// A handle with CRM content but no component in the application — the case the old route
	// answered with a hardcoded placeholder and this one renders generically.
	garancija: {
		title: 'Garancija',
		body_html:
			'<h2>Garancija na trideset dana</h2><p>Ako Noro trakice ne rade za vas, vraćamo ceo novac u ' +
			'roku od trideset dana, bez pitanja i bez slanja proizvoda nazad. Tekst dolazi iz CRM-a.</p>',
		seo_title: 'Garancija – 30 dana',
		seo_desc: null,
	},
	/**
	 * A placeholder row: it exists, but its body is under the threshold.
	 *
	 * This is not a hypothetical — the CRM's `cms_pages` table holds rows like it. The correct
	 * answer is to treat the page as having no content, which for a handle with no component
	 * means a 404 rather than a page with a heading and nothing under it.
	 */
	prazna: {title: 'Prazna', body_html: '<h2>Uskoro</h2>', seo_title: null, seo_desc: null},
};

const BLOG_POSTS = [
	{
		handle: 'zasto-alergije-zatvaraju-nos',
		title: 'Zašto alergije zatvaraju nos',
		published_at: '2026-03-02',
		excerpt: 'Alergijski rinitis je najčešći razlog zapušenog nosa u proleće. Tekst dolazi iz CRM-a.',
		body_html:
			'<p>Alergijski rinitis je najčešći razlog zapušenog nosa u proleće, a nosne trakice ' +
			'mehanički otvaraju nosne kanale i olakšavaju disanje. Tekst dolazi iz CRM-a.</p>',
		image_url: null,
		seo_title: null,
		seo_desc: null,
	},
	{
		handle: 'zasto-ne-mozete-da-disete-kako-treba',
		title: 'Zašto ne možete da dišete kako treba',
		published_at: '2026-02-10',
		excerpt: 'Devijacija septuma, alergije i navika disanja na usta. Tekst dolazi iz CRM-a.',
		body_html: '<p>Devijacija septuma, alergije i navika disanja na usta su tri najčešća razloga. Tekst dolazi iz CRM-a.</p>',
		image_url: null,
		seo_title: null,
		seo_desc: null,
	},
];

// ── Catalog ─────────────────────────────────────────────────────────────────────

/**
 * The RS catalogue, priced as the live storefront's static configuration prices it so that a
 * CRM-driven render and the offline fallback agree. Amounts are major units (RSD), matching
 * the CRM's `REAL` columns.
 *
 * `tiers[].price` is a pack TOTAL matched on the exact quantity, which is the CRM's
 * `quantity_tiers` semantics — three Drops cost 4790, not 3 × 1596.67.
 */
const CATALOG = [
	{
		handle: 'noro-trakice-za-disanje', title: 'Noro Trakice', type: 'simple', price: 1890, compareAt: 2500,
		image: 'https://noro.rs/cdn/shop/files/noro-trakice-product-image.jpg',
		tiers: [{min_qty: 2, price: 3290, label: '2 pakovanja'}, {min_qty: 3, price: 3990, label: '3 pakovanja'}],
	},
	{
		handle: 'noro-mouth-tape', title: 'Noro Mouth Tape', type: 'simple', price: 1990, compareAt: 2500,
		image: 'https://noro.rs/cdn/shop/files/noro-mouth-tape-product-image.jpg',
		tiers: [{min_qty: 2, price: 3490, label: '2 meseca'}, {min_qty: 3, price: 4990, label: '3 meseca'}],
	},
	{
		handle: 'noro-drops', title: 'Noro Drops', type: 'simple', price: 1990, compareAt: 3000,
		image: 'https://noro.rs/cdn/shop/files/noro-drops-slika_38b23d96-33ae-42de-8043-fc0183cbeea9.jpg',
		tiers: [{min_qty: 2, price: 3590, label: '2 pakovanja'}, {min_qty: 3, price: 4790, label: '3 pakovanja'}],
	},
	{
		handle: 'noro-earplugs', title: 'Noro Ear Plugs', type: 'simple', price: 2190, compareAt: 2500,
		image: 'https://noro.rs/cdn/shop/files/noro-earplugs-product.png',
		tiers: [{min_qty: 2, price: 3990, label: '2 para'}, {min_qty: 3, price: 5290, label: '3 para'}],
	},
	{
		handle: 'noro-sleep-bundle', title: 'Noro Sleep Bundle', type: 'bundle', price: 2690, compareAt: 5000,
		image: 'https://noro.rs/cdn/shop/files/sleep-bundle.jpg',
		bundle: [{quantity: 1, name: 'Noro Trakice'}, {quantity: 1, name: 'Noro Mouth Tape'}],
	},
	{
		handle: 'noro-fokus-bundle', title: 'Noro Fokus Bundle', type: 'bundle', price: 3490, compareAt: 5500,
		image: 'https://noro.rs/cdn/shop/files/noro-fokus.jpg',
		bundle: [{quantity: 1, name: 'Noro Drops'}, {quantity: 1, name: 'Noro Trakice'}],
	},
	{
		handle: 'noro-deep-sleep-bundle', title: 'Deep Sleep Bundle', type: 'bundle', price: 4690, compareAt: null,
		image: 'https://noro.rs/cdn/shop/files/bundle2.jpg',
		bundle: [{quantity: 1, name: 'Noro Trakice'}, {quantity: 1, name: 'Noro Mouth Tape'}, {quantity: 1, name: 'Noro EarPlugs'}],
	},
	{
		handle: 'noro-ultimate-focus-bundle', title: 'Ultra Focus Bundle', type: 'bundle', price: 4590, compareAt: null,
		image: 'https://noro.rs/cdn/shop/files/bundle1.jpg',
		bundle: [{quantity: 1, name: 'Noro Trakice'}, {quantity: 1, name: 'Noro Mouth Tape'}, {quantity: 1, name: 'Noro Drops'}],
	},
];

const MARKET = {code: 'RS', currency: 'RSD', shipping_fee: 280, free_shipping_threshold: 3000, gift_threshold: 5000};

/** Market-wide coupons. `pct` rounds to a whole major unit, as the CRM does. */
const COUPONS = {
	TEST10: {code: 'TEST10', type: 'pct', value: 10},
	FIKSNO500: {code: 'FIKSNO500', type: 'fixed', value: 500},
};

/**
 * Pixel ids the storefront initialises from the resolve payload. The ids are fake; the point is
 * that the inline loaders run and define `fbq`, `ttq` and `dataLayer`, so a test can assert which
 * events the storefront pushed without any tracking script ever loading.
 */
const TRACKING = {fb_pixel: '100000000000001', tiktok_pixel: 'STUBTIKTOK0001', ga4_id: 'G-STUB0000', gtm_id: null, klaviyo_company_id: 'StUbKl'};

const UPSELLS = [
	{trigger_handle: 'noro-trakice-za-disanje', position: 1, offer: {handle: 'noro-mouth-tape', title: 'Noro Mouth Tape', image: 'https://noro.rs/cdn/shop/files/noro-mouth-tape-product-image.jpg', price: 1990, compareAt: 2500}},
];

const REVIEWS = [
	{rating: 5, title: 'Konačno spavam', body: 'Prve noći sam osetila razliku.', author: 'Ana'},
	{rating: 4, title: 'Dobro', body: 'Radi, ali traka se ponekad odlepi.', author: 'Marko'},
];

/** Landing pages, keyed by slug. `content` is empty so the funnel renders its defaults. */
const LANDING_PAGES = {
	'trakice-lp': {
		lp: {id: 7, name: 'Trakice LP (stub)'},
		product: {id: 1, sku: '0001', name: 'Noro Trakice'},
		market: {code: 'RS', currency: 'RSD', shipping_fee: 280},
		priceTiers: [
			{price: 1890, qty: 1, shipping: 280, noDiscountPrice: 2500, label: '+280 RSD dostava'},
			{price: 3290, qty: 2, shipping: 0, noDiscountPrice: 5000, label: 'BESPLATNA DOSTAVA'},
			{price: 4490, qty: 4, shipping: 0, noDiscountPrice: 10000, label: '3+1 PAKOVANJE'},
		],
		coupons: [{code: 'TEST10', type: 'pct', value: 10}],
		ab: {enabled: false, variant_slug: null, split: 0},
		tracking: TRACKING,
		content: {},
	},
};

// ── Pricing (mirrors `priceShopCart` in the CRM) ────────────────────────────────

const round2 = n => Math.round(n * 100) / 100;

function product(handle) {
	return CATALOG.find(p => p.handle === handle) ?? null;
}

function shopLine(item) {
	const p = product(item.handle);
	if (!p) return null; // the CRM drops unknown handles silently; the stub does the same
	const qty = Math.max(1, Math.trunc(Number(item.qty) || 1));
	let lineTotal;
	if (p.type === 'bundle') {
		lineTotal = p.price * qty;
	} else {
		const tier = (p.tiers ?? []).find(t => t.min_qty === qty);
		lineTotal = tier ? tier.price : p.price * qty;
	}
	return {handle: p.handle, variant_id: item.variant_id ?? null, qty, line_total: round2(lineTotal), name: p.title, unit_price: round2(lineTotal / qty)};
}

function priceShopCart(payload) {
	const lines = [];
	for (const item of Array.isArray(payload?.items) ? payload.items : []) {
		const line = shopLine(item);
		if (line) lines.push(line);
	}
	const base = round2(lines.reduce((n, l) => n + l.line_total, 0));
	let discount = 0;
	let coupon = null;
	let couponError = null;
	const code = String(payload?.coupon_code ?? '').trim().toUpperCase();
	if (code) {
		const c = COUPONS[code];
		if (!c) couponError = 'Kupon ne postoji ili je istekao.';
		else {
			coupon = {code: c.code};
			discount = c.type === 'pct' ? Math.round((base * c.value) / 100) : c.value;
		}
	}
	const shipping = base >= MARKET.free_shipping_threshold ? 0 : MARKET.shipping_fee;
	const total = round2(base - discount + shipping);
	return {
		currency: MARKET.currency,
		base,
		subtotal: base,
		discount,
		shipping,
		total,
		coupon,
		couponError,
		coupon_error: couponError,
		free_shipping_threshold: MARKET.free_shipping_threshold,
		lines: lines.map(({handle, variant_id, qty, line_total}) => ({handle, variant_id, qty, line_total})),
	};
}

// ── Orders ──────────────────────────────────────────────────────────────────────

const state = {orders: new Map(), byIdempotencyKey: new Map(), abandoned: [], contacts: [], requests: [], upsellsApplied: new Set()};

function newOrderId() {
	return `WEB-${Date.now()}-${randomBytes(4).toString('hex')}`;
}

function orderSummary(order) {
	return {
		internal_order_id: order.internal_order_id,
		first_name: order.customer.first_name ?? null,
		last_name: order.customer.last_name ?? null,
		email: order.customer.email ?? null,
		phone: order.customer.phone ?? null,
		address: order.customer.address ?? null,
		city: order.customer.city ?? null,
		zip: order.customer.zip ?? order.customer.postal_code ?? null,
		market_code: order.market_code,
		currency: order.currency,
		shipping_amount: order.shipping,
		discount_amount: order.discount,
		total_amount: order.total,
		items: order.items.map(i => ({name: i.name, quantity: i.quantity, unit_price: i.unit_price})),
	};
}

function createOrder(payload, idempotencyKey) {
	if (idempotencyKey && state.byIdempotencyKey.has(idempotencyKey)) {
		return {replay: true, order: state.byIdempotencyKey.get(idempotencyKey)};
	}
	const customer = payload?.customer ?? {};
	const required = ['first_name', 'phone', 'address', 'city'];
	for (const field of required) {
		if (!String(customer[field] ?? '').trim()) return {error: `Nedostaje polje: ${field}`};
	}

	let priced;
	let items;
	if (payload.lp_id != null && payload.tier_index != null) {
		// Landing-page path: the tier index picks quantity and pack price.
		const lp = Object.values(LANDING_PAGES).find(l => l.lp.id === Number(payload.lp_id));
		if (!lp) return {error: 'Nepoznata landing stranica'};
		const tiers = lp.priceTiers;
		const tier = tiers[Math.min(Math.max(0, Number(payload.tier_index) || 0), tiers.length - 1)];
		let discount = 0;
		const code = String(payload.coupon_code ?? '').trim().toUpperCase();
		if (code) {
			const c = lp.coupons.find(x => x.code === code);
			if (c) discount = c.type === 'pct' ? Math.round((tier.price * c.value) / 100) : c.value;
		}
		const shipping = tier.shipping ?? lp.market.shipping_fee;
		priced = {currency: lp.market.currency, base: tier.price, discount, shipping, total: round2(tier.price - discount + shipping)};
		items = [{id: lp.product.id, name: lp.product.name, quantity: tier.qty, unit_price: round2(tier.price / tier.qty), price: round2(tier.price / tier.qty)}];
	} else {
		priced = priceShopCart(payload);
		if (!priced.lines.length) return {error: 'Korpa je prazna'};
		items = priced.lines.map(l => {
			const p = product(l.handle);
			return {id: l.handle, name: p?.title ?? l.handle, quantity: l.qty, unit_price: round2(l.line_total / l.qty), price: round2(l.line_total / l.qty)};
		});
	}

	const order = {
		internal_order_id: newOrderId(),
		created_at: new Date().toISOString(),
		source: payload.source ?? (payload.lp_id != null ? 'landing_page' : 'shop'),
		market_code: payload.market_code ?? MARKET.code,
		currency: priced.currency ?? MARKET.currency,
		customer,
		items,
		base: priced.base,
		discount: priced.discount,
		shipping: priced.shipping,
		total: priced.total,
		coupon_code: payload.coupon_code ?? null,
		attribution: payload.attribution ?? null,
		landing_page_url: payload.landing_page_url ?? null,
		cart_token: payload.cart_token ?? null,
		idempotency_key: idempotencyKey ?? null,
	};
	state.orders.set(order.internal_order_id, order);
	if (idempotencyKey) state.byIdempotencyKey.set(idempotencyKey, order);
	return {order};
}

function upsellOffersFor(order) {
	if (state.upsellsApplied.has(order.internal_order_id)) return [];
	const line = order.items[0];
	if (!line) return [];
	return [{
		offer_id: 101, offer_type: 'extra_pack', name: `${line.name} — još jedno pakovanje`, currency: order.currency,
		price: 990, current_qty: line.quantity, next_qty: line.quantity + 1, new_total: round2(order.total + 990),
		compare_price: 1890, image: null, handle: null,
	}];
}

// ── HTTP ────────────────────────────────────────────────────────────────────────

function json(response, status, body) {
	const payload = JSON.stringify(body);
	response.writeHead(status, {
		'content-type': 'application/json; charset=utf-8',
		'content-length': Buffer.byteLength(payload),
		'access-control-allow-origin': '*',
		'access-control-allow-headers': 'content-type, idempotency-key, x-request-id',
		'access-control-allow-methods': 'GET, POST, OPTIONS',
	});
	response.end(payload);
}

function readBody(request) {
	return new Promise(resolve => {
		const chunks = [];
		request.on('data', c => chunks.push(c));
		request.on('end', () => {
			const raw = Buffer.concat(chunks).toString('utf8');
			try {
				resolve(raw ? JSON.parse(raw) : {});
			} catch {
				resolve(null);
			}
		});
	});
}

const server = createServer(async (request, response) => {
	const url = new URL(request.url, `http://127.0.0.1:${port}`);
	// The real CRM is mounted under `/api`; a base URL configured either way reaches the same stub.
	const path = url.pathname.replace(/^\/api(?=\/)/, '');

	if (request.method === 'OPTIONS') return json(response, 204, {});
	if (path === '/__stub/health') return json(response, 200, {ok: true});
	if (path === '/__stub/state') {
		return json(response, 200, {
			orders: [...state.orders.values()],
			abandoned: state.abandoned,
			contacts: state.contacts,
			requests: state.requests,
		});
	}
	if (path === '/__stub/reset' && request.method === 'POST') {
		state.orders.clear();
		state.byIdempotencyKey.clear();
		state.abandoned.length = 0;
		state.contacts.length = 0;
		state.requests.length = 0;
		state.upsellsApplied.clear();
		return json(response, 200, {ok: true});
	}

	// Logged because the absence of a call is as significant as its presence here. "Did the page
	// read the CRM at all?" and "did the browser reach the CRM?" are both answered by this line,
	// and both were questions during the pilot.
	const origin = request.headers.origin ?? 'server';
	console.log(`${request.method} ${path}${url.search} origin=${origin}`);
	state.requests.push({method: request.method, path, search: url.search, origin, requestId: request.headers['x-request-id'] ?? null});

	const q = k => url.searchParams.get(k);

	// ── Shop reads ──
	if (path === '/public/storefront/shop/resolve') {
		return json(response, 200, {
			shop: {id: 1, slug: q('slug') || 'noro-rs', name: 'Noro Srbija'},
			market: MARKET,
			tracking: TRACKING,
			upsells: UPSELLS,
			content_global: null, content_home: null, content_shoplista: null,
			content_pdp_trakice: null, content_pdp_mouthtape: null, content_pdp_drops: null, content_pdp_earplugs: null,
			content_pdp_sleep: null, content_pdp_fokus: null, content_pdp_deep: null, content_pdp_ultra: null,
		});
	}
	if (path === '/public/storefront/shop/catalog') {
		return json(response, 200, {products: CATALOG.map(({handle, title, image, price, compareAt, type}) => ({handle, title, image, price, compareAt, type}))});
	}
	if (path === '/public/storefront/shop/product') {
		const p = product(q('handle') ?? '');
		if (!p) return json(response, 404, {error: 'not_found'});
		return json(response, 200, {
			product: {
				handle: p.handle, title: p.title, price: p.price, compareAt: p.compareAt, type: p.type,
				description: `<p>${p.title} — opis proizvoda dolazi iz CRM-a.</p>`,
				image: p.image, images: [{url: p.image}], variants: [], tiers: p.tiers ?? [], bundle: p.bundle ?? [],
			},
		});
	}
	if (path === '/public/storefront/shop/reviews') return json(response, 200, {reviews: REVIEWS});
	if (path === '/public/storefront/shop/page') {
		const page = PAGES[q('handle') ?? ''];
		// A 404 here is a normal answer, not an outage, and the adapter is expected to turn it
		// into `null` rather than an error. That distinction is the reason the stub returns a
		// real status code instead of `{page: null}`.
		return page ? json(response, 200, {page}) : json(response, 404, {error: 'not_found'});
	}
	if (path === '/public/storefront/shop/blog') {
		const handle = q('handle');
		if (!handle) return json(response, 200, {posts: BLOG_POSTS.map(({body_html: _b, ...rest}) => rest)});
		const post = BLOG_POSTS.find(p => p.handle === handle);
		return post ? json(response, 200, {post}) : json(response, 404, {error: 'not_found'});
	}

	// ── Landing pages ──
	if (path === '/public/storefront/resolve') {
		const lp = LANDING_PAGES[(q('slug') ?? '').toLowerCase()];
		return lp ? json(response, 200, lp) : json(response, 404, {error: 'not_found'});
	}

	// ── Writes ──
	if (request.method === 'POST') {
		const body = await readBody(request);
		if (body === null) return json(response, 400, {ok: false, error: 'invalid_json'});

		if (path === '/public/storefront/shop/price-cart') return json(response, 200, priceShopCart(body));

		if (path === '/public/storefront/orders') {
			// Honeypot: a filled `companyName` is a bot, answered with success and no order.
			if (String(body.companyName ?? '').trim()) return json(response, 200, {ok: true});
			const idempotencyKey = request.headers['idempotency-key'];
			const result = createOrder(body, typeof idempotencyKey === 'string' ? idempotencyKey : undefined);
			if (result.error) return json(response, 200, {ok: false, error: result.error});
			const o = result.order;
			return json(response, 200, {
				ok: true,
				internal_order_id: o.internal_order_id,
				total: o.total,
				currency: o.currency,
				items: o.items.map(i => ({id: i.id, name: i.name, price: i.price, quantity: i.quantity})),
				replay: Boolean(result.replay),
			});
		}
		if (path === '/public/storefront/shop/abandoned-cart') {
			state.abandoned.push(body);
			return json(response, 200, {ok: true});
		}
		if (path === '/public/storefront/shop/contact') {
			if (String(body.companyName ?? '').trim()) return json(response, 200, {ok: true});
			if (!body.name || !body.email || !body.message) return json(response, 200, {ok: false, error: 'Popunite sva polja.'});
			state.contacts.push(body);
			return json(response, 200, {ok: true});
		}
		const upsell = path.match(/^\/public\/storefront\/orders\/([^/]+)\/upsell$/);
		if (upsell) {
			const order = state.orders.get(decodeURIComponent(upsell[1]));
			if (!order) return json(response, 404, {ok: false, error: 'not_found'});
			if (state.upsellsApplied.has(order.internal_order_id)) return json(response, 409, {ok: false, error: 'already_applied'});
			const offer = upsellOffersFor(order).find(o => o.offer_id === Number(body.offer_id));
			if (!offer) return json(response, 409, {ok: false, error: 'offer_unavailable'});
			state.upsellsApplied.add(order.internal_order_id);
			order.items[0].quantity += 1;
			order.total = round2(order.total + offer.price);
			return json(response, 200, {ok: true, order: orderSummary(order), offers: []});
		}
		return json(response, 404, {ok: false, error: 'no_stub_for_this_endpoint', path});
	}

	const offers = path.match(/^\/public\/storefront\/orders\/([^/]+)\/upsell-offers$/);
	if (offers) {
		const order = state.orders.get(decodeURIComponent(offers[1]));
		return order ? json(response, 200, {offers: upsellOffersFor(order)}) : json(response, 404, {error: 'not_found'});
	}
	const lookup = path.match(/^\/public\/storefront\/orders\/([^/]+)$/);
	if (lookup) {
		const order = state.orders.get(decodeURIComponent(lookup[1]));
		return order ? json(response, 200, {order: orderSummary(order)}) : json(response, 404, {error: 'not_found'});
	}

	json(response, 404, {error: 'no_stub_for_this_endpoint', path});
});

server.listen(port, '127.0.0.1', () => {
	console.log(`crm-stub listening on http://127.0.0.1:${port}`);
});
