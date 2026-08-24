// Shopify-style potvrda porudžbine — deljena između LP (/thank-you) i shop
// (/checkouts/thank-you) toka. Desktop: levo potvrda + detalji, desno sivi
// sidebar sa stavkama i iznosima. Mobilni: sklopivi "Pregled porudžbine" na
// vrhu, dugme preko cele širine na dnu. Bez porudžbine renderuje generičku
// potvrdu (bez broja/detalja).
import {useEffect, useState} from 'react';
import {type TyOrder, isSerbia} from '@/lib/tyOrder';
import TyUpsells, {useTyUpsells} from '@/components/noro/TyUpsells';
import {formatMoney} from '@/lib/utils/money';

const LOGO = 'https://noro.rs/cdn/shop/files/noro-logo-boje.svg';

// Jedinstven format valute ("1.890 RSD"), ne en-US "RSD 1,890.00".
const fmt = (n: number, cur: string) => formatMoney(n || 0, cur);

function Summary({o}: {o: TyOrder}) {
	return (
		<div className="sm">
			{o.items.map((it, i) => (
				<div className="sm-item" key={i}>
					<div className="sm-thumb">
						{it.image ? <img src={it.image} alt="" /> : <span className="sm-ph" />}
						<span className="sm-qty">{it.qty}</span>
					</div>
					<div className="sm-title">{it.title}</div>
					<div className="sm-price">{fmt(it.lineTotal, o.currency)}</div>
				</div>
			))}
			<div className="sm-rows">
				<div className="sm-row"><span>Cena sa PDV-om.</span><span>{fmt(o.subtotal, o.currency)}</span></div>
				{(o.discount || 0) > 0 && <div className="sm-row"><span>Popust</span><span>−{fmt(o.discount || 0, o.currency)}</span></div>}
				<div className="sm-row"><span>Dostava <span className="sm-i">?</span></span><span>{o.shipping > 0 ? fmt(o.shipping, o.currency) : 'Besplatna'}</span></div>
			</div>
			<div className="sm-total"><span>Ukupno</span><b>{fmt(o.total, o.currency)}</b></div>
			<style jsx>{`
				.sm-item{display:flex;align-items:center;gap:14px;margin-bottom:16px}
				.sm-thumb{position:relative;width:64px;height:64px;flex:none;background:#fff;border:1px solid #dedede;border-radius:10px;display:flex;align-items:center;justify-content:center;overflow:visible}
				.sm-thumb :global(img){width:100%;height:100%;object-fit:cover;border-radius:9px}
				.sm-ph{width:100%;height:100%;border-radius:9px;background:#efefef}
				.sm-qty{position:absolute;top:-8px;right:-8px;min-width:21px;height:21px;border-radius:50%;background:#121212;color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;padding:0 5px}
				.sm-title{flex:1;font-size:.9rem;font-weight:500;color:#121212}
				.sm-price{font-size:.9rem;color:#121212}
				.sm-rows{border-top:1px solid #e2e2e2;margin-top:6px;padding-top:16px}
				.sm-row{display:flex;justify-content:space-between;font-size:.9rem;color:#454545;margin-bottom:10px}
				.sm-i{display:inline-flex;width:15px;height:15px;border:1px solid #999;border-radius:50%;font-size:10px;color:#777;align-items:center;justify-content:center;vertical-align:1px;margin-left:2px}
				.sm-total{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid #e2e2e2;margin-top:6px;padding-top:16px;font-size:1.02rem}
				.sm-total b{font-size:1.25rem;font-weight:700}
			`}</style>
		</div>
	);
}

export default function ThankYouOrder({order: initialOrder}: {order: TyOrder | null}) {
	// Lokalna kopija porudžbine — thank-you upsell je menja SERVERSKIM summary-jem
	// (stavke/iznosi iz odgovora na POST /upsell, nikad lokalna računica).
	const [order, setOrder] = useState<TyOrder | null>(initialOrder);
	useEffect(() => { setOrder(initialOrder); }, [initialOrder]);
	// Upsell stanje JEDNOM (fetch/POST bez dupliranja) — renderuje se na dva
	// mesta: desktop sidebar (iznad stavki) i mobilni glavni tok (kao pre).
	const upsells = useTyUpsells(order?.oid || '', setOrder);
	const [open, setOpen] = useState(false);
	const rs = isSerbia(order?.country);
	const site = rs ? 'https://noro.rs' : 'https://noro.eu';
	const confirmText = rs ? 'Uskoro će ti stići email i sms potvrda' : 'Uskoro će ti stići email potvrde';
	const fullName = order ? [order.firstName, order.lastName].filter(Boolean).join(' ') : '';

	const addressBlock = order && (
		<>
			{fullName}<br/>
			{order.address && <>{order.address}<br/></>}
			{(order.zip || order.city) && <>{[order.zip, order.city].filter(Boolean).join(' ')}<br/></>}
			{order.country && <>{order.country}<br/></>}
			{order.phone}
		</>
	);

	return (
		<div className="ty">
			<header className="ty-header">
				<a href={site}><img src={LOGO} alt="Noro" /></a>
			</header>

			{order && (
				<div className="ty-mbar-wrap">
					<button className="ty-mbar" onClick={() => setOpen(v => !v)}>
						<span className="ty-mbar-l">Pregled porudžbine
							<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{transform: open ? 'rotate(180deg)' : 'none'}}><path d="M6 9l6 6 6-6"/></svg>
						</span>
						<b>{fmt(order.total, order.currency)}</b>
					</button>
					{open && <div className="ty-msum"><Summary o={order} /></div>}
				</div>
			)}

			<div className={`ty-cols ${order ? '' : 'ty-cols-solo'}`}>
				<main className="ty-main">
					<div className="ty-head">
						<span className="ty-check">
							<svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#7f4099" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7 10 17l-5-5"/></svg>
						</span>
						<div>
							{order && <p className="ty-conf">Potvrda #{order.oid}</p>}
							<h1>{order?.firstName ? `Hvala, ${order.firstName}!` : 'Hvala na porudžbini!'}</h1>
						</div>
					</div>

					<section className="ty-card">
						<h2>Tvoja porudžbina je potvrđena</h2>
						<p>{confirmText}</p>
						{order && (
							<p className="ty-cod">Kurir ti donosi paket za 1–3 radna dana. Pripremi <b>{fmt(order.total, order.currency)}</b> — plaćaš gotovinom pri preuzimanju.</p>
						)}
					</section>

					{/* Mobilni tok: upselli ispod potvrde (desktop instanca je u sidebaru) */}
					{order && <div className="ty-up-main"><TyUpsells ctrl={upsells} /></div>}

					{order && (
						<section className="ty-card">
							<h2>Detalji porudžbine</h2>
							<div className="ty-grid">
								<div>
									<h3>Kontakt informacije</h3>
									<p>{order.email || order.phone}</p>
									<h3>Podaci za dostavu</h3>
									<p>{addressBlock}</p>
									<h3>Metoda dostave</h3>
									<p>Brza Dostava</p>
								</div>
								<div>
									<h3>Način plaćanja</h3>
									<div className="ty-pay">
										<span className="ty-payic">
											<span className="ty-paydot" />
											<span className="ty-paycoin">
												<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round"><path d="M12 3.5v17M15.8 6.8h-5.6a2.6 2.6 0 0 0 0 5.2h3.6a2.6 2.6 0 0 1 0 5.2H8.2"/></svg>
											</span>
											<span className="ty-paydot" />
										</span>
										<span className="ty-payline">Plaćanje Pouzećem · {fmt(order.total, order.currency)}</span>
									</div>
									<h3>Podaci za naplatu</h3>
									<p>{addressBlock}</p>
								</div>
							</div>
						</section>
					)}

					<div className="ty-foot">
						<p className="ty-help">Treba ti pomoć? <a href={`${site}/pages/kontakt`}>Kontakt</a></p>
						<a className="ty-continue" href={site}>Nastavi Kupovinu</a>
					</div>
				</main>

				{order && (
					<aside className="ty-side">
						{/* Desktop: upselli u sidebaru IZNAD stavki porudžbine */}
						<div className="ty-up-side"><TyUpsells ctrl={upsells} /></div>
						<Summary o={order} />
					</aside>
				)}
			</div>

			<style jsx>{`
				.ty{min-height:100vh;background:#fff;font-family:Inter,system-ui,-apple-system,sans-serif;color:#121212;display:flex;flex-direction:column}
				.ty-header{border-bottom:1px solid #e8e8e8;padding:18px 24px;text-align:center}
				.ty-header img{height:32px;display:inline-block}

				.ty-cols{display:grid;grid-template-columns:1.1fr .9fr;flex:1;align-items:stretch}
				.ty-cols-solo{grid-template-columns:1fr}
				.ty-main{padding:44px 56px 60px;max-width:680px;width:100%;justify-self:end;box-sizing:border-box}
				.ty-cols-solo .ty-main{justify-self:center}
				.ty-side{background:#f7f7f7;border-left:1px solid #e5e5e5;padding:44px 48px;box-sizing:border-box}
				.ty-side :global(.sm){max-width:430px}
				.ty-up-side{max-width:430px;margin-bottom:24px}
				/* Desktop: mobilna instanca upsella sakrivena (živi u sidebaru) */
				.ty-up-main{display:none}

				.ty-head{display:flex;align-items:center;gap:16px;margin-bottom:26px}
				.ty-check{flex:none;width:52px;height:52px;border-radius:50%;border:2px solid #7f4099;display:flex;align-items:center;justify-content:center}
				.ty-conf{font-size:.85rem;color:#666;margin:0 0 9px}
				h1{font-size:1.5rem;font-weight:700;margin:0}

				.ty-card{border:1px solid #dcdcdc;border-radius:10px;padding:20px 22px;margin-bottom:22px}
				.ty-card h2{font-size:1.05rem;font-weight:700;margin:0 0 8px}
				.ty-card > p{margin:0;color:#454545;font-size:.92rem}
				.ty-card > p.ty-cod{margin-top:10px;color:#121212;font-size:.95rem;line-height:1.55}
				.ty-cod b{font-weight:700}
				.ty-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px 26px;margin-top:14px}
				.ty-grid h3{font-size:.92rem;font-weight:700;margin:14px 0 6px}
				.ty-grid p{margin:0;color:#454545;font-size:.9rem;line-height:1.55}
				.ty-pay{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin:10px 0 20px}
				.ty-payic{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:24px;padding:0 6px;border:1px solid #d9d9d9;border-radius:5px;background:#fbfbfb;flex:none}
				.ty-paycoin{display:inline-flex;align-items:center;justify-content:center;width:17px;height:17px;border-radius:50%;background:#121212}
				.ty-paydot{width:3px;height:3px;border-radius:50%;background:#9a9a9a}
				.ty-payline{color:#454545;font-size:.9rem;line-height:1.55}

				.ty-foot{display:flex;align-items:center;justify-content:space-between;gap:18px;margin-top:30px}
				.ty-help{margin:0;font-size:.92rem;color:#454545}
				.ty-help a{color:#7f4099;text-decoration:underline}
				.ty-continue{display:inline-block;background:#7f4099;color:#fff;font-weight:600;font-size:1rem;padding:15px 26px;border-radius:8px;text-decoration:none}
				.ty-continue:hover{filter:brightness(1.06)}

				.ty-mbar-wrap{display:none}
				.ty-mbar{width:100%;display:flex;align-items:center;justify-content:space-between;background:#f7f7f7;border:0;border-bottom:1px solid #e5e5e5;padding:15px 20px;font-size:.95rem;cursor:pointer;font-family:inherit;color:#121212}
				.ty-mbar-l{display:inline-flex;align-items:center;gap:7px;color:#7f4099}
				.ty-mbar b{font-size:1.05rem}
				.ty-msum{background:#f7f7f7;border-bottom:1px solid #e5e5e5;padding:20px}

				@media(max-width:900px){
					.ty-cols{display:block}
					.ty-main{padding:26px 20px 40px;max-width:none;justify-self:auto}
					.ty-side{display:none}
					.ty-up-main{display:block}
					.ty-mbar-wrap{display:block}
					.ty-head{gap:13px;margin-bottom:20px}
					.ty-check{width:46px;height:46px}
					h1{font-size:1.3rem}
					.ty-grid{grid-template-columns:1fr}
					.ty-foot{flex-direction:column-reverse;align-items:stretch;text-align:center}
					.ty-continue{text-align:center;padding:16px}
				}
			`}</style>
		</div>
	);
}
