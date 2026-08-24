import Head from 'next/head';

import {serializeJsonLd} from '@/lib/jsonLd';
import {getMarket} from '@/modules/markets';

/**
 * Canonical URL, Open Graph and optional structured data for a Pages Router storefront route.
 *
 * The canonical is built from the RS market's `primaryOrigin` rather than the request host, so
 * a preview deployment or `www.` never self-canonicalises and split the index between two
 * hosts. The App Router pilot route does the same through `metadataBase`
 * (`src/app/(storefront)/layout.tsx`); this is the Pages Router half of that rule.
 *
 * `next/head` deduplicates by `key`, so a page can override any tag by rendering its own with
 * the same key after this one.
 */
export const STOREFRONT_ORIGIN = getMarket('RS').primaryOrigin;

export const DEFAULT_OG_IMAGE = '/images/shop/home/noro-trakice-product-image.jpg';

export function canonicalUrl(path: string): string {
	const clean = path.split('?')[0]!.split('#')[0]!;
	return STOREFRONT_ORIGIN + (clean.startsWith('/') ? clean : `/${clean}`);
}

export default function SeoHead({
	path,
	title,
	description,
	image,
	type = 'website',
	noindex = false,
	jsonLd,
}: {
	path: string;
	title?: string;
	description?: string;
	image?: string | null;
	type?: 'website' | 'product' | 'article';
	noindex?: boolean;
	jsonLd?: unknown | unknown[];
}) {
	const url = canonicalUrl(path);
	const img = image ? (image.startsWith('http') ? image : STOREFRONT_ORIGIN + image) : STOREFRONT_ORIGIN + DEFAULT_OG_IMAGE;
	const blocks = jsonLd == null ? [] : Array.isArray(jsonLd) ? jsonLd : [jsonLd];
	return (
		<Head>
			<link rel="canonical" href={url} key="canonical" />
			{noindex && <meta name="robots" content="noindex, nofollow" key="robots" />}
			<meta property="og:type" content={type === 'product' ? 'product' : type} key="og:type" />
			<meta property="og:url" content={url} key="og:url" />
			<meta property="og:site_name" content="Noro Srbija" key="og:site_name" />
			<meta property="og:locale" content="sr_RS" key="og:locale" />
			{title && <meta property="og:title" content={title} key="og:title" />}
			{description && <meta property="og:description" content={description} key="og:description" />}
			<meta property="og:image" content={img} key="og:image" />
			<meta name="twitter:card" content="summary_large_image" key="twitter:card" />
			{title && <meta name="twitter:title" content={title} key="twitter:title" />}
			{description && <meta name="twitter:description" content={description} key="twitter:description" />}
			<meta name="twitter:image" content={img} key="twitter:image" />
			{blocks.map((block, i) => (
				<script key={`ld-${i}`} type="application/ld+json" dangerouslySetInnerHTML={{__html: serializeJsonLd(block)}} />
			))}
		</Head>
	);
}
