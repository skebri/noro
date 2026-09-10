import {productHref} from './productHref';
import {SELLABLE_HANDLES, STATIC_CATALOG} from './products';

export type HeroDiscMode = 'packshot' | 'cover';
export type HeroMarket = 'RS' | 'EU';

export interface HeroDisc {
	handle: string;
	mode: HeroDiscMode;
	src: string;
	carouselSrc?: string;
	alt: string;
	tint?: 'a' | 'b' | 'c';
	href: string;
}

export interface HeroOrbitContent {
	anchor: HeroDisc;
	satellites: [HeroDisc, HeroDisc, HeroDisc, HeroDisc, HeroDisc];
	carousel: HeroDisc[];
	wordmark: {kind: 'svg'; src: string; label: string} | {kind: 'text'; text: string};
}

const getProduct = (handle: string) => STATIC_CATALOG.find(p => p.handle === handle)!;

const trakiceProduct = getProduct('noro-trakice-za-disanje');
const fokusProduct = getProduct('noro-fokus-bundle');
const dropsProduct = getProduct('noro-drops');
const earplugsProduct = getProduct('noro-earplugs');
const mouthTapeProduct = getProduct('noro-mouth-tape');
const sleepProduct = getProduct('noro-sleep-bundle');

function disc(product: (typeof STATIC_CATALOG)[number], index: number): HeroDisc {
	return {
		handle: product.handle,
		mode: 'cover',
		src: `/images/shop/hero/${product.handle}-512.webp`,
		carouselSrc: `/images/shop/hero/${product.handle}-1024.webp`,
		alt: product.title,
		tint: (['a', 'b', 'c'] as const)[index % 3],
		href: productHref(product.handle),
	};
}

const satelliteProducts = [
	fokusProduct,
	dropsProduct,
	earplugsProduct,
	mouthTapeProduct,
	sleepProduct,
];

// Carousel: anchor first, then all 8 sellable handles in SELLABLE_HANDLES order
const carouselProducts = SELLABLE_HANDLES.map(getProduct);

const content: HeroOrbitContent = {
	anchor: disc(trakiceProduct, 0),
	satellites: satelliteProducts.map((product, index) => disc(product, index + 1)) as HeroOrbitContent['satellites'],
	carousel: carouselProducts.map((product, index) => disc(product, index)),
	wordmark: {kind: 'svg', src: '/images/shop/global/noro-logo-boje.svg', label: 'Noro'},
};

/**
 * Market override seam. The current catalog uses the same sellable products and
 * local imagery for RS and EU, just as ProductGrid does. Do not fork that list
 * here or pull pricing, tracking, or remote image URLs into the hero contract.
 */
export function getHeroOrbitContent(_market: HeroMarket): HeroOrbitContent {
	return content;
}
