import Head from 'next/head';
import NoroLayout from '@/components/noro/NoroLayout';
import Hero from '@/components/noro/sections/Hero';
import TopChoice from '@/components/noro/sections/TopChoice';
import ProductGrid from '@/components/noro/sections/ProductGrid';
import RoutinesSection from '@/components/noro/sections/RoutinesSection';
import Retail from '@/components/noro/sections/Retail';
import Problems from '@/components/noro/sections/Problems';
import Benefits from '@/components/noro/sections/Benefits';
import BundleGrid from '@/components/noro/sections/BundleGrid';
import VideoCarousel from '@/components/noro/sections/VideoCarousel';
import WhyLove from '@/components/noro/sections/WhyLove';
import Reviews from '@/components/noro/sections/Reviews';
import IgFeed from '@/components/noro/sections/IgFeed';
import Faq from '@/components/noro/sections/Faq';
import {HOME_CONTENT} from '@/lib/homeContent';
import {useShop} from '@/lib/useShop';
import SeoHead, {STOREFRONT_ORIGIN} from '@/components/shop/SeoHead';

export default function NoroHome() {
	const seo = useShop()?.content_home?.seo || HOME_CONTENT.seo;
	return (
		<>
			<Head>
				<title>{seo.title}</title>
				<meta name="description" content={seo.description} key="description" />
			</Head>
			<SeoHead
				path="/"
				title={seo.title}
				description={seo.description}
				jsonLd={[
					{'@context': 'https://schema.org', '@type': 'Organization', name: 'Noro', url: STOREFRONT_ORIGIN, logo: `${STOREFRONT_ORIGIN}/images/shop/global/noro-logo-boje.svg`, email: 'podrska@noro.rs', sameAs: ['https://www.instagram.com/noro.rs', 'https://www.tiktok.com/@noro.rs', 'https://www.youtube.com/@Noro.trakice']},
					{'@context': 'https://schema.org', '@type': 'WebSite', name: 'Noro Srbija', url: STOREFRONT_ORIGIN},
				]}
			/>
			<NoroLayout>
				<Hero />
				<TopChoice />
				<ProductGrid />
				<RoutinesSection />
				<Problems />
				<Benefits />
				<BundleGrid />
				<VideoCarousel />
				<WhyLove />
				<Reviews />
				<Retail />
				<IgFeed shop />
				<Faq />
			</NoroLayout>
		</>
	);
}
