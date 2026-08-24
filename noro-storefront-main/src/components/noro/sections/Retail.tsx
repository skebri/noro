// Baner kolaž — na desktopu jedna kompozitna slika (zanos/disanje/drops, h~648).
// Na mobilnom (≤900px) baner NE postoji; umesto njega dve slikovne sekcije kao na
// živom: render-3d.webp (h~403, transparent) + featured-telefon (h~681, full-bleed).
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

export default function Retail() {
	const c = useShop()?.content_home?.banner || HOME_CONTENT.banner;
	return (
		<section className="rt">
			<div className="rt-desk">
				<img src={c.imgDesktop} alt="2000+ maloprodaja — Noro" />
			</div>
			<div className="rt-mob rt-mob-render">
				<img src={c.imgMobileRender} alt="Noro trakica — 3D prikaz" loading="lazy" />
			</div>
			<div className="rt-mob rt-mob-featured">
				<img src={c.imgMobileFeatured} alt="2000+ maloprodaja — Noro" loading="lazy" />
			</div>
			<style jsx>{`
				.rt-desk{max-width:1200px;margin:0 auto;padding:40px}
				@media(min-width:901px){.rt-desk{max-width:none;width:80%;padding:40px 0}}
				.rt-desk img{width:100%;height:auto;border-radius:18px;display:block}
				.rt-mob{display:none}
				@media(max-width:900px){
					.rt-desk{display:none}
					.rt-mob{display:block}
					.rt-mob img{width:100%;height:auto;display:block}
					.rt-mob-render{padding:14px 0}
					.rt-mob-render img{max-height:375px;object-fit:contain}
					.rt-mob-featured{background:#fff}
				}
			`}</style>
		</section>
	);
}
