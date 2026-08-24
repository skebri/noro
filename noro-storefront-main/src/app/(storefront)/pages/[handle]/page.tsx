import type {Metadata} from 'next';
import {unstable_cache} from 'next/cache';
import {notFound} from 'next/navigation';

import NoroLayout from '@/components/noro/NoroLayout';
import {CMS_PAGE_TITLES, CMS_PAGES} from '@/components/noro/pages/cmsRegistry';
import LegalPage from '@/components/noro/pages/LegalPage';
import {LEGAL_PAGES} from '@/components/noro/pages/legalContent';
import {APP_NAME} from '@/lib/constants';
import {hasSubstantiveBody, type ContentPage} from '@/modules/content';
import {contentRepository} from '@/modules/content/server';
import type {MarketCode} from '@/modules/markets';
import {currentMarketCode} from '@/modules/markets/request';
import {reportError} from '@/server/observability';

import GenericPage from './GenericPage';

/**
 * `/pages/[handle]` — the migration pilot.
 *
 * Chosen as the pilot because it exercises every mechanism the rest of the migration needs while
 * touching nothing that takes money: the market carried into the render, the CRM behind the
 * content repository, sanitization at the boundary, `generateMetadata` in place of `next/head`, a
 * canonical derived from the market's own origin, and a tagged cache that Phase 3 can invalidate
 * from a CRM webhook. If any of those is wrong, it is wrong here first, on eleven pages that
 * generate no revenue.
 *
 * The public URL is unchanged and unrewritten: this file sits at `(storefront)/pages/[handle]`,
 * and the route group contributes no segment. Verified by the legacy-URL spec in `tests/e2e`.
 *
 * Three kinds of handle land here:
 *
 *   1. **Legal pages** — prose from the CRM, section outline as the fallback. Now server
 *      rendered, where it used to arrive via a browser fetch that no crawler waited for.
 *   2. **CMS pages** — hand-built Client Components (`nasa-prica-noro`, `kontakt`, and three
 *      more). Unchanged apart from losing their `<Head>`.
 *   3. **Anything else the CRM has content for** — rendered generically instead of the
 *      placeholder the old route showed. A handle with no component and no CRM content is a 404,
 *      which is what it always should have been.
 */

/** A day. The tag below makes any real change immediate, so this is only a backstop. */
const CONTENT_TTL_SECONDS = 86_400;

/**
 * Reads one CMS page, cached and tagged.
 *
 * The tag is what makes it safe to cache this long: a CRM webhook can purge exactly this page in
 * exactly this market with `revalidateTag('content:page:RS:uslovi-poslovanja')`, so a legal text
 * correction is live in seconds without a deploy and without shortening the cache for everything
 * else. Legal and CMS copy changes a few times a year — re-asking the CRM on a timer would be
 * cost with no benefit.
 *
 * `unstable_cache` rather than the `use cache` directive, because `use cache` requires
 * `cacheComponents`, which makes every response streamed and every status code 200. See the note
 * in `next.config.ts`. This is the piece to revisit when that changes; the shape of the call does
 * not depend on which primitive is underneath.
 *
 * The wrapper is constructed per call so the tag can name the market and handle — tags are fixed
 * when `unstable_cache` is called, and the alternative is one tag for all content, which would
 * purge every page in every market whenever any one of them changed.
 *
 * `market` is a parameter rather than something this function reads for itself, and that is what
 * puts it in the cache key: a cached function must not read request headers, because that is what
 * makes its result shareable between requests. The same reasoning excludes the correlation id —
 * baked into a cache entry, it would attribute every later hit to the one request that happened
 * to populate it.
 */
function loadPage(market: MarketCode, handle: string): Promise<ContentPage | null> {
	return unstable_cache(
		() => contentRepository().findPage(handle, {market}),
		['content:page', market, handle],
		{tags: [`content:page:${market}:${handle}`], revalidate: CONTENT_TTL_SECONDS},
	)();
}

/** The CRM body, or `null` when it is absent or a stub. */
function prose(page: ContentPage | null): string | null {
	if (!page || !hasSubstantiveBody(page.bodyHtml)) return null;
	return page.bodyHtml;
}

/**
 * Metadata, and the route's 404 decision.
 *
 * The 404 is decided here rather than in the component below, and that placement is the only
 * thing that keeps the response cheap for handles that do not exist. `generateMetadata` resolves
 * before the body renders, so a `notFound()` here happens before any CRM read the page component
 * would make and before the not-found page is composed.
 *
 * The three kinds of handle are separated here so that a page with a local component costs no CRM
 * call at all — the earlier version asked the CRM for `kontakt` on every request and discarded
 * the answer.
 *
 * `tests/e2e/content-pilot.spec.ts` asserts on the HTTP status rather than on the page's text,
 * because a 404 page served under a 200 is invisible in a browser and was the actual behaviour
 * until `cacheComponents` was turned off.
 */
export async function generateMetadata({params}: {params: Promise<{handle: string}>}): Promise<Metadata> {
	const {handle} = await params;

	const cmsTitle = CMS_PAGE_TITLES[handle];
	if (cmsTitle) return metadataFor(handle, cmsTitle, null);

	const market = await currentMarketCode();
	const legal = LEGAL_PAGES[handle];

	if (legal) {
		// Tolerates a CRM outage: the title is available locally and the page has a fallback body,
		// so an outage should not decide whether a legal page exists.
		const page = await loadPageOrReport(market, handle);
		// `APP_NAME` is already "Noro Srbija" — appending "Srbija" to it produced
		// "Uslovi poslovanja – Noro Srbija Srbija".
		return metadataFor(handle, page?.seo.title || `${legal.title} – ${APP_NAME}`, page);
	}

	// Not degraded, deliberately. If the CRM is unreachable this throws and the route 500s, which
	// is the honest answer — answering 404 would deindex every CRM-only page during an outage.
	const page = await loadPage(market, handle);
	if (!prose(page)) notFound();

	return metadataFor(handle, page?.seo.title || page?.title || handle, page);
}

function metadataFor(handle: string, title: string, page: ContentPage | null): Metadata {
	return {
		title,
		...(page?.seo.description ? {description: page.seo.description} : {}),
		// Relative, resolved against `metadataBase` in the root layout — which is the market's own
		// `primaryOrigin`, not the request host. A preview deployment therefore emits a canonical
		// pointing at production rather than at itself, which is what stops preview URLs competing
		// in the index.
		alternates: {canonical: `/pages/${handle}`},
		openGraph: {url: `/pages/${handle}`, title, type: 'website'},
	};
}

/**
 * No `generateStaticParams`, deliberately.
 *
 * Enumerating the eleven known handles here would prerender them at build time, which sounds
 * strictly better and is not: it makes every deployment depend on the CRM being reachable, and a
 * CRM outage during a deploy would fail the build rather than serve a page. The cache gets the
 * same result from the second request onward, and the tag makes an update immediate either way.
 *
 * It also keeps CRM-only handles — pages the marketing team published without a component here —
 * working, which enumerating a fixed list would not.
 */
export default async function ContentPageRoute({params}: {params: Promise<{handle: string}>}) {
	const {handle} = await params;
	const market = await currentMarketCode();

	// A hand-built CMS page needs no CRM read at all; its content is in the component.
	const CmsComponent = CMS_PAGES[handle];
	if (CmsComponent) {
		return (
			<NoroLayout>
				<CmsComponent />
			</NoroLayout>
		);
	}

	const legal = LEGAL_PAGES[handle];
	if (legal) {
		// Degrades to the section outline if the CRM is unreachable. A legal page has a real
		// fallback and it has been shipping for the life of the project, so an outage should cost
		// the prose rather than the page.
		const page = await loadPageOrReport(market, handle);
		return (
			<NoroLayout>
				<LegalPage definition={legal} bodyHtml={prose(page)} />
			</NoroLayout>
		);
	}

	// Reached only for handles `generateMetadata` already confirmed have content, so this is a
	// cache read rather than a second CRM call. The guard stays as a safety net: if the two ever
	// disagree, a 404 page is a better outcome than rendering `null` into the document.
	const page = await loadPage(market, handle);
	const bodyHtml = prose(page);
	if (!bodyHtml) notFound();

	return (
		<NoroLayout>
			<GenericPage title={page?.title ?? null} bodyHtml={bodyHtml} />
		</NoroLayout>
	);
}

/**
 * `loadPage`, but a CRM failure returns `null` instead of throwing.
 *
 * Used where a fallback exists: the legal pages, and `generateMetadata`, which must not be the
 * reason a page 500s when the title it wanted is also available locally.
 *
 * The catch is deliberately outside the cached function. A thrown error is never cached, so an
 * outage cannot pin an empty legal page in the cache for the day it would otherwise live there.
 */
async function loadPageOrReport(market: MarketCode, handle: string): Promise<ContentPage | null> {
	try {
		return await loadPage(market, handle);
	} catch (error) {
		reportError('CMS page unavailable, serving the static fallback', error, {
			scope: 'content',
			severity: 'warning',
			tags: {market, handle},
		});
		return null;
	}
}
