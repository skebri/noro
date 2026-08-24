import {useEffect, useState} from 'react';
import Head from 'next/head';
import {orderProducts} from '@/lib/products';
import NoroLayout from '@/components/noro/NoroLayout';
import ProductCard from '@/components/noro/ProductCard';
import IgFeed from '@/components/noro/sections/IgFeed';
import {useShop} from '@/lib/useShop';
import {SHOPLISTA_CONTENT} from '@/lib/shopListaContent';
import {CRM_PUBLIC_BASE} from '@/lib/env.public';

const HERO = '/images/shop/lista/bojkovic-noro-shop-stranica.jpg';
const LOGO = '/images/shop/lista/noro-logo-beli.svg';

export default function CollectionShop() {
	const [products, setProducts] = useState<any[]>([]);
	// Hero copy iz CRM resolve (shop_content('shop-lista')) sa 1:1 fallbackom.
	const shop = useShop();
	const c = shop?.content_shoplista;
	const hero = c?.hero || SHOPLISTA_CONTENT.hero;
	const seo = c?.seo || SHOPLISTA_CONTENT.seo;

	useEffect(() => {
		fetch(`${CRM_PUBLIC_BASE}/public/storefront/shop/catalog?slug=noro-rs&market=RS`, {cache: 'no-store'})
			.then(r => r.ok ? r.json() : null).then(d => setProducts(d?.products || [])).catch(() => {});
	}, []);

	const ordered = [...orderProducts(products.filter(p => p.type !== 'bundle')), ...orderProducts(products.filter(p => p.type === 'bundle'))];

	return (
		<NoroLayout>
			<Head>
				<title>{seo.title}</title>
				{/* Živo NEMA meta description na ovoj strani — pregazi homepage/_app
				    default preko istog key-a (prazan content). */}
				<meta name="description" content={seo.description || ''} key="description" />
				<link rel="canonical" href="https://noro.rs/collections/shop" />
			</Head>
			<section className="sh-hero">
				<div className="sh-hero-inner">
					<h2 className="sh-hero-title">{hero.title}<br/>{hero.titleLine2}</h2>
					<div className="sh-hero-line" />
					<div className="sh-hero-sub"><img src={LOGO} alt="Noro" /><span>{hero.subtitle}</span></div>
				</div>
			</section>

			<div className="sh-grid-wrap">
				<div className="sh-grid">
					{ordered.map(p => <ProductCard key={p.handle} p={p} />)}
				</div>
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
