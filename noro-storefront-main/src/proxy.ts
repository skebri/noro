import {type NextRequest, NextResponse} from 'next/server';

import {
	COUNTRY_COOKIE,
	COUNTRY_HEADER,
	GEO_SUGGESTION_HEADER,
	LOCALE_COOKIE,
	LOCALE_HEADER,
	MARKET_COOKIE,
	MARKET_HEADER,
	REQUEST_ID_HEADER,
	type ResolvedMarket,
	resolveMarket,
} from '@/modules/markets';

/**
 * Network boundary. `proxy.ts` is what Next.js 16 calls the file that used to be
 * `middleware.ts`; it runs on the Node.js runtime and the runtime is not
 * configurable.
 *
 * Responsibilities, and only these:
 *
 *   1. Canonical host — 301 `www` to the apex so one URL is canonical.
 *   2. Resolve market, country and locale, and pass them to the render as request
 *      headers. This is the only place resolution happens, so a page and the Server
 *      Action it submits to cannot disagree about which country a visitor is in.
 *   3. Attach a correlation ID so a request can be followed across logs.
 *
 * What is deliberately **not** here:
 *
 * - **Static security headers** live in `next.config.ts` under `headers()`. Set
 *   there they cover every response including static assets and images, which the
 *   matcher below deliberately excludes; set here they would cost a function
 *   invocation per request and miss assets entirely.
 * - **Legacy `/shop/:shop/**` redirects** live in `next.config.ts` under
 *   `redirects()`. They are static path-to-path mappings, so the routing layer can
 *   serve them without invoking a function.
 * - **Authorization.** The proxy is an optimistic layer, not a security boundary.
 *   Anything that must be true has to be checked again where the work happens.
 *
 * This file is intentionally thin. Resolution logic lives in `@/modules/markets`
 * where it is pure and unit-tested; a bug in market resolution affects pricing and
 * VAT, which is not something to debug through a deployed proxy.
 */

/**
 * No rewriting.
 *
 * An earlier design had this file rewrite `/pages/x` to an internal `/rs/pages/x` so that
 * `[market]` could be a root dynamic segment and `next/root-params` could carry the market into
 * every Server Component. It cannot be used while the Pages Router is still serving: its
 * landing-page funnel at `src/pages/[slug].tsx` already occupies the root dynamic segment, and
 * Next.js refuses to serve *any* route when two routers disagree on that segment's name. The
 * market travels as a request header instead — see `@/modules/markets/request`.
 *
 * What that leaves is a proxy that only annotates requests. Every route, migrated or not, is
 * reached at its own URL, which is one less thing that can silently change what a URL serves.
 */

/**
 * Headers the render side reads. Pure, so the mapping is testable without
 * constructing a request or depending on how Next.js transports request headers
 * out of a proxy.
 */
export function marketRequestHeaders(
	resolved: Pick<ResolvedMarket, 'market' | 'country' | 'locale'>,
	requestId: string,
	geoCountry?: string | null,
): Record<string, string> {
	const headers: Record<string, string> = {
		[MARKET_HEADER]: resolved.market,
		[COUNTRY_HEADER]: resolved.country,
		[LOCALE_HEADER]: resolved.locale,
		[REQUEST_ID_HEADER]: requestId,
	};
	if (geoCountry) headers[GEO_SUGGESTION_HEADER] = geoCountry.toUpperCase();
	return headers;
}

export function proxy(request: NextRequest): NextResponse {
	const url = request.nextUrl;

	const resolved = resolveMarket({
		host: request.headers.get('host'),
		pathname: url.pathname,
		cookies: {
			market: request.cookies.get(MARKET_COOKIE)?.value,
			country: request.cookies.get(COUNTRY_COOKIE)?.value,
			locale: request.cookies.get(LOCALE_COOKIE)?.value,
		},
		acceptLanguage: request.headers.get('accept-language'),
	});

	// 1. One canonical host, before anything else annotates the request — there is no point
	//    resolving headers for a response that is about to be replaced by a redirect.
	if (resolved.canonicalHost) {
		const target = url.clone();
		target.host = resolved.canonicalHost;
		// `url.clone()` keeps the incoming port, which is wrong for a public redirect.
		target.port = '';
		return NextResponse.redirect(target, 301);
	}

	// 2 and 3. Correlation ID, reused when an upstream already assigned one so a single
	//    identifier spans the platform edge, this render, and any CRM call it makes.
	const requestId = request.headers.get(REQUEST_ID_HEADER) || crypto.randomUUID();

	const headers = new Headers(request.headers);
	for (const [name, value] of Object.entries(
		marketRequestHeaders(resolved, requestId, request.headers.get('x-vercel-ip-country')),
	)) {
		headers.set(name, value);
	}

	const response = NextResponse.next({request: {headers}});

	// Echoed so a support request can be traced from a browser network tab.
	response.headers.set(REQUEST_ID_HEADER, requestId);

	// Preview and development hosts must not be indexed. Production hosts are left
	// alone so a stray header can never deindex the live storefront.
	if (resolved.noindex) response.headers.set('X-Robots-Tag', 'noindex, nofollow');

	return response;
}

export const config = {
	/**
	 * Excludes anything the proxy has no business touching:
	 *
	 * - `api/*` — route handlers, including payment and courier webhooks. A webhook
	 *   signature is computed over the raw request; adding headers to it is a good
	 *   way to spend an afternoon debugging a signature mismatch.
	 * - `_next/static`, `_next/image` — build output and optimised images, requested
	 *   constantly and never market-dependent.
	 * - Any path containing a dot — `favicon.ico`, `robots.txt`, `sitemap.xml`, fonts,
	 *   videos, and the whole of `public/`.
	 *
	 * Must be a static literal: `matcher` is read at build time, so a computed value
	 * is silently ignored.
	 */
	matcher: ['/((?!api/|_next/static|_next/image|.*\\.).*)'],
};
