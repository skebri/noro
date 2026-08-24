import {NextRequest} from 'next/server';
import {describe, expect, it} from 'vitest';

import {
	COUNTRY_HEADER,
	GEO_SUGGESTION_HEADER,
	LOCALE_HEADER,
	MARKET_HEADER,
	REQUEST_ID_HEADER,
} from '@/modules/markets';

import {config, marketRequestHeaders, proxy} from './proxy';

function request(url: string, headers: Record<string, string> = {}): NextRequest {
	const host = new URL(url).host;
	return new NextRequest(new URL(url), {headers: {host, ...headers}});
}

/**
 * Reads a header the proxy set *on the request* rather than on the response.
 *
 * `NextResponse.next({request: {headers}})` does not mutate the request in place — it cannot,
 * the request has already been received — so Next.js transports the additions on the response
 * as `x-middleware-request-<name>` and replays them into the render. Asserting through that
 * encoding is the only way to check from here that market resolution actually reaches a Server
 * Component, which is the whole mechanism now that the market is not in the URL.
 */
function forwardedRequestHeader(response: Response, name: string): string | null {
	return response.headers.get(`x-middleware-request-${name}`);
}

describe('canonical host', () => {
	it('301s www to the apex, preserving path and query', () => {
		const response = proxy(request('https://www.noro.rs/collections/shop?utm_source=meta'));
		expect(response.status).toBe(301);

		const location = new URL(response.headers.get('location')!);
		expect(location.host).toBe('noro.rs');
		expect(location.pathname).toBe('/collections/shop');
		expect(location.searchParams.get('utm_source')).toBe('meta');
	});

	it('does not redirect the apex', () => {
		expect(proxy(request('https://noro.rs/collections/shop')).status).not.toBe(301);
	});
});

describe('request headers passed to the render', () => {
	it('carries market, country and locale', () => {
		const headers = marketRequestHeaders({market: 'RS', country: 'RS', locale: 'sr-RS'}, 'abc-123');
		expect(headers).toEqual({
			[MARKET_HEADER]: 'RS',
			[COUNTRY_HEADER]: 'RS',
			[LOCALE_HEADER]: 'sr-RS',
			[REQUEST_ID_HEADER]: 'abc-123',
		});
	});

	it('carries geo only as a separate suggestion header', () => {
		const headers = marketRequestHeaders({market: 'EU', country: 'DE', locale: 'en'}, 'abc-123', 'hr');
		// The suggestion is uppercased and kept distinct from the resolved country, so
		// nothing downstream can mistake a guess for a decision.
		expect(headers[GEO_SUGGESTION_HEADER]).toBe('HR');
		expect(headers[COUNTRY_HEADER]).toBe('DE');
	});

	it('omits the geo header when the platform did not supply one', () => {
		const headers = marketRequestHeaders({market: 'RS', country: 'RS', locale: 'sr-RS'}, 'abc-123', null);
		expect(headers).not.toHaveProperty(GEO_SUGGESTION_HEADER);
	});
});

describe('correlation id', () => {
	it('generates one and echoes it on the response', () => {
		const response = proxy(request('https://noro.rs/'));
		const id = response.headers.get(REQUEST_ID_HEADER);
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
	});

	it('reuses an id assigned upstream so one identifier spans the whole request', () => {
		const response = proxy(request('https://noro.rs/', {[REQUEST_ID_HEADER]: 'upstream-id'}));
		expect(response.headers.get(REQUEST_ID_HEADER)).toBe('upstream-id');
	});
});

describe('indexing', () => {
	it('never marks a production host noindex', () => {
		expect(proxy(request('https://noro.rs/')).headers.get('x-robots-tag')).toBeNull();
		expect(proxy(request('https://noro.eu/')).headers.get('x-robots-tag')).toBeNull();
	});

	it('marks preview hosts noindex', () => {
		expect(proxy(request('https://testing.noro.rs/')).headers.get('x-robots-tag')).toBe('noindex, nofollow');
		expect(proxy(request('https://noro-abc123.vercel.app/')).headers.get('x-robots-tag')).toBe('noindex, nofollow');
	});

	it('marks an unmapped host noindex', () => {
		expect(proxy(request('https://squatted-domain.test/')).headers.get('x-robots-tag')).toBe('noindex, nofollow');
	});
});

describe('matcher', () => {
	// The matcher is a negative lookahead, which is easy to get subtly wrong and
	// impossible to notice: too broad and the proxy runs on every font and video, too
	// narrow and market resolution silently stops happening on real pages.
	const matcher = new RegExp(`^${config.matcher[0]}$`);

	it.each(['/', '/collections/shop', '/pages/nasa-prica-noro', '/checkouts', '/neka-lp-stranica'])(
		'runs on the document request %s',
		path => {
			expect(matcher.test(path)).toBe(true);
		},
	);

	it.each([
		// Route handlers, including payment and courier webhooks whose signatures are
		// computed over the raw request.
		'/api/internal/outbox',
		'/api/webhooks/stripe',
		// Build output and optimised images, requested constantly and never market-dependent.
		'/_next/static/chunks/main.js',
		'/_next/image',
		// Anything with an extension: public/, fonts, videos, robots.txt, sitemap.xml.
		'/favicon.ico',
		'/robots.txt',
		'/sitemap.xml',
		'/videos/hero.mp4',
		'/images/hero-strikla.jpg',
	])('skips %s', path => {
		expect(matcher.test(path)).toBe(false);
	});
});

describe('URLs are never altered', () => {
	// The proxy annotates and redirects; it does not rewrite. Both routers serve their own
	// public paths, so nothing here can change which route answers a URL. These assertions
	// exist because the earlier design did rewrite, and reintroducing one would silently move
	// every migrated page to an internal path.
	it.each([
		'/',
		'/pages/uslovi-poslovanja',
		'/pages/kontakt',
		'/collections/shop',
		'/collections/shop/products/noro-trakice-za-nos',
		'/blogs/noro-blog',
		'/checkouts',
		'/thank-you',
		'/neka-lp-stranica',
	])('passes %s through untouched', path => {
		const response = proxy(request(`https://noro.rs${path}`));

		expect(response.status).toBe(200);
		// `x-middleware-rewrite` is how a rewrite is transported. Its absence is the assertion.
		expect(response.headers.get('x-middleware-rewrite')).toBeNull();
		expect(response.headers.get('location')).toBeNull();
	});
});

describe('market resolution reaches the render', () => {
	// The headers are the entire contract between this file and every Server Component, since
	// there is no market segment in the URL to fall back on.
	it('resolves the Serbian market from its domain', () => {
		const response = proxy(request('https://noro.rs/pages/uslovi-poslovanja'));

		expect(forwardedRequestHeader(response, MARKET_HEADER)).toBe('RS');
		expect(forwardedRequestHeader(response, COUNTRY_HEADER)).toBe('RS');
		expect(forwardedRequestHeader(response, LOCALE_HEADER)).toBe('sr-RS');
	});

	it('resolves the EU market from its domain', () => {
		const response = proxy(request('https://noro.eu/pages/uslovi-poslovanja'));

		expect(forwardedRequestHeader(response, MARKET_HEADER)).toBe('EU');
		// EUR pricing and a per-country VAT rate follow from this, so a wrong value here is a
		// wrong invoice rather than a cosmetic bug.
		expect(forwardedRequestHeader(response, COUNTRY_HEADER)).toBe('DE');
	});

	it('honours an explicit market choice where the domain offers a choice', () => {
		// A visitor who switched market carries a cookie, and on a domain that serves more than
		// one market it wins — overriding a choice someone made explicitly is worse than any
		// inference we could make instead.
		const response = proxy(request('http://localhost/pages/uslovi-poslovanja', {cookie: 'noro_market=EU'}));
		expect(forwardedRequestHeader(response, MARKET_HEADER)).toBe('EU');
	});

	it('ignores a cookie asking for a market the domain does not serve', () => {
		// `noro.rs` sells in RSD with Serbian VAT and cash on delivery. A stale or forged cookie
		// must not be able to price a Serbian order in euros.
		const response = proxy(request('https://noro.rs/pages/uslovi-poslovanja', {cookie: 'noro_market=EU'}));
		expect(forwardedRequestHeader(response, MARKET_HEADER)).toBe('RS');
	});
});
