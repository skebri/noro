import {expect, test} from '@playwright/test';

/**
 * Every URL that existed before this migration still resolves the way it did.
 *
 * This is the spec that makes the migration safe to ship. The storefront is live, indexed and
 * linked to from paid campaigns; a route that starts 404ing costs traffic that does not come back
 * when the bug is fixed a week later. Each assertion below names a URL shape that exists in the
 * wild and states what it must answer.
 *
 * ## Why no `Host` header
 *
 * Market resolution keys on `Host`, and it is tempting to send `Host: noro.rs` here. It does not
 * work: `Host` is a forbidden header in fetch, so it is silently dropped and the request reports
 * the behaviour of whatever host the socket connected to — a test that looks like it covers domain
 * resolution and covers nothing. Host-to-market resolution is pure logic and is unit-tested
 * exhaustively in `src/proxy.test.ts` and `src/modules/markets/resolve.test.ts`.
 *
 * What runs here is `127.0.0.1`, which the market registry maps to RS with both markets selectable
 * — the entry that exists for local development. So these tests exercise the RS market, and the
 * `noro_market` cookie covers the EU market in `content-pilot.spec.ts`.
 */

/** Handles with a component in this application: five CMS pages and six legal pages. */
const CMS_HANDLES = [
	'nasa-prica-noro',
	'noro-lokacije',
	'prati-svoju-noro-posiljku',
	'kontakt',
	'utisci-kupaca',
];

const LEGAL_HANDLES = [
	'uslovi-poslovanja',
	'politika-dostave',
	'politika-privatnosti',
	'politika-otkazivanja-porudzbine',
	'politika-pretplate',
	'povrat-i-refundacije',
];

test.describe('migrated content pages', () => {
	for (const handle of [...CMS_HANDLES, ...LEGAL_HANDLES]) {
		test(`/pages/${handle} returns 200 at its original URL`, async ({request}) => {
			const response = await request.get(`/pages/${handle}`);

			expect(response.status()).toBe(200);
			// The URL must be untouched. There is no rewrite in front of these routes any more, and
			// a redirect appearing here would change every canonical, every analytics referrer and
			// every shared link.
			expect(new URL(response.url()).pathname).toBe(`/pages/${handle}`);
		});
	}

	test('an unknown handle is a real 404, not a page saying 404', async ({request}) => {
		// The status, not the text. A 404 page served under a 200 looks identical in a browser and
		// tells Google the page exists — it is what this route did until `cacheComponents` was
		// turned off, and the only way to notice is to assert on the status.
		const response = await request.get('/pages/ne-postoji-ova-stranica');
		expect(response.status()).toBe(404);
	});

	test('a deeper path under /pages stays a 404', async ({request}) => {
		// `/pages/a/b` has never been a route, and `[handle]` must not be talked into matching it.
		const response = await request.get('/pages/uslovi-poslovanja/izmene');
		expect(response.status()).toBe(404);
	});
});

test.describe('legacy /shop/** URLs', () => {
	// The multi-tenant scaffold that duplicated the canonical storefront under a shop slug.
	// Collapsed onto the canonical routes, one 301 each, so inbound links survive.
	const redirects: [string, string][] = [
		['/shop/noro-rs', '/'],
		['/shop/noro-rs/collections/shop', '/collections/shop'],
		[
			'/shop/noro-rs/collections/shop/products/noro-trakice-za-disanje',
			'/collections/shop/products/noro-trakice-za-disanje',
		],
		['/shop/noro-rs/pages/uslovi-poslovanja', '/pages/uslovi-poslovanja'],
		['/shop/noro-rs/blogs/noro-blog', '/blogs/noro-blog'],
		['/shop/noro-rs/checkout', '/checkouts'],
		['/shop/noro-rs/thank-you', '/thank-you'],
		// Anything else that was ever under /shop lands on the home page rather than 404ing.
		['/shop/noro-rs/nesto-nepostojece', '/'],
	];

	for (const [from, to] of redirects) {
		test(`${from} redirects to ${to}`, async ({request}) => {
			const response = await request.get(from, {maxRedirects: 0});

			// 301 rather than 308. Google treats them alike, but 301 is what every crawler, log
			// analyser and legacy client understands, and nothing ever POSTed to these paths.
			expect(response.status()).toBe(301);
			expect(response.headers()['location']).toBe(to);
		});
	}

	test('the redirect target itself resolves', async ({request}) => {
		// A 301 chain that ends in a 404 is worse than no redirect: it passes a header check and
		// loses the traffic anyway.
		const response = await request.get('/shop/noro-rs/pages/uslovi-poslovanja');

		expect(response.status()).toBe(200);
		expect(new URL(response.url()).pathname).toBe('/pages/uslovi-poslovanja');
	});
});

test.describe('unmigrated routes are untouched', () => {
	// Most of the storefront still runs on the Pages Router, and a bug in the migrated tree must
	// not be able to reach the routes that take the money.
	for (const path of ['/', '/collections/shop', '/blogs/noro-blog', '/checkouts', '/thank-you']) {
		test(`${path} still returns 200`, async ({request}) => {
			const response = await request.get(path);

			expect(response.status()).toBe(200);
			expect(new URL(response.url()).pathname).toBe(path);
		});
	}
});
