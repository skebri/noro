import type {GetStaticPaths, GetStaticProps} from 'next';
import Head from 'next/head';

import PdpProduct from '@/components/noro/pdp/PdpProduct';
import PdpTrakice from '@/components/noro/pdp/PdpTrakice';
import SeoHead, {canonicalUrl} from '@/components/shop/SeoHead';
import {offerVariantsFor, PRODUCTS, SELLABLE_HANDLES, TRAKICE_HANDLE} from '@/lib/products';

// PDP title pattern kao živo: „{naslov} – Noro Srbija" (EN DASH sa razmacima).
const PdpTitle = ({name}: {name: string}) => <Head><title>{`${name} – Noro Srbija`}</title></Head>;

type Props = {handle: string};

/**
 * Every product page is prerendered from the static configuration, and a handle without a
 * page is a real 404 — not a "page under construction" placeholder served with a 200 that a
 * crawler would index. The CRM catalog is filtered to these handles (`useCatalog`), so no
 * card can link here for a product that has no page.
 */
export const getStaticPaths: GetStaticPaths = async () => ({
	paths: SELLABLE_HANDLES.map(handle => ({params: {handle}})),
	fallback: false,
});

export const getStaticProps: GetStaticProps<Props> = async ({params}) => {
	const handle = String(params?.handle ?? '');
	if (!SELLABLE_HANDLES.includes(handle)) return {notFound: true};
	return {props: {handle}};
};

/** Product structured data: the single-pack offer, with the static price as the crawlable value. */
function productJsonLd(handle: string, name: string, image: string, description: string) {
	const first = offerVariantsFor(handle)[0];
	return {
		'@context': 'https://schema.org',
		'@type': 'Product',
		name,
		image: image.startsWith('http') ? image : canonicalUrl(image),
		description,
		brand: {'@type': 'Brand', name: 'Noro'},
		sku: handle,
		url: canonicalUrl(`/collections/shop/products/${handle}`),
		offers: first
			? {
					'@type': 'Offer',
					url: canonicalUrl(`/collections/shop/products/${handle}`),
					priceCurrency: 'RSD',
					price: first.price,
					availability: 'https://schema.org/InStock',
					itemCondition: 'https://schema.org/NewCondition',
				}
			: undefined,
	};
}

export default function ProductPage({handle}: Props) {
	const path = `/collections/shop/products/${handle}`;

	if (handle === TRAKICE_HANDLE) {
		const description = 'Noro trakice za nos: instant olakšanje disanja i do 80% više kiseonika. Besplatna dostava na 2+ pakovanja.';
		return (
			<>
				<PdpTitle name="Noro Trakice" />
				<Head><meta name="description" content={description} key="description" /></Head>
				<SeoHead path={path} title="Noro Trakice" description={description} image="/images/shop/home/noro-trakice-product-image.jpg" type="product" jsonLd={productJsonLd(handle, 'Noro Trakice', '/images/shop/home/noro-trakice-product-image.jpg', description)} />
				<PdpTrakice />
			</>
		);
	}

	const cfg = PRODUCTS[handle]!;
	const description = cfg.introP || cfg.hero.sub || cfg.name;
	return (
		<>
			<PdpTitle name={cfg.name} />
			<Head><meta name="description" content={description} key="description" /></Head>
			<SeoHead path={path} title={cfg.name} description={description} image={cfg.image} type="product" jsonLd={productJsonLd(handle, cfg.name, cfg.image, description)} />
			<PdpProduct cfg={cfg} />
		</>
	);
}
