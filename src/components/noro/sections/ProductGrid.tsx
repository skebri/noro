import {orderProducts, STATIC_CATALOG} from '@/lib/products';
import ProductCard from '@/components/noro/ProductCard';
import {useCatalog} from '@/lib/useCatalog';

export default function ProductGrid() {
	// CRM prices when available, the static catalog otherwise — one source (lib/products) for
	// the homepage grid, the shop list and the cart, so a card can never disagree with its PDP.
	const {products: catalog, status} = useCatalog();
	const products = status === 'loading' ? STATIC_CATALOG : orderProducts(catalog);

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
