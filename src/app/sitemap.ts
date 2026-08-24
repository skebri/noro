import type {MetadataRoute} from 'next';

import {CMS_HANDLES} from '@/components/noro/pages/cmsRegistry';
import {LEGAL_HANDLES} from '@/components/noro/pages/legalContent';
import {BLOG_POSTS} from '@/lib/blog';
import {SELLABLE_HANDLES} from '@/lib/products';
import {getMarket} from '@/modules/markets';

/**
 * The public URL inventory: every route the storefront serves that a customer should be able
 * to find. Built from the same static sources the routes themselves render from — the product
 * handles with a page, the CMS registry, the legal handles and the blog fallback list — so a
 * route cannot exist without being listed, and nothing is listed that would 404.
 *
 * Landing-page funnels (`/[slug]`) are deliberately absent: they are campaign destinations
 * owned by the CRM, served on their own hosts, and not part of the organic storefront.
 */
export default function sitemap(): MetadataRoute.Sitemap {
	const origin = getMarket('RS').primaryOrigin;
	const url = (path: string) => `${origin}${path}`;
	const now = new Date();

	return [
		{url: url('/'), lastModified: now, changeFrequency: 'weekly', priority: 1},
		{url: url('/collections/shop'), lastModified: now, changeFrequency: 'weekly', priority: 0.9},
		...SELLABLE_HANDLES.map(handle => ({
			url: url(`/collections/shop/products/${handle}`),
			lastModified: now,
			changeFrequency: 'weekly' as const,
			priority: 0.8,
		})),
		...CMS_HANDLES.map(handle => ({url: url(`/pages/${handle}`), lastModified: now, changeFrequency: 'monthly' as const, priority: 0.5})),
		...LEGAL_HANDLES.map(handle => ({url: url(`/pages/${handle}`), lastModified: now, changeFrequency: 'yearly' as const, priority: 0.2})),
		{url: url('/blogs/noro-blog'), lastModified: now, changeFrequency: 'weekly', priority: 0.5},
		...BLOG_POSTS.map(post => ({url: url(`/blogs/noro-blog/${post.slug}`), lastModified: now, changeFrequency: 'monthly' as const, priority: 0.4})),
	];
}
