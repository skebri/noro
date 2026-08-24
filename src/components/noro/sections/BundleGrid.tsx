import {orderProducts, STATIC_CATALOG} from '@/lib/products';
import ProductCard from '@/components/noro/ProductCard';
import {useCatalog} from '@/lib/useCatalog';
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function BundleGrid() {
	const {products: catalog, status} = useCatalog();
	const title = useShop()?.content_home?.bundlesTitle || HOME_CONTENT.bundlesTitle;

	// The three bundles the live homepage shows (Ultra Focus is on the shop list only).
	const source = status === 'loading' ? STATIC_CATALOG : catalog;
	const bundles = orderProducts(source.filter((p: any) => (p.type === 'bundle' || p.isBundle) && p.handle !== 'noro-ultimate-focus-bundle'));

	return (
		<section className="bg">
			<div className="bg-header">
				<span className="bg-eyebrow">PAKETI &amp; UŠTEDA</span>
				<h2 className="bg-title">{title}</h2>
				<p className="bg-sub">Kombinuj proizvode za maksimalan efekat i ostvari značajnu uštedu.</p>
			</div>
			<div className="bg-grid">
				{bundles.map(p => (
					<ProductCard key={p.handle} p={p} variant="bundle" />
				))}
			</div>
			<style jsx>{`
				.bg {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					padding: var(--nn-space-16) var(--nn-gutter-desktop);
				}
				.bg-header {
					text-align: center;
					max-width: 640px;
					margin: 0 auto var(--nn-space-10);
				}
				.bg-eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-purple);
					display: block;
					margin-bottom: 8px;
				}
				.bg-title {
					font-family: var(--nn-font-display);
					font-size: 2.5rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.15;
					color: var(--nn-text-primary);
					margin: 0 0 10px;
				}
				.bg-sub {
					font-size: 1.0625rem;
					line-height: 1.5;
					color: var(--nn-text-secondary);
					margin: 0;
				}
				.bg-grid {
					display: grid;
					grid-template-columns: repeat(3, 1fr);
					gap: 32px;
				}
				@media (max-width: 900px) {
					.bg {
						padding: var(--nn-space-10) var(--nn-gutter-mobile);
					}
					.bg-header {
						text-align: left;
						margin-bottom: var(--nn-space-6);
					}
					.bg-title {
						font-size: 1.75rem;
					}
					.bg-grid {
						display: flex;
						overflow-x: auto;
						scroll-snap-type: x mandatory;
						gap: 16px;
						padding-bottom: 12px;
						scrollbar-width: none;
					}
					.bg-grid::-webkit-scrollbar {
						display: none;
					}
					.bg-grid :global(.nn-card) {
						flex: 0 0 75vw;
						scroll-snap-align: start;
					}
				}
			`}</style>
		</section>
	);
}
