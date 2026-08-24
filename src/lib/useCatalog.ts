import {useEffect, useState} from 'react';
import {shopCatalog} from './crmPublic';
import {isSellableHandle, STATIC_CATALOG} from './products';

// CRM katalog vraća Shopify CDN URL-ove slika; svih 8 kataloških slika je staged
// lokalno (public/images/shop/home). Mapiramo po imenu fajla — whitelist, da
// nepoznat CDN fajl nikad ne postane lokalni 404. (Hotlink cilj: 0 na homepage.)
const LOCAL_CATALOG_IMAGES = new Set([
	'noro-trakice-product-image.jpg', 'noro-mouth-tape-product-image.jpg',
	'noro-drops-slika_38b23d96-33ae-42de-8043-fc0183cbeea9.jpg', 'noro-earplugs-product.png',
	'sleep-bundle.jpg', 'noro-fokus.jpg', 'bundle2.jpg', 'bundle1.jpg',
]);

export function localizeCatalogImage(url?: string | null): string | undefined {
	if (!url) return url ?? undefined;
	const file = url.split('?')[0].split('/').pop() || '';
	return LOCAL_CATALOG_IMAGES.has(file) ? `/images/shop/home/${file}` : url;
}

export type CatalogStatus = 'loading' | 'live' | 'fallback';

// One in-flight fetch and one cached answer per page load: the homepage grid, the bundle grid
// and the cart drawer all read the catalog, and each used to issue its own request.
let cache: any[] | null = null;
let inflight: Promise<any[] | null> | null = null;

async function loadCatalog(): Promise<any[] | null> {
	const d = await shopCatalog();
	if (!d?.products) return null;
	// Only products the storefront can actually sell: a handle without a product page would
	// link a card to a 404. A CRM product that is not in `PRODUCTS` is reported by the sitemap
	// audit rather than silently listed.
	cache = (d.products as any[])
		.filter(p => isSellableHandle(p.handle))
		.map(p => ({...p, image: localizeCatalogImage(p.image)}));
	return cache;
}

/**
 * The catalog with CRM prices, falling back to the static catalog when the CRM cannot be
 * reached — so a CRM outage degrades to yesterday's prices rather than an empty shop.
 * `status` lets a page show a skeleton while the first answer is pending.
 */
export function useCatalog(): {products: any[]; status: CatalogStatus} {
	const [state, setState] = useState<{products: any[]; status: CatalogStatus}>(() =>
		cache ? {products: cache, status: 'live'} : {products: [], status: 'loading'},
	);
	useEffect(() => {
		if (cache) { setState({products: cache, status: 'live'}); return; }
		if (!inflight) inflight = loadCatalog().finally(() => { inflight = null; });
		let alive = true;
		inflight.then(products => {
			if (!alive) return;
			setState(products ? {products, status: 'live'} : {products: STATIC_CATALOG, status: 'fallback'});
		});
		return () => { alive = false; };
	}, []);
	return state;
}
