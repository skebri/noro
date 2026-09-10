// @noro.rs — auto-marquee kao na live (90px/s, kartice 285×404, gap 15).
//
// VARIJANTE (scope!):
//  - default (LP template + CMS): NEPROMENJEN render — stari redosled, CDN slike.
//    LP mora ostati identičan (gate lp-check).
//  - shop (homepage): živi DOM redosled (kreće od djina-dzinovic), lokalne slike,
//    naslov 700/39px/#161616, gap 20, mob kartica ~185 (sekcija ~386).
//  - `imgs` (PDP-ovi): eksplicitna lokalna lista (asset-config); LP/CMS default
//    (bez propova) ostaje NEPROMENJEN.
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

const CDN = 'https://noro.rs/cdn/shop/files/';
const LEGACY_IMAGES = [
	'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
	'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-marko-bojkovic.jpg',
	'noro-zogom-slika.jpg', 'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
	'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
].map(f => CDN + f);

export default function IgFeed({shop = false, imgs, live = false}: {shop?: boolean; imgs?: string[]; live?: boolean}) {
	const c = useShop()?.content_home?.igFeed || HOME_CONTENT.igFeed;
	const images = imgs && imgs.length ? imgs : (shop ? c.images : LEGACY_IMAGES);
	const title = shop ? c.title : '@noro.rs';
	const loop = [...images, ...images];
	// `live` = CMS-strane parity (H2 700/39px/#161616, mob 190x269) BEZ dodira u
	// default (`<IgFeed/>`) koji LP šablon i dalje koristi — LP render ostaje netaknut.
	return (
		<section className={`ig ${shop ? 'ig-shop' : ''} ${live ? 'ig-live' : ''}`}>
			<h2 className="ig-h">{title}</h2>
			<div className="ig-mask">
				<div className="ig-track">
					{loop.map((img, i) => (
						<a className="ig-card" key={i} href="https://www.instagram.com/noro.rs" target="_blank" rel="noreferrer" tabIndex={i < images.length ? 0 : -1}>
							<img src={img} alt={i < images.length ? '@noro.rs' : ''} width={285} height={404} loading="lazy" decoding="async" />
						</a>
					))}
				</div>
			</div>
			<style jsx>{`
				.ig{padding:56px 0 64px;overflow:hidden}
				.ig-h{text-align:center;font-size:2.4rem;font-weight:800;margin:0 0 32px;color:#121212}
				.ig-mask{width:100%;overflow:hidden}
				.ig-track{display:flex;width:max-content;animation:ig-scroll 50s linear infinite;will-change:transform}
				.ig-card{flex:0 0 auto;width:285px;aspect-ratio:285/404;border-radius:16px;overflow:hidden;background:#f4f4f4;margin-right:15px}
				.ig-card :global(img){width:100%;height:100%;object-fit:cover;display:block}
				@keyframes ig-scroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}
				@media(prefers-reduced-motion:reduce){.ig-track{animation:none}}
				.ig-shop{padding:48px 0 52px}
				.ig-shop .ig-h{font-size:39px;font-weight:700;color:#161616}
				.ig-shop .ig-card{margin-right:20px}
				.ig-live .ig-h{font-size:39px;font-weight:700;color:#161616}
				@media(max-width:900px){
					.ig{padding:36px 0 44px}.ig-h{font-size:1.7rem}.ig-card{width:200px;margin-right:10px}.ig-track{animation-duration:35s}
					.ig-shop{padding:28px 0 40px}
					.ig-shop .ig-h{font-size:1.7rem;margin-bottom:20px}
					.ig-shop .ig-card{width:186px;margin-right:12px}
					.ig-live .ig-h{font-size:1.7rem}
					.ig-live .ig-card{width:190px;aspect-ratio:190/269;margin-right:12px}
				}
			`}</style>
		</section>
	);
}
