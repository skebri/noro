import {expect, test} from '@playwright/test';

/**
 * The pilot's claims, checked against a running server and a stub CRM.
 *
 *   1. CRM prose is in the HTML, not fetched after load.
 *   2. The browser never talks to the CRM.
 *   3. A page with no content is a 404 with the right status.
 *   4. The head is right — one title, a canonical on the market's own origin.
 *
 * Claim 2 is worth the most. The route this replaced fetched `crm.noro.rs` from a `useEffect`,
 * which is how the storefront came to depend on a hostname visible in every visitor's network tab,
 * and how five components ended up pointed at `http://localhost:3001` in production without anyone
 * noticing for months. A test that fails the moment a browser CRM call reappears is the only thing
 * that keeps that fixed.
 *
 * Content comes from `tests/e2e/support/crm-stub.mjs`. The `Host` header is deliberately not set
 * anywhere here — see the note in `legacy-urls.spec.ts`.
 */

/** Fixture bodies in the stub all contain this; no local fallback does. */
const CRM_MARKER = 'Tekst dolazi iz CRM-a';

test.describe('server rendering', () => {
	test('CRM prose for a legal page is in the initial HTML', async ({request}) => {
		const html = await (await request.get('/pages/uslovi-poslovanja')).text();

		expect(html).toContain('Uslovi poslovanja');
		expect(html).toContain(CRM_MARKER);
		// The old Client Component shipped a loading state and swapped in the text after a browser
		// round trip, so this is what a crawler used to receive for every legal page.
		expect(html).not.toContain('Učitavanje…');
	});

	test('a page with CRM content but no component renders generically', async ({request}) => {
		// The old route answered a hardcoded placeholder here, so a page the marketing team
		// published in the CRM appeared on the storefront as an empty shell.
		const response = await request.get('/pages/garancija');

		expect(response.status()).toBe(200);
		expect(await response.text()).toContain(CRM_MARKER);
	});

	test('a legal page falls back to its section outline when the CRM has no copy', async ({request}) => {
		// The fallback has shipped for the life of the project and is why a CRM gap costs the prose
		// rather than the page. The generic case above is deliberately different: with nothing to
		// fall back to, it 404s rather than rendering a heading over an empty column.
		const response = await request.get('/pages/povrat-i-refundacije');
		const html = await response.text();

		expect(response.status()).toBe(200);
		expect(html).toContain('Povrat i refundacije');
		expect(html).not.toContain(CRM_MARKER);
	});

	test('the storefront frame renders with the document', async ({request}) => {
		// Header, navigation and footer arrive in the initial HTML rather than after hydration.
		const html = await (await request.get('/pages/politika-dostave')).text();

		expect(html).toContain('Politika dostave');
		expect(html).toContain('Legal Stranice');
	});
});

/**
 * CRM endpoints the browser is still allowed to call from a migrated page, and why.
 *
 * Both come from `NoroLayout`, the shared storefront frame, through `useShop()` — the announcement
 * bar, navigation and footer copy live in the CRM's `content_global` blob and are fetched after
 * hydration. `NoroLayout` is also mounted by every unmigrated Pages Router route, so making its
 * data server-provided is the layout migration, not this one.
 *
 * Listing them rather than loosening the assertion is the point. `shop/page` — the content this
 * route exists to render — must never appear, and a *new* endpoint appearing means something else
 * started fetching from the browser. When the layout migrates, this list empties and the test that
 * notices is right here.
 */
const KNOWN_BROWSER_CRM_ENDPOINTS = ['/public/storefront/shop/resolve', '/public/storefront/shop/catalog'];

test.describe('CRM traffic from the browser', () => {
	for (const path of ['/pages/uslovi-poslovanja', '/pages/nasa-prica-noro']) {
		test(`${path} does not fetch its content from the browser`, async ({page}) => {
			const crmRequests: string[] = [];

			page.on('request', request => {
				const url = request.url();
				if (url.includes('/public/storefront/') || /(^|\.)crm\./.test(new URL(url).hostname)) {
					crmRequests.push(new URL(url).pathname);
				}
			});

			await page.goto(path);
			// Hydration, effects and lazy components all run after load, and a `useEffect` fetch is
			// exactly what this is looking for, so waiting for the network to settle is the point.
			await page.waitForLoadState('networkidle');

			const unexpected = crmRequests.filter(pathname => !KNOWN_BROWSER_CRM_ENDPOINTS.includes(pathname));

			// Named in the failure message: a bare count says nothing about which component
			// reintroduced the fetch.
			expect(unexpected, `unexpected CRM calls from the browser:\n${unexpected.join('\n')}`).toEqual([]);
			// The specific regression this route was migrated to fix.
			expect(crmRequests).not.toContain('/public/storefront/shop/page');
		});
	}
});

test.describe('missing pages', () => {
	test('an unknown handle is a 404', async ({request}) => {
		expect((await request.get('/pages/ne-postoji-ova-stranica')).status()).toBe(404);
	});

	test('a CRM placeholder row is a 404, not a page with a heading and nothing else', async ({request}) => {
		// `prazna` exists in the stub with a body under the 100-character threshold that
		// `hasSubstantiveBody` uses to recognise the CRM's unpublished rows.
		expect((await request.get('/pages/prazna')).status()).toBe(404);
	});

	test('a 404 is not indexable', async ({page}) => {
		const response = await page.goto('/pages/ne-postoji-ova-stranica');

		expect(response?.status()).toBe(404);

		// Two robots tags are emitted here — one from `not-found.tsx`, one that Next.js adds to its
		// own not-found route — so every one of them has to say noindex rather than just the first.
		const robots = await page.locator('meta[name="robots"]').evaluateAll(tags =>
			tags.map(tag => tag.getAttribute('content') ?? ''),
		);

		expect(robots.length).toBeGreaterThan(0);
		for (const content of robots) expect(content).toContain('noindex');
	});
});

test.describe('metadata', () => {
	test('a legal page carries one title and a canonical on the market origin', async ({page}) => {
		await page.goto('/pages/uslovi-poslovanja');

		await expect(page).toHaveTitle('Uslovi poslovanja – Noro Srbija');

		// Exactly one. Two `<title>` elements is what happens when a `next/head` title survives
		// alongside a `generateMetadata` one, and it is invisible in a browser.
		expect(await page.locator('head title').count()).toBe(1);

		// `https://noro.rs`, not the `127.0.0.1` this request was actually made to. The canonical
		// comes from the market's `primaryOrigin`, which is what stops a preview deployment
		// advertising itself to Google instead of production.
		expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe(
			'https://noro.rs/pages/uslovi-poslovanja',
		);
	});

	test('a CMS page keeps the title it had before the migration', async ({page}) => {
		// Verbatim, missing diacritics and all. `Prati Posiljku` is what live noro.rs serves;
		// correcting it is a content decision, not something a migration should do quietly.
		await page.goto('/pages/prati-svoju-noro-posiljku');
		await expect(page).toHaveTitle('Prati Posiljku – Noro Srbija');
	});

	test('the CRM SEO title wins when it sets one', async ({page}) => {
		await page.goto('/pages/garancija');
		await expect(page).toHaveTitle('Garancija – 30 dana');
	});
});

test.describe('market selection reaches the render', () => {
	test('a market cookie changes the canonical origin', async ({context, page}) => {
		// The end-to-end path for the market: cookie, proxy resolution, request header, Server
		// Component, `metadataBase`. `127.0.0.1` is registered as serving both markets, which is
		// what makes this switchable at all — on `noro.rs` the same cookie is ignored, so a stale
		// cookie cannot price a Serbian order in euros.
		await context.addCookies([{name: 'noro_market', value: 'EU', domain: '127.0.0.1', path: '/'}]);

		await page.goto('/pages/uslovi-poslovanja');

		expect(await page.locator('link[rel="canonical"]').getAttribute('href')).toBe(
			'https://noro.eu/pages/uslovi-poslovanja',
		);
	});
});

test.describe('the contact form still posts', () => {
	test('renders its fields', async ({page}) => {
		await page.goto('/pages/kontakt');

		await expect(page.getByPlaceholder('Tvoje Ime')).toBeVisible();
		await expect(page.getByPlaceholder('Tvoj Email')).toBeVisible();
		await expect(page.getByPlaceholder('Napiši poruku')).toBeVisible();
	});
});
