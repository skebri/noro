import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {resetCrmCircuits} from '@/server/integrations/crm';

import {crmContentRepository} from './crm-repository';

vi.mock('../../server/observability', () => ({
	reportError: vi.fn(),
	reportEvent: vi.fn(),
}));

/**
 * What these tests are for.
 *
 * The repository is thin, and the temptation is to skip it. But it holds two guarantees that
 * are invisible in the code and expensive to lose: that every HTML string leaving it has been
 * sanitized, and that a missing page is distinguishable from a broken CRM. Both are asserted
 * here because both are one careless edit away from silently reversing.
 */

const scope = {market: 'RS'} as const;

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {status, headers: {'content-type': 'application/json'}});
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
	resetCrmCircuits();
	fetchMock = vi.fn();
	vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('findPage', () => {
	it('maps the CRM shape onto the domain shape', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				page: {
					title: 'Uslovi poslovanja',
					body_html: '<h2>Kupovina</h2><p>Tekst.</p>',
					seo_title: 'Uslovi | Noro',
					seo_desc: 'Uslovi poslovanja Noro.',
				},
			}),
		);

		const page = await crmContentRepository.findPage('uslovi-poslovanja', scope);

		expect(page).toEqual({
			handle: 'uslovi-poslovanja',
			title: 'Uslovi poslovanja',
			bodyHtml: '<h2>Kupovina</h2><p>Tekst.</p>',
			seo: {title: 'Uslovi | Noro', description: 'Uslovi poslovanja Noro.'},
		});
	});

	it('sanitizes the body, so no caller has to remember to', async () => {
		// The guarantee that makes `ContentPage.bodyHtml` safe for dangerouslySetInnerHTML.
		fetchMock.mockResolvedValue(
			jsonResponse({
				page: {
					body_html:
						'<p>Uslovi</p><script>fetch("/api/steal")</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">x</a>',
				},
			}),
		);

		const page = await crmContentRepository.findPage('uslovi-poslovanja', scope);

		expect(page?.bodyHtml).toContain('<p>Uslovi</p>');
		expect(page?.bodyHtml).not.toContain('script');
		expect(page?.bodyHtml).not.toContain('onerror');
		expect(page?.bodyHtml).not.toContain('javascript:');
	});

	it('returns null when the CRM has no such page', async () => {
		fetchMock.mockResolvedValue(jsonResponse({page: null}));
		await expect(crmContentRepository.findPage('nema-me', scope)).resolves.toBeNull();
	});

	it('returns null on a 404, which some deployments answer instead of a null body', async () => {
		fetchMock.mockResolvedValue(jsonResponse({error: 'not found'}, 404));
		await expect(crmContentRepository.findPage('nema-me', scope)).resolves.toBeNull();
	});

	it('throws when the CRM is unavailable, rather than reporting the page missing', async () => {
		// The distinction that matters: an outage must not render a legal page as a 404, or as
		// an empty one. A 500 is an incident someone is paged for; a 404 is a page quietly
		// dropping out of the index.
		fetchMock.mockResolvedValue(jsonResponse({}, 503));
		await expect(crmContentRepository.findPage('uslovi-poslovanja', scope)).rejects.toThrow(/503/);
	});

	it('scopes the request to the market', async () => {
		fetchMock.mockResolvedValue(jsonResponse({page: {body_html: '<p>x</p>'}}));

		await crmContentRepository.findPage('uslovi-poslovanja', scope);

		const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
		expect(url.searchParams.get('slug')).toBe('noro-rs');
		expect(url.searchParams.get('market')).toBe('RS');
		expect(url.searchParams.get('handle')).toBe('uslovi-poslovanja');
	});
});

describe('listBlogPosts', () => {
	it('renames the CRM fields and defaults the absent ones to null', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				posts: [
					{handle: 'kako-spavati', title: 'Kako spavati', published_at: '2026-03-01', excerpt: 'Uvod', image_url: '/a.jpg'},
					{handle: 'bez-polja'},
				],
			}),
		);

		await expect(crmContentRepository.listBlogPosts(scope)).resolves.toEqual([
			{
				handle: 'kako-spavati',
				title: 'Kako spavati',
				publishedAt: '2026-03-01',
				excerpt: 'Uvod',
				imageUrl: '/a.jpg',
			},
			{handle: 'bez-polja', title: null, publishedAt: null, excerpt: null, imageUrl: null},
		]);
	});

	it('returns an empty list when the CRM omits posts entirely', async () => {
		fetchMock.mockResolvedValue(jsonResponse({}));
		await expect(crmContentRepository.listBlogPosts(scope)).resolves.toEqual([]);
	});
});

describe('findBlogPost', () => {
	it('sanitizes the article body too', async () => {
		fetchMock.mockResolvedValue(
			jsonResponse({
				post: {
					title: 'Kako spavati',
					published_at: '2026-03-01',
					body_html: '<p>Tekst</p><iframe src="https://evil.example"></iframe>',
					image_url: '/a.jpg',
					seo_title: null,
					seo_desc: null,
				},
			}),
		);

		const post = await crmContentRepository.findBlogPost('kako-spavati', scope);

		expect(post?.bodyHtml).toBe('<p>Tekst</p>');
		expect(post?.handle).toBe('kako-spavati');
		expect(post?.seo).toEqual({title: null, description: null});
	});

	it('returns null for a missing article', async () => {
		fetchMock.mockResolvedValue(jsonResponse({post: null}));
		await expect(crmContentRepository.findBlogPost('nema-me', scope)).resolves.toBeNull();
	});
});
