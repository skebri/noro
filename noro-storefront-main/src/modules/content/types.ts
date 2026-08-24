import type {MarketCode} from '@/modules/markets';

/**
 * The content domain: CMS pages and blog articles.
 *
 * These types describe what the storefront needs, not what the CRM sends. The difference is
 * the whole point of the module — `body_html` becomes `bodyHtml` and is guaranteed
 * sanitized, SEO fields collapse into one shape, and nothing above this line knows that a
 * "shop slug" exists.
 */

/** Which storefront a read applies to. Market, not shop slug: the slug is a CRM detail. */
export type ContentScope = {
	market: MarketCode;
	/** Correlation id from the inbound request, forwarded so CRM logs can be joined. */
	requestId?: string | undefined;
};

export type SeoFields = {
	title: string | null;
	description: string | null;
};

export type ContentPage = {
	handle: string;
	title: string | null;
	/**
	 * Sanitized HTML, ready for `dangerouslySetInnerHTML`.
	 *
	 * The guarantee is the repository's, made once at the boundary where remote HTML enters
	 * the process, rather than at each of the render sites that used to have to remember.
	 */
	bodyHtml: string;
	seo: SeoFields;
};

export type BlogPostSummary = {
	handle: string;
	title: string | null;
	/** ISO-8601 as sent. Formatted at render, where the locale is known. */
	publishedAt: string | null;
	excerpt: string | null;
	imageUrl: string | null;
};

export type BlogPost = BlogPostSummary & {
	bodyHtml: string;
	seo: SeoFields;
};

/**
 * The content port.
 *
 * Phase 3 replaces the CRM implementation with a Postgres one by changing the factory in
 * `./index.ts` and nothing else. That is the property this interface exists to buy: the
 * pages that render content never learn where it came from.
 *
 * `null` means "no such page", which callers turn into a 404. Everything else throws —
 * a CRM outage must not render as an empty legal page, because an empty terms page is a
 * legal exposure and a 500 is only an incident.
 */
export type ContentRepository = {
	findPage(handle: string, scope: ContentScope): Promise<ContentPage | null>;
	listBlogPosts(scope: ContentScope): Promise<BlogPostSummary[]>;
	findBlogPost(handle: string, scope: ContentScope): Promise<BlogPost | null>;
};
