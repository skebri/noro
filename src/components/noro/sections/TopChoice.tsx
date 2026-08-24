// Marquee "#1 IZBOR NAJBOLJIH" — svaka stavka je gotova PNG sličica
// (avatar + ime + badge, 619×150 → prikaz 48px visine). Bez pauze na hover.
//
// DVE VARIJANTE (scope!):
//  - bare (LP LookAtProduct + PDP-ovi): NEPROMENJEN render — 16 CDN stavki,
//    plava pozadina. LP mora ostati identičan (gate lp-check).
//  - shop/homepage (default): 1:1 sa živim — tačno 10 lokalnih slika, bg #fafafa,
//    visina ~205 desk / ~163 mob; sadržaj iz content_home.topChoice (misija B).
import {useShop} from '@/lib/useShop';
import {HOME_CONTENT} from '@/lib/homeContent';

const CDN = 'https://noro.rs/cdn/shop/files/';
const BARE_ITEMS = [
	'4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png',
	'4389.png', '4399.png', '4397.png', '4396.png', '484917998.png', '484917997.png', '484917995.png', '4395.png',
].map(f => CDN + f);

// `items` (opciono, samo za bare varijantu): PDP prosleđuje svoju živu listu
// avatara (lokalne putanje). LP LookAtProduct zove <TopChoice bare /> BEZ items
// → ostaje na BARE_ITEMS (LP identičan, gate lp-check).
export default function TopChoice({bare = false, items: itemsProp}: {bare?: boolean; items?: string[]}) {
	const c = useShop()?.content_home?.topChoice || HOME_CONTENT.topChoice;
	const items = bare ? (itemsProp && itemsProp.length ? itemsProp : BARE_ITEMS) : c.items;
	const loop = [...items, ...items];
	return (
		<section className={`tc ${bare ? 'tc-bare' : 'tc-shop'}`}>
			{!bare && <h2 className="tc-h">{c.title}</h2>}
			<div className="tc-mask">
				<div className="tc-track">
					{loop.map((src, i) => (
						<img className="tc-item" key={i} src={src} alt="" width={619} height={150} loading="lazy" />
					))}
				</div>
			</div>
			<style jsx>{`
				.tc{padding:48px 0 40px;overflow:hidden}
				.tc-bare{padding:40px 0;background:rgba(3,98,154,.1)}
				.tc-bare .tc-item{margin-right:20px}
				.tc-shop{background:#fafafa;padding:40px 0 44px}
				/* 10 stavki × 232px = 2320px po ciklusu → 46.4s zadržava živu brzinu ~50px/s */
				.tc-shop .tc-track{animation-duration:46.4s}
				.tc-h{text-align:center;font-size:1.75rem;font-weight:700;margin:0 0 36px;color:#2e2e2e}
				.tc-mask{position:relative;width:100%;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent);mask-image:linear-gradient(90deg,transparent,#000 6%,#000 94%,transparent)}
				.tc-track{display:flex;align-items:center;width:max-content;animation:tc-scroll 35.2s linear infinite;will-change:transform}
				/* Fiksna širina stavke (619:150 @ h48 = 198px) — širina trake je stabilna
				   i pre nego što se slike učitaju, pa animacija ne "poskakuje" */
				.tc-item{height:48px;width:198px;object-fit:contain;flex:0 0 auto;margin-right:34px}
				@keyframes tc-scroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}
				@media(max-width:900px){
					.tc-h{font-size:1.5rem}
					.tc-item{height:40px;width:165px;margin-right:16px}
					.tc-shop{padding:30px 0 40px}
					.tc-shop .tc-h{margin-bottom:28px}
				}
			`}</style>
		</section>
	);
}
