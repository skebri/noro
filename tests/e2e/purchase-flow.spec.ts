import {expect, type Page, test} from '@playwright/test';

/**
 * The customer journey, end to end, against the CRM stub:
 *
 *   ad click (UTM + click id) → product page → pack offer → cart → checkout → order → thank-you
 *
 * What is asserted is what the business depends on and what a unit test cannot see: that the
 * amount the customer was quoted is the amount the order carries, that exactly one order is
 * created however many times the button is pressed, that attribution survives the whole
 * journey and reaches the order, that every pixel receives its event with the order id, and
 * that the browser never talks to the CRM directly.
 *
 * The stub records every order it creates at `/__stub/state`; that is how the test reads back
 * what the CRM received without the CRM.
 */

const STUB = `http://127.0.0.1:${process.env.E2E_CRM_PORT ?? 4310}`;

type StubState = {
	orders: Array<{internal_order_id: string; total: number; items: Array<{id: string; quantity: number}>; attribution: Record<string, unknown> | null; idempotency_key: string | null; landing_page_url: string | null; cart_token: string | null; source: string}>;
	abandoned: unknown[];
	requests: Array<{path: string; origin: string}>;
};

async function stubState(): Promise<StubState> {
	const response = await fetch(`${STUB}/__stub/state`);
	return (await response.json()) as StubState;
}

async function pixelEvents(page: Page) {
	return page.evaluate(() => {
		const w = window as unknown as {fbq?: {queue?: unknown[][]}; dataLayer?: unknown[]; ttq?: unknown[]; _klOnsite?: unknown[][]};
		const fb = (w.fbq?.queue ?? []).map(a => Array.from(a as ArrayLike<unknown>)).filter(a => a[0] === 'track' || a[0] === 'trackCustom').map(a => ({name: a[1], data: a[2], options: a[3]}));
		const ga = (w.dataLayer ?? []).map(a => Array.from(a as ArrayLike<unknown>)).filter(a => a[0] === 'event').map(a => ({name: a[1], data: a[2]}));
		const tt = (Array.isArray(w.ttq) ? (w.ttq as unknown[]) : []).filter((a): a is unknown[] => Array.isArray(a) && a[0] === 'track').map(a => ({name: a[1], data: a[2], options: a[3]}));
		const kl = (w._klOnsite ?? []).map(a => ({name: a[0] === 'track' ? a[1] : a[0], data: a[a.length - 1]}));
		return {fb, ga, tt, kl};
	});
}

test.describe('purchase flow', () => {
	// A whole customer journey in one test: several page loads, a server reprice per cart change
	// and the third-party scripts the CI runner cannot reach. Twice the default budget.
	// These journeys reset and inspect one shared stub order store. Run this group
	// sequentially so another test cannot reset or add orders during an assertion.
	test.describe.configure({mode: 'default', timeout: 90_000});
	test.beforeEach(async ({page}) => {
		await fetch(`${STUB}/__stub/reset`, {method: 'POST'});
		// In CI, third-party tracking scripts cannot be reached and event buffers remain intact.
		// Replicate that isolation in local runs so third-party SDKs do not execute and drain the test queues.
		await page.route(/(connect\.facebook\.net|analytics\.tiktok\.com|googletagmanager\.com|static\.klaviyo\.com)/, route => route.abort());
	});

	test('a three-pack bought from an ad is one order at the quoted price with its attribution', async ({page}) => {
		const crmFromBrowser: string[] = [];
		page.on('request', request => {
			const url = new URL(request.url());
			if (url.pathname.includes('/public/storefront/')) crmFromBrowser.push(url.pathname);
		});

		// 1. Land from a campaign.
		await page.goto('/collections/shop/products/noro-drops?utm_source=facebook&utm_medium=paid_social&utm_campaign=drops_aug&utm_content=v1&fbclid=FBCLID123');
		await page.waitForLoadState('networkidle');

		// 2. Pick the three-pack (4790 RSD, which is not 3 × any whole dinar amount).
		const options = page.locator('[role="radiogroup"] [role="radio"]');
		await expect(options).toHaveCount(3);
		await options.nth(2).click();
		await expect(options.nth(2)).toHaveAttribute('aria-checked', 'true');
		await page.getByRole('button', {name: /dodaj u korpu/i}).first().click();

		// 3. The cart shows the pack price, not a rounded unit price × quantity.
		const drawer = page.locator('aside.nx-drawer');
		await expect(drawer).toHaveClass(/on/);
		await expect(drawer.locator('.nx-amt').first()).toHaveText(/4,790\.00 RSD/);
		const cart = await page.evaluate(() => JSON.parse(localStorage.getItem('noro_shop_cart') || '[]'));
		expect(cart).toHaveLength(1);
		expect(cart[0]).toMatchObject({handle: 'noro-drops', qty: 3, quoted: 4790});

		// "+" past the largest offer is not available: there is no priced quantity to move to.
		await expect(drawer.getByRole('button', {name: /više: noro drops/i})).toBeDisabled();
		// "−" steps down to the two-pack offer and back up, never to an unpriced quantity.
		await drawer.getByRole('button', {name: /manje: noro drops/i}).click();
		await expect(drawer.locator('.nx-amt').first()).toHaveText(/3,590\.00 RSD/);
		await drawer.getByRole('button', {name: /više: noro drops/i}).click();
		await expect(drawer.locator('.nx-amt').first()).toHaveText(/4,790\.00 RSD/);

		// 4. Checkout: the server reprices, the coupon is validated server-side.
		await drawer.getByRole('button', {name: /završi kupovinu/i}).click();
		await page.waitForURL('**/checkouts');
		await page.waitForLoadState('networkidle');
		await expect(page.locator('.co-totals').first()).toContainText('4,790.00');

		await page.getByLabel('Email').fill('ana@example.com');
		await page.getByLabel('Ime', {exact: true}).fill('Ana');
		await page.getByLabel('Prezime').fill('Marić');
		await page.getByLabel('Adresa, ulica i broj').fill('Kneza Miloša 12');
		await page.getByLabel('Poštanski broj').fill('11000');
		await page.getByLabel('Grad').fill('Beograd');
		await page.getByLabel('Kontakt telefon').fill('0601234567');
		await page.locator('#co-coupon').fill('TEST10');
		await page.locator('.co-aside .co-coupon button').click();
		await expect(page.locator('.co-aside .co-cok')).toContainText('TEST10');
		await expect(page.locator('.co-aside .co-totals')).toContainText('4,311.00');

		// 5. Submit twice in the same tick — the race a React `disabled` state cannot close —
		//    and expect exactly one order.
		await Promise.all([
			page.waitForURL('**/checkouts/thank-you**'),
			page.evaluate(() => { const b = document.querySelector<HTMLButtonElement>('button.co-submit')!; b.click(); b.click(); }),
		]);
		await expect(page.locator('h1', {hasText: 'Hvala'})).toBeVisible();

		const state = await stubState();
		expect(state.orders).toHaveLength(1);
		const order = state.orders[0]!;
		expect(order.total).toBe(4311);
		expect(order.items).toEqual([expect.objectContaining({id: 'noro-drops', quantity: 3})]);
		expect(order.idempotency_key).toBeTruthy();
		expect(order.source).toBe('shop');
		expect(order.cart_token).toBeTruthy();
		// Attribution reached the order: the campaign, the click id, the landing page, and the
		// server-added client context for the CRM's conversion events.
		expect(order.attribution).toMatchObject({
			utm_source: 'facebook',
			utm_medium: 'paid_social',
			utm_campaign: 'drops_aug',
			utm_content: 'v1',
			fbclid: 'FBCLID123',
			first_touch: expect.objectContaining({utm_campaign: 'drops_aug'}),
			last_touch: expect.objectContaining({utm_campaign: 'drops_aug'}),
		});
		expect(order.attribution).toHaveProperty('user_agent');
		expect(order.attribution).toHaveProperty('request_id');
		expect(order.landing_page_url).toContain('/collections/shop/products/noro-drops');

		// 6. The thank-you page shows the order and fires Purchase once with the order id.
		await expect(page.locator('h1', {hasText: 'Hvala'})).toBeVisible();
		await expect(page.locator('body')).toContainText(order.internal_order_id);
		const events = await pixelEvents(page);
		const purchase = events.fb.filter(e => e.name === 'Purchase');
		expect(purchase).toHaveLength(1);
		expect(purchase[0]!.options).toEqual({eventID: order.internal_order_id});
		expect(purchase[0]!.data).toMatchObject({value: 4311, currency: 'RSD'});
		expect(events.ga.find(e => e.name === 'purchase')?.data).toMatchObject({transaction_id: order.internal_order_id, value: 4311});
		expect(events.tt.find(e => e.name === 'CompletePayment')?.options).toEqual({event_id: order.internal_order_id});

		// A reload does not fire a second Purchase.
		await page.reload();
		await expect(page.locator('h1', {hasText: 'Hvala'})).toBeVisible();
		await page.waitForTimeout(1000);
		expect((await pixelEvents(page)).fb.filter(e => e.name === 'Purchase')).toHaveLength(0);

		// 7. The browser never spoke to the CRM; the stub saw only server-originated requests.
		expect(crmFromBrowser).toEqual([]);
		expect(state.requests.every(r => r.origin === 'server')).toBe(true);
	});

	test('the product page reports ViewContent and AddToCart to every configured pixel', async ({page}) => {
		await page.goto('/collections/shop/products/noro-mouth-tape');
		await page.waitForLoadState('networkidle');
		// Events fired from mount effects run before the pixel snippets exist and are buffered.
		await expect.poll(async () => (await pixelEvents(page)).fb.map(e => e.name)).toContain('ViewContent');
		expect((await pixelEvents(page)).ga.map(e => e.name)).toContain('view_item');
		expect((await pixelEvents(page)).kl.map(e => e.name)).toContain('Viewed Product');

		await page.getByRole('button', {name: /dodaj u korpu/i}).first().click();
		await expect.poll(async () => (await pixelEvents(page)).fb.map(e => e.name)).toContain('AddToCart');
		const events = await pixelEvents(page);
		expect(events.fb.find(e => e.name === 'AddToCart')?.data).toMatchObject({value: 1990, currency: 'RSD'});
		expect(events.kl.map(e => e.name)).toContain('Added to Cart');
		expect(events.ga.map(e => e.name)).toContain('view_cart');
	});

	test('a retry after a failed submission reuses the idempotency key', async ({page}) => {
		await page.goto('/collections/shop/products/noro-earplugs');
		await page.getByRole('button', {name: /dodaj u korpu/i}).first().click();
		await page.goto('/checkouts');
		await page.getByLabel('Email').fill('ana@example.com');
		await page.getByLabel('Ime', {exact: true}).fill('Ana');
		await page.getByLabel('Prezime').fill('Marić');
		await page.getByLabel('Adresa, ulica i broj').fill('Kneza Miloša 12');
		await page.getByLabel('Grad').fill('Beograd');
		await page.getByLabel('Kontakt telefon').fill('0601234567');

		// First attempt: the storefront API is unreachable (simulated at the network layer).
		let keys: string[] = [];
		await page.route('**/api/v1/shop/orders', async route => {
			keys.push(route.request().headers()['idempotency-key'] ?? '');
			if (keys.length === 1) await route.abort('connectionfailed');
			else await route.continue();
		});
		await page.locator('button.co-submit').click();
		await expect(page.locator('.co-err')).toContainText(/veze sa serverom/i);
		// Second attempt: same key, one order.
		await Promise.all([page.waitForURL('**/checkouts/thank-you**'), page.locator('button.co-submit').click()]);
		expect(keys).toHaveLength(2);
		expect(keys[0]).toBe(keys[1]);
		expect((await stubState()).orders).toHaveLength(1);
		keys = [];
	});

	test('the landing-page funnel creates one order with an idempotency key and full attribution', async ({page}) => {
		await page.goto('/trakice-lp?utm_source=tiktok&utm_medium=paid&utm_campaign=lp_aug&ttclid=TTCLID9&campaign_id=c1&adset_id=as1&ad_id=ad1');
		await page.waitForLoadState('networkidle');
		await expect.poll(async () => (await pixelEvents(page)).fb.map(e => e.name)).toContain('ViewContent');

		await page.locator('#fullName').fill('Ana Marić');
		await page.locator('#phoneNumber').fill('0601234567');
		await page.locator('#address').fill('Kneza Miloša 12');
		await page.locator('#city').fill('Beograd');
		await page.locator('#zipCode').fill('11000');
		await page.locator('#email').fill('ana@example.com');
		await expect.poll(async () => (await pixelEvents(page)).fb.map(e => e.name)).toContain('InitiateCheckout');

		await Promise.all([
			page.waitForURL('**/thank-you**'),
			page.evaluate(() => { const b = document.querySelector<HTMLButtonElement>('[data-submit-btn] button')!; b.click(); b.click(); }),
		]);
		// `networkidle` is not used here: third-party scripts the sandbox cannot reach keep
		// the network busy; the page's own signal is the confirmation heading.
		await expect(page.locator('h1', {hasText: 'Hvala'})).toBeVisible();

		const state = await stubState();
		expect(state.orders).toHaveLength(1);
		const order = state.orders[0]!;
		expect(order.source).toBe('landing_page');
		expect(order.idempotency_key).toBeTruthy();
		expect(order.attribution).toMatchObject({
			campaign_id: 'c1', adset_id: 'as1', ad_id: 'ad1', utm: 'paid',
			utm_source: 'tiktok', utm_campaign: 'lp_aug', ttclid: 'TTCLID9',
		});
		const events = await pixelEvents(page);
		expect(events.fb.filter(e => e.name === 'Purchase')).toHaveLength(1);
		expect(events.fb.find(e => e.name === 'Purchase')?.options).toEqual({eventID: order.internal_order_id});
		expect(events.tt.find(e => e.name === 'CompletePayment')?.options).toEqual({event_id: order.internal_order_id});
		await expect(page.locator('body')).toContainText(order.internal_order_id);
	});

	test('the storefront API refuses a price in the order body', async ({request}) => {
		const response = await request.post('/api/v1/shop/orders', {
			headers: {'idempotency-key': 'test-key-00000001'},
			data: {
				source: 'shop',
				customer: {first_name: 'Ana', last_name: 'M', phone: '0601234567', address: 'Ulica 1', city: 'Beograd'},
				items: [{handle: 'noro-drops', qty: 3, unit_price: 1}],
			},
		});
		expect(response.status()).toBe(422);
		const body = await response.json();
		expect(body.error).toBe('invalid_request');
		expect(JSON.stringify(body.issues)).toContain('items.0');
		expect((await stubState()).orders).toHaveLength(0);
	});

	test('the storefront API refuses an order without an idempotency key', async ({request}) => {
		const response = await request.post('/api/v1/shop/orders', {
			data: {source: 'shop', customer: {first_name: 'Ana', phone: '0601234567', address: 'Ulica 1', city: 'Beograd'}, items: [{handle: 'noro-drops', qty: 1}]},
		});
		expect(response.status()).toBe(400);
		expect((await response.json()).error).toBe('idempotency_key_required');
	});
});

test.describe('discoverability', () => {
	test('robots.txt allows the storefront and excludes checkout, api and the lab', async ({request}) => {
		const response = await request.get('/robots.txt');
		expect(response.status()).toBe(200);
		const text = await response.text();
		expect(text).toContain('Disallow: /api/');
		expect(text).toContain('Disallow: /checkouts');
		expect(text).toContain('Disallow: /ui-lab');
		expect(text).toContain('Sitemap: https://noro.rs/sitemap.xml');
	});

	test('sitemap.xml lists every product page and no checkout', async ({request}) => {
		const response = await request.get('/sitemap.xml');
		expect(response.status()).toBe(200);
		const xml = await response.text();
		for (const handle of ['noro-trakice-za-disanje', 'noro-mouth-tape', 'noro-drops', 'noro-earplugs', 'noro-sleep-bundle', 'noro-fokus-bundle', 'noro-deep-sleep-bundle', 'noro-ultimate-focus-bundle']) {
			expect(xml).toContain(`https://noro.rs/collections/shop/products/${handle}`);
		}
		expect(xml).not.toContain('/checkouts');
		expect(xml).not.toContain('/ui-lab');
	});

	test('an unknown product handle is a real 404', async ({request}) => {
		expect((await request.get('/collections/shop/products/ne-postoji')).status()).toBe(404);
	});

	test('a product page carries canonical, Open Graph and Product structured data', async ({page}) => {
		await page.goto('/collections/shop/products/noro-drops');
		await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://noro.rs/collections/shop/products/noro-drops');
		await expect(page.locator('meta[property="og:type"]')).toHaveAttribute('content', 'product');
		const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
		const product = ld.map(t => JSON.parse(t)).find(d => d['@type'] === 'Product');
		expect(product).toMatchObject({name: 'Noro Drops', offers: expect.objectContaining({priceCurrency: 'RSD', price: 1990})});
	});
});
