import {type GetServerSideProps} from 'next';
import Head from 'next/head';

import {getLayout} from '@/components/layouts/Default';
import {type NextPageWithLayout} from '@/components/layouts/types';
import IndexTemplate from '@/components/templates';
import {assignAbVariant} from '@/lib/abTest';
import {useConfig} from '@/lib/config';
import {serializeJsonLd} from '@/lib/jsonLd';

// Always-on preview route: testing.noro.rs/<slug>. Every LP/shop is reachable
// here regardless of attached custom domains.
type SeoProps = {canonical: string; ogImage: string};

// SEO head za LP: canonical + OG (title/description/og:title/og:description idu
// iz _app preko config mehanizma — ovde samo page-specifični tagovi, sa key
// atributima da ništa ne dupliramo) + JSON-LD (Product + FAQPage) iz configa.
const SlugPage: NextPageWithLayout<SeoProps> = ({canonical, ogImage}: SeoProps) => {
	const c = useConfig();
	const description = c.SEO_DESCRIPTION
		|| String(c.HERO_P || '').split('\n').map((l: string) => l.trim()).filter(Boolean)[0]
		|| c.APP_DESCRIPTION;

	// Product šema: cena = tier 1 IZ CONFIGA (server-authoritative CRM tieri),
	// valuta iz configa. BEZ aggregateRating — LP nema vidljiv sistem ocena
	// (Google smernice), dodaje se tek kad ocene budu prikazane na stranici.
	const tier1: string | undefined = Array.isArray(c.PRICES) ? c.PRICES[0] : undefined;
	const productLd = {
		'@context': 'https://schema.org',
		'@type': 'Product',
		name: c.PRODUCT_NAME,
		brand: {'@type': 'Brand', name: 'Noro'},
		description,
		image: ogImage,
		...(tier1 ? {
			offers: {
				'@type': 'Offer',
				price: tier1,
				priceCurrency: c.CURRENCY,
				availability: 'https://schema.org/InStock',
				url: canonical,
			},
		} : {}),
	};

	// FAQ šema iz FAQ_ITEMS niza (runtime iz configa — CRM editable, ne hardkod)
	const faqItems: {q: string; a: string}[] = Array.isArray(c.FAQ_ITEMS) ? c.FAQ_ITEMS : [];
	const faqLd = faqItems.length ? {
		'@context': 'https://schema.org',
		'@type': 'FAQPage',
		mainEntity: faqItems.map(f => ({
			'@type': 'Question',
			name: f.q,
			acceptedAnswer: {'@type': 'Answer', text: f.a},
		})),
	} : null;

	return (
		<>
			<Head>
				<link rel="canonical" href={canonical} key="canonical" />
				<meta property="og:url" content={canonical} key="og:url" />
				<meta property="og:type" content="website" key="og:type" />
				<meta property="og:site_name" content="Noro Srbija" key="og:site_name" />
				<meta property="og:locale" content="sr_RS" key="og:locale" />
				<meta property="og:image" content={ogImage} key="og:image" />
				<meta name="twitter:image" content={ogImage} key="twitter:image" />
				{/* serializeJsonLd, not JSON.stringify: both payloads are built from
				    CRM-editable fields, and JSON.stringify leaves `</script>` intact. */}
				<script type="application/ld+json" dangerouslySetInnerHTML={{__html: serializeJsonLd(productLd)}} key="ld-product" />
				{faqLd && <script type="application/ld+json" dangerouslySetInnerHTML={{__html: serializeJsonLd(faqLd)}} key="ld-faq" />}
			</Head>
			<IndexTemplate />
		</>
	);
};

SlugPage.getLayout = getLayout;
export default SlugPage;

export const getServerSideProps: GetServerSideProps = async ({req, res, query, params}) => {
	// Imported here rather than at the top of the file, and this is not a style choice. The
	// CRM adapter is marked `server-only`, and the Pages Router rejects that marker anywhere
	// in a page's static import graph — it cannot prove the module will not reach the browser,
	// because the page component itself hydrates there. `getServerSideProps` never ships to
	// the client, so a dynamic import inside it is the one place a Pages Router route can
	// reach server-only code without weakening the marker for the App Router routes that
	// depend on it.
	//
	// This disappears when the funnel moves to the App Router in Phase 5.
	const {buildConfig, landingRepository} = await import('@/modules/landing/server');

	const slug = String(params?.slug || '').toLowerCase();
	const market = (query.market as string) || null;
	const preview = String(query.preview || '') === '1';
	const landing = landingRepository();
	// Deliberately unguarded: a CRM outage now throws instead of rendering a 404 for a live
	// funnel. `pages/_error` shows a 500, which is the honest answer and the one that pages
	// someone; the previous `null`-for-any-failure behaviour reported "no such page" to the
	// crawler while an ad campaign kept paying for the traffic.
	let bundle = await landing.resolve(slug, {market, preview});
	if (!bundle) return {notFound: true};

	// A/B test: roditeljski LP sa aktivnim testom nosi `ab` blok → SSR dodela
	// varijante (sticky cookie 30 dana; ?ab=a|b forsira). URL ostaje roditeljski,
	// renderuje se bundle IZABRANOG LP-a (B varijanta nosi svoj lp_id u __meta,
	// pa se i porudžbina atribuira varijanti). Posete: prvi resolve aktivnog
	// testa se ne broji — broji resolve izabranog sluga (B direktno, A kroz
	// ab_render=1), da A ne bi brojao i B-ov saobraćaj.
	if (bundle.ab?.enabled && bundle.ab.variant_slug) {
		// `split` is validated to 0–100 but is nullable; absent means no traffic to the variant,
		// which keeps a misconfigured test on the control rather than splitting it at random.
		const ab = {enabled: true, split: bundle.ab.split ?? 0, variant_slug: bundle.ab.variant_slug};
		const assigned = assignAbVariant({req, res, parentSlug: slug, ab, abQuery: query.ab});
		if (assigned.isVariant) {
			// Still swallowed here: the parent bundle is already in hand, so falling back to it
			// serves the A variant rather than an error page.
			const variantBundle = await landing.resolve(assigned.slug, {market, preview}).catch(() => null);
			if (variantBundle) bundle = variantBundle;
		} else if (!preview) {
			await landing.resolve(slug, {market, abRender: true}).catch(() => null);
		}
	}

	const host = (req.headers.host || '').toLowerCase();
	const config = buildConfig(bundle, `${host}/${slug}`);

	// Apsolutni URL-ovi za canonical/OG: protokol iz proxy headera (Coolify/Traefik
	// postavlja x-forwarded-proto), fallback http za lokalni dev.
	const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
	const origin = `${proto}://${host}`;
	const canonical = `${origin}/${slug}`;
	const heroImage = String(config.HERO_IMAGE || '/images/hero-strikla.jpg');
	const ogImage = /^https?:\/\//.test(heroImage) ? heroImage : `${origin}${heroImage}`;

	return {props: {config, canonical, ogImage}};
};
