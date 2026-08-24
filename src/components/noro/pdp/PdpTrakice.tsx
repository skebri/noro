// Noro Trakice — product landing page (1:1 sa noro.rs PDP-om).
// Copy je CRM-editabilan (useShop()?.content_pdp_trakice → fallback PDP_TRAKICE_CONTENT);
// namerne greške sa živog („Performanse", mob „Eleminišu", „kojioji", „labaratorijski",
// „Očisti se nos", trailing razmaci) se PRENOSE 1:1. Cene su server-authoritative
// (mergeServerPricing / price-cart); VARIANTS je fallback seed.
// Svi asseti lokalni: /images/shop/pdp-trakice/*.
import {useEffect, useState} from 'react';
import {useCart} from '@/lib/cart';
import {useShop} from '@/lib/useShop';
import {mergeServerPricing, TRAKICE_VARIANTS} from '@/lib/products';
import {shopProduct} from '@/lib/crmPublic';
import {formatAmount as money} from '@/modules/pricing';
import {trackAddedToCart, trackViewedProduct} from '@/lib/shopTrack';
import {PDP_TRAKICE_CONTENT} from '@/lib/pdpTrakiceContent';
import NoroLayout from '@/components/noro/NoroLayout';
import TopChoice from '@/components/noro/sections/TopChoice';
import TrustBar from '@/components/noro/sections/TrustBar';
import VideoCarousel from '@/components/noro/sections/VideoCarousel';
import Reviews from '@/components/noro/sections/Reviews';
import Faq from '@/components/noro/sections/Faq';
import IgFeed from '@/components/noro/sections/IgFeed';

const IMG = '/images/shop/pdp-trakice/';
const HANDLE = 'noro-trakice-za-disanje';

// Cene su server-authoritative; TRAKICE_VARIANTS (lib/products) je fallback i seed za
// mergeServerPricing, deljen sa korpom i statičkim katalogom. PRIKAZ ide iz content.buy.options.
const VARIANTS = TRAKICE_VARIANTS;

// Jedna bundle sličica po opciji (živi buy-box).
const OPT_THUMBS = [IMG + 'Kaching-Bundles-trakice1_300x300.webp', IMG + 'Kaching-Bundles-trakice2_300x300.webp', IMG + 'Kaching-Bundles-trakice3_300x300.webp'];
const CART_IMG = OPT_THUMBS[0];

// Živi marquee: 11 avatara (lokalne putanje) u živom redosledu (sections-desk i=4).
const MARQUEE = ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png', '4399.png', '4397.png'].map(f => IMG + f);

// Shared with the homepage (homeContent.whyLove), so both live in /videos
// rather than being duplicated under each page's image folder.
const BS_VIDEO = '/videos/hero-trakice.mp4';
const WL_VIDEO = '/videos/noro-why-love.mp4';

// @noro.rs UGC set — 14 lokalnih slika (živi DOM redosled; samo suffiksni
// marko-bojkovic, bez duplikata bez suffiksa).
const IG_IMGS = [
	'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
	'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
	'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-zogom-slika.jpg',
	'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
].map(f => IMG + f);

// SVG outline cart ikona (beli stroke) — buy-box i sticky.
const CartIcon = () => (
	<svg className="cart-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" />
		<path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
	</svg>
);

// Custom play overlay (bez native kontrola do klika — kao živo).
function WlpVideo({poster, className}: {poster: string; className?: string}) {
	const [playing, setPlaying] = useState(false);
	return (
		<div className={`wlp-vid ${className || ''}`}>
			<video src={WL_VIDEO} poster={poster} playsInline preload="none" controls={playing}
				onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
			{!playing && (
				<button className="wlp-play" aria-label="Pusti video" onClick={e => {
					const vid = (e.currentTarget.previousElementSibling as HTMLVideoElement);
					vid.play(); setPlaying(true);
				}}>
					<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
				</button>
			)}
		</div>
	);
}

export default function PdpTrakice() {
	const cart = useCart();
	const [sel, setSel] = useState(0);
	const [server, setServer] = useState<any>(null);
	const c = useShop()?.content_pdp_trakice || PDP_TRAKICE_CONTENT;
	const shop = useShop();
	const variants = mergeServerPricing(VARIANTS, server, shop?.market?.free_shipping_threshold ?? null);
	const v = variants[Math.min(sel, variants.length - 1)];
	const opts = c.buy.options;

	useEffect(() => {
		let on = true;
		shopProduct({handle: HANDLE})
			.then(d => {
				if (!on) return;
				if (d?.product) setServer(d.product);
				const shown = mergeServerPricing(VARIANTS, d?.product ?? null)[0]!;
				trackViewedProduct({handle: HANDLE, name: 'Noro Trakice', price: shown.price, compareAt: shown.compare ?? null, image: CART_IMG});
			})
			.catch(() => {});
		return () => {on = false;};
	}, []);

	// Pack selection = qty × product; server ceni tačan-qty tier pri intake-u. Linija nosi
	// citiranu cenu paketa i tabelu ponuda, pa korpa može da menja količinu samo između ponuda.
	const addToCart = () => {
		const title = opts[Math.min(sel, opts.length - 1)].title;
		const added = {
			handle: HANDLE, title: 'Noro Trakice', image: CART_IMG, variantId: null, variantName: title, qty: v.pack,
			quoted: v.price, compareAt: v.compare != null ? v.compare / v.pack : null, type: 'simple',
			offer: {pack: v.pack, tiers: variants.map((t, i) => ({qty: t.pack, price: t.price, compare: t.compare ?? null, label: opts[Math.min(i, opts.length - 1)]?.title ?? t.title}))},
		};
		cart.add(added);
		trackAddedToCart(added, {lines: [...cart.lines, added], subtotal: cart.subtotal + v.price});
	};
	const scrollToBuy = (e: React.MouseEvent) => {
		e.preventDefault();
		document.getElementById('izaberite')?.scrollIntoView({behavior: 'smooth', block: 'center'});
	};

	return (
		<NoroLayout>
			<div className="pdp">
				{/* HERO */}
				<section className="hero">
					<div className="hero-text">
						<span className="hero-badge">{c.hero.badge}</span>
						<h1 className="hero-title">{c.hero.titleLine1}<br/>{c.hero.titleLine2}</h1>
						<p className="hero-p">{c.hero.sub1}<br/><b>Nema više</b> zapušenog nosa, hrkanja i pospanosti. <b>Jedino prirodno, instant</b> olakšanje za disanje.</p>
						<a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple hero-cta">{c.hero.cta}</a>
						<div className="hero-trust">
							<div className="ht"><span className="ht-ic"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9zm3 4a1.6 1.6 0 0 1 .9 2.9V19a.9.9 0 0 1-1.8 0v-2.1A1.6 1.6 0 0 1 12 14z"/></svg></span><span>{c.hero.chips[0]}</span></div>
							<div className="ht"><span className="ht-ic"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2h2.6a2 2 0 0 1 1.6.8l2.4 3.2a2 2 0 0 1 .4 1.2V16a2 2 0 0 1-2 2h-1.1a2.9 2.9 0 0 1-5.8 0h-3.2a2.9 2.9 0 0 1-5.8 0H4a2 2 0 0 1-2-2V6zm15 4v3h4l-.1-.4-2.3-3-.2-.1H17zm-9.9 8.5a1.4 1.4 0 1 0 0-.1zm9 0a1.4 1.4 0 1 0 0-.1z"/></svg></span><span>{c.hero.chips[1]}</span></div>
							<div className="ht"><span className="ht-ic"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm8 1a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 17 12zM2 19.2C2 15.8 5 14 9 14s7 1.8 7 5.2V21H2v-1.8zm15.5-3.9c2.6.3 4.5 1.7 4.5 4V21h-4v-2.2c0-1.4-.5-2.6-1.4-3.5.3 0 .6-.1.9 0z"/></svg></span><span>{c.hero.chips[2]}</span></div>
						</div>
					</div>
					<div className="hero-card">
						<picture>
							<source media="(max-width:900px)" srcSet={IMG + 'noro-trakice-za-nos-hero_26ffea45-50de-48d1-9e2f-88b68a092533.jpg'} />
							<img className="hc-photo" src={IMG + 'noro-trakice-za-nos-hero.jpg'} alt="Noro Trakice za Nos" width={533} height={533} />
						</picture>
					</div>
				</section>

				{/* MARQUEE (deljen, 11 živih avatara) */}
				<TopChoice bare items={MARQUEE} />

				{/* REVOLUCIJA */}
				<section className="revo">
					<h2>{c.revo.title}</h2>
					<p>{c.revo.sub}</p>
				</section>

				{/* KAKO RADE + PROBLEMI/REŠENJE */}
				<section className="two">
					<div className="two-text">
						<h2 className="h-split"><span className="purple">{c.kakoRade.titlePurple}</span> {c.kakoRade.titleDark}</h2>
						<p><span className="only-d">{c.kakoRade.bodyDesk}</span><span className="only-m">{c.kakoRade.bodyMob}</span></p>
						<a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple btn-lg">{c.kakoRade.cta}</a>
					</div>
					<div className="two-media">
						<img src={IMG + 'resenje-sa-noro-trakciama.jpg'} alt="Problemi i rešenje sa Noro trakicama" width={816} height={612} style={{width: '100%', height: 'auto', borderRadius: 22, display: 'block'}} />
					</div>
				</section>

				{/* BREATHESKIN */}
				<section className="two">
					<div className="two-media bs-media">
						<video src={BS_VIDEO} autoPlay muted loop playsInline style={{width: '100%', height: 'auto', borderRadius: 18, display: 'block'}} />
					</div>
					<div className="two-text">
						<h2 className="h-split"><span className="purple">{c.breatheskin.titlePurple}</span> {c.breatheskin.titleDark}</h2>
						<ul className="bs-list">
							{c.breatheskin.bullets.map((b, i) => (
								<li key={i}><b>{b.pre}</b>{'restMob' in b && b.restMob ? (<><span className="only-d">{b.rest}</span><span className="only-m">{b.restMob}</span></>) : b.rest}</li>
							))}
						</ul>
						<a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple btn-lg"><span className="only-d">{c.breatheskin.ctaDesk}</span><span className="only-m">{c.breatheskin.ctaMob}</span></a>
					</div>
				</section>

				{/* INSTANT REZULTAT */}
				<section className="two">
					<div className="two-text">
						<span className="ir-eyebrow">{c.instant.eyebrow}</span>
						<h2 className="ir-h">{c.instant.title}</h2>
						<p>Mnogi misle da su trakice za nos <b>samo za ljude koji imaju devijaciju</b> ili neki drugi problem, ali posle stotine ispitanika smo došli do zaključka da <b>čak iako nemate specifičan problem</b>, NORO će vam olakšati život.</p>
						<a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple btn-lg"><span className="only-d">{c.instant.ctaDesk}</span><span className="only-m">{c.instant.ctaMob}</span></a>
					</div>
					<div className="two-media">
						<img src={IMG + 'zasto-bas-noro-trakice.jpg'} alt="Zašto izabrati Noro trakice za nos" width={816} height={612} style={{width: '100%', height: 'auto', borderRadius: 18, display: 'block'}} />
					</div>
				</section>

				{/* TRUST BAR (deljen sa početnom) */}
				<TrustBar />

				{/* KAKO SE KORISTE (composite ostaje i na mobilnom — probe potvrdio) */}
				<section className="two">
					<div className="two-text">
						<h2 className="ir-h">{c.steps.title}</h2>
						<div className="steps">
							{c.steps.items.map(s => (
								<div className="step" key={s.n}>
									<div className="step-h"><span className="step-n">{s.n}</span> {s.t}</div>
									<p>{'dMob' in s && s.dMob ? (<><span className="only-d">{s.d}</span><span className="only-m">{s.dMob}</span></>) : s.d}</p>
								</div>
							))}
						</div>
					</div>
					<div className="two-media">
						<img src={IMG + 'zasto-noro.jpg'} alt="+80% Više Kiseonika — skoro nevidljive" width={1080} height={1080} style={{width: '100%', height: 'auto', borderRadius: 18, display: 'block'}} />
					</div>
				</section>

				{/* VIDEO */}
				<VideoCarousel />
				<div className="center-cta"><a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple btn-lg">{c.videoCta}</a></div>

				{/* ZAŠTO LJUDI VOLE — DESKTOP (siva kartica); skriveno @≤900px */}
				<section className="wlp wlp-desk">
					<h2 className="wlp-h">{c.wlp.title}</h2>
					<div className="wlp-grid">
						<WlpVideo poster={IMG + 'thumbnail-noro-marko-dimitrijevic.png'} />
						<div className="wlp-list">
							{c.wlp.why.map(w => <div className="wlp-item" key={w}><span className="wlp-check">✓</span><span>{w}</span></div>)}
						</div>
						<img className="wlp-phone" src={IMG + 'benefiti-noro-trakica.jpg'} alt="Noro Trakice benefiti" loading="lazy" width={545} height={545} />
					</div>
				</section>

				{/* UTISCI (desk: cela površina ljubičasta; mob: transparentno) */}
				<Reviews surface="purple" imgs={c.utisci.cards} eyebrow={c.utisci.eyebrow} title={c.utisci.title} cta={c.utisci.cta} ctaHref={c.utisci.ctaHref} />

				{/* ZAŠTO LJUDI VOLE — MOBILNI (crna sekcija); skriveno @>900px, POSLE Utisaka */}
				<section className="wlp-mob">
					<h2 className="wlpm-h">{c.wlp.title}</h2>
					<img className="wlpm-luna" src={IMG + 'noro-trakice-luna.jpg'} alt="Noro Trakice" loading="lazy" width={640} height={640} />
					<WlpVideo poster={IMG + 'thumbnail-noro-marko-dimitrijevic.png'} className="wlpm-vid" />
					<div className="wlpm-list">
						{c.wlp.whyMob.map(w => <div className="wlpm-item" key={w}><span className="wlpm-check">✓</span><span>{w}</span></div>)}
					</div>
					<a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple btn-lg wlpm-cta">{c.wlp.ctaMob}</a>
				</section>

				{/* IZABERITE OPCIJU */}
				<section className="buy" id="izaberite">
					<div className="buy-box">
						<h2 className="buy-h">{c.buy.title}</h2>
						<div role="radiogroup" aria-label={c.buy.title}>
						{variants.map((opt, i) => {
							const label = opts[Math.min(i, opts.length - 1)];
							return (
								<div
									key={opt.pack}
									className={`opt ${i === sel ? 'on' : ''}`}
									role="radio"
									aria-checked={i === sel}
									tabIndex={i === sel ? 0 : -1}
									onClick={() => setSel(i)}
									onKeyDown={e => {
										if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); setSel(i); }
										if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { e.preventDefault(); setSel(Math.min(i + 1, variants.length - 1)); }
										if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); setSel(Math.max(i - 1, 0)); }
									}}
								>
									{label.ribbon && <span className="opt-ribbon">{label.ribbon}<span className="opt-ribbon-fold" /></span>}
									<div className="opt-thumb"><img src={OPT_THUMBS[Math.min(i, OPT_THUMBS.length - 1)]} alt="" width={56} height={56} /></div>
									<div className="opt-mid">
										<div className="opt-titrow"><span className="opt-title">{label.title}</span><span className="opt-badge">{label.badge}</span></div>
										<div className="opt-ship">{label.ship}</div>
									</div>
									<div className="opt-price">
										<div className="opt-now">{money(opt.price)}</div>
										{opt.compare != null && <div className="opt-was">{money(opt.compare)}</div>}
									</div>
								</div>
							);
						})}
						</div>
						<button className="btn-buy" onClick={addToCart}>{c.buy.cta} <CartIcon /></button>
					</div>
				</section>

				{/* IG (lokalni set, 14 slika) */}
				<IgFeed imgs={IG_IMGS} />

				{/* FAQ (posle IgFeed) */}
				<Faq title={c.faq.title} sub={c.faq.sub} items={c.faq.items} />

				{/* STICKY ATC (mobilni) */}
				<div className="sticky-atc">
					<div className="sa-info"><div className="sa-title">{c.sticky.title}</div><div className="sa-prices">{v.compare != null && <span className="sa-was">{money(v.compare)}</span>} <span className="sa-now">{money(v.price)}</span></div></div>
					<button className="sa-btn" onClick={addToCart}>{c.sticky.cta}</button>
				</div>
			</div>

			<style jsx>{`
				.pdp{color:#121212}
				.btn{display:inline-block;text-align:center;font-weight:600;letter-spacing:.01em;border:0;cursor:pointer;border-radius:10px;padding:11px 16px;font-size:16px}
				.btn-purple{background:#7f4099;color:#fff}
				.btn-purple:hover{filter:brightness(1.07)}
				.btn-lg{font-size:18px}
				.center-cta{text-align:center;margin:-10px 0 10px}
				.only-m{display:none}

				/* HERO */
				.hero{max-width:1200px;margin:0 auto;padding:40px 40px 20px;display:grid;grid-template-columns:1.35fr 1fr;gap:48px;align-items:center;background:rgba(3,98,154,.10)}
				@media(min-width:901px){.hero{max-width:none;width:100%;padding:40px calc((100% - 80%)/2) 20px;box-sizing:border-box}}
				.hero-badge{display:inline-block;background:#7f4099;color:#fff;font-weight:700;font-size:.875rem;padding:6px 16px;border-radius:30px}
				.hero-title{font-size:45px;font-weight:900;line-height:1.1;color:#151515;margin:16px 0 12px;letter-spacing:-.01em}
				.hero-p{font-size:15px;color:#222;margin:0 0 24px;line-height:1.8}
				.hero-cta{margin-bottom:28px}
				.hero-trust{display:flex;gap:14px;background:rgba(3,98,154,.1);border-radius:15px;padding:16px}
				.ht{flex:1;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;font-weight:700;font-size:16px;color:#2e2e2e}
				.ht-ic{width:40px;height:40px;color:#2e2e2e}
				.ht-ic :global(svg){width:100%;height:100%}
				.hero-card{position:relative;display:flex;justify-content:center;align-items:center}
				.hero-card :global(.hc-photo){width:316px;max-width:100%;height:auto;border-radius:14px;display:block}

				/* REVOLUCIJA */
				.revo{text-align:center;max-width:760px;margin:0 auto;padding:54px 24px 20px}
				.revo h2{font-size:30px;font-weight:400;color:#161616;margin:0 0 10px}
				.revo p{font-size:1.15rem;font-weight:700;color:#222;margin:0}

				/* TWO-COLUMN */
				.two{max-width:1200px;margin:0 auto;padding:40px;display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center}
				@media(min-width:901px){.two{max-width:none;width:80%;padding:40px 0}}
				.two-text h2{margin:0 0 16px}
				.two-text p{font-size:.95rem;color:#2e2e2e;line-height:1.6;margin:0 0 22px}
				.h-split{font-size:50px;font-weight:700;line-height:1.08;color:#151515}
				.h-split .purple{color:#7f4099}
				.purple{color:#7f4099}
				.two-media{width:100%}

				/* ZAŠTO LJUDI VOLE (DESKTOP — siva kartica) */
				.wlp{max-width:1200px;margin:0 auto;padding:40px}
				@media(min-width:901px){.wlp{max-width:none;width:80%;padding:40px 0}}
				.wlp-h{text-align:center;font-size:45px;font-weight:700;color:#151515;margin:0 0 34px}
				.wlp-grid{display:grid;grid-template-columns:1fr 1.05fr 1fr;gap:24px;align-items:center;background:#f4f4f4;border-radius:24px;padding:24px}
				.wlp-vid{position:relative;width:100%;aspect-ratio:1;border-radius:18px;overflow:hidden;background:#000}
				.wlp-vid :global(video){width:100%;height:100%;object-fit:cover;display:block}
				.wlp-play{position:absolute;inset:0;margin:auto;width:64px;height:64px;border-radius:50%;background:rgba(255,255,255,.92);border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#7f4099}
				.wlp-play :global(svg){width:30px;height:30px;margin-left:3px}
				.wlp-list{display:flex;flex-direction:column;gap:14px;background:#fff;border-radius:18px;padding:22px}
				.wlp-item{display:flex;align-items:center;gap:12px;font-weight:700;font-size:20px}
				.wlp-check{flex:none;width:28px;height:28px;border-radius:50%;background:#7f4099;color:#fff;display:flex;align-items:center;justify-content:center;font-size:.9rem}
				.wlp-phone{width:100%;height:auto;border-radius:18px;display:block}

				/* ZAŠTO LJUDI VOLE (MOBILNI — crna sekcija) */
				.wlp-mob{display:none;background:#000;padding:40px 18px;text-align:center}
				.wlpm-h{color:#fff;font-size:1.7rem;font-weight:700;margin:0 0 22px}
				.wlpm-luna{width:100%;height:auto;border-radius:18px;display:block;margin:0 0 18px}
				.wlp-mob :global(.wlpm-vid){position:relative;width:100%;aspect-ratio:1;border-radius:18px;overflow:hidden;background:#000;margin:0 0 22px}
				.wlp-mob :global(.wlpm-vid video){width:100%;height:100%;object-fit:cover;display:block}
				.wlp-mob :global(.wlpm-vid .wlp-play){position:absolute;inset:0;margin:auto;width:60px;height:60px;border-radius:50%;background:rgba(255,255,255,.92);border:0;cursor:pointer;display:flex;align-items:center;justify-content:center;color:#7f4099}
				.wlp-mob :global(.wlpm-vid .wlp-play svg){width:28px;height:28px;margin-left:3px}
				.wlpm-list{display:flex;flex-direction:column;gap:14px;text-align:left;margin:0 0 24px}
				.wlpm-item{display:flex;align-items:center;gap:12px;font-weight:700;font-size:18px;color:#fff}
				.wlpm-check{flex:none;width:26px;height:26px;border-radius:50%;background:#7f4099;color:#fff;display:flex;align-items:center;justify-content:center;font-size:.9rem}
				.wlpm-cta{width:100%;box-sizing:border-box}

				/* BREATHESKIN list */
				.bs-list{list-style:none;padding:0;margin:0 0 24px}
				.bs-list li{font-size:.95rem;color:#2e2e2e;line-height:1.6;margin-bottom:14px}

				/* INSTANT REZULTAT */
				.ir-eyebrow{display:inline-block;background:linear-gradient(90deg,#1f4fa3,#7f4099);color:#fff;font-weight:700;font-size:50px;padding:6px 18px;border-radius:6px}
				.ir-h{font-size:50px;font-weight:700;color:#151515;margin:12px 0 16px}

				/* STEPS */
				.steps{display:flex;flex-direction:column;gap:4px}
				.step{border-bottom:1px solid #e3e3e3;padding:14px 0}
				.step-h{font-weight:800;font-size:1.05rem}
				.step-n{color:#7f4099}
				.step p{margin:6px 0 0;color:#151515;font-size:16px}

				/* IZABERITE OPCIJU */
				.buy{max-width:760px;margin:0 auto;padding:30px 24px;scroll-margin-top:90px}
				.buy-box{border:2px solid #7f4099;border-radius:24px;padding:28px 24px}
				.buy-h{text-align:center;color:#03629a;font-size:2rem;font-weight:800;margin:0 0 22px}
				.opt{position:relative;display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:center;border:1px solid #dedede;border-radius:14px;padding:14px 16px;margin-bottom:18px;cursor:pointer;transition:.15s}
				.opt.on{border:2px solid #03629a;background:#d4e8fb}
				.opt-ribbon{position:absolute;top:-14px;right:-6px;background:#e30814;color:#fff;font-weight:700;font-size:13px;padding:4px 12px;border-radius:3px;line-height:1.2}
				.opt-ribbon-fold{position:absolute;top:100%;right:0;border-left:6px solid transparent;border-top:6px solid #9c060e}
				.opt-thumb{width:56px;height:56px}
				.opt-thumb :global(img){width:56px;height:56px;object-fit:contain;display:block}
				.opt-titrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
				.opt-title{font-weight:700;font-size:17px}
				.opt-badge{display:inline-block;background:#2c5f96;color:#fff;font-size:.75rem;font-weight:700;padding:3px 10px;border-radius:20px}
				.opt-ship{color:#555;font-size:.85rem;margin-top:4px}
				.opt-price{text-align:right}
				.opt-now{font-weight:700;font-size:18px;color:#000}
				.opt-was{color:#555555;text-decoration:line-through;font-size:.9rem}
				.btn-buy{display:flex;align-items:center;justify-content:center;gap:10px;width:340px;max-width:100%;margin:6px auto 0;background:#03629a;color:#fff;border:0;border-radius:5px;height:40px;padding:0 16px;font-weight:700;font-size:18px;font-family:inherit;cursor:pointer}
				.btn-buy:hover{filter:brightness(1.08)}
				.btn-buy :global(.cart-svg){width:20px;height:20px;flex:none}

				/* STICKY ATC (mobilni) */
				.sticky-atc{display:none;position:fixed;left:0;right:0;bottom:0;z-index:50;background:linear-gradient(100deg,#2f5fb0,#7f4099 55%,#2f5fb0);padding:10px 12px;align-items:center;justify-content:space-between;gap:12px;box-shadow:0 -4px 16px rgba(0,0,0,.18)}
				.sa-info{display:flex;flex-direction:column;gap:2px;min-width:0}
				.sa-title{color:#fff;font-weight:700;font-size:17px}
				.sa-prices{display:flex;gap:8px;align-items:baseline;white-space:nowrap}
				.sa-was{color:#d9d2ea;text-decoration:line-through;font-size:15px}
				.sa-now{color:#fff;font-weight:700;font-size:19px}
				.sa-btn{background:#fff;color:#7f4099;border:0;border-radius:12px;padding:12px 18px;font-weight:700;font-size:.95rem;cursor:pointer;flex:none}

				@media(max-width:900px){
					.hero{grid-template-columns:1fr;padding:20px 18px;gap:24px}
					.hero-text{order:2;display:flex;flex-direction:column;align-items:center;text-align:center}
					.hero-card{order:1;min-height:300px}
					.hero-title{font-size:2rem}
					.hero-p{text-align:center}
					.hero-trust{width:100%}
					.revo{padding:38px 20px 10px}
					.revo h2{font-size:1.6rem}
					.two{grid-template-columns:1fr;padding:30px 18px;gap:24px}
					.two-text{text-align:left}
					.h-split,.ir-h{font-size:1.7rem}
					.ir-eyebrow{font-size:1.6rem}
					.bs-media{order:-1}
					.wlp-desk{display:none}
					.wlp-mob{display:block}
					.buy-h{font-size:1.6rem}
					.only-d{display:none}
					.only-m{display:inline}
					.sticky-atc{display:flex}
					.pdp{padding-bottom:74px}
				}
			`}</style>
		</NoroLayout>
	);
}
