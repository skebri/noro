// Noro cart drawer (custom, 1:1 with noro.rs UpCart). Server-authoritative
// pricing via CRM /price-cart; upsell offers come from CRM cart_upsells rules
// (trigger product in cart → offer). Shares state with checkout (localStorage).
'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {useCart, type CartLine} from '@/lib/cart';
import {priceCart} from '@/lib/crmPublic';
import {compareFor, tierLabelFor, unitPriceFor} from '@/lib/offers';
import {formatAmount as money} from '@/modules/pricing';
import {useCatalog} from '@/lib/useCatalog';
import {useShop} from '@/lib/useShop';
import {track, trackAddedToCart} from '@/lib/shopTrack';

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
// Fallback konstanta — koristi se samo dok CRM resolve ne vrati `gift_threshold`.
const GIFT_THRESHOLD_RS = 5000;
// Fallback za prag besplatne dostave dok CRM ne odgovori (RS market config = 3000 RSD).
const FREE_SHIPPING_THRESHOLD_RS = 3000;

// Tag (cenovnica) ikona za tier pilulu.
const TagIcon = () => (
	<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.3"/>
	</svg>
);

type PricedLine = {handle: string; variant_id?: string | number | null; qty: number; line_total: number};
type Priced = {
	currency?: string | null; base?: number | null; subtotal?: number | null; discount?: number | null; shipping?: number | null; total: number;
	free_shipping_threshold?: number | null; couponError?: string | null; coupon_error?: string | null;
	coupon?: {code: string} | null; lines?: PricedLine[] | null;
};

/**
 * The server's total for a cart line. Matched on product and quantity, never on position: the
 * cart can change between the request and the answer, and a positional match would show the
 * wrong product's price under a line for the render in between.
 */
function serverLineTotal(priced: Priced | null, line: CartLine): number | null {
	const match = priced?.lines?.find(l => l.handle === line.handle && l.qty === line.qty && String(l.variant_id ?? '') === String(line.variantId ?? ''));
	return match ? match.line_total : null;
}

/** Whether a priced answer still describes this cart (same products and quantities). */
function pricedMatchesCart(priced: Priced | null, lines: CartLine[]): priced is Priced {
	if (!priced?.lines || priced.lines.length !== lines.length) return false;
	return lines.every(line => serverLineTotal(priced, line) != null);
}

export default function NoroCartDrawer() {
	const cart = useCart();
	const shop = useShop();
	const {products: catalog} = useCatalog();
	const [priced, setPriced] = useState<Priced | null>(null);
	const [pricing, setPricing] = useState<'idle' | 'loading' | 'error'>('idle');
	const [coupon, setCoupon] = useState('');
	const [appliedCoupon, setAppliedCoupon] = useState('');
	const requestSeq = useRef(0);
	const cur = priced?.currency || shop?.market?.currency || 'RSD';

	useEffect(() => {
		try {
			const saved = localStorage.getItem('noro_coupon') || '';
			setCoupon(saved);
			setAppliedCoupon(saved);
		} catch {}
	}, []);

	const reprice = useCallback(async () => {
		if (!cart.lines.length) { setPriced(null); setPricing('idle'); return; }
		const seq = ++requestSeq.current;
		setPricing('loading');
		const result = await priceCart({coupon_code: appliedCoupon || undefined, items: cart.lines.map(l => ({handle: l.handle, variant_id: l.variantId ?? null, qty: l.qty}))});
		// A slower answer to an older cart must not overwrite a newer one.
		if (seq !== requestSeq.current) return;
		if (result && typeof result.total === 'number') { setPriced(result); setPricing('idle'); }
		else { setPriced(null); setPricing('error'); }
	}, [cart.lines, appliedCoupon]);
	useEffect(() => { if (cart.open) void reprice(); }, [cart.open, reprice]);
	useEffect(() => { try { window.dispatchEvent(new Event('noro-cart-change')); } catch {} }, [cart.lines]);

	// Analytics for every cart mutation, wherever it came from (PDP, card, drawer, upsell).
	useEffect(() => cart.onChange(change => {
		if (change.kind === 'remove') {
			track('remove_from_cart', {value: change.line.quoted, currency: cur, content_name: change.line.title, items: [{id: change.line.handle, name: change.line.title, price: unitPriceFor(change.line.quoted, change.line.qty), quantity: change.line.qty}]});
		} else if (change.kind === 'update') {
			const line = change.line;
			const unit = unitPriceFor(line.quoted, line.qty);
			track(change.delta > 0 ? 'add_to_cart' : 'remove_from_cart', {value: unit * Math.abs(change.delta), currency: cur, content_name: line.title, items: [{id: line.handle, name: line.title, price: unit, quantity: Math.abs(change.delta)}]});
		}
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}), []);
	useEffect(() => {
		if (!cart.open || !cart.lines.length) return;
		track('view_cart', {value: cart.subtotal, currency: cur, items: cart.lines.map(l => ({id: l.handle, name: l.title, price: unitPriceFor(l.quoted, l.qty), quantity: l.qty}))});
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [cart.open]);

	const live = pricedMatchesCart(priced, cart.lines) ? priced : null;
	// Pre-discount subtotal: the CRM sends it as `base` on one checkout and `subtotal` on the other.
	const base = live ? (live.base ?? live.subtotal ?? cart.subtotal) : cart.subtotal;
	const freeThr = live?.free_shipping_threshold ?? shop?.market?.free_shipping_threshold ?? FREE_SHIPPING_THRESHOLD_RS;
	const giftThr = shop?.market?.gift_threshold ?? GIFT_THRESHOLD_RS;
	const discount = live?.discount ?? 0;
	// CTA total = subtotal proizvoda BEZ dostave (dostava se dodaje tek na checkoutu).
	const ctaTotal = live ? live.total - (live.shipping ?? 0) : cart.subtotal;
	// Tier/compareAt ušteda — iz cena koje je kupac video (server ne šalje compare-at cene).
	const savings = cart.savings;
	const lineTotal = (line: CartLine) => serverLineTotal(live, line) ?? line.quoted;
	const couponError = live?.couponError ?? live?.coupon_error ?? null;

	// progress: 0..50% toward free shipping, 50..100% toward gift
	const pct = base >= freeThr
		? (giftThr > freeThr ? Math.min(100, 50 + ((base - freeThr) / (giftThr - freeThr)) * 50) : 100)
		: (freeThr > 0 ? (base / freeThr) * 50 : 50);
	const progressMsg = base < freeThr
		? <>još {money(freeThr - base, cur)} do Besplatne dostave</>
		: base < giftThr ? <>još {money(giftThr - base, cur)} do POKLONA Iznenađenja</>
		: <>Ostvarili ste Besplatnu dostavu + Poklon</>;

	// Naziv tier varijante iz stavki u korpi (za pilulu u POPUST redu).
	const tierVariant = cart.lines.map(tierLabelFor).find((label, i) => label && cart.lines[i]!.qty > 1) || cart.lines.map(tierLabelFor).find(Boolean) || '';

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
	const addUpsell = (p: {handle: string; title: string; image?: string | null; price: number; compareAt?: number | null; type?: string | null}) => {
		const added = {handle: p.handle, title: p.title, image: p.image ?? null, variantId: null, variantName: null, qty: 1, quoted: p.price, compareAt: p.compareAt ?? null, type: p.type ?? 'simple'};
		cart.add(added);
		trackAddedToCart(added, {lines: [...cart.lines, added], subtotal: cart.subtotal + p.price, currency: cur});
	};

	const applyCoupon = () => {
		const code = coupon.trim();
		try { localStorage.setItem('noro_coupon', code); } catch {}
		setAppliedCoupon(code);
	};
	// A full navigation rather than a router push. This drawer renders on both routers during
	// the migration — `next/router` throws in the App Router and `next/navigation` throws in
	// the Pages Router, so neither hook is safe here. `/checkouts` is a Pages Router route and
	// a document request is what it needs anyway; a client transition into it would carry the
	// funnel's bundle along for no benefit.
	// eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberate, see above
	const checkout = () => { cart.setOpen(false); window.location.assign('/checkouts'); };

	return (
		<>
			{cart.open && <div className="nx-ov" onClick={() => cart.setOpen(false)} />}
			<aside className={`nx-drawer ${cart.open ? 'on' : ''}`} aria-hidden={!cart.open} inert={!cart.open} role="dialog" aria-modal={cart.open} aria-label="Korpa">
				<div className="nx-hd">
					<h2>Tvoja Korpa • {cart.count}</h2>
					<button type="button" className="nx-x" aria-label="Zatvori korpu" onClick={() => cart.setOpen(false)}>✕</button>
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

						{/* Everything above the footer scrolls together, so the checkout button is
						    reachable however many upsell cards there are and however short the screen. */}
						<div className="nx-body">
						<div className="nx-items">
							{cart.lines.map((l, i) => {
								const compare = compareFor(l, l.qty);
								const total = lineTotal(l);
								const label = tierLabelFor(l);
								return (
								<div className="nx-li" key={`${l.handle}:${l.variantId ?? ''}:${i}`}>
									<div className="nx-li-img">{l.image && <img src={l.image} alt="" />}</div>
									<div className="nx-li-body">
										<b>{l.title}</b>
										<div className="nx-li-price">
											{compare != null && compare > total && <span className="nx-cmp">{money(compare, cur)}</span>}
											<span className="nx-amt">{money(total, cur)}</span>
										</div>
										<div className="nx-qty" role="group" aria-label={`Količina: ${l.title}`}>
											<button type="button" onClick={() => cart.step(i, -1)} disabled={!cart.canStep(i, -1)} aria-label={`Manje: ${l.title}`}>−</button>
											<span aria-live="polite">{l.qty}</span>
											<button type="button" onClick={() => cart.step(i, 1)} disabled={!cart.canStep(i, 1)} aria-label={`Više: ${l.title}`}>+</button>
										</div>
										{label && l.qty > 1 && (
											<div className="nx-tier"><TagIcon /> {label}</div>
										)}
									</div>
									<button type="button" className="nx-del" aria-label={`Ukloni: ${l.title}`} onClick={() => cart.remove(i)}>
										<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14"/></svg>
									</button>
								</div>
								);
							})}
						</div>

						{upsells.length > 0 && (
							<div className="nx-up">
								<h3>Često kupovano zajedno</h3>
								<div className="nx-up-list">
									{upsells.map(o => (
										<div className="nx-up-card" key={o.handle}>
											<div className="nx-up-img">{o.image && <img src={o.image} alt="" loading="lazy" />}</div>
											<div className="nx-up-body">
												<b>{o.title}</b>
												<div className="nx-li-price">
													{o.compareAt && o.compareAt > o.price && <span className="nx-cmp">{money(o.compareAt, cur)}</span>}
													<span className="nx-amt">{money(o.price, cur)}</span>
												</div>
												<button type="button" className="nx-up-add" onClick={() => addUpsell(o)} aria-label={`Dodaj ${o.title} u korpu`}>DODAJ U KORPU</button>
											</div>
										</div>
									))}
								</div>
							</div>
						)}
						</div>

						<div className="nx-ft">
							<div className="nx-cp">
								<label htmlFor="nx-coupon" className="sr-only">Kupon kod</label>
								<input id="nx-coupon" placeholder="Kupon kod" value={coupon} onChange={e => setCoupon(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyCoupon(); } }} autoComplete="off" />
								<button type="button" onClick={applyCoupon} disabled={pricing === 'loading'}>Primeni</button>
							</div>
							{couponError && <div className="nx-cp-err" role="alert">{couponError}</div>}
							{live?.coupon && !couponError && <div className="nx-cp-ok">Kupon „{live.coupon.code}&ldquo; primenjen ✓</div>}
							{pricing === 'error' && <div className="nx-cp-err" role="status">Cene će biti potvrđene na strani za plaćanje.</div>}
							{(savings > 0 || discount > 0) && (
								<div className="nx-row nx-disc">
									<span className="nx-disc-l">POPUST{tierVariant && <span className="nx-tier nx-tier-sm"><TagIcon /> {tierVariant}</span>}{live?.coupon ? ` (${live.coupon.code})` : ''}</span>
									<span>− {money(savings + discount, cur)}</span>
								</div>
							)}
							<button type="button" className="nx-co" onClick={checkout} aria-busy={pricing === 'loading'}>Završi Kupovinu • {money(ctaTotal, cur)}</button>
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
				.nx-body{flex:1;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch}
				.nx-items{padding:8px 22px}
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
				.nx-qty button:disabled{color:#c4c4c4;cursor:not-allowed}
				.nx-cp-ok{color:#16a34a;font-size:.82rem;font-weight:600;margin-top:6px}
				.nx-drawer .sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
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
				.nx-ft{border-top:1px solid #eee;padding:18px 22px;background:#fafafa;flex:none}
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
