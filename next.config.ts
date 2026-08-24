import path from 'node:path';

import {withSentryConfig} from '@sentry/nextjs';
import type {NextConfig} from 'next';

/**
 * Hosts permitted through the image optimiser.
 *
 * The previous value was `hostname: '**'` on both http and https, which makes
 * `/_next/image` an open image proxy: anyone can pass any URL through it, so this
 * deployment pays the bandwidth and CPU to optimise other people's images, and the
 * optimiser can be aimed at addresses reachable from the serverless network.
 *
 * The narrow list is short because `next/image` is barely used. Every component
 * under `src/components/noro/` — the whole storefront — renders plain `<img>`, so
 * the `https://noro.rs/cdn/shop/files/` constants in those files never reach the
 * optimiser. Only the landing-page funnel (`src/components/modules/`) uses
 * `next/image`, and its sources are local `/images/*` paths unless the CRM
 * overrides them via HERO_IMAGE, POWER_IMAGE, LOOK_IMAGE_1..3 or
 * CONSEQUENCES_IMAGE — which is the one case that needs a remote host allowed.
 */
function imageHostPatterns(): NonNullable<NonNullable<NextConfig['images']>['remotePatterns']> {
	const patterns: NonNullable<NonNullable<NextConfig['images']>['remotePatterns']> = [
		// Shopify-era asset CDN. Still serving live product photography, the logo and
		// the retail/press strip, and still what the CRM stores for content images.
		{protocol: 'https', hostname: 'noro.rs', pathname: '/cdn/**'},
		{protocol: 'https', hostname: 'www.noro.rs', pathname: '/cdn/**'},
		{protocol: 'https', hostname: 'cdn.shopify.com', pathname: '/s/files/**'},
	];

	// Images uploaded through the CRM are served from the CRM's own host, which
	// differs per environment. Derived from configuration rather than hardcoded so
	// a preview deployment allows its own CRM and not production's. The browser no
	// longer reaches the CRM at all (every call goes through `/api/v1/shop`), so the
	// server-side base URL is the only one there is.
	const crmApiUrl = process.env.CRM_API_URL;
	if (crmApiUrl) {
		try {
			const {protocol, hostname} = new URL(crmApiUrl);
			if (protocol === 'https:' || protocol === 'http:') {
				patterns.push({protocol: protocol === 'https:' ? 'https' : 'http', hostname});
			}
		} catch {
			// Left to `src/server/env.ts`, which fails the first request with a precise
			// message. Throwing here would only produce a worse one.
		}
	}

	return patterns;
}

const nextConfig: NextConfig = {
	reactStrictMode: true,

	/**
	 * `cacheComponents` is deliberately **off**, and this is the one architectural decision in
	 * Phase 1 that departs from docs/architecture/06-platform.md.
	 *
	 * Turning it on enables the `use cache` directive, `cacheTag` and `cacheLife`, which is what
	 * that document standardises on. It also makes every App Router response a streamed response,
	 * and Next.js documents that "a 200 HTTP status code for streamed responses, and 404 for
	 * non-streamed responses" is the contract. In practice that means `notFound()` cannot set a
	 * 404 and a thrown error cannot set a 500 — the status is flushed with the prerendered shell,
	 * before the code that would change it runs. Measured, not assumed: with it enabled,
	 * `/pages/nepostojeca` answered 200 while rendering the not-found page, and so did a page
	 * whose CRM read had thrown.
	 *
	 * A soft 404 is partly mitigated — the framework injects `noindex` into streamed not-found
	 * responses — but a 500 served as 200 is not mitigated at all, and it is invisible to every
	 * uptime check and status-code alert we would rely on during a CRM incident. On a storefront
	 * being migrated URL-for-URL, correct status codes are the contract with Google, with the
	 * monitoring, and with the legacy-URL spec in tests/e2e.
	 *
	 * Nothing is lost that matters yet. Tag-invalidated caching — the capability the architecture
	 * actually needs, so a CRM webhook can purge one page in one market — is available through
	 * `unstable_cache`, which is what the content route uses. Partial prerendering of a shell is
	 * the thing given up, and this route reads request headers to resolve the market anyway, so
	 * there was no static shell to prerender.
	 *
	 * Reversible in one line once upstream lands a fix: vercel/next.js#93253 and #87041 track
	 * exactly this, and `use cache` becomes strictly better the moment statuses are correct.
	 */
	// cacheComponents: true,

	sassOptions: {
		// Every stylesheet imports its partials root-relatively — `@use
		// 'src/styles/media'` rather than a path relative to itself — in all 13 SCSS
		// files. Next.js 14's webpack Sass pipeline happened to resolve that; Next.js
		// 16 compiles Sass through Turbopack, which does not, so the build failed with
		// "Can't find stylesheet to import" until the load path was declared here.
		//
		// Stated explicitly rather than rewriting the stylesheets to relative paths:
		// this is what Sass load paths are for, and it keeps the storefront's styles
		// byte-identical during the migration.
		loadPaths: [path.join(import.meta.dirname, '.')],
	},

	// `X-Powered-By: Next.js` advertises the framework and version to anyone
	// scanning for known CVEs, and buys nothing.
	poweredByHeader: false,

	images: {
		formats: ['image/avif', 'image/webp'],
		remotePatterns: imageHostPatterns(),
	},

	async headers() {
		return [
			{
				// Every response, including static assets and optimised images, which
				// `src/proxy.ts` deliberately does not run for. Declared here rather than in
				// the proxy so they cost no function invocation.
				source: '/:path*',
				headers: [
					{key: 'X-Content-Type-Options', value: 'nosniff'},
					{key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin'},
					{key: 'X-Frame-Options', value: 'SAMEORIGIN'},
					// `payment` is deliberately not disabled: Apple Pay and Google Pay through
					// Stripe need the Payment Request API, and cards are in scope for the EU
					// launch. Disabling it here would surface much later as wallet buttons
					// that silently fail to appear.
					{key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()'},
					// No `includeSubDomains` and no `preload`. Both are one-way doors, and
					// this apex has siblings — crm.noro.rs and testing.noro.rs — whose TLS
					// posture is not this application's to commit.
					{key: 'Strict-Transport-Security', value: 'max-age=31536000'},
				],
			},
		];
		// No Content-Security-Policy yet, deliberately. The pages inject Meta, TikTok
		// and GA4 pixels as inline scripts with markup supplied by the CRM, so a
		// policy written now would either break tracking on the highest-value routes
		// or be so permissive it protects nothing. It needs the third-party inventory
		// from Phase 8 and a nonce threaded through the inline scripts.
	},

	async redirects() {
		// The `/shop/[shop]/**` tree is a multi-tenant scaffold that duplicates the
		// canonical storefront: the same PDP, collection, CMS and checkout rendered
		// under a shop slug. Market resolution now comes from the domain, so the slug
		// has nothing left to express. These 301s collapse it onto the canonical
		// routes and preserve any inbound link.
		//
		// Ordered most specific first — the first match wins.
		//
		// `statusCode: 301` rather than `permanent: true`, which emits 308. Google
		// treats the two alike, but 301 is the status every crawler, log analyser and
		// legacy client understands, and the method-preserving behaviour that makes 308
		// worth having is irrelevant here: nothing ever POSTed to these paths.
		return [
			{
				source: '/shop/:shop/collections/:collection/products/:handle',
				destination: '/collections/shop/products/:handle',
				statusCode: 301,
			},
			{source: '/shop/:shop/collections/:collection', destination: '/collections/shop', statusCode: 301},
			{source: '/shop/:shop/blogs/noro-blog/:article', destination: '/blogs/noro-blog/:article', statusCode: 301},
			{source: '/shop/:shop/blogs/noro-blog', destination: '/blogs/noro-blog', statusCode: 301},
			{source: '/shop/:shop/pages/:handle', destination: '/pages/:handle', statusCode: 301},
			{source: '/shop/:shop/checkout', destination: '/checkouts', statusCode: 301},
			{source: '/shop/:shop/thank-you', destination: '/thank-you', statusCode: 301},
			{source: '/shop/:shop', destination: '/', statusCode: 301},
			// Anything else that was ever under /shop. Last, so the mappings above win.
			{source: '/shop/:path*', destination: '/', statusCode: 301},
		];
	},

	// Note on what is deliberately absent:
	//
	// `typescript.ignoreBuildErrors` and `eslint.ignoreDuringBuilds` are both gone.
	// The first was hiding real type errors; the second no longer exists, because
	// Next.js 16 removed `next lint` and the `eslint` config key altogether. Both
	// gates now live in CI (.github/workflows/ci.yml) where they block a merge
	// instead of being silently skipped during a build.
};

/**
 * Sentry's build plugin.
 *
 * Its job here is source maps. Without it a production stack trace is minified
 * Turbopack output, which tells you an error happened and nothing about where. Upload
 * requires `SENTRY_AUTH_TOKEN`, `SENTRY_ORG` and `SENTRY_PROJECT`; with none of them
 * set the plugin skips upload and the build succeeds, so this is safe before a Sentry
 * project exists.
 *
 * `widenClientFileUpload` is off because there is no browser SDK yet — see
 * `src/instrumentation.ts`. `tunnelRoute` is off too: it exists to route events through
 * this origin so ad blockers cannot drop them, which only matters for browser events
 * and costs a function invocation per event.
 */
export default withSentryConfig(nextConfig, {
	org: process.env.SENTRY_ORG,
	project: process.env.SENTRY_PROJECT,
	authToken: process.env.SENTRY_AUTH_TOKEN,

	// Keep the build log readable; the plugin is chatty by default.
	silent: !process.env.CI,

	// Strip the injected source map references from the served bundle after upload, so
	// the maps stay in Sentry rather than being downloadable from production.
	sourcemaps: {deleteSourcemapsAfterUpload: true},
});
// `disableLogger` and `automaticVercelMonitors` are deliberately unset: both are
// webpack-only and Next.js 16 builds with Turbopack, so passing them only produces a
// deprecation warning on every build for no effect.
