// Generic config-driven product page (drops, earplugs, mouth-tape, bundles).
// Prices come from the CRM catalog (product_markets + quantity_tiers) with the
// static config as offline fallback; product-specific marketing sections are
// shown as a logged placeholder (see NORO-SLIKE/POTREBNO.md).
//
// MOUTH-TAPE runda uvela PdpProduct proširenja (reuse za drops/earplugs/bundles):
//  - Extras.twocol: video?/titleTop?/titleSub?/titleMob?/ctaMob?/ctaMobileOnly?/bgOverride?
//  - Extras.steps: icon?/imgBorder?/mobileVariant?/afterTrust?
//  - Extras.whygrid (novi tip): 3-kolonska siva kartica + mob purple varijanta
//  - config flagovi: showVideoCarousel?/showWhyLove?/variantThumbs?/buyStyle?/
//    utisciCols?/showUtisciCta?/igImgs?/marqueeImgs?/faqItems?/contentKey?
// Proizvodi BEZ novih propova renderuju se IDENTIČNO kao pre (regres: page-check).
import {useEffect, useState} from 'react';
import {useCart} from '@/lib/cart';
import {useShop} from '@/lib/useShop';
import {mergeServerPricing, type ExtraSection, type ProductCfg} from '@/lib/products';
import {PDP_MOUTHTAPE_CONTENT, type PdpMouthtapeContent} from '@/lib/pdpMouthtapeContent';
import {PDP_DROPS_CONTENT, type PdpDropsContent} from '@/lib/pdpDropsContent';
import {PDP_EARPLUGS_CONTENT, type PdpEarplugsContent} from '@/lib/pdpEarplugsContent';
import {PDP_SLEEP_CONTENT, type PdpSleepBundleContent} from '@/lib/pdpSleepBundleContent';
import {PDP_FOKUS_CONTENT, type PdpFokusBundleContent} from '@/lib/pdpFokusBundleContent';
import {PDP_DEEP_CONTENT, type PdpDeepBundleContent} from '@/lib/pdpDeepBundleContent';
import {PDP_ULTRA_CONTENT, type PdpUltraBundleContent} from '@/lib/pdpUltraBundleContent';
import {shopProduct} from '@/lib/crmPublic';
import {formatAmount as money} from '@/modules/pricing';
import {trackAddedToCart, trackViewedProduct} from '@/lib/shopTrack';
import NoroLayout from '@/components/noro/NoroLayout';
import VideoCarousel from '@/components/noro/sections/VideoCarousel';
import WhyLove from '@/components/noro/sections/WhyLove';
import Reviews from '@/components/noro/sections/Reviews';
import IgFeed from '@/components/noro/sections/IgFeed';
import Faq from '@/components/noro/sections/Faq';
import TopChoice from '@/components/noro/sections/TopChoice';
import TrustBar from '@/components/noro/sections/TrustBar';

// 7 tematskih ikonica za drops „7 RAZLOGA" (aproksimacija živog GemPages inline
// SVG seta — presuda orkestratora): stroke #7f4099, po temi. Renderuju se u
// ljubičastom gradijent krugu (kao mouth-tape whygrid ikone).
const ICON = (paths: React.ReactNode) => (
	<svg viewBox="0 0 24 24" fill="none" stroke="#7f4099" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths}</svg>
);
const DROPS_ICONS: Record<string, React.ReactNode> = {
	// 1 klaritet — mozak
	brain: ICON(<><path d="M9 4.5a2.5 2.5 0 0 0-2.5 2.5 2.5 2.5 0 0 0-1.5 4.3A2.5 2.5 0 0 0 6 16a2.5 2.5 0 0 0 3 2.4V4.5Z"/><path d="M15 4.5A2.5 2.5 0 0 1 17.5 7a2.5 2.5 0 0 1 1.5 4.3A2.5 2.5 0 0 1 18 16a2.5 2.5 0 0 1-3 2.4V4.5Z"/><path d="M12 4v15"/></>),
	// 2 prirodno — detelina/list
	leaf: ICON(<><path d="M11 20A7 7 0 0 1 4 13c0-4 3-8 8-9 1 5-1 9-1 16Z"/><path d="M11 14c1.5-2 4-3.5 7-3.5"/></>),
	// 3 instant — munja
	bolt: ICON(<path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z"/>),
	// 4 disanje — svežina/vetar
	breath: ICON(<><path d="M3 8h10a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 12h14a2.5 2.5 0 1 1-2.5 2.5"/><path d="M3 16h8a2 2 0 1 1-2 2"/></>),
	// 5 bez stresa — smiren (mesec)
	calm: ICON(<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>),
	// 6 socijalno — osmeh
	smile: ICON(<><circle cx="12" cy="12" r="9"/><path d="M8.5 14a4.5 4.5 0 0 0 7 0"/><path d="M9 9.5h.01M15 9.5h.01"/></>),
	// 7 dugotrajno — reciklaža strelice
	recycle: ICON(<><path d="M7 19h10a2 2 0 0 0 1.7-3l-1.2-2"/><path d="M17 19l-2 2 2 2"/><path d="M5.3 15 4 12.5A2 2 0 0 1 5.7 9.5H8"/><path d="M4 12.5 2 14l-1-2.6"/><path d="m9 5 1.3-2.2a2 2 0 0 1 3.4 0L15 5"/><path d="M12 2.8 12 5.5 14.7 5"/></>),
};

// Marketing sekcije 1:1 sa live PDP-ova (tekst i slike sa noro.rs CDN-a).
function Extras({list, scrollToBuy}: {list: ExtraSection[]; scrollToBuy: (e: React.MouseEvent) => void}) {
	return (
		<>
			{list.map((x, i) => {
				if (x.kind === 'twocol') {
					const bulletCls = x.bulletIcon === 'x-red' ? 'xt-x' : 'xt-c';
					const bulletChar = x.bulletIcon === 'x-red' ? '✕' : '✓';
					const bulletsEl = x.bullets && x.bullets.length > 0
						? <ul className="xt-ul">{x.bullets.map((b, k) => <li key={k}><span className={bulletCls}>{bulletChar}</span>{b}</li>)}</ul>
						: null;
					// paraMob (earplugs Red 1): mob prikaz drugačijeg pasusa (živi „pogrešan" copy).
					const parasEl = x.paraMob
						? [<p key="pm"><span className="only-d">{(x.paras || [])[0]}</span><span className="only-m">{x.paraMob}</span></p>, ...(x.paras || []).slice(1).map((t, k) => <p key={k}>{t}</p>)]
						: (x.paras || []).map((t, k) => <p key={k}>{t}</p>);
					// midTitle + paras2 (sleep Premium blok): DRUGI ljubicasti caps medju-naslov
					// (BREATHABLE=BEZBEDNOST) izmedju prvog i drugog pasus-bloka.
					const midEl = x.midTitle ? <span className="xt-h-mid" key="mid">{x.midTitle}</span> : null;
					const paras2El = (x.paras2 || []).map((t, k) => <p key={`p2-${k}`}>{t}</p>);
					return (
						<section className={`xt ${x.side === 'left' ? 'img-left' : ''}`} key={i} style={x.bgOverride ? {background: x.bgOverride} : undefined}>
							<div className="xt-txt">
								{x.eyebrow && <span className="xt-eyebrow">{x.eyebrow}</span>}
								{x.eyebrowPlain && <span className="xt-eyebrow-plain">{x.eyebrowPlain}</span>}
								{/* titleHighlight (earplugs „ZAŠTITI SLUH"): beli tekst na inline gradient
								    highlight-u (NIJE dugme). Inače običan ljubičasti/dvoton titleTop. */}
								{x.titleTop && (x.titleHighlight
									? <span className="xt-h-hl">{x.titleTop}</span>
									: <span className={`xt-h-top ${x.titlePurple ? 'xt-h-top-p' : ''}`}>
										{x.titleTopMob ? (<><span className="only-d">{x.titleTop}</span><span className="only-m">{x.titleTopMob.split('\n').map((l, k) => <span key={k}>{l}<br/></span>)}</span></>) : x.titleTop}
									</span>)}
								{x.title && (
									<h2 className="xt-h">
										{x.titleMob ? (<><span className="only-d">{x.title}</span><span className="only-m">{x.titleMob}</span></>) : x.title}
									</h2>
								)}
								{x.titleSub && <span className={`xt-h-sub ${x.titlePurple ? 'xt-h-sub-p' : ''} ${x.titleHighlight ? 'xt-h-sub-dark' : ''}`}>{x.titleSub}</span>}
								{x.bulletsFirst ? <>{bulletsEl}{parasEl}</> : <>{parasEl}{bulletsEl}</>}
								{midEl}{paras2El}
								{x.cta && (
									<a href="#izaberite" onClick={scrollToBuy} className={`xt-cta ${x.ctaMobileOnly ? 'only-m' : ''}`}>
										{x.ctaMob ? (<><span className="only-d">{x.cta}</span><span className="only-m">{x.ctaMob}</span></>) : x.cta}
									</a>
								)}
							</div>
							<div className="xt-img">
								{x.video
									? <div className="xt-vid"><video src={x.video} autoPlay muted loop playsInline preload="metadata" /></div>
									: x.img && <img src={x.img} alt={x.title || x.eyebrowPlain || 'Noro'} loading="lazy" />}
							</div>
						</section>
					);
				}
				if (x.kind === 'steps') {
					const mv = x.mobileVariant;
					const noteEl = x.note ? <p className="xs-note">{x.note}</p> : null;
					const stepsEl = x.steps.map((st, k) => (
						<div className="xs-step" key={k}>
							<b>{st.icon && <img className="xs-ic" src={st.icon} alt="" />}{st.tMob ? (<><span className="only-d">{st.t}</span><span className="only-m">{st.tMob}</span></>) : st.t}</b>
							{st.d && <p>{st.d}</p>}
						</div>
					));
					return (
						<section className={`xs ${mv ? 'xs-mvar' : ''}`} key={i} style={mv?.bg ? {['--xs-mbg' as any]: mv.bg} : undefined}>
							<div className={`xs-txt ${x.noteFirst ? 'xs-notefirst' : ''}`}>
								<h2 className="xt-h">{x.title}</h2>
								{/* noteFirst (drops): DOM = note,steps → mob prikaz iznad; desk CSS order vrati note ispod. */}
								{x.noteFirst ? <>{noteEl}{stepsEl}</> : <>{stepsEl}{noteEl}</>}
								{x.cta && <a href="#izaberite" onClick={scrollToBuy} className={`xt-cta ${x.ctaMobileOnly ? 'only-m' : ''}`}>{x.cta}</a>}
								{mv?.cta && <a href="#izaberite" onClick={scrollToBuy} className="xt-cta xs-mcta only-m">{mv.cta}</a>}
							</div>
							{x.img && <div className="xt-img"><img src={x.img} alt={x.title} loading="lazy" style={x.imgBorder ? {border: `3px solid ${x.imgBorder}`} : undefined} /></div>}
						</section>
					);
				}
				if (x.kind === 'whygrid' && x.reasons) {
					// „7 RAZLOGA ZAŠTO" (drops): gradient traka-naslov + crni podnaslov +
					// niz dvorednih stavki (tematska SVG ikona + bold uppercase title + desc)
					// levo, slika desno, CTA. Mob: skraćena poslednja stavka (itemsMob).
					const r = x.reasons;
					const item = (it: {icon: string; title: string; desc: string}, k: number) => (
						<div className="xr-item" key={k}>
							<span className="xr-ic">{DROPS_ICONS[it.icon] || DROPS_ICONS.bolt}</span>
							<div><b className="xr-t">{it.title}</b><span className="xr-d">{it.desc}</span></div>
						</div>
					);
					return (
						<section className="xr" key={i}>
							<div className="xr-band">{r.band}</div>
							<h2 className="xr-sub">{r.sub}</h2>
							<div className="xr-grid">
								<div className="xr-list">
									<div className="xr-only-d">{r.items.map(item)}</div>
									<div className="xr-only-m">{(r.itemsMob || r.items).map(item)}</div>
								</div>
								<div className="xr-img"><img src={r.sideImg} alt={r.sub} loading="lazy" /></div>
							</div>
							{r.cta && (
								<div className="xr-cta-wrap">
									<a href="#izaberite" onClick={scrollToBuy} className="xt-cta">
										{r.ctaMob ? (<><span className="only-d">{r.cta}</span><span className="only-m">{r.ctaMob}</span></>) : r.cta}
									</a>
								</div>
							)}
						</section>
					);
				}
				if (x.kind === 'whygrid' && x.checklist) {
					// „Benefiti EarPlugs": slika levo + jedna kolona ✓-stavki (9) desno; naslov
					// centriran; desk bg (bgOverride #f4f4f4) bez CTA; mob purple + CTA-only.
					const mv = x.mobileVariant;
					const dList = x.items;
					const mList = x.itemsMob && x.itemsMob.length ? x.itemsMob : x.items;
					return (
						<section
							className={`xwc ${mv ? 'xwc-mvar' : ''}`}
							key={i}
							style={{...(x.bgOverride ? {['--xwc-bg' as any]: x.bgOverride} : {}), ...(mv?.bg ? {['--xwc-mbg' as any]: mv.bg} : {})}}
						>
							<h2 className="xt-h xwc-h">{x.title}</h2>
							<div className="xwc-grid">
								<img className="xwc-img" src={x.leftImg} alt={x.title} loading="lazy" />
								<div className="xwc-list">
									<div className="xwc-only-d">{dList.map((it, k) => <div className="xwc-item" key={k}><span className="xwc-c">✓</span><span>{it}</span></div>)}</div>
									<div className="xwc-only-m">{mList.map((it, k) => <div className="xwc-item" key={k}><span className="xwc-c">✓</span><span>{it}</span></div>)}</div>
								</div>
							</div>
							{mv?.cta && <div className="xwc-cta-wrap"><a href="#izaberite" onClick={scrollToBuy} className="xt-cta xwc-cta only-m">{mv.cta}</a></div>}
						</section>
					);
				}
				if (x.kind === 'whygrid') {
					const mv = x.mobileVariant;
					// Bez mobileVariant (fokus): na mobu ostaje SVETLA 3-kolonska kartica,
					// stacked u 1 kolonu (`.xw-nomob`) — nema purple varijante ni PRE/POSLE.
					return (
						<section className={`xw ${mv ? 'xw-mvar' : 'xw-nomob'}`} key={i} style={mv?.bg ? {['--xw-mbg' as any]: mv.bg} : undefined}>
							<h2 className="xt-h xw-h">{x.title}</h2>
							{/* Desktop: siva 3-kolonska kartica */}
							<div className="xw-grid xw-desk">
								<img className="xw-side" src={x.leftImg} alt={x.title} loading="lazy" />
								<div className="xw-list">{x.items.map((it, k) => <div className="xw-item" key={k}><span className="xw-c">✓</span><span>{it}</span></div>)}</div>
								<img className="xw-side" src={x.rightImg} alt={x.title} loading="lazy" />
							</div>
							{/* Mobilni: purple stacked (slika / lista / slika / CTA) */}
							{mv && (
								<div className="xw-mob">
									{mv.imgs?.[0] && <img className="xw-mimg" src={mv.imgs[0]} alt={x.title} loading="lazy" />}
									<div className="xw-mlist">{(mv.items || x.items).map((it, k) => <div className="xw-mitem" key={k}><span className="xw-c">✓</span><span>{it}</span></div>)}</div>
									{mv.imgs?.[1] && <img className="xw-mimg" src={mv.imgs[1]} alt={x.title} loading="lazy" />}
									{mv.cta && <a href="#izaberite" onClick={scrollToBuy} className="xt-cta xw-mcta">{mv.cta}</a>}
								</div>
							)}
						</section>
					);
				}
				if (x.kind === 'ingredients') {
					const half = Math.ceil(x.items.length / 2);
					const card = (it: {n: string; d: string; dMob?: string}) => (
						<div className="xi-card" key={it.n}>
							<b>{it.n}</b>
							<span>{it.dMob ? (<><span className="only-d">{it.d}</span><span className="only-m">{it.dMob}</span></>) : it.d}</span>
						</div>
					);
					return (
						<section className={`xi ${x.upper ? 'xi-upper' : ''}`} key={i} style={x.upper ? {['--xi-bg' as any]: 'rgba(103,51,125,.1)'} : undefined}>
							<h2 className="xt-h" style={{textAlign: 'center'}}>{x.title}</h2>
							<p className="xi-sub">{x.sub}</p>
							<div className="xi-grid">
								<div className="xi-col">{x.items.slice(0, half).map(card)}</div>
								<div className="xi-center"><img src={x.img} alt={x.title} loading="lazy" /></div>
								<div className="xi-col">{x.items.slice(half).map(card)}</div>
							</div>
							{x.cta && <div style={{textAlign: 'center'}}><a href="#izaberite" onClick={scrollToBuy} className={`xt-cta ${x.ctaMobileOnly ? 'only-m' : ''}`}>{x.cta}</a></div>}
						</section>
					);
				}
				if (x.kind === 'pills') {
					return (
						<section className="xp" key={i}>
							<h2 className="xt-h" style={{textAlign: 'center'}}>{x.title}</h2>
							<div className="xp-grid">{x.items.map(it => <div className="xp-pill" key={it}>{it}</div>)}</div>
							{x.cta && <div style={{textAlign: 'center'}}><a href="#izaberite" onClick={scrollToBuy} className="xt-cta">{x.cta}</a></div>}
						</section>
					);
				}
				return (
					<section className="xg" key={i}>
						{x.title && <h2 className="xt-h" style={{textAlign: 'center'}}>{x.title}</h2>}
						<div className="xg-grid">{x.imgs.map(u => <img key={u} src={u} alt={x.title || 'Noro'} loading="lazy" />)}</div>
					</section>
				);
			})}
			<style jsx>{`
				.only-m{display:none}
				/* mobilni-only CTA (steps xs-mcta, sastav/steps ctaMobileOnly): .xt-cta pravilo
				   dolazi posle .only-m u istom bloku pa bi ga nadjačalo — pojačaj specifičnost */
				.xt-cta.only-m,.xt-cta.xs-mcta{display:none}
				.xt,.xs{max-width:1100px;margin:0 auto;padding:38px 40px;display:grid;grid-template-columns:1fr 1fr;gap:44px;align-items:center}
				@media(min-width:901px){.xt,.xs{max-width:none;width:80%;padding:38px 0}}
				.xt.img-left .xt-img{order:-1}
				.xt-eyebrow{display:inline-block;background:linear-gradient(90deg,#1f4fa3,#7f4099);color:#fff;font-weight:800;font-size:1.05rem;padding:4px 14px;border-radius:4px;margin-bottom:8px}
					.xt-eyebrow-plain{display:block;color:#7f4099;font-weight:800;font-size:1.5rem;margin:0 0 12px;line-height:1.15}
					.xt-h-top-p{font-size:2rem;font-weight:800;margin-bottom:0}
					.xt-h-sub-p{font-size:2rem;font-weight:800;margin:0 0 16px}
					.xt-x{flex:none;width:20px;height:20px;border-radius:50%;background:#e30814;color:#fff;font-size:11px;display:flex;align-items:center;justify-content:center;margin-top:2px}
				.xt-h-top{display:block;color:#7f4099;font-weight:700;font-size:1.7rem;line-height:1.12;margin-bottom:2px}
				.xt-h{font-size:1.9rem;font-weight:700;margin:0 0 14px;color:#151515;line-height:1.15}
				.xt-h-sub{display:block;color:#7f4099;font-weight:700;font-size:1.5rem;margin:-8px 0 16px;line-height:1.15}
				/* midTitle (sleep Premium): drugi ljubicasti caps medju-naslov iznad para2 */
				.xt-h-mid{display:block;color:#7f4099;font-weight:800;font-size:1.35rem;margin:6px 0 12px;line-height:1.2}
				/* titleHighlight (earplugs „ZAŠTITI SLUH"): beli tekst na inline plavo→ljubičastom
				   gradient highlight-u (NIJE dugme, nema kursora/klika); tamni podnaslov ispod. */
				.xt-h-hl{display:inline-block;background:linear-gradient(90deg,#3b5299,#714398);color:#fff;font-weight:700;font-size:1.9rem;line-height:1.1;padding:6px 16px;border-radius:8px;margin-bottom:12px}
				.xt-h-sub-dark{color:#151515}
				.xt-txt p{color:#2e2e2e;line-height:1.6;margin:0 0 12px;font-size:.9rem}
				.xt-ul{list-style:none;margin:0 0 14px;padding:0}
				.xt-ul li{display:flex;gap:10px;align-items:flex-start;color:#2e2e2e;line-height:1.6;margin-bottom:9px;font-size:.875rem}
				.xt-c{flex:none;width:20px;height:20px;border-radius:50%;background:#7f4099;color:#fff;font-size:12px;display:flex;align-items:center;justify-content:center;margin-top:2px}
				.xt-cta{display:inline-block;margin-top:6px;background:#7f4099;color:#fff;font-weight:600;padding:11px 16px;border-radius:10px;font-size:1rem}
				.xt-img img{width:100%;height:auto;border-radius:18px;display:block}
				.xt-vid{background:#f4f4f4;border-radius:24px;padding:14px;display:flex;align-items:center;justify-content:center}
				.xt-vid :global(video){width:100%;height:auto;border-radius:16px;display:block}
				.xs-step{border-bottom:1px solid #e6e6e6;padding:13px 0;color:#151515}
				.xs-step b{font-size:1.05rem;display:flex;align-items:center;gap:12px}
				.xs-step :global(.xs-ic){width:44px;height:44px;flex:none;object-fit:contain}
				.xs-note{color:#555;margin-top:12px}
					/* noteFirst: DOM note pre koraka; na desku gurni note ispod (order), mob ostaje gore */
					.xs-notefirst{display:flex;flex-direction:column}
					.xs-notefirst .xt-h{order:0}
					.xs-notefirst .xs-note{order:5;margin-top:12px}
					.xs-notefirst .xs-step{order:2}
					.xs-notefirst .xt-cta,.xs-notefirst .xs-mcta{order:6}
				/* whygrid — DESKTOP siva 3-kolonska kartica */
				.xw{max-width:1200px;margin:0 auto;padding:40px}
				@media(min-width:901px){.xw{max-width:none;width:80%;padding:40px 0}}
				.xw-h{text-align:center;font-size:2.4rem;font-weight:700;margin:0 0 32px}
				.xw-grid{display:grid;grid-template-columns:1fr 1.05fr 1fr;gap:24px;align-items:center;background:#f4f4f4;border-radius:24px;padding:24px}
				.xw-side{width:100%;height:auto;border-radius:18px;display:block}
				.xw-list{display:flex;flex-direction:column;gap:14px;background:#fff;border-radius:18px;padding:22px}
				.xw-item{display:flex;align-items:center;gap:12px;font-weight:700;font-size:1.35rem}
				.xw-c{flex:none;width:28px;height:28px;border-radius:50%;background:#7f4099;color:#fff;display:flex;align-items:center;justify-content:center;font-size:.9rem}
				.xw-mob{display:none}
				/* whygrid checklist (earplugs „Benefiti EarPlugs") — slika levo + 1 kolona ✓ (9);
				   desk bg #f4f4f4 bez CTA; mob purple + CTA-only. */
				.xwc{background:var(--xwc-bg,#f4f4f4);padding:56px 40px}
				.xwc-h{text-align:center;font-size:2.4rem;font-weight:700;margin:0 0 32px}
				.xwc-grid{max-width:1100px;margin:0 auto;display:grid;grid-template-columns:1fr 1fr;gap:44px;align-items:center}
				.xwc-img{width:100%;height:auto;border-radius:18px;display:block}
				.xwc-list{display:flex;flex-direction:column}
				.xwc-only-d{display:flex;flex-direction:column;gap:16px}
				.xwc-only-m{display:none}
				.xwc-item{display:flex;align-items:center;gap:12px;font-weight:700;font-size:1.3rem;color:#151515}
				.xwc-c{flex:none;width:28px;height:28px;border-radius:50%;background:#7f4099;color:#fff;display:flex;align-items:center;justify-content:center;font-size:.9rem}
				.xwc-cta-wrap{text-align:center;margin-top:26px}
				/* drops „7 RAZLOGA ZAŠTO" — gradient traka-naslov + crni podnaslov + reasons grid */
					.xr{max-width:1200px;margin:0 auto;padding:40px}
					.xr-band{background:linear-gradient(90deg,#7f4099,#1f4fa3);color:#fff;font-weight:800;font-size:2.2rem;text-align:center;padding:14px 20px;border-radius:14px}
					.xr-sub{text-align:center;font-size:1.9rem;font-weight:800;color:#151515;margin:16px 0 28px}
					.xr-grid{display:grid;grid-template-columns:1.15fr .85fr;gap:40px;align-items:center}
					.xr-list{display:flex;flex-direction:column;gap:18px}
					.xr-only-d{display:flex;flex-direction:column;gap:18px}
					.xr-only-m{display:none}
					.xr-item{display:flex;gap:16px;align-items:flex-start}
					.xr-ic{flex:none;width:48px;height:48px;border-radius:50%;background:linear-gradient(135deg,rgba(127,64,153,.15),rgba(31,79,163,.15));display:flex;align-items:center;justify-content:center}
					.xr-ic :global(svg){width:26px;height:26px}
					.xr-t{display:block;font-weight:800;font-size:1.02rem;color:#151515;letter-spacing:.01em;margin-bottom:2px}
					.xr-d{display:block;color:#4a4a4a;font-size:.9rem;line-height:1.5}
					.xr-img img{width:100%;height:auto;border-radius:18px;display:block}
					.xr-cta-wrap{text-align:center;margin-top:28px}
					@media(min-width:901px){.xr{max-width:none;width:80%;padding:40px 0}}
					.xi{max-width:1100px;margin:0 auto;padding:44px 40px;background:var(--xi-bg,#f7f2fb);border-radius:22px}
					.xi-upper .xi-card b{text-transform:uppercase}
				.xi-sub{text-align:center;color:#7f4099;font-weight:800;margin:4px 0 22px}
				.xi-grid{display:grid;grid-template-columns:1fr 1.1fr 1fr;gap:18px;align-items:center}
				.xi-card{background:#fff;border-radius:12px;padding:13px 16px;margin-bottom:12px;text-align:center}
				.xi-card b{display:block;color:#7f4099;font-size:.95rem}
				.xi-card span{color:#666;font-size:.82rem}
				.xi-center img{width:100%;height:auto;border-radius:16px;display:block;border:2px solid #7f4099}
				.xp{max-width:900px;margin:0 auto;padding:38px 24px}
				.xp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:18px 0}
				.xp-pill{background:linear-gradient(135deg,#5b3aa8,#3d4fb0);color:#fff;font-weight:800;text-align:center;padding:22px 12px;border-radius:14px}
				.xg{max-width:1100px;margin:0 auto;padding:30px 40px}
				.xg-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:20px}
				.xg-grid :global(img),.xg-grid img{width:100%;height:auto;border-radius:18px;display:block}
				@media(max-width:900px){
					.only-m{display:inline}
					.only-d{display:none}
					.xt-cta.only-m,.xt-cta.xs-mcta{display:inline-block}
					.xt,.xs{grid-template-columns:1fr;padding:26px 18px;gap:22px}
					.xt.img-left .xt-img{order:0}
					.xt-h{font-size:1.45rem}
					.xt-h-top{font-size:1.3rem}
					.xt-h-sub{font-size:1.2rem}
					/* steps mob purple varijanta */
					.xs-mvar{background:var(--xs-mbg,#7f4099);margin:0;padding:34px 18px}
					.xs-mvar .xt-h,.xs-mvar .xs-step,.xs-mvar .xs-step b,.xs-mvar .xs-note{color:#fff}
					.xs-mvar .xs-step{border-bottom-color:rgba(255,255,255,.35)}
					.xs-mvar .xs-mcta{background:#fff;color:#7f4099}
						/* noteFirst mob: „Bez vode…" iznad koraka (order 1), koraci posle */
						.xs-notefirst .xs-note{order:1;margin:0 0 8px}
						.xs-notefirst .xs-step{order:2}
					/* whygrid mob purple varijanta */
					.xw-mvar{background:var(--xw-mbg,#7f4099);margin:0;padding:34px 18px;text-align:center}
					.xw-mvar .xw-h{color:#fff}
					.xw-desk{display:none}
					/* fokus (bez mob purple varijante): svetla kartica ostaje, stacked u 1 kolonu */
					.xw-nomob .xw-desk{display:grid;grid-template-columns:1fr;gap:18px}
					.xw-nomob .xw-h{font-size:1.6rem}
					.xw-nomob .xw-item{font-size:1.05rem}
					.xw-mob{display:block}
					.xw-mimg{width:100%;height:auto;border-radius:18px;display:block;margin:0 0 18px}
					.xw-mlist{display:flex;flex-direction:column;gap:14px;text-align:left;margin:0 0 22px}
					.xw-mitem{display:flex;align-items:center;gap:12px;font-weight:700;font-size:1.05rem;color:#fff}
					.xw-mcta{width:100%;box-sizing:border-box;text-align:center}
					/* whygrid checklist mob (earplugs Benefiti): purple bg, slika gore, lista
					   (belo) pa CTA. mob lista koristi itemsMob (poslednja skraćena „Lako Prenosivi"). */
					.xwc{background:var(--xwc-mbg,#7f4099);padding:34px 18px;text-align:center}
					.xwc-h{color:#fff;font-size:1.7rem;margin:0 0 22px}
					.xwc-grid{grid-template-columns:1fr;gap:22px}
					.xwc-img{order:-1}
					.xwc-only-d{display:none}
					.xwc-only-m{display:flex;flex-direction:column;gap:14px;text-align:left}
					.xwc-item{color:#fff;font-size:1.05rem}
					.xwc-cta.only-m{display:inline-block;width:100%;box-sizing:border-box;text-align:center;margin-top:0}
					.xwc-cta-wrap{margin-top:22px}
					/* reasons mob: jedna kolona (lista pa slika), skraćene stavke, band/sub manji */
					.xr{padding:26px 18px}
					.xr-band{font-size:1.5rem}
					.xr-sub{font-size:1.35rem;margin:14px 0 22px}
					.xr-grid{grid-template-columns:1fr;gap:24px}
					.xr-only-d{display:none}
					.xr-only-m{display:flex;flex-direction:column;gap:16px}
					.xr-cta-wrap .xt-cta{width:100%;box-sizing:border-box;text-align:center}
					.xi{padding:30px 18px;margin:0 16px}
					.xi-grid{grid-template-columns:1fr}
					.xp-grid{grid-template-columns:1fr 1fr}
					.xg{padding:22px 18px}
					.xg-grid{grid-template-columns:1fr;gap:14px}
				}
			`}</style>
		</>
	);
}

// Overlay CRM-editabilnog copy-ja (content_pdp_mouthtape) preko config strukture.
// Vraća {cfg (sa ubačenim tekstom), heroSub[], introMob, faqItems, sticky}.
function applyMouthtapeContent(cfg: ProductCfg, c: PdpMouthtapeContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol' && x.titleTop != null) { // KAKO RADI
			return {...x, titleTop: c.kakoRadi.titleTop, title: c.kakoRadi.title, paras: c.kakoRadi.paras, cta: c.kakoRadi.cta, ctaMob: c.kakoRadi.ctaMob};
		}
		if (x.kind === 'twocol' && x.titleSub != null) { // BREATHABLE
			return {...x, title: c.breathable.title, titleSub: c.breathable.titleSub, bullets: c.breathable.bullets, cta: c.breathable.cta, ctaMob: c.breathable.ctaMob};
		}
		if (x.kind === 'twocol') { // VILICA
			return {...x, title: c.vilica.title, titleMob: c.vilica.titleMob, paras: c.vilica.paras, cta: c.vilica.cta, ctaMob: c.vilica.ctaMob};
		}
		if (x.kind === 'steps') { // KAKO SE KORISTE
			const steps = x.steps.map((st, k) => ({...st, t: c.steps.items[k]?.t ?? st.t, d: c.steps.items[k]?.d ?? st.d}));
			return {...x, title: c.steps.title, steps, mobileVariant: {...(x.mobileVariant || {}), cta: c.steps.ctaMob}};
		}
		if (x.kind === 'whygrid') { // ZAŠTO LJUDI VOLE
			return {...x, title: c.zasto.title, items: c.zasto.items, mobileVariant: {...(x.mobileVariant || {}), items: c.zasto.itemsMob, cta: c.zasto.ctaMob}};
		}
		return x;
	});
	const hero = {...cfg.hero, badge: c.hero.badge, title: `${c.hero.titleLine1}\n${c.hero.titleLine2}`};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, extras},
		heroSub: c.hero.sub, heroCta: c.hero.cta,
		introSub: c.intro.sub, introSubMob: c.intro.subMob,
		buy: c.buy, sticky: c.sticky,
	};
}

// Overlay CRM-editabilnog copy-ja (content_pdp_drops) preko config strukture.
// Vraća {cfg (sa ubačenim tekstom), heroSub[], heroTitleMob, saleBanner, buy, sticky}.
function applyDropsContent(cfg: ProductCfg, c: PdpDropsContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol' && x.eyebrowPlain != null) { // ZAŠTO NORO DROPS?
			return {...x, eyebrowPlain: c.zasto.eyebrow, title: c.zasto.title, bullets: c.zasto.bullets, paras: c.zasto.paras, cta: c.zasto.cta, ctaMob: c.zasto.ctaMob};
		}
		if (x.kind === 'twocol' && x.titlePurple) { // OSETI EFEKAT
			return {...x, titleTop: c.oseti.titleTop, titleSub: c.oseti.titleSub, bullets: c.oseti.bullets, paras: c.oseti.paras, cta: c.oseti.cta, ctaMob: c.oseti.ctaMob};
		}
		if (x.kind === 'whygrid' && x.reasons) { // 7 RAZLOGA
			return {...x, reasons: {...x.reasons, band: c.razlozi.band, sub: c.razlozi.sub, items: c.razlozi.items, itemsMob: c.razlozi.itemsMob, cta: c.razlozi.cta, ctaMob: c.razlozi.ctaMob}};
		}
		if (x.kind === 'steps') { // KAKO SE KORISTE
			const steps = c.steps.items.map((st: {t: string; tMob?: string; d?: string}, k) => ({...(x.steps[k] || {}), t: st.t, tMob: st.tMob, d: st.d}));
			return {...x, title: c.steps.title, steps, note: c.steps.note, mobileVariant: {...(x.mobileVariant || {}), cta: c.steps.ctaMob}};
		}
		if (x.kind === 'ingredients') { // SASTAV
			return {...x, title: c.sastav.title, sub: c.sastav.sub, items: c.sastav.items, cta: c.sastav.ctaMob};
		}
		return x;
	});
	const hero = {...cfg.hero, badge: c.hero.badge, title: c.hero.title, titleMob: c.hero.titleMob};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, buySubheading: c.buy.subheading, saleBanner: c.saleBanner, extras},
		heroSub: [c.hero.sub], heroCta: c.hero.cta,
		buy: c.buy, sticky: c.sticky,
	};
}

// Overlay CRM-editabilnog copy-ja (content_pdp_earplugs) preko config strukture.
// Vraća {cfg (sa ubačenim tekstom), heroSub[], heroTitleMob, buy, sticky}. Extras se
// mapiraju po markerima: Red 1 (titleTop, side right, bez highlight) = MIRAN, Red 2
// (side left) = FOKUS, Red 3 (titleHighlight) = ZAŠTITI SLUH; steps = KAKO SE KORISTE;
// whygrid checklist = Benefiti. Intro („Premium Zaštita Sluha" + 2 pasusa) ide u
// introH/introP (2. pasus se lepi jer intro renderuje 1 <p>). Cene NISU ovde.
function applyEarplugsContent(cfg: ProductCfg, c: PdpEarplugsContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol' && x.titleHighlight) { // Red 3 — ZAŠTITI SLUH (highlight)
			return {...x, titleTop: c.zastiti.titleTop, titleSub: c.zastiti.titleSub, paras: [c.zastiti.para], cta: c.zastiti.cta, ctaMob: c.zastiti.ctaMob};
		}
		if (x.kind === 'twocol' && x.side === 'left') { // Red 2 — POVEĆAJ FOKUS
			return {...x, titleTop: c.fokus.titleTop, title: c.fokus.title, paras: [c.fokus.para], cta: c.fokus.cta, ctaMob: c.fokus.ctaMob};
		}
		if (x.kind === 'twocol') { // Red 1 — MIRAN / DUBOKI SAN (paraMob = živi „pogrešan" copy)
			return {...x, titleTop: c.miran.titleTop, title: c.miran.title, paras: [c.miran.para], paraMob: c.miran.paraMob, cta: c.miran.cta, ctaMob: c.miran.ctaMob};
		}
		if (x.kind === 'steps') { // KAKO SE KORISTE
			const steps = x.steps.map((st, k) => ({...st, t: c.steps.items[k]?.t ?? st.t}));
			return {...x, title: c.steps.title, steps, note: c.steps.note, mobileVariant: {...(x.mobileVariant || {}), cta: c.steps.ctaMob}};
		}
		if (x.kind === 'whygrid' && x.checklist) { // Benefiti EarPlugs (9 ✓, mob skraćen)
			return {...x, title: c.benefiti.title, items: c.benefiti.items, itemsMob: c.benefiti.itemsMob, mobileVariant: {...(x.mobileVariant || {}), items: c.benefiti.itemsMob, cta: c.benefiti.ctaMob}};
		}
		return x;
	});
	// Intro: „Premium Zaštita Sluha" naslov + 2 boldovana pasusa (introP = spoj kroz \n\n).
	const hero = {...cfg.hero, badge: c.hero.badge, title: c.hero.title, titleMob: c.hero.titleMob};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, introP: c.intro.paras.join('\n\n'), faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, buyColorLabel: c.buy.colorLabel, buyColors: c.buy.colors, extras},
		heroSub: c.hero.sub, heroCta: c.hero.cta,
		buy: c.buy, sticky: c.sticky,
	};
}

// BUNDLE-GENERICKI overlay (PRVI BUNDLE = sleep; reuse za fokus/deep/ultra). Overlaje
// content_pdp_sleep preko config strukture. Markeri extras-a: twocol sa midTitle =
// Premium blok (BREATHSKIN para -> BREATHABLE midTitle -> para2); twocol bez midTitle =
// KAKO RADI KOMBINACIJA (PROBLEMI/RESENJE, titleTop naslov); whygrid = Koji su Benefiti?
// (9 checkova, mob purple + CTA). Intro veliki Revolucija H2 (introH) + bold podnaslov
// (introP). Cene NISU ovde. Buduci bundle-ovi menjaju samo tekst/asseti u content_pdp_<b>.
function applySleepBundleContent(cfg: ProductCfg, c: PdpSleepBundleContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol' && x.midTitle != null) { // Premium — BREATHSKIN / BREATHABLE
			return {...x, title: c.premium.title, paras: [c.premium.para1], midTitle: c.premium.midTitle, paras2: [c.premium.para2], cta: c.premium.cta};
		}
		if (x.kind === 'twocol') { // KAKO RADI KOMBINACIJA?
			return {...x, titleTop: c.kakoRadi.title, titleTopMob: c.kakoRadi.titleMob, paras: c.kakoRadi.paras, cta: c.kakoRadi.cta, ctaMob: c.kakoRadi.ctaMob};
		}
		if (x.kind === 'whygrid') { // "Koji su Benefiti?" (foto | 9 check | PRE/POSLE)
			return {...x, title: c.benefiti.title, items: c.benefiti.items, mobileVariant: {...(x.mobileVariant || {}), items: c.benefiti.itemsMob, cta: c.benefiti.ctaMob}};
		}
		return x;
	});
	const hero = {...cfg.hero, badge: c.hero.badge, title: c.hero.title};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, introP: c.intro.sub, faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, extras},
		heroSub: [c.hero.sub], heroCta: c.hero.cta,
		utisciEyebrow: c.utisci.eyebrow, utisciTitle: c.utisci.title,
		buy: c.buy, sticky: c.sticky,
	};
}

// BUNDLE-GENERICKI overlay #2 (DRUGI BUNDLE = fokus) — reuse sleep obrasca sa PROSTIJOM
// strukturom. Overlaje content_pdp_fokus preko config strukture. Markeri extras-a: jedini
// twocol = KAKO RADI KOMBINACIJA (2 pasusa, „instnat" sic, PROBLEMI/RESENJE); whygrid =
// „Koji su Benefiti?" (6 checkova, foto|6✓|foto). Fokus NEMA Premium twocol ni Utisci
// sekciju — pa se ne mapiraju. whygrid NE dobija mobileVariant (fokus na mobu = svetla
// stacked kartica, bez purple). Hero podnaslov = 2 pasusa (heroSub niz). Cene NISU ovde.
function applyFokusBundleContent(cfg: ProductCfg, c: PdpFokusBundleContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol') { // KAKO RADI KOMBINACIJA? (jedini twocol; nema Premium)
			return {...x, titleTop: c.kakoRadi.title, titleTopMob: c.kakoRadi.titleMob, paras: c.kakoRadi.paras, cta: c.kakoRadi.cta, ctaMob: c.kakoRadi.ctaMob};
		}
		if (x.kind === 'whygrid') { // "Koji su Benefiti?" (foto luna | 6 check | foto anja)
			return {...x, title: c.benefiti.title, items: c.benefiti.items}; // bez mobileVariant → svetli stacked mob
		}
		return x;
	});
	const hero = {...cfg.hero, badge: c.hero.badge, title: c.hero.title, titleMob: c.hero.titleMob};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, introP: c.intro.sub, faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, extras},
		heroSub: c.hero.sub, heroCta: c.hero.cta,
		buy: c.buy, sticky: c.sticky,
	};
}

// BUNDLE-GENERICKI overlay #3 (TRECI BUNDLE = deep) — REUSE sleep obrasca 1:1. Deep je
// NAJBLIZI sleep-u: IMA Premium (BREATHSKIN/BREATHABLE) twocol, IMA Utisci sekciju, 9
// benefita, purple mob whygrid varijantu. Isti markeri extras-a kao sleep (twocol sa
// midTitle = Premium; twocol bez midTitle = KAKO RADI; whygrid = Koji su Benefiti?).
// JEDINA razlika u overlay-u: hero prenosi i `titleMob` (deep desktop H1 = „Deep Sleep
// Bundle", mob H1 = hook „PRODISI…" — dva razlicita naslova; sleep ima isti na oba).
// KAKO RADI ima 3 pasusa + 4. zakljucni (EarPlugs 3.). Cene NISU ovde. Buduci ultra
// bundle menja samo tekst/asseti u content_pdp_<b>.
function applyDeepBundleContent(cfg: ProductCfg, c: PdpDeepBundleContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol' && x.midTitle != null) { // Premium — BREATHSKIN / BREATHABLE
			return {...x, title: c.premium.title, paras: [c.premium.para1], midTitle: c.premium.midTitle, paras2: [c.premium.para2], cta: c.premium.cta};
		}
		if (x.kind === 'twocol') { // KAKO RADI KOMBINACIJA? (3 pasusa + zakljucni)
			return {...x, titleTop: c.kakoRadi.title, titleTopMob: c.kakoRadi.titleMob, paras: c.kakoRadi.paras, cta: c.kakoRadi.cta, ctaMob: c.kakoRadi.ctaMob};
		}
		if (x.kind === 'whygrid') { // "Koji su Benefiti?" (foto | 9 check | PRE/POSLE)
			return {...x, title: c.benefiti.title, items: c.benefiti.items, mobileVariant: {...(x.mobileVariant || {}), items: c.benefiti.itemsMob, cta: c.benefiti.ctaMob}};
		}
		return x;
	});
	// Deep hero: desktop title + mob titleMob (dva razlicita naslova).
	const hero = {...cfg.hero, badge: c.hero.badge, title: c.hero.title, titleMob: c.hero.titleMob};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, introP: c.intro.sub, faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, extras},
		heroSub: [c.hero.sub], heroCta: c.hero.cta,
		utisciEyebrow: c.utisci.eyebrow, utisciTitle: c.utisci.title,
		buy: c.buy, sticky: c.sticky,
	};
}

// BUNDLE-GENERICKI overlay #4 (CETVRTI = POSLEDNJI BUNDLE = ultra) — REUSE deep obrasca
// 1:1. Ultra je NAJBLIZI deep-u: IMA Premium (BREATHSKIN/BREATHABLE) twocol, IMA Utisci
// sekciju, 9 benefita, purple mob whygrid varijantu, hero desktop title + mob titleMob.
// Isti markeri extras-a kao deep (twocol sa midTitle = Premium; twocol bez midTitle =
// KAKO RADI; whygrid = Koji su Benefiti?). Razlika je iskljucivo u tekstu/assetima:
// 3. KAKO RADI pasus = Drops (ne EarPlugs), intro/utisci nazivi = „Ultra Focus Bundle",
// sticky = „Noro Ultra Bundle", cena 4.590. Cene NISU ovde (server-authoritative).
function applyUltraBundleContent(cfg: ProductCfg, c: PdpUltraBundleContent) {
	const extras = (cfg.extras || []).map((x): ExtraSection => {
		if (x.kind === 'twocol' && x.midTitle != null) { // Premium — BREATHSKIN / BREATHABLE
			return {...x, title: c.premium.title, paras: [c.premium.para1], midTitle: c.premium.midTitle, paras2: [c.premium.para2], cta: c.premium.cta};
		}
		if (x.kind === 'twocol') { // KAKO RADI KOMBINACIJA? (3 pasusa + zakljucni, 3. = Drops)
			return {...x, titleTop: c.kakoRadi.title, titleTopMob: c.kakoRadi.titleMob, paras: c.kakoRadi.paras, cta: c.kakoRadi.cta, ctaMob: c.kakoRadi.ctaMob};
		}
		if (x.kind === 'whygrid') { // "Koji su Benefiti?" (foto | 9 check | PRE/POSLE)
			return {...x, title: c.benefiti.title, items: c.benefiti.items, mobileVariant: {...(x.mobileVariant || {}), items: c.benefiti.itemsMob, cta: c.benefiti.ctaMob}};
		}
		return x;
	});
	// Ultra hero: desktop title + mob titleMob (dva razlicita naslova, kao deep).
	const hero = {...cfg.hero, badge: c.hero.badge, title: c.hero.title, titleMob: c.hero.titleMob};
	return {
		cfg: {...cfg, hero, introH: c.intro.title, introP: c.intro.sub, faqTitle: c.faq.title, faqSub: c.faq.sub, faqItems: c.faq.items, extras},
		heroSub: [c.hero.sub], heroCta: c.hero.cta,
		utisciEyebrow: c.utisci.eyebrow, utisciTitle: c.utisci.title,
		buy: c.buy, sticky: c.sticky,
	};
}

export default function PdpProduct({cfg: cfgIn}: {cfg: ProductCfg}) {
	const cart = useCart();
	const shop = useShop();
	const [sel, setSel] = useState(0);
	const [server, setServer] = useState<any>(null);

	// Mouth-tape / drops: overlay CRM content (fallback = 1:1 konstanta).
	const mt = cfgIn.contentKey === 'mouthtape'
		? applyMouthtapeContent(cfgIn, (shop?.content_pdp_mouthtape as PdpMouthtapeContent) || PDP_MOUTHTAPE_CONTENT)
		: null;
	const dr = cfgIn.contentKey === 'drops'
		? applyDropsContent(cfgIn, (shop?.content_pdp_drops as PdpDropsContent) || PDP_DROPS_CONTENT)
		: null;
	const ep = cfgIn.contentKey === 'earplugs'
		? applyEarplugsContent(cfgIn, (shop?.content_pdp_earplugs as PdpEarplugsContent) || PDP_EARPLUGS_CONTENT)
		: null;
	// Sleep bundle (PRVI BUNDLE): overlay CRM content (fallback = 1:1 konstanta).
	const sl = cfgIn.contentKey === 'sleep'
		? applySleepBundleContent(cfgIn, (shop?.content_pdp_sleep as PdpSleepBundleContent) || PDP_SLEEP_CONTENT)
		: null;
	// Fokus bundle (DRUGI BUNDLE): overlay CRM content (fallback = 1:1 konstanta).
	const fo = cfgIn.contentKey === 'fokus'
		? applyFokusBundleContent(cfgIn, (shop?.content_pdp_fokus as PdpFokusBundleContent) || PDP_FOKUS_CONTENT)
		: null;
	// Deep bundle (TRECI BUNDLE): overlay CRM content (fallback = 1:1 konstanta).
	const de = cfgIn.contentKey === 'deep'
		? applyDeepBundleContent(cfgIn, (shop?.content_pdp_deep as PdpDeepBundleContent) || PDP_DEEP_CONTENT)
		: null;
	// Ultra bundle (CETVRTI = POSLEDNJI BUNDLE): overlay CRM content (fallback = 1:1 konstanta).
	const ul = cfgIn.contentKey === 'ultra'
		? applyUltraBundleContent(cfgIn, (shop?.content_pdp_ultra as PdpUltraBundleContent) || PDP_ULTRA_CONTENT)
		: null;
	// Bundle-genericki rezultat (sleep ILI fokus ILI deep ILI ultra) — deljene grane (hero/buy/sticky/grids).
	const bn = sl || fo || de || ul;
	const cfg = mt ? mt.cfg : (dr ? dr.cfg : (ep ? ep.cfg : (bn ? bn.cfg : cfgIn)));

	const variants = mergeServerPricing(cfg.variants, server, shop?.market?.free_shipping_threshold ?? null);
	const v = variants[Math.min(sel, variants.length - 1)];
	const opts = mt ? mt.buy.options : (dr ? dr.buy.options : (ep?.buy.options ?? bn?.buy.options));

	// Selektor boje (earplugs: Bež/Crna) — vidljiv SAMO na opciji 1; izabrana boja se
	// prosleđuje u cart.add kao deo variantName-a. Default = prva boja.
	const [color, setColor] = useState<string | null>(null);
	const buyColors = cfg.buyColors && cfg.buyColors.length ? cfg.buyColors : null;
	const activeColor = color ?? (buyColors ? buyColors[0] : null);

	useEffect(() => {
		let on = true;
		// The view event carries the price the customer is shown once the CRM has answered, and
		// the static price when it has not; either way it is fired exactly once per product.
		shopProduct({handle: cfg.handle})
			.then(d => {
				if (!on) return;
				if (d?.product) setServer(d.product);
				const shown = mergeServerPricing(cfg.variants, d?.product ?? null)[0]!;
				trackViewedProduct({handle: cfg.handle, name: cfg.name, price: shown.price, compareAt: shown.compare ?? null, image: cfg.image});
			})
			.catch(() => {});
		return () => {on = false;};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [cfg.handle]);

	// A pack is qty × the product (server prices exact-qty tiers authoritatively);
	// bundles are one line that explodes into components at intake. The line carries the pack
	// price as quoted and the tier table the buy box showed, so the cart can step between
	// offers without inventing a price for a quantity nobody priced.
	const addToCart = () => {
		const qty = cfg.isBundle ? 1 : v.pack;
		let variantName = opts ? opts[Math.min(sel, opts.length - 1)].title : (variants.length > 1 ? v.title : null);
		// Boja se bira SAMO na opciji 1 (earplugs); dopiši je uz naziv varijante za korpu.
		if (buyColors && sel === 0 && activeColor) variantName = variantName ? `${variantName} — ${activeColor}` : activeColor;
		const added = {
			handle: cfg.handle, title: cfg.name, image: cfg.image, variantId: null, variantName, qty,
			quoted: v.price, compareAt: v.compare != null ? v.compare / qty : null, type: cfg.isBundle ? 'bundle' : 'simple',
			offer: {pack: v.pack, tiers: variants.map(t => ({qty: cfg.isBundle ? 1 : t.pack, price: t.price, compare: t.compare ?? null, label: t.title}))},
		};
		cart.add(added);
		trackAddedToCart(added, {lines: [...cart.lines, added], subtotal: cart.subtotal + v.price});
	};
	const scrollToBuy = (e: React.MouseEvent) => {e.preventDefault(); document.getElementById('izaberite')?.scrollIntoView({behavior: 'smooth', block: 'center'});};

	// Extras podeljeni na PRE / POSLE TrustBar-a (afterTrust marker; živi redosled).
	const extrasBefore = (cfg.extras || []).filter(x => !('afterTrust' in x && x.afterTrust));
	const extrasAfter = (cfg.extras || []).filter(x => 'afterTrust' in x && x.afterTrust);

	const heroBare = cfg.hero.plainImage || (!!cfg.hero.cardPhoto && !cfg.hero.cardTop && !cfg.hero.cardBot && (!cfg.hero.cardImgs || cfg.hero.cardImgs.length === 0));
	const heroSub = mt ? mt.heroSub : (dr ? dr.heroSub : (ep ? ep.heroSub : (bn ? bn.heroSub : (cfg.hero.sub ? [cfg.hero.sub] : []))));
	const heroCta = mt ? mt.heroCta : (dr ? dr.heroCta : (ep ? ep.heroCta : (bn ? bn.heroCta : 'POGLEDAJ PONUDU I PRODIŠI')));
	const trustCount = (mt || dr || ep || bn) ? '75,000+ Kupaca' : '100,000+ Kupaca';
	const buyTitle = mt ? mt.buy.title : (dr ? dr.buy.title : (ep ? ep.buy.title : (bn ? bn.buy.title : 'IZABERITE OPCIJU')));
	const buySub = dr ? dr.buy.subheading : cfg.buySubheading;
	const buyCta = mt ? mt.buy.cta : (dr ? dr.buy.cta : (ep ? ep.buy.cta : (bn ? bn.buy.cta : 'DODAJ U KORPU')));
	const stickyTitle = mt ? mt.sticky.title : (dr ? dr.sticky.title : (ep ? ep.sticky.title : (bn ? bn.sticky.title : cfg.name)));
	const stickyCta = mt ? mt.sticky.cta : (dr ? dr.sticky.cta : (ep ? ep.sticky.cta : (bn ? bn.sticky.cta : 'Dodaj u korpu')));
	// Utisci eyebrow/naslov (sleep: „Noro Trakice"; deep: „Deep Sleep Bundle"; ultra:
	// „Ultra Focus Bundle"; + „Utisci Kupaca").
	const utisciEyebrow = (sl || de || ul) ? (sl || de || ul)!.utisciEyebrow : undefined;
	const utisciTitle = (sl || de || ul) ? (sl || de || ul)!.utisciTitle : undefined;
	// Bundle-genericki: NE renderuj „Sta Dobijas u Paketu" grid ni golu „Benefiti" listu
	// (na zivom ih nema — benefiti su unutar „Koji su Benefiti?" whygrid kartice).
	const renderBundleGrids = cfg.isBundle && !bn;

	return (
		<NoroLayout>
			<div className={`pdp ${cfg.buyStyle === 'small' ? 'pdp-sm' : ''}`}>
				{/* HERO */}
				<section className="hero">
					<div className="hero-text">
						<span className="hero-badge">{cfg.hero.badge}</span>
						<h1 className="hero-title">
							{cfg.hero.titleMob ? (
								<>
									<span className="only-d">{cfg.hero.title.split('\n').map((l, i) => <span key={i}>{l}<br/></span>)}</span>
									<span className="only-m">{cfg.hero.titleMob.split('\n').map((l, i) => <span key={i}>{l}<br/></span>)}</span>
								</>
							) : cfg.hero.title.split('\n').map((l, i) => <span key={i}>{l}<br/></span>)}
						</h1>
						{heroSub.map((p, i) => <p className="hero-sub" key={i}>{p}</p>)}
						<a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple hero-cta">{heroCta}</a>
						<div className="hero-trust">
							<div className="ht"><span className="ht-ic"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9zm3 4a1.6 1.6 0 0 1 .9 2.9V19a.9.9 0 0 1-1.8 0v-2.1A1.6 1.6 0 0 1 12 14z"/></svg></span><span>Garancija 30 Dana</span></div>
							<div className="ht"><span className="ht-ic"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M2 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2h2.6a2 2 0 0 1 1.6.8l2.4 3.2a2 2 0 0 1 .4 1.2V16a2 2 0 0 1-2 2h-1.1a2.9 2.9 0 0 1-5.8 0h-3.2a2.9 2.9 0 0 1-5.8 0H4a2 2 0 0 1-2-2V6zm15 4v3h4l-.1-.4-2.3-3-.2-.1H17zm-9.9 8.5a1.4 1.4 0 1 0 0-.1zm9 0a1.4 1.4 0 1 0 0-.1z"/></svg></span><span>Plaćanje Pouzećem</span></div>
							<div className="ht"><span className="ht-ic"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm8 1a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 17 12zM2 19.2C2 15.8 5 14 9 14s7 1.8 7 5.2V21H2v-1.8zm15.5-3.9c2.6.3 4.5 1.7 4.5 4V21h-4v-2.2c0-1.4-.5-2.6-1.4-3.5.3 0 .6-.1.9 0z"/></svg></span><span>{trustCount}</span></div>
						</div>
					</div>
					{heroBare ? (
						<div className="hero-photo"><img src={cfg.hero.cardPhoto} alt={cfg.name} /></div>
					) : (
						<div className={`hero-card ${cfg.hero.cardPhoto ? 'has-photo' : ''}`}>
							<p className="hc-top">{cfg.hero.cardTop}</p>
							{cfg.hero.cardPhoto
								? <div className="hc-photo"><img src={cfg.hero.cardPhoto} alt={cfg.name} /></div>
								: <div className="hc-imgs">{cfg.hero.cardImgs.map((src, i) => <img key={i} src={src} alt={cfg.name} />)}</div>}
							<p className="hc-bot">{cfg.hero.cardBot}</p>
						</div>
					)}
				</section>

				{/* RASPRODATO baner — SAMO mobile (drops; poslovna odluka, CRM-editabilan) */}
				{cfg.saleBanner && (
					<section className="sale-banner only-m">
						<h2 className="sb-title">{cfg.saleBanner.title}</h2>
						{cfg.saleBanner.lines.map((l, i) => <p className="sb-line" key={i}>{l}</p>)}
					</section>
				)}

				{/* MARQUEE (deljen sa početnom, bez naslova) */}
				<TopChoice bare items={cfg.marqueeImgs} />

				{/* INTRO */}
				<section className={`revo ${bn ? 'revo-bundle' : ''}`}>
					<h2>{cfg.introH}</h2>
					{mt
						? <p className="revo-p-thin"><span className="only-d">{mt.introSub}</span><span className="only-m">{mt.introSubMob}</span></p>
						: cfg.introP && cfg.introP.split('\n\n').map((p, i) => <p key={i}>{p}</p>)}
				</section>

				{/* BUNDLE: ŠTA DOBIJAŠ (na živom sleep-bundle-u NE postoji → renderBundleGrids) */}
				{renderBundleGrids && cfg.components && (
					<section className="inside">
						<h2 className="sec-h">Šta Dobijaš u Paketu</h2>
						<div className="inside-grid">
							{cfg.components.map(c => (
								<div className="inside-card" key={c.name}>
									<div className="inside-img"><img src={c.img} alt={c.name} /></div>
									<div className="inside-name">{c.name}</div>
								</div>
							))}
						</div>
					</section>
				)}

				{/* BUNDLE: BENEFITI (na živom je unutar „Koji su Benefiti?" whygrid → renderBundleGrids) */}
				{renderBundleGrids && cfg.benefits && (
					<section className="benefits">
						<div className="ben-list">
							{cfg.benefits.map(b => <div className="ben" key={b}><span className="ben-c">✓</span>{b}</div>)}
						</div>
					</section>
				)}

				{/* Marketing sekcije 1:1 sa live PDP-a (PRE TrustBar-a) */}
				{extrasBefore.length > 0 && <Extras list={extrasBefore} scrollToBuy={scrollToBuy} />}

				{/* TRUST BAR (deljen sa početnom) */}
				<TrustBar />

				{/* Marketing sekcije POSLE TrustBar-a (afterTrust: koraci, whygrid) */}
				{extrasAfter.length > 0 && <Extras list={extrasAfter} scrollToBuy={scrollToBuy} />}

				{/* VIDEO (live mouth-tape ga NEMA → showVideoCarousel:false) */}
				{cfg.showVideoCarousel !== false && (
					<>
						<VideoCarousel videos={cfg.videos} />
						{!dr && <div className="center-cta"><a href="#izaberite" onClick={scrollToBuy} className="btn btn-purple">PORUČI NORO</a></div>}
					</>
				)}

				{cfg.showWhyLove && <WhyLove />}
				{cfg.showUtisci && (
					/* Utisci: sleep/deep bundle sakriva celu sekciju na mobu (na zivom je nema u mob DOM-u) */
					<div className={(sl || de) ? 'utisci-hide-m' : undefined}>
						<Reviews imgs={cfg.utisciImgs} cols={cfg.utisciCols} showCta={cfg.showUtisciCta} eyebrow={utisciEyebrow} title={utisciTitle} />
					</div>
				)}

				{/* IZABERITE OPCIJU */}
				<section className={`buy ${cfg.buyBlue ? 'buy-blue' : ''} ${cfg.buyHeadingDark ? 'buy-h-dark' : ''}`} id="izaberite">
					<div className="buy-box">
						<h2 className="buy-h">{buyTitle}</h2>
						{buySub && <p className="buy-sub">{buySub}</p>}
						<div role="radiogroup" aria-label={buyTitle}>
						{variants.map((opt, i) => {
							const label = opts ? opts[Math.min(i, opts.length - 1)] : null;
							const ribbon = label ? label.ribbon : opt.ribbon;
							const title = label ? label.title : opt.title;
							const badge = label ? label.badge : opt.badge;
							const ship = label ? label.ship : opt.ship;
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
									{ribbon && <span className="opt-ribbon">{ribbon}{cfg.variantThumbs && <span className="opt-ribbon-fold" />}</span>}
									<div className="opt-thumb">
										{cfg.variantThumbs
											? <img src={cfg.variantThumbs[Math.min(i, cfg.variantThumbs.length - 1)]} alt="" />
											: Array.from({length: Math.min(opt.pack, 3)}).map((_, k) => <img key={k} src={cfg.image} alt="" style={{left: `${k * 9}px`, zIndex: opt.pack - k}} />)}
									</div>
									<div className="opt-mid">
										<div className="opt-title">{title}</div>
										{badge && <span className="opt-badge">{badge}</span>}
										<div className="opt-ship">{ship}</div>
										{/* Selektor boje (Bež/Crna) — SAMO opcija 1 (i===0), i to kad je izabrana. */}
										{buyColors && i === 0 && i === sel && (
											<div className="opt-color" onClick={(e) => e.stopPropagation()}>
												<label className="opt-color-l" htmlFor={`opt-color-${cfg.handle}`}>{cfg.buyColorLabel || 'Boja'}</label>
												<select id={`opt-color-${cfg.handle}`} className="opt-color-s" value={activeColor ?? buyColors[0]} onChange={(e) => setColor(e.target.value)}>
													{buyColors.map(cl => <option key={cl} value={cl}>{cl}</option>)}
												</select>
											</div>
										)}
									</div>
									<div className="opt-price">
										<div className="opt-now">{money(opt.price)}</div>
										{opt.compare && <div className="opt-was">{money(opt.compare)}</div>}
									</div>
								</div>
							);
						})}
						</div>
						<button type="button" className="btn btn-buy" onClick={addToCart}>
							{buyCta}
							{cfg.buyStyle !== 'small' && (cfg.buyBlue
								? <span className="btn-cart" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/></svg></span>
								: <span aria-hidden="true">🛒</span>)}
						</button>
					</div>
				</section>

				<IgFeed imgs={cfg.igImgs} />
				<Faq title={cfg.faqTitle} sub={cfg.faqSub} items={cfg.faqItems} />

				{/* STICKY ATC */}
				<div className="sticky-atc">
					<div className="sa-info"><div className="sa-title">{stickyTitle}</div><div className="sa-prices">{v.compare && <span className="sa-was">{money(v.compare)}</span>} <span className="sa-now">{money(v.price)}</span></div></div>
					<button type="button" className="sa-btn" onClick={addToCart}>{stickyCta}</button>
				</div>
			</div>

			<style jsx>{`
				.pdp{color:#121212}
				.only-m{display:none}
				.btn{display:inline-block;text-align:center;font-weight:600;letter-spacing:.01em;border:0;cursor:pointer;border-radius:10px;padding:11px 16px;font-size:1rem}
				.btn-purple{background:#7f4099;color:#fff}.btn-purple:hover{filter:brightness(1.07)}
				.center-cta{text-align:center;margin:-6px 0 10px}
				.sec-h{text-align:center;font-size:2.2rem;font-weight:800;margin:0 0 28px}

				.hero{max-width:1200px;margin:0 auto;padding:40px 40px 20px;display:grid;grid-template-columns:1.35fr 1fr;gap:48px;align-items:center}
				@media(min-width:901px){.hero{max-width:none;width:80%;padding:40px 0 20px}}
				.hero-badge{display:inline-block;background:#7f4099;color:#fff;font-weight:700;font-size:.8rem;padding:7px 16px;border-radius:30px}
				.hero-title{font-size:2.85rem;font-weight:800;line-height:1.14;margin:16px 0 12px;letter-spacing:-.01em}
				.hero-sub{font-size:1rem;color:#222;margin:0 0 14px;line-height:1.8}
				.hero-sub:last-of-type{margin-bottom:24px}
				.hero-cta{margin-bottom:26px}
				.hero-trust{display:flex;gap:14px;background:rgba(3,98,154,.1);border-radius:15px;padding:16px}
				.ht{flex:1;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;font-weight:600;font-size:.875rem;color:#2e2e2e}
				.ht-ic{width:40px;height:40px;color:#2e2e2e}
				.ht-ic :global(svg){width:100%;height:100%}
				.hero-card{position:relative;background:linear-gradient(155deg,#5b3aa8,#7c3f97 45%,#3d4fb0);border-radius:24px;padding:26px;display:flex;flex-direction:column;align-items:center;min-height:340px;justify-content:space-between}
				.hc-photo{width:100%;flex:1;display:flex;align-items:center;justify-content:center;padding:12px 0}
				.hc-photo img{width:100%;max-height:430px;object-fit:cover;border-radius:16px;display:block}
				.hc-top{color:#fff;font-weight:800;font-size:1.1rem;text-align:center;margin:0}
				.hc-imgs{display:flex;gap:8px;justify-content:center;align-items:center;flex:1;padding:14px 0}
				.hc-imgs img{max-height:200px;max-width:46%;height:auto;filter:drop-shadow(0 16px 30px rgba(0,0,0,.3))}
				.hc-bot{color:#fff;font-weight:800;font-size:1.3rem;letter-spacing:.04em;margin:0;text-align:center}
				/* gola hero slika (mouth-tape/drops): bez omota/gradijenta */
				.hero-photo{display:flex;align-items:center;justify-content:center}
				.hero-photo img{width:100%;max-width:100%;height:auto;border-radius:24px;display:block}
				/* RASPRODATO baner (drops, SAMO mob) — bg #67337d, centriran beli tekst */
				.sale-banner{background:#67337d;padding:26px 20px;text-align:center;color:#fff}
				.sb-title{font-size:2.2rem;font-weight:800;margin:0 0 10px;letter-spacing:.02em}
				.sb-line{font-size:.95rem;line-height:1.5;margin:0 0 6px;color:#fff;font-weight:400}
				.sb-line:last-child{margin-bottom:0}

				.revo{text-align:center;max-width:760px;margin:0 auto;padding:54px 24px 10px}
				.revo h2{font-size:2rem;font-weight:800;margin:0 0 10px}
				.revo p{font-size:1.15rem;font-weight:700;color:#222;margin:0}
				.revo .revo-p-thin{font-size:1.25rem;font-weight:400;color:#222;line-height:1.5}
				/* sleep bundle intro: veliki centriran „Revolucija…" H2 (siri, do 2 reda) + bold podnaslov */
				.revo-bundle{max-width:900px;padding-top:60px}
				.revo-bundle h2{font-size:2.2rem;line-height:1.18}
				.revo-bundle p{font-size:1.3rem;margin-top:12px}
				/* Utisci (sleep bundle): cela sekcija skrivena na mobu (na zivom je nema) */
				.utisci-hide-m{display:block}

				.inside{max-width:1100px;margin:0 auto;padding:34px 40px}
				.inside-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:20px}
				.inside-card{background:#f5f5f6;border-radius:18px;padding:18px;text-align:center}
				.inside-img{background:#fff;border-radius:12px;padding:14px;margin-bottom:12px}
				.inside-img img{height:120px;width:auto;object-fit:contain}
				.inside-name{font-weight:800}

				.benefits{max-width:760px;margin:0 auto;padding:10px 24px 24px}
				.ben-list{display:flex;flex-direction:column;gap:14px}
				.ben{display:flex;align-items:center;gap:12px;font-weight:800;font-size:1.1rem}
				.ben-c{flex:none;width:28px;height:28px;border-radius:50%;background:#7f4099;color:#fff;display:flex;align-items:center;justify-content:center;font-size:.9rem}

				.uniq{max-width:900px;margin:0 auto;padding:14px 40px}
				.uniq-box{background:repeating-linear-gradient(45deg,#eef0f3,#eef0f3 14px,#e4e7ec 14px,#e4e7ec 28px);border-radius:16px;padding:22px 26px;color:#5a6472}
				.uniq-box ul{margin:8px 0 0;padding-left:20px}

				.buy{max-width:760px;margin:0 auto;padding:30px 24px;scroll-margin-top:90px}
				.buy-box{border:2px solid #7f4099;border-radius:22px;padding:28px 24px}
				.buy-h{text-align:center;color:#03629a;font-size:2rem;font-weight:800;margin:0 0 22px}
				.opt{position:relative;display:grid;grid-template-columns:auto 1fr auto;gap:14px;align-items:center;border:2px solid #dfe3ea;border-radius:14px;padding:14px 16px;margin-bottom:18px;cursor:pointer;transition:.15s}
				.opt.on{border-color:#03629a;background:#eef4ff}
				.opt-ribbon{position:absolute;top:-12px;right:14px;background:#e30814;color:#fff;font-weight:800;font-size:.78rem;padding:4px 12px;border-radius:4px}
				.opt-thumb{position:relative;width:64px;height:54px}
				.opt-thumb img{position:absolute;top:0;height:54px;width:auto;object-fit:contain}
				.opt-title{font-weight:800;font-size:1.05rem}
				.opt-badge{display:inline-block;background:#03629a;color:#fff;font-size:.75rem;font-weight:700;padding:3px 10px;border-radius:20px;margin:4px 0}
				.opt-ship{color:#666;font-size:.85rem}
				.opt-price{text-align:right}
				.opt-now{font-weight:800;font-size:1.15rem}
				.opt-was{color:#9a9a9a;text-decoration:line-through;font-size:.9rem}
				.btn-buy{width:100%;background:#03629a;color:#fff;border:0;border-radius:12px;padding:18px;font-weight:800;font-size:1.05rem;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:10px}
				.btn-buy:hover{filter:brightness(1.08)}

				/* buyStyle:'small' — mouth-tape buy-box (mali sivi heading, ljubičasti ATC,
				   jedna thumb slika, precrtano #555, bez gradijent bordera oko boxa) */
				.pdp-sm .buy-box{border:0;padding:8px 0}
				.pdp-sm .buy-h{color:#2e2e2e;font-size:14px;font-weight:400;text-transform:uppercase;margin:0 0 18px}
				.pdp-sm .opt{border:1px solid #dedede}
				.pdp-sm .opt.on{border:2px solid #03629a;background:#d4e8fb}
				.pdp-sm .opt-ribbon{top:-14px;right:-6px;border-radius:3px;font-size:13px;font-weight:700;line-height:1.2}
				.pdp-sm .opt-ribbon-fold{position:absolute;top:100%;right:0;border-left:6px solid transparent;border-top:6px solid #9c060e}
				.pdp-sm .opt-thumb{width:56px;height:56px}
				.pdp-sm .opt-thumb img{position:static;width:56px;height:56px;object-fit:contain}
				.pdp-sm .opt-was{color:#555}
				.pdp-sm .btn-buy{background:#7f4099}

				/* buyBlue (drops): H2 #06629a Inter 900 30px + podnaslov „05.05. NOVA TURA",
				   selektovano #d4e8fb, ATC plavi #03629a + bela cart SVG (ne 🛒 emoji) */
				.buy-blue .buy-h{color:#06629a;font-size:30px;font-weight:900;margin:0 0 6px}
				.buy-blue .buy-sub{text-align:center;color:#03629a;font-weight:700;font-size:1.05rem;margin:0 0 22px}
				.buy-blue .opt.on{border-color:#03629a;background:#d4e8fb}
				.buy-blue .opt-ribbon{top:-14px;right:-6px;border-radius:3px}
				.buy-blue .opt-ribbon-fold{position:absolute;top:100%;right:0;border-left:6px solid transparent;border-top:6px solid #9c060e}
				.buy-blue .btn-buy{background:#03629a}
				.btn-cart{display:inline-flex;align-items:center}
				.btn-cart :global(svg){width:20px;height:20px;color:#fff}
				/* drops per-opciju Kaching thumb — statična slika (kao mouth-tape), ne stack */
				.buy-blue .opt-thumb{width:60px;height:60px}
				.buy-blue .opt-thumb img{position:static;width:60px;height:60px;object-fit:contain}
				/* earplugs: H2 taman (živo NIJE plav) iako je box buyBlue stil */
				.buy-h-dark .buy-h{color:#121212}
				/* earplugs: selektor boje (Bež/Crna) unutar izabrane opcije 1 */
				.opt-color{margin-top:8px;display:flex;flex-direction:column;gap:4px}
				.opt-color-l{font-size:.8rem;font-weight:700;color:#151515}
				.opt-color-s{border:1px solid #b7c9de;border-radius:8px;padding:7px 10px;font-size:.9rem;background:#fff;color:#151515;max-width:180px;cursor:pointer}

				.sticky-atc{display:none;position:fixed;left:0;right:0;bottom:0;z-index:50;background:linear-gradient(90deg,#3d4fb0,#7f4099);padding:12px 16px;align-items:center;justify-content:space-between;gap:12px;box-shadow:0 -4px 16px rgba(0,0,0,.18)}
				.sa-info{min-width:0;flex:1}
				.sa-title{color:#fff;font-weight:800;font-size:1rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
				.sa-prices{display:flex;gap:8px;align-items:baseline;white-space:nowrap}
				.sa-was{color:#d9d2ea;text-decoration:line-through;font-size:.85rem}
				.sa-now{color:#fff;font-weight:800;font-size:1.1rem;white-space:nowrap}
				.sa-btn{background:#fff;color:#7f4099;border:0;border-radius:30px;padding:13px 22px;font-weight:800;font-size:.95rem;cursor:pointer;flex:none}

				@media(max-width:900px){
					.only-m{display:inline}
					.only-d{display:none}
					.hero{grid-template-columns:1fr;padding:20px 18px;gap:24px}
					.hero-text{order:2;display:flex;flex-direction:column;align-items:center;text-align:center}
					.hero-card{order:1;min-height:300px}
					.hero-photo{order:1}
					.hero-title{font-size:1.9rem}
					.hero-trust{width:100%}
					.revo{padding:38px 20px 6px}.revo h2{font-size:1.6rem}
					.revo .revo-p-thin{font-size:1.05rem}
					.revo-bundle h2{font-size:1.5rem}
					.revo-bundle p{font-size:1.05rem}
					/* sleep bundle: Utisci sekcija skrivena na mobu (na zivom je nema u DOM-u) */
					.utisci-hide-m{display:none}
					.sec-h{font-size:1.7rem}
					.buy-h{font-size:1.6rem}
					.pdp-sm .buy-h{font-size:14px}
					.buy-blue .buy-h{font-size:1.6rem}
					.buy-blue .buy-sub{font-size:1rem}
					/* sale-banner je only-m section — mora block (only-m utility je inline) */
					.sale-banner{display:block}
					.sb-title{font-size:1.9rem}
					.sa-now,.sa-prices{white-space:nowrap}
					.sticky-atc{display:flex}
					.pdp{padding-bottom:74px}
				}
				@media(max-width:360px){.sa-was{font-size:.8rem}.sa-now{font-size:1rem}}
			`}</style>
		</NoroLayout>
	);
}
