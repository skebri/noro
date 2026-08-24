import 'server-only';

import {sanitizeCmsHtml} from '@/lib/sanitize';
import {CrmError, fetchBlogIndex, fetchBlogPost, fetchPage, shopSlugForMarket} from '@/server/integrations/crm';

import type {BlogPost, BlogPostSummary, ContentPage, ContentRepository, ContentScope} from './types';

/**
 * The content port, backed by the CRM.
 *
 * Three responsibilities, all of them boundary work: translate market to shop slug, map the
 * CRM's field names onto the domain's, and sanitize every HTML string on the way through.
 *
 * The sanitization placement is the substantive decision. It used to happen at each render
 * site — five of them — which meant the guarantee was only as good as the next person
 * remembering. Here it is structural: `ContentPage.bodyHtml` cannot hold unsanitized HTML
 * because this is the only code that constructs one.
 */

/** A CRM `page` row that does not exist answers 404 on some deployments and `{page: null}` on others. */
function nullOnNotFound(error: unknown): null {
	if (error instanceof CrmError && error.kind === 'not_found') return null;
	throw error;
}

function toBlogSummary(post: {
	handle: string;
	title?: string | null | undefined;
	published_at?: string | null | undefined;
	excerpt?: string | null | undefined;
	image_url?: string | null | undefined;
}): BlogPostSummary {
	return {
		handle: post.handle,
		title: post.title ?? null,
		publishedAt: post.published_at ?? null,
		excerpt: post.excerpt ?? null,
		imageUrl: post.image_url ?? null,
	};
}

export const crmContentRepository: ContentRepository = {
	async findPage(handle: string, scope: ContentScope): Promise<ContentPage | null> {
		const response = await fetchPage({
			shopSlug: shopSlugForMarket(scope.market),
			market: scope.market,
			handle,
			requestId: scope.requestId,
		}).catch(nullOnNotFound);

		const page = response?.page;
		if (!page) return null;

		return {
			handle,
			title: page.title ?? null,
			bodyHtml: sanitizeCmsHtml(page.body_html),
			seo: {title: page.seo_title ?? null, description: page.seo_desc ?? null},
		};
	},

	async listBlogPosts(scope: ContentScope): Promise<BlogPostSummary[]> {
		const response = await fetchBlogIndex({
			shopSlug: shopSlugForMarket(scope.market),
			market: scope.market,
			requestId: scope.requestId,
		});

		return (response.posts ?? []).map(toBlogSummary);
	},

	async findBlogPost(handle: string, scope: ContentScope): Promise<BlogPost | null> {
		const response = await fetchBlogPost({
			shopSlug: shopSlugForMarket(scope.market),
			market: scope.market,
			handle,
			requestId: scope.requestId,
		}).catch(nullOnNotFound);

		const post = response?.post;
		if (!post) return null;

		return {
			...toBlogSummary({handle, ...post}),
			bodyHtml: sanitizeCmsHtml(post.body_html),
			seo: {title: post.seo_title ?? null, description: post.seo_desc ?? null},
		};
	},
};
