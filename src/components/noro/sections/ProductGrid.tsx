import {orderProducts, SHOP_ORDER} from '@/lib/products';
import ProductCard from '@/components/noro/ProductCard';
import {useCatalog} from '@/lib/useCatalog';

const STATIC_FALLBACK_PRODUCTS = [
	{
		handle: 'noro-trakice-za-disanje',
		title: 'Noro Trakice',
		image: '/images/shop/home/noro-trakice-product-image.jpg',
		price: 1990,
		compareAt: 2490,
		badge: '#1 BESTSELLER',
		proposition: 'Instant olakšanje disanja i 80% više kiseonika',
	},
	{
		handle: 'noro-mouth-tape',
		title: 'Noro Mouth Tape',
		image: '/images/shop/home/noro-mouth-tape-product-image.jpg',
		price: 1990,
		compareAt: 2500,
		badge: 'TOP IZBOR ZA SAN',
		proposition: 'Kvalitetan san, duboka REM faza i stop hrkanju',
	},
	{
		handle: 'noro-drops',
		title: 'Noro Drops',
		image: '/images/shop/home/noro-drops-slika_38b23d96-33ae-42de-8043-fc0183cbeea9.jpg',
		price: 1990,
		compareAt: 3000,
		badge: 'NOVA FORMULA',
		proposition: 'Instant fokus i bistriji um za 3 sekunde',
	},
	{
		handle: 'noro-earplugs',
		title: 'Noro Ear Plugs',
		image: '/images/shop/home/noro-earplugs-product.png',
		price: 2190,
		compareAt: 2500,
		badge: 'PREMIUM ZAŠTITA',
		proposition: 'Miran san i premium zaštita sluha (-25dB)',
	},
	{
		handle: 'noro-sleep-bundle',
		title: 'Noro Sleep Bundle',
		image: '/images/shop/home/sleep-bundle.jpg',
		price: 2690,
		compareAt: 5000,
		badge: 'UŠTEDI 46%',
		isBundle: true,
		proposition: 'Trakice za Nos + Mouth Tape za savršen san',
	},
	{
		handle: 'noro-fokus-bundle',
		title: 'Noro Fokus Bundle',
		image: '/images/shop/home/noro-fokus.jpg',
		price: 3490,
		compareAt: 5500,
		badge: 'UŠTEDI 36%',
		isBundle: true,
		proposition: 'Trakice za Nos + Noro Drops za fokus',
	},
	{
		handle: 'noro-deep-sleep-bundle',
		title: 'Deep Sleep Bundle',
		image: '/images/shop/home/bundle2.jpg',
		price: 4690,
		badge: 'KOMPLETAN SET',
		isBundle: true,
		proposition: 'Trakice + Mouth Tape + EarPlugs za regeneraciju',
	},
	{
		handle: 'noro-ultimate-focus-bundle',
		title: 'Ultra Focus Bundle',
		image: '/images/shop/home/bundle1.jpg',
		price: 4590,
		badge: 'ULTRA PAKET',
		isBundle: true,
		proposition: 'Trakice + Mouth Tape + Drops za ultra fokus',
	},
];

export default function ProductGrid() {
	const catalog = useCatalog();
	const products = catalog.length ? orderProducts(catalog) : STATIC_FALLBACK_PRODUCTS;

	return (
		<section className="pg">
			<div className="pg-header">
				<span className="pg-eyebrow">NAŠI PROIZVODI</span>
				<h2 className="pg-title">Izaberi proizvod za tvoj ritual</h2>
				<p className="pg-sub">
					Naučno dokazana rešenja za bolje disanje, kvalitetniji san i maksimalan dnevni fokus.
				</p>
			</div>
			<div className="pg-grid">
				{products.map(p => (
					<ProductCard key={p.handle} p={p} variant={p.isBundle || p.handle?.includes('bundle') ? 'bundle' : 'standard'} />
				))}
			</div>
			<style jsx>{`
				.pg {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.pg-header {
					text-align: center;
					max-width: 680px;
					margin: 0 auto var(--nn-space-10);
				}
				.pg-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}
				.pg-title {
					font-family: var(--nn-font-display);
					font-size: 2.5rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 12px;
				}
				.pg-sub {
					font-size: 1.0625rem;
					line-height: 1.55;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.pg-grid {
					display: grid;
					grid-template-columns: repeat(4, 1fr);
					gap: 28px;
				}
				@media (max-width: 1100px) {
					.pg-grid {
						grid-template-columns: repeat(2, 1fr);
						gap: 20px;
					}
				}
				@media (max-width: 900px) {
					.pg {
						padding: var(--nn-space-8) var(--nn-gutter-mobile);
					}
					.pg-header {
						margin-bottom: var(--nn-space-6);
						text-align: left;
					}
					.pg-title {
						font-size: 1.75rem;
					}
					.pg-sub {
						font-size: 0.9375rem;
					}
					.pg-grid {
						grid-template-columns: 1fr 1fr;
						gap: 12px;
					}
				}
			`}</style>
		</section>
	);
}
