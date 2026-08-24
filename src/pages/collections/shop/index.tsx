import {useEffect} from 'react';
import Head from 'next/head';
import {orderProducts} from '@/lib/products';
import NoroLayout from '@/components/noro/NoroLayout';
import ProductCard from '@/components/noro/ProductCard';
import IgFeed from '@/components/noro/sections/IgFeed';
import SeoHead from '@/components/shop/SeoHead';
import {useCatalog} from '@/lib/useCatalog';
import {useShop} from '@/lib/useShop';
import {track} from '@/lib/shopTrack';
import {SHOPLISTA_CONTENT} from '@/lib/shopListaContent';

const HERO = '/images/shop/lista/bojkovic-noro-shop-stranica.jpg';
const LOGO = '/images/shop/lista/noro-logo-beli.svg';

export default function CollectionShop() {
	// CRM catalog with the static catalog as the outage fallback (one source with the homepage
	// grid and the cart), and a skeleton while the first answer is pending.
	const {products, status} = useCatalog();
	// Hero copy iz CRM resolve (shop_content('shop-lista')) sa 1:1 fallbackom.
	const shop = useShop();
	const c = shop?.content_shoplista;
	const hero = c?.hero || SHOPLISTA_CONTENT.hero;
	const seo = c?.seo || SHOPLISTA_CONTENT.seo;

	const ordered = [...orderProducts(products.filter(p => p.type !== 'bundle')), ...orderProducts(products.filter(p => p.type === 'bundle'))];

	useEffect(() => {
		if (status === 'loading' || !ordered.length) return;
		track('view_collection', {list_name: 'Shop', currency: shop?.market?.currency ?? 'RSD', items: ordered.map(p => ({id: p.handle, name: p.title, price: p.price, quantity: 1}))});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [status]);

	return (
		<NoroLayout>
			<Head>
				<title>{seo.title}</title>
				{/* Živo NEMA meta description na ovoj strani — pregazi homepage/_app
				    default preko istog key-a (prazan content). */}
				<meta name="description" content={seo.description || ''} key="description" />
			</Head>
			<SeoHead path="/collections/shop" title={seo.title} description={seo.description || ''} />
			<section className="sh-hero">
				<div className="sh-hero-inner">
					<h1 className="sh-hero-title">{hero.title}<br/>{hero.titleLine2}</h1>
					<div className="sh-hero-line" />
					<div className="sh-hero-sub"><img src={LOGO} alt="Noro" /><span>{hero.subtitle}</span></div>
				</div>
			</section>

			<div className="sh-grid-wrap">
				{status === 'loading' && (
					<div className="sh-grid" aria-busy="true" aria-label="Učitavanje proizvoda">
						{Array.from({length: 8}).map((_, i) => <div className="sh-skel" key={i} />)}
					</div>
				)}
				{status !== 'loading' && ordered.length > 0 && (
					<div className="sh-grid">
						{ordered.map(p => <ProductCard key={p.handle} p={p} />)}
					</div>
				)}
				{status !== 'loading' && ordered.length === 0 && (
					<p className="sh-empty">Trenutno nema dostupnih proizvoda. Pokušaj ponovo za koji minut.</p>
				)}
			</div>

			<IgFeed shop />

			<style jsx>{`
				.sh-hero{position:relative;min-height:275px;display:flex;align-items:center;background:#000 center/cover no-repeat;background-image:linear-gradient(rgba(0,0,0,.3),rgba(0,0,0,.3)),url(${HERO})}
				.sh-hero-inner{max-width:1128px;margin:0 auto;width:100%;padding:0 40px;color:#f4f4f4}
				.sh-hero-title{font-size:25px;font-weight:700;line-height:1.15;margin:0;letter-spacing:-.01em;color:#f4f4f4}
				.sh-hero-line{width:280px;max-width:74vw;height:2px;background:#fff;margin:20px 0 16px}
				.sh-hero-sub{display:flex;align-items:center;gap:12px;flex-wrap:nowrap}
				.sh-hero-sub img{height:20px;width:auto;flex:none}
				.sh-hero-sub span{font-weight:400;font-size:14px;white-space:nowrap;color:#f4f4f4}
				.sh-grid-wrap{max-width:1128px;margin:0 auto;padding:28px 16px 60px}
				.sh-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
				.sh-skel{aspect-ratio:3/4;border-radius:16px;background:linear-gradient(90deg,#f1f1f1 25%,#e6e6e6 50%,#f1f1f1 75%);background-size:200% 100%;animation:sh-shimmer 1.4s infinite}
				.sh-empty{text-align:center;color:#666;padding:40px 16px}
				@keyframes sh-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}
				@media(min-width:901px){
					.sh-hero{min-height:340px}
					.sh-hero-inner{padding:0 40px}
					.sh-hero-title{font-size:40px;line-height:52px}
					.sh-hero-line{width:460px;max-width:60%;margin:22px 0 16px}
					.sh-hero-sub{gap:16px}
					.sh-hero-sub img{height:26px}
					.sh-hero-sub span{font-size:20px}
					.sh-grid-wrap{padding:56px 0 80px}
					.sh-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:30px}
				}
			`}</style>
		</NoroLayout>
	);
}
