import {useRouter} from 'next/router';
import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import Head from 'next/head';
import {submitOrder, priceCart, recordAbandoned} from '@/lib/crmPublic';
import {formatAmount} from '@/modules/pricing';
import {newIdempotencyKey} from '@/lib/idempotency';
import {useCart} from '@/lib/cart';
import {klaviyoIdentify} from '@/lib/klaviyo';
import {unitPriceFor} from '@/lib/offers';
import {BUNDLE_COMPONENTS} from '@/lib/products';
import {useShop} from '@/lib/useShop';
import {getAttribution, landingPageUrl, trackStartedCheckout} from '@/lib/shopTrack';
import ShopTracking from '@/components/shop/ShopTracking';
import ShopFonts from '@/components/shop/ShopFonts';
import SeoHead from '@/components/shop/SeoHead';

// Checkout header logo: jednobojni ljubičasti „noro" (živi Shopify checkout), NE gradijentni.
const LOGO = '/files/logo_x320.jpg';
// The checkout is the one surface that puts the currency code first, matching the live
// Shopify checkout it replaces. Same formatter as the rest of the storefront.
const rsd = (n: number) => formatAmount(n, 'RSD', {position: 'prefix'});

export default function Checkout() {
	const cart = useCart();
	const router = useRouter();
	const shop = useShop();
	const [f, setF] = useState({email: '', firstName: '', lastName: '', address: '', postal: '', city: '', phone: '', companyName: '', save: false, billing: 'same'});
	const [coupon, setCoupon] = useState('');
	const [applied, setApplied] = useState('');
	const [priced, setPriced] = useState<any>(null);
	const [priceError, setPriceError] = useState(false);
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState('');
	const [sumOpen, setSumOpen] = useState(false);
	const submitting = useRef(false);
	const idempotencyKey = useRef<string | null>(null);
	const set = (k: string, v: any) => setF(s => ({...s, [k]: v}));

	// Identity and quantity only — never a price. The storefront API forwards these to the
	// CRM, which prices every line from its own catalog, exactly as it already does for
	// landing-page orders. A price in this payload is refused by the server.
	const items = cart.lines.map(l => ({handle: l.handle, variant_id: l.variantId || null, qty: l.qty}));
	const currency = priced?.currency || shop?.market?.currency || 'RSD';

	// Once per checkout visit with a non-empty cart. The tracking layer buffers the event
	// until the pixels have loaded, so a direct landing on this page is not lost.
	const startedFor = useRef('');
	useEffect(() => {
		if (!cart.lines.length || !cart.token || startedFor.current === cart.token) return;
		startedFor.current = cart.token;
		trackStartedCheckout({token: cart.token, lines: cart.lines, subtotal: cart.subtotal, currency});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [cart.token, cart.lines.length]);

	const capture = () => {
		if (!f.email && !f.phone) return;
		recordAbandoned({token: cart.token, customer: {first_name: f.firstName, last_name: f.lastName, email: f.email, phone: f.phone}, items});
		// The abandoned-cart flow in Klaviyo needs an identified profile; the CRM's own
		// abandoned-checkout event then lands on it.
		klaviyoIdentify({email: f.email, phone: f.phone, firstName: f.firstName, lastName: f.lastName, city: f.city});
	};
	const reprice = useCallback(async (code: string) => {
		if (!cart.lines.length) return;
		const result = await priceCart({coupon_code: code, items: cart.lines.map(l => ({handle: l.handle, variant_id: l.variantId || null, qty: l.qty}))});
		setPriced(result && typeof result.total === 'number' ? result : null);
		setPriceError(result === null);
	}, [cart.lines]);
	useEffect(() => { void reprice(applied); }, [reprice, applied]);

	// The server's total for a line, matched on product and quantity rather than position, so
	// a stale answer never shows one product's price under another's name.
	const serverLine = (l: typeof cart.lines[number]) => priced?.lines?.find((p: any) => p.handle === l.handle && p.qty === l.qty && String(p.variant_id ?? '') === String(l.variantId ?? ''));
	const pricedMatches = !!priced && Array.isArray(priced.lines) && priced.lines.length === cart.lines.length && cart.lines.every(l => serverLine(l));
	const live = pricedMatches ? priced : null;
	const subtotal = live ? (live.base ?? live.subtotal ?? cart.subtotal) : cart.subtotal;
	const discount = live?.discount ?? 0;
	const shipping = live?.shipping ?? 0;
	const hasAddr = !!f.city && !!f.address;
	// Prikaz: „Ukupno" NE uključuje dostavu dok adresa nije uneta (živi Shopify). Server
	// (price-cart) ostaje autoritativan za finalnu naplatu — ovo je samo šta korisnik VIDI.
	const total = hasAddr ? (live?.total ?? cart.subtotal) : (subtotal - discount);
	// Ukupna ušteda (compare-at zbir po liniji − subtotal) + kupon popust; za mobilnu traku.
	const compareTotal = cart.subtotal + cart.savings;
	const totalSavings = Math.max(0, compareTotal - subtotal) + discount;
	const lineTotal = (i: number) => serverLine(cart.lines[i]!)?.line_total ?? cart.lines[i]!.quoted;
	const couponError = live?.couponError ?? live?.coupon_error ?? null;

	const submit = async (e: any) => {
		e.preventDefault();
		// `busy` cannot guard this: setBusy schedules a re-render, so two clicks in
		// the same tick both pass the check and create two orders. A ref is applied
		// synchronously.
		if (submitting.current) return;
		submitting.current = true;
		setBusy(true); setErr('');
		// Kept stable across retries of this attempt so the server can recognise a
		// repeat; cleared only once an order exists.
		if (!idempotencyKey.current) idempotencyKey.current = newIdempotencyKey();
		try {
			const res = await submitOrder({
				source: 'shop', coupon_code: applied || undefined,
				companyName: f.companyName, cart_token: cart.token,
				attribution: getAttribution(), landing_page_url: landingPageUrl(),
				customer: {first_name: f.firstName, last_name: f.lastName, email: f.email, phone: f.phone, address: f.address, postal_code: f.postal, zip: f.postal, city: f.city},
				items,
			}, idempotencyKey.current);
			idempotencyKey.current = null;
			klaviyoIdentify({email: f.email, phone: f.phone, firstName: f.firstName, lastName: f.lastName, city: f.city, country: 'RS'});
			// Hand the order to the thank-you page for the Purchase event (deduped
			// with server CAPI via event_id = internal order id).
			try {sessionStorage.setItem('noro_last_order', JSON.stringify({id: res.internal_order_id, total: res.total ?? total, currency: res.currency || currency, items: res.items || cart.lines.map(l => ({id: l.handle, name: l.title, price: unitPriceFor(l.quoted, l.qty), quantity: l.qty}))}));} catch {}
			// Puni podaci za Shopify-style prikaz potvrde (adresa, stavke, iznosi).
			try {sessionStorage.setItem('noro_ty_order', JSON.stringify({
				oid: res.internal_order_id || '', firstName: f.firstName, lastName: f.lastName,
				email: f.email, phone: f.phone, address: f.address, city: f.city, zip: f.postal, country: 'Serbia',
				currency: res.currency || currency,
				items: cart.lines.map((l, i) => ({title: l.variantName ? `${l.title} — ${l.variantName}` : l.title, qty: l.qty, lineTotal: lineTotal(i), image: l.image || null})),
				subtotal, shipping, discount, total: res.total ?? total,
			}));} catch {}
			cart.clear();
			router.push(`/checkouts/thank-you?oid=${encodeURIComponent(res.internal_order_id || '')}`);
		} catch (e: any) {
			// The idempotency key is kept: a retry of this same attempt must be recognised by the
			// server as the same order, not create a second one.
			setErr(e?.message || 'Porudžbina nije prošla. Pokušaj ponovo.');
		} finally { submitting.current = false; setBusy(false); }
	};

	if (cart.lines.length === 0) {
		return (
			<div className="co-empty">
				<ShopFonts />
				<Link href="/"><img src={LOGO} alt="Noro" /></Link>
				<p>Korpa je prazna.</p>
				<Link href="/collections/shop" className="co-empty-btn">Nazad na shop</Link>
				<style jsx>{`.co-empty{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:center;padding:80px 24px;color:#121212}.co-empty img{height:26px;margin-bottom:30px}.co-empty p{color:#777;margin-bottom:18px}.co-empty :global(.co-empty-btn){display:inline-block;background:#67337d;color:#fff;padding:12px 22px;border-radius:12px}`}</style>
			</div>
		);
	}

	// A render function rather than a nested component: a component defined inside render is
	// recreated every render and would remount its inputs, dropping the coupon field's focus.
	const summary = (mobile?: boolean) => (
		<div className={`co-sumbody ${mobile ? 'is-mobile' : ''} ${sumOpen || !mobile ? 'open' : ''}`}>
			{cart.lines.map((l, i) => (
				<div className="co-lineblock" key={i}>
					<div className="co-line">
						<div className="co-line-img">{l.image && <img src={l.image} alt="" />}<span>{l.qty}</span></div>
						<div className="co-line-info">
							<b>{l.title}</b>
							{BUNDLE_COMPONENTS[l.handle] && <span className="co-line-toggle">Sakrij {BUNDLE_COMPONENTS[l.handle].length} proizvoda ⌄</span>}
						</div>
						<div className="co-line-price">{rsd(lineTotal(i))}</div>
					</div>
					{BUNDLE_COMPONENTS[l.handle] && (
						<div className="co-comps">
							{BUNDLE_COMPONENTS[l.handle].map(c => (
								<div className="co-comp" key={c}><div className="co-comp-img">{l.image && <img src={l.image} alt="" />}</div><span>1 × {c}</span></div>
							))}
						</div>
					)}
				</div>
			))}
			<div className="co-coupon">
				<label htmlFor={mobile ? 'co-coupon-m' : 'co-coupon'} className="sr-only">Kod za popust</label>
				<input id={mobile ? 'co-coupon-m' : 'co-coupon'} placeholder="Kod za popust" value={coupon} onChange={e => setCoupon(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); setApplied(coupon.trim()); } }} autoComplete="off" />
				<button type="button" onClick={() => setApplied(coupon.trim())} disabled={!coupon.trim()}>Primeni</button>
			</div>
			{couponError && <div className="co-cerr" role="alert">{couponError}</div>}
			{live?.coupon && !couponError && <div className="co-cok">Kupon „{live.coupon.code}&ldquo; primenjen ✓</div>}
			{priceError && <div className="co-cerr" role="status">Cene nisu potvrđene sa servera — konačan iznos će biti potvrđen pri naručivanju.</div>}
			<div className="co-totals">
				<div className="co-trow"><span>Cena sa PDV-om.</span><span>{rsd(subtotal)}</span></div>
				{discount > 0 && <div className="co-trow co-disc"><span>Popust</span><span>− {rsd(discount)}</span></div>}
				<div className="co-trow"><span>Dostava <span className="co-q">?</span></span><span className="co-ship">{hasAddr ? (shipping === 0 ? 'Besplatno' : rsd(shipping)) : 'Unesi adresu za dostavu'}</span></div>
				<div className="co-trow co-total"><span>Ukupno</span><span>{rsd(total)}</span></div>
			</div>
		</div>
	);

	return (
		<>
			<Head><title>Plaćanje - Noro Srbija</title></Head>
			<SeoHead path="/checkouts" noindex />
			<ShopFonts />
			<ShopTracking tracking={shop?.tracking} />
			<header className="co-top">
				<Link href="/"><img src={LOGO} alt="Noro" /></Link>
				<svg className="co-bag" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#67337d" strokeWidth="1.6"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
			</header>

			<div className="co">
				{/* MOBILNI: zbirni pregled na vrhu */}
				<div className="co-msum">
					<button type="button" className="co-msum-h" onClick={() => setSumOpen(o => !o)}>
						<span>Pregled porudžbine <span className="co-caret">{sumOpen ? '⌄' : '›'}</span></span>
						<span className="co-msum-price">
							{compareTotal > subtotal && <s>{rsd(compareTotal)}</s>}
							<b>{rsd(total)}</b>
						</span>
					</button>
					{sumOpen && summary(true)}
				</div>

				<form className="co-main" onSubmit={submit} aria-labelledby="co-title">
					<h1 id="co-title" className="sr-only">Plaćanje</h1>
					<h2 className="co-h">Kontakt informacije</h2>
					<div className="co-field co-help"><label htmlFor="co-email" className="sr-only">Email</label><input id="co-email" name="email" autoComplete="email" type="email" placeholder="Email - ⚠️ PAŽLJIVO UPISATI" value={f.email} onChange={e => set('email', e.target.value)} onBlur={capture} required /><span className="co-help-i" aria-hidden="true">?</span></div>

					<h2 className="co-h">Dostava</h2>
					<div className="co-field co-select"><label>Država/Region</label><select disabled><option>Serbia</option></select></div>
					<div className="co-2">
						<div className="co-field"><label htmlFor="co-first" className="sr-only">Ime</label><input id="co-first" name="given-name" autoComplete="given-name" placeholder="Ime" value={f.firstName} onChange={e => set('firstName', e.target.value)} required /></div>
						<div className="co-field"><label htmlFor="co-last" className="sr-only">Prezime</label><input id="co-last" name="family-name" autoComplete="family-name" placeholder="Prezime" value={f.lastName} onChange={e => set('lastName', e.target.value)} required /></div>
					</div>
					<div className="co-field"><label htmlFor="co-address" className="sr-only">Adresa, ulica i broj</label><input id="co-address" name="street-address" autoComplete="street-address" placeholder="Adresa, ulica i broj" value={f.address} onChange={e => set('address', e.target.value)} required /></div>
					<div className="co-2">
						<div className="co-field"><label htmlFor="co-postal" className="sr-only">Poštanski broj</label><input id="co-postal" name="postal-code" autoComplete="postal-code" inputMode="numeric" placeholder="Poštanski broj" value={f.postal} onChange={e => set('postal', e.target.value)} /></div>
						<div className="co-field"><label htmlFor="co-city" className="sr-only">Grad</label><input id="co-city" name="city" autoComplete="address-level2" placeholder="Grad" value={f.city} onChange={e => set('city', e.target.value)} onBlur={() => reprice(applied)} required /></div>
					</div>
					<div className="co-field co-help"><label htmlFor="co-phone" className="sr-only">Kontakt telefon</label><input id="co-phone" name="tel" type="tel" autoComplete="tel" inputMode="tel" placeholder="Kontakt telefon - ⚠️ PAŽLJIVO UPISATI" value={f.phone} onChange={e => set('phone', e.target.value)} onBlur={capture} required /><span className="co-help-i" aria-hidden="true">?</span></div>
					<label className="co-check"><input type="checkbox" checked={f.save} onChange={e => set('save', e.target.checked)} /> Sačuvaj ove podatke za sledeći put</label>
					<input type="text" name="companyName" value={f.companyName} onChange={e => set('companyName', e.target.value)} style={{position: 'absolute', left: '-9999px'}} tabIndex={-1} autoComplete="off" aria-hidden="true" />

					<h3 className="co-h3">Način dostave</h3>
					<div className="co-info">Unesite adresu kako bi videli opcije za dostavu.</div>

					<h2 className="co-h">Plaćanje</h2>
					<p className="co-paysub">Sve transakcije su obezbeđene i sigurne.</p>
					<div className="co-pay">Plaćanje Pouzećem</div>

					<h3 className="co-h3">Adresa plaćanja</h3>
					<div className="co-radios">
						<label className={`co-radio ${f.billing === 'same' ? 'on' : ''}`}><input type="radio" name="bill" checked={f.billing === 'same'} onChange={() => set('billing', 'same')} /><span className="co-dot" aria-hidden="true" /> Ista kao i adresa za dostavu</label>
						<label className={`co-radio ${f.billing === 'other' ? 'on' : ''}`}><input type="radio" name="bill" checked={f.billing === 'other'} onChange={() => set('billing', 'other')} /><span className="co-dot" aria-hidden="true" /> Koristi drugu adresu za plaćanje</label>
					</div>

					{/* MOBILNI donji summary blok (iznad CTA) — „Add discount" pill + total red */}
					<div className="co-mbot">
						<button type="button" className="co-adddisc" onClick={() => setSumOpen(o => !o)}>
							<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg>
							Add discount
						</button>
						<div className="co-mbot-row">
							<div className="co-mbot-l">
								{cart.lines[0]?.image && <div className="co-line-img co-mbot-img"><img src={cart.lines[0].image} alt="" /><span>{cart.count}</span></div>}
								<div><b>Ukupno</b><span className="co-mbot-n">{cart.count} proizvod</span></div>
							</div>
							<div className="co-mbot-r">
								<button type="button" className="co-mbot-total" onClick={() => setSumOpen(o => !o)}>{rsd(total)} <span className="co-caret">{sumOpen ? '⌄' : '›'}</span></button>
								{totalSavings > 0 && <span className="co-mbot-save"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M20.6 13.4 12 22l-9-9V3h10l7.6 7.6a2 2 0 0 1 0 2.8Z"/><circle cx="7.5" cy="7.5" r="1.3"/></svg> Ukupna ušteda {rsd(totalSavings)}</span>}
							</div>
						</div>
					</div>

					{err && <div className="co-err" role="alert">{err}</div>}
					<button className="co-submit" disabled={busy} aria-busy={busy}>{busy ? 'Slanje…' : 'Završi Naručivanje'}</button>

					<div className="co-foot">
						<Link href="/pages/povrat-i-refundacije">Politika povrata</Link>
						<Link href="/pages/politika-dostave">Dostava</Link>
						<Link href="/pages/politika-privatnosti">Politika privatnosti</Link>
						<Link href="/pages/uslovi-poslovanja">Uslovi korišćenja</Link>
						<Link href="/pages/kontakt">Kontakt</Link>
					</div>
				</form>

				<aside className="co-aside">{summary(false)}</aside>
			</div>

			<style jsx global>{`
				body{margin:0}
				.co button,.co input,.co select,.co-empty button,.co-empty input{font-family:inherit}
				.co-top{display:flex;align-items:center;justify-content:center;position:relative;border-bottom:1px solid #eee;padding:18px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
				.co-top img{height:26px;width:auto}
				.co-bag{position:absolute;right:max(20px,calc(50% - 560px))}
				.co{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#121212;display:grid;grid-template-columns:1fr .92fr;max-width:1120px;margin:0 auto;align-items:start}
				.co-main{padding:40px 56px 56px;border-right:1px solid #eee;order:1}
				.co-h{font-size:20px;font-weight:600;margin:26px 0 12px}
				.co-h:first-child{margin-top:8px}
				.co-h3{font-size:16px;font-weight:600;margin:22px 0 10px}
				.co-field{margin-bottom:12px;position:relative}
				.co-field input,.co-select select{width:100%;border:1px solid #dedede;border-radius:12px;padding:13.5px 12px;font-size:.98rem;box-sizing:border-box;background:#fff;color:#121212}
				.co-field input:focus{outline:none;border-color:#67337d;box-shadow:0 0 0 1px #67337d}
				.co-field.co-help input{padding-right:40px}
				.co-help-i{position:absolute;top:50%;right:12px;transform:translateY(-50%);width:18px;height:18px;border-radius:50%;border:1px solid #707070;color:#707070;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;pointer-events:none}
				.co-select{display:block}
				.co-select label{position:absolute;top:6px;left:14px;font-size:12px;color:#000}
				.co-select select{padding-top:22px;padding-bottom:8px;appearance:none}
				.co-2{display:grid;grid-template-columns:1fr 1fr;gap:12px}
				.co-check{display:flex;align-items:center;gap:9px;font-size:.92rem;color:#444;margin:4px 0 6px;position:relative}
				.co-check input{appearance:none;-webkit-appearance:none;width:20px;height:20px;border:1px solid #dedede;border-radius:8px;background:#fff;cursor:pointer;flex:none;position:relative}
				.co-check input:checked{background:#67337d;border-color:#67337d}
				.co-check input:checked::after{content:"";position:absolute;left:6px;top:2px;width:5px;height:10px;border:solid #fff;border-width:0 2px 2px 0;transform:rotate(45deg)}
				.co-info{background:#f3f3f3;border-radius:12px;padding:18px;text-align:center;color:#777;font-size:.92rem}
				.co-paysub{color:#777;font-size:.86rem;margin:0 0 10px}
				.co-pay{border:1.5px solid #67337d;background:#f9f5fc;border-radius:12px;padding:16px;font-weight:700}
				.co-radios{border:1px solid #dedede;border-radius:12px;overflow:hidden}
				.co-radio{display:flex;align-items:center;gap:10px;padding:15px 16px;font-size:.95rem;cursor:pointer;border-bottom:1px solid #eee}
				.co-radio:last-child{border-bottom:0}
				.co-radio input{position:absolute;opacity:0;pointer-events:none}
				.co-dot{width:18px;height:18px;border-radius:50%;border:1.5px solid #c9c9c9;flex:none;box-sizing:border-box;transition:border .15s}
				.co-radio.on{background:#f9f5fc;box-shadow:inset 0 0 0 1.5px #67337d}
				.co-radio.on .co-dot{border:6px solid #67337d}
				.co-err{color:#dc2626;font-weight:700;margin-top:12px}
				.co-submit{width:100%;background:#67337d;color:#fff;border:0;border-radius:12px;height:50px;padding:0 14px;font-size:14px;font-weight:600;cursor:pointer;margin-top:22px}
				.co-submit:disabled{opacity:.6}
				.co-foot{display:flex;flex-wrap:wrap;gap:8px 18px;margin-top:22px;padding-top:18px;border-top:1px solid #eee}
				.co-foot a{color:#67337d;text-decoration:underline;font-size:.85rem}

				.co-aside{padding:40px 56px;background:#f9f5fc;border-left:1px solid #eee;order:2;min-height:100%}
				.co-msum{display:none}
				.co-lineblock{margin-bottom:6px}
				.co-line{display:flex;align-items:center;gap:14px;padding:12px 0}
				.co-line-img{position:relative;width:64px;height:64px;border-radius:12px;background:#fff;border:1px solid #eee;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center}
				.co-line-img img{width:100%;height:100%;object-fit:contain;padding:6px;box-sizing:border-box}
				.co-line-img span{position:absolute;top:-8px;right:-8px;background:#000;color:#fff;border-radius:50%;width:22px;height:22px;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center}
				.co-line-info{flex:1;min-width:0}
				.co-line-info b{display:block;font-size:.95rem;font-weight:400}
				.co-line-info span{font-size:.82rem;color:#888}
				.co-line-toggle{color:#888}
				.co-line-price{font-weight:700;white-space:nowrap}
				.co-comps{padding:4px 0 10px 78px;display:flex;flex-direction:column;gap:10px}
				.co-comp{display:flex;align-items:center;gap:12px;color:#555;font-size:.9rem}
				.co-comp-img{width:42px;height:42px;border-radius:8px;background:#fff;border:1px solid #eee;overflow:hidden;flex:none;display:flex;align-items:center;justify-content:center}
				.co-comp-img img{width:100%;height:100%;object-fit:contain;padding:4px;box-sizing:border-box}
				.co-coupon{display:flex;gap:10px;margin:18px 0 6px}
				.co-coupon input{flex:1;border:1px solid #dedede;border-radius:12px;padding:13px 14px}
				.co-coupon button{background:#ededed;color:#000;border:1px solid #d6d6d6;border-radius:12px;padding:0 22px;font-weight:600;font-size:14px;cursor:pointer}
				.co-coupon button:disabled{opacity:.7}
				.co-cerr{color:#dc2626;font-size:.82rem}.co-cok{color:#16a34a;font-size:.82rem;font-weight:600}
				.co-totals{margin-top:18px;border-top:1px solid #e6e6e6;padding-top:16px}
				.co-trow{display:flex;justify-content:space-between;margin:10px 0;font-size:.98rem}
				.co-q{display:inline-flex;width:16px;height:16px;border:1px solid #aaa;border-radius:50%;font-size:11px;align-items:center;justify-content:center;color:#888}
				.co-ship{color:#777}
				.co-disc{color:#16a34a}
				.co-total{font-size:21px;font-weight:700;color:#000;margin-top:14px}

				.co-mbot{display:none}
				@media(max-width:860px){
					.co-bag{right:20px}
					.co{grid-template-columns:1fr;max-width:560px}
					.co-main{border-right:0;padding:24px 18px 40px;order:2}
					.co-aside{display:none}
					.co-msum{display:block;order:1;background:#f5f5f5;border-top:1px solid #e6e6e6;border-bottom:1px solid #e6e6e6;padding:16px 18px}
					.co-msum-h{width:100%;display:flex;align-items:center;justify-content:space-between;background:none;border:0;padding:0;font-size:14px;color:#67337d;font-weight:400;cursor:pointer}
					.co-msum-price{display:flex;flex-direction:column;align-items:flex-end;line-height:1.2}
					.co-msum-price s{color:#8a8a8a;font-size:12px}
					.co-msum-h b{color:#000;font-size:18px;font-weight:700}
					.co-caret{display:inline-block}
					.co-mbot{display:block;margin-top:22px;border-top:1px solid #eee;padding-top:18px}
					.co-adddisc{display:inline-flex;align-items:center;gap:8px;width:100%;justify-content:flex-start;background:#fff;border:1px solid #dedede;border-radius:12px;padding:13px 14px;color:#67337d;font-weight:600;font-size:14px;cursor:pointer;margin-bottom:16px}
					.co-mbot-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
					.co-mbot-l{display:flex;align-items:center;gap:12px}
					.co-mbot-l b{display:block;font-size:14px;font-weight:700}
					.co-mbot-img{width:48px;height:48px}
					.co-mbot-n{font-size:14px;color:#888}
					.co-mbot-r{text-align:right}
					.co-mbot-total{background:none;border:0;padding:0;font-size:20px;font-weight:700;color:#000;cursor:pointer}
					.co-mbot-save{display:flex;align-items:center;justify-content:flex-end;gap:5px;font-size:12px;color:#888;margin-top:2px}
				}
			`}</style>
		</>
	);
}
