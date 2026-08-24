import type {MetadataRoute} from 'next';

import {getMarket} from '@/modules/markets';

/**
 * Crawl directives for the production storefront.
 *
 * Preview and development hosts are kept out of the index by `X-Robots-Tag: noindex` from
 * `src/proxy.ts`, so this file only has to describe production. What is excluded here is what
 * has no business in a search result: the checkout and confirmation pages, the storefront API,
 * the design-system lab, and the legacy `/shop/*` tree that 301s onto the canonical routes.
 */
export default function robots(): MetadataRoute.Robots {
	const origin = getMarket('RS').primaryOrigin;
	return {
		rules: [
			{
				userAgent: '*',
				allow: '/',
				disallow: ['/api/', '/checkouts', '/checkouts/', '/thank-you', '/ui-lab', '/shop/', '/_next/'],
			},
		],
		sitemap: `${origin}/sitemap.xml`,
		host: origin,
	};
}
