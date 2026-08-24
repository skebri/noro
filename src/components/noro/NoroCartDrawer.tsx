// Noro cart drawer (custom, 1:1 with noro.rs UpCart). Server-authoritative
// pricing via CRM /price-cart; upsell offers come from CRM cart_upsells rules
// (trigger product in cart → offer). Shares state with checkout (localStorage).
'use client';

import {useCallback, useEffect, useState} from 'react';
import {useCart, type CartLine} from '@/lib/cart';
import {CRM_PUBLIC_BASE} from '@/lib/env.public';
import {formatAmount as money} from '@/modules/pricing';
import {useShop} from '@/lib/useShop';
import {track} from '@/lib/shopTrack';

// 8 pojedinačnih payment badge-ova, živi redosled (Apple/Google Pay/PayPal/AMEX/VISA/MC/Maestro/DPay).
const PAY_BADGES = [
	{src: '/files/pay-applepay.svg', alt: 'Apple Pay'},
	{src: '/files/pay-gpay.svg', alt: 'Google Pay'},
	{src: '/files/pay-paypal.svg', alt: 'PayPal'},
	{src: '/files/pay-amex.svg', alt: 'American Express'},
	{src: '/files/pay-visa.svg', alt: 'Visa'},
	{src: '/files/pay-mastercard.svg', alt: 'Mastercard'},
	{src: '/files/pay-maestro.svg', alt: 'Maestro'},
	{src: '/files/pay-dpay.svg', alt: 'D Pay'},
];

// Prag poklona-iznenađenja za RS = 5000 RSD (živi noro.rs). NIJE 2× prag dostave.
// Fallback konstanta — CRM još ne vraća gift_threshold u resolve/price-cart payloadu.
const GIFT_THRESHOLD_RS = 5000;

// Tag (cenovnica) ikona za tier pilulu.
const TagIcon = () => (
	<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.3"/>
	</svg>
);

type Priced = {
	currency: string; base?: number; subtotal?: number; discount: number; shipping: number; total: number;
	free_shipping_threshold: number | null; couponError?: string | null; coupon_error?: string | null;
	coupon?: {code: string} | null; lines?: {handle: string; variant_id: number | null; qty: number; line_total: number}[];
};

export default function NoroCartDrawer() {
	const cart = useCart();
	const shop = useShop();
	const [priced, setPriced] = useState<Priced | null>(null);
	const [coupon, setCoupon] = useState('');
	const [catalog, setCatalog] = useState<any[]>([]);

	useEffect(() => { try { setCoupon(localStorage.getItem('noro_coupon') || ''); } catch {} }, []);
	useEffect(() => {
		fetch(`${CRM_PUBLIC_BASE}/public/storefront/shop/catalog?slug=noro-rs&market=RS`, {cache: 'no-store'})
			.then(r => r.ok ? r.json() : null).then(d => setCatalog(d?.products || [])).catch(() => {});
	}, []);

	const reprice = useCallback(() => {
		if (!cart.lines.length) { setPriced(null); return; }
		fetch(`${CRM_PUBLIC_BASE}/public/storefront/shop/price-cart`, {
			method: 'POST', headers: {'Content-Type': 'application/json'}, cache: 'no-store',
			body: JSON.stringify({slug: 'noro-rs', market_code: 'RS', coupon_code: coupon || '', items: cart.lines.map(l => ({handle: l.handle, variant_id: l.variantId || null, qty: l.qty}))}),
		}).then(r => r.ok ? r.json() : null).then(setPriced).catch(() => {});
	}, [cart.lines, coupon]);
	useEffect(() => { if (cart.open) reprice(); }, [cart.open, reprice]);
	useEffect(() => { try { window.dispatchEvent(new Event('noro-cart-change')); } catch {} }, [cart.lines]);

	const cur = priced?.currency || 'RSD';
	const base = priced?.base ?? cart.subtotal;
	const freeThr = priced?.free_shipping_threshold || shop?.market?.free_shipping_threshold || 3000;
	const giftThr = shop?.market?.gift_threshold || GIFT_THRESHOLD_RS;
	// CTA total = subtotal proizvoda BEZ dostave (dostava se dodaje tek na checkoutu).
	const ctaTotal = priced ? priced.total - (priced.shipping || 0) : cart.subtotal;
	// Tier/compareAt ušteda (server-authoritative kad postoji: base − subtotal; fallback cart.savings).
	const savings = priced ? Math.max(0, (priced.base ?? 0) - (priced.total - (priced.shipping || 0) + (priced.discount || 0))) || cart.savings : cart.savings;
	const lineTotal = (i: number) => priced?.lines?.[i]?.line_total ?? (cart.lines[i].unitPrice * cart.lines[i].qty);

	// progress: 0..50% toward free shipping, 50..100% toward gift
	const pct = base >= freeThr ? Math.min(100, 50 + ((base - freeThr) / (giftThr - freeThr)) * 50) : (base / freeThr) * 50;
	const progressMsg = base < freeThr
		? <>još {money(freeThr - base, cur)} do Besplatne dostave</>
		: base < giftThr ? <>još {money(giftThr - base, cur)} do POKLONA Iznenađenja</>
		: <>Ostvarili ste Besplatnu dostavu + Poklon</>;

	// Naziv tier varijante iz stavki u korpi (za pilulu u POPUST redu).
	const tierVariant = cart.lines.find(l => l.variantName && l.qty > 1)?.variantName || cart.lines.find(l => l.variantName)?.variantName || '';

	// Upsell = LISTA (kao živo, ne 1 kartica). CRM cart_upsells pravila (trigger u
	// korpi → offer van korpe) idu prvo; zatim se dopunjuje katalogom (ne-bundle,
	// nije u korpi) do ~4 kartice, da lista uvek deluje kao živi Upcart.
	const inCart = (h: string) => cart.lines.some(l => l.handle === h);
	const seen = new Set<string>();
	const ruleOffers = (shop?.upsells || [])
		.filter(u => u.offer?.handle && !inCart(u.offer.handle) && (!u.trigger_handle || inCart(u.trigger_handle)))
		.map(u => u.offer)
		.filter(o => o && o.handle && !seen.has(o.handle) && seen.add(o.handle));
	const catalogFill = catalog
		.filter(p => p.type !== 'bundle' && !inCart(p.handle) && !seen.has(p.handle) && seen.add(p.handle));
	const upsells = [...ruleOffers, ...catalogFill].slice(0, 4);
	const addUpsell = (p: any) => {
		cart.add({handle: p.handle, title: p.title, image: p.image, variantId: null, variantName: null, qty: 1, unitPrice: p.price, compareAt: p.compareAt, type: p.type});
		track('add_to_cart', {value: p.price, currency: cur, content_name: p.title, items: [{id: p.handle, name: p.title, price: p.price, quantity: 1}]});
	};

	const applyCoupon = () => { try { localStorage.setItem('noro_coupon', coupon); } catch {} reprice(); };
	// A full navigation rather than a router push. This drawer renders on both routers during
	// the migration — `next/router` throws in the App Router and `next/navigation` throws in
	// the Pages Router, so neither hook is safe here. `/checkouts` is a Pages Router route and
	// a document request is what it needs anyway; a client transition into it would carry the
	// funnel's bundle along for no benefit.
	const checkout = () => { cart.setOpen(false); window.location.assign('/checkouts'); };

	return (
		<>
			{cart.open && <div className="nx-ov" onClick={() => cart.setOpen(false)} />}
			<aside className={`nx-drawer ${cart.open ? 'on' : ''}`} aria-hidden={!cart.open}>
				<div className="nx-hd">
					<h2>Tvoja Korpa • {cart.count}</h2>
					<button className="nx-x" aria-label="Zatvori" onClick={() => cart.setOpen(false)}>✕</button>
				</div>

				{cart.lines.length === 0 ? (
					<div className="nx-empty">Korpa je prazna.</div>
				) : (
					<>
						<div className="nx-prog">
							<p>{progressMsg}</p>
							<div className="nx-track">
								<div className="nx-fill" style={{width: `${pct}%`}} />
								<span className="nx-mile" style={{left: '50%'}} data-on={base >= freeThr}>
									<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M1 4h12v11H1zM13 8h4l4 4v3h-8z"/><circle cx="6" cy="18" r="1.7"/><circle cx="17" cy="18" r="1.7"/></svg>
									<em>Besplatna<br/>dostava</em>
								</span>
								<span className="nx-mile nx-mile-end" style={{left: '100%'}} data-on={base >= giftThr}>
									<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M20 11v9H4v-9M2 7h20v4H2zM12 20V7M12 7C12 7 10.8 3 8.5 3 7 3 6.5 4 6.5 5S7.5 7 9 7zM12 7c0 0 1.2-4 3.5-4C17 3 17.5 4 17.5 5S16.5 7 15 7z"/></svg>
									<em>Poklon<br/>iznenadjenja</em>
								</span>
							</div>
						</div>

						<div className="nx-items">
							{cart.lines.map((l, i) => (
								<div className="nx-li" key={l.handle + i}>
									<div className="nx-li-img">{l.image && <img src={l.image} alt={l.title} />}</div>
									<div className="nx-li-body">
										<b>{l.title}</b>
										<div className="nx-li-price">
											{l.compareAt && l.compareAt > l.unitPrice && <span className="nx-cmp">{money(l.compareAt * l.qty, cur)}</span>}
											<span className="nx-amt">{money(lineTotal(i), cur)}</span>
										</div>
										<div className="nx-qty">
											<button onClick={() => cart.setQty(i, l.qty - 1)} aria-label="Manje">−</button>
											<span>{l.qty}</span>
											<button onClick={() => cart.setQty(i, l.qty + 1)} aria-label="Više">+</button>
										</div>
										{l.variantName && l.qty > 1 && (
											<div className="nx-tier"><TagIcon /> {l.variantName}</div>
										)}
									</div>
									<button className="nx-del" aria-label="Ukloni" onClick={() => cart.remove(i)}>
										<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg>
									</button>
								</div>
							))}
						</div>

						{upsells.length > 0 && (
							<div className="nx-up">
								<h3>Često kupovano zajedno</h3>
								<div className="nx-up-list">
									{upsells.map(o => (
										<div className="nx-up-card" key={o.handle}>
											<div className="nx-up-img">{o.image && <img src={o.image} alt={o.title} />}</div>
											<div className="nx-up-body">
												<b>{o.title}</b>
												<div className="nx-li-price">
													{o.compareAt && o.compareAt > o.price && <span className="nx-cmp">{money(o.compareAt, cur)}</span>}
													<span className="nx-amt">{money(o.price, cur)}</span>
												</div>
												<button className="nx-up-add" onClick={() => addUpsell(o)}>DODAJ U KORPU</button>
											</div>
										</div>
									))}
								</div>
							</div>
						)}

						<div className="nx-ft">
							<div className="nx-cp">
								<input placeholder="Kupon kod" value={coupon} onChange={e => setCoupon(e.target.value)} />
								<button onClick={applyCoupon}>Primeni</button>
							</div>
							{priced?.couponError && <div className="nx-cp-err">{priced.couponError}</div>}
							{(savings > 0 || !!priced?.discount) && (
								<div className="nx-row nx-disc">
									<span className="nx-disc-l">POPUST{tierVariant && <span className="nx-tier nx-tier-sm"><TagIcon /> {tierVariant}</span>}{priced?.coupon ? ` (${priced.coupon.code})` : ''}</span>
									<span>− {money((savings || 0) + (priced?.discount || 0), cur)}</span>
								</div>
							)}
							<button className="nx-co" onClick={checkout}>Završi Kupovinu • {money(ctaTotal, cur)}</button>
							<div className="nx-pay">
								{PAY_BADGES.map(b => <img key={b.src} src={b.src} alt={b.alt} />)}
							</div>
						</div>
					</>
				)}
			</aside>

			<style jsx global>{`
				.nx-ov{position:fixed;inset:0;background:rgba(18,18,18,.45);z-index:90}
				.nx-drawer{position:fixed;top:0;right:0;height:100%;width:440px;max-width:94vw;background:#fff;z-index:91;transform:translateX(100%);transition:transform .3s cubic-bezier(.4,0,.2,1);display:flex;flex-direction:column;font-family:Inter,system-ui,sans-serif;color:#121212}
				.nx-drawer.on{transform:translateX(0)}
				.nx-hd{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid #eee}
				.nx-hd h2{margin:0;font-size:22px;font-weight:700}
				.nx-x{background:#f4f4f4;border:0;width:38px;height:38px;border-radius:50%;font-size:16px;cursor:pointer}
				.nx-empty{flex:1;display:flex;align-items:center;justify-content:center;color:#999}
				.nx-prog{padding:20px 22px 8px}
				.nx-prog p{margin:0 0 18px;text-align:center;font-size:1.05rem}
				.nx-track{position:relative;height:6px;background:#eee;border-radius:6px;margin:0 20px 50px}
				.nx-fill{height:100%;background:#7f4099;border-radius:6px;transition:width .3s}
				.nx-mile{position:absolute;top:-15px;transform:translateX(-50%);width:36px;height:36px;border-radius:50%;background:#e3e3e3;color:#8a8a8a;display:flex;align-items:center;justify-content:center;z-index:1}
				.nx-mile.nx-mile-end{transform:translateX(-100%)}
				.nx-mile[data-on="true"]{background:#7f4099;color:#fff}
				.nx-mile em{position:absolute;top:42px;left:50%;transform:translateX(-50%);font-style:normal;font-size:.72rem;font-weight:600;color:#121212;text-align:center;white-space:nowrap;line-height:1.15}
				.nx-mile.nx-mile-end em{left:auto;right:0;transform:none;text-align:right}
				.nx-items{flex:1;overflow-y:auto;padding:8px 22px}
				.nx-li{display:flex;gap:14px;padding:18px 0;border-bottom:1px solid #f0f0f0}
				.nx-li-img{width:80px;height:80px;border-radius:8px;background:#fff;border:2px solid #03629a;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center;padding:3px;box-sizing:border-box}
				.nx-li-img img{width:100%;height:100%;object-fit:contain}
				.nx-li-body{flex:1;min-width:0}
				.nx-li-body b{font-size:1.05rem;font-weight:800}
				.nx-li-price{margin:4px 0 10px;display:flex;align-items:center;gap:8px}
				.nx-cmp{color:#9a9a9a;text-decoration:line-through;font-size:.95rem}
				.nx-amt{font-weight:800;font-size:1.05rem}
				.nx-qty{display:inline-flex;align-items:center;border:1px solid #ddd;border-radius:9px}
				.nx-qty button{width:38px;height:38px;border:0;background:#fff;font-size:18px;cursor:pointer;border-radius:9px}
				.nx-qty span{width:40px;text-align:center;font-weight:700}
				.nx-tier{display:inline-flex;align-items:center;gap:8px;margin-top:10px;background:#f4f4f4;color:#2e2e2e;border-radius:999px;padding:6px 12px;font-size:13px;font-weight:700;text-transform:uppercase;line-height:1}
				.nx-del{background:none;border:0;color:#9a9a9a;cursor:pointer;align-self:flex-start;padding:2px}
				.nx-up{padding:22px;text-align:center;border-top:1px solid #f0f0f0}
				.nx-up h3{font-size:1.25rem;font-weight:800;margin:0 0 16px}
				.nx-up-list{display:flex;flex-direction:column;gap:12px}
				.nx-up-card{display:flex;gap:14px;align-items:center;background:#fafafa;border-radius:14px;padding:14px;text-align:left}
				.nx-up-img{width:84px;height:84px;border-radius:10px;background:#fff;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center}
				.nx-up-img img{width:100%;height:100%;object-fit:contain}
				.nx-up-body{flex:1;min-width:0}
				.nx-up-body b{font-weight:800}
				.nx-up-add{margin-top:8px;width:100%;background:#7f4099;color:#fff;border:0;border-radius:10px;padding:13px;font-weight:800;font-size:14px;cursor:pointer}
				.nx-ft{border-top:1px solid #eee;padding:18px 22px;background:#fafafa}
				.nx-cp{display:flex;gap:10px;margin-bottom:12px}
				.nx-cp input{flex:1;border:1px solid #ddd;border-radius:10px;padding:14px 14px;font-size:.95rem}
				.nx-cp button{background:#7f4099;color:#fff;border:0;border-radius:10px;padding:0 26px;font-weight:800;cursor:pointer}
				.nx-cp-err{color:#c0392b;font-size:.85rem;margin-bottom:8px}
				.nx-row{display:flex;justify-content:space-between;align-items:center;font-size:.95rem;color:#444;margin:6px 0}
				.nx-disc-l{display:inline-flex;align-items:center;gap:10px;font-weight:700;text-transform:uppercase}
				.nx-tier-sm{margin-top:0;padding:4px 10px;font-size:11px}
				.nx-co{width:100%;background:#7f4099;color:#fff;border:0;border-radius:10px;padding:18px;font-size:16px;font-weight:800;cursor:pointer;margin-top:6px}
				.nx-pay{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:16px auto 0;max-width:100%}
				.nx-pay img{height:32px;width:auto;display:block}
				@media(max-width:520px){.nx-drawer{width:100vw;max-width:100vw}}
			`}</style>
		</>
	);
}
