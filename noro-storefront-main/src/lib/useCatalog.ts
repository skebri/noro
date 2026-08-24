import {useEffect, useState} from 'react';
import {CRM_PUBLIC_BASE} from './crmPublic';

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

// Shared client-side catalog fetch (products with prices from CRM).
export function useCatalog() {
	const [products, setProducts] = useState<any[]>([]);
	useEffect(() => {
		fetch(`${CRM_PUBLIC_BASE}/public/storefront/shop/catalog?slug=noro-rs&market=RS`, {cache: 'no-store'})
			.then(r => r.ok ? r.json() : null)
			.then(d => setProducts((d?.products || []).map((p: any) => ({...p, image: localizeCatalogImage(p.image)}))))
			.catch(() => {});
	}, []);
	return products;
}
