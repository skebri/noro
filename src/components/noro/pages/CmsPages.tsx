'use client';

// CMS / static pages. Kontakt form posts to the CRM (contact_messages); Utisci
// renders the same image wall as live noro.rs. Rendered inside NoroLayout by
// app/(storefront)/pages/[handle]/page.tsx.
//
// A Client Component by necessity, not by choice: every page here uses styled-jsx, the
// Kontakt form holds state, and Lokacije mounts a third-party map script. Their titles used
// to come from next/head, which the App Router ignores — they now live in
// CMS_PAGE_TITLES and are emitted by the route's generateMetadata, where they also reach a
// crawler that does not run JavaScript.
import {useState} from 'react';
import Link from 'next/link';
import Script from 'next/script';
import IgFeed from '@/components/noro/sections/IgFeed';
import {submitContact} from '@/lib/crmPublic';
import {klaviyoIdentify, klaviyoTrack} from '@/lib/klaviyo';
import {track} from '@/lib/shopTrack';

const CDN = 'https://noro.rs/cdn/shop/files/';
const CMS = '/images/shop/cms/';

// @noro.rs galerija — živi DOM redosled (kreće od djina-dzinovic), 14 jedinstvenih.
// Prosleđuje se CmsPages stranicama kao `imgs` da default `<IgFeed/>` (koji LP
// šablon koristi) ostane netaknut.
const IG_LIVE = [
	'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
	'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
	'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-zogom-slika.jpg',
	'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
].map(f => CDN + f);


// PageHead — hero eyebrow/naslov/podnaslov. Boje/težine/veličine su prop-ovi jer
// se stranice razlikuju (Utisci taman, Naša priča ljubičast, Lokacije crn regular).
type HeadProps = {
	title: string;
	sub?: string;
	color?: string;      // naslov boja
	subColor?: string;   // podnaslov boja
	subWeight?: number;  // podnaslov težina (Lokacije=400 regular, ostali 700)
};
const PageHead = ({title, sub, color = '#161616', subColor = '#7f4099', subWeight = 700}: HeadProps) => (
	<div className="ph-head">
		<h1 style={{color}}>{title}</h1>{sub && <p style={{color: subColor, fontWeight: subWeight}}>{sub}</p>}
		<style jsx>{`.ph-head{text-align:center;padding:54px 24px 10px}.ph-head h1{font-size:2.8rem;font-weight:700;margin:0 0 8px}.ph-head p{margin:0}`}</style>
	</div>
);

/* ---------- NAŠA PRIČA ---------- */
function NasaPrica() {
	// Hero IG marquee: 9 composite PNG (desktop). Mobilni živi ima 7 — CSS krije
	// poslednja 2 na mobilnom radi parity, bez zasebne liste.
	const IG_HERO = ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png'];
	return (
		<div className="pg">
			<section className="np-hero">
				<h1 className="np-h1">Naša Priča</h1>
				<h2 className="np-h2">#1 IZBOR NAJBOLJIH</h2>
				<div className="np-marq">
					<div className="np-marq-track">
						{[...IG_HERO, ...IG_HERO].map((f, i) => (
							<img key={i} src={CMS + f} alt="" width={200} height={49} loading="lazy" className={i % IG_HERO.length >= 7 ? 'np-hide-mob' : ''} />
						))}
					</div>
				</div>
			</section>
			<section className="two">
				<div className="media"><img className="np-img" src={CMS + 'hero3.jpg'} alt="Noro tim" width={3728} height={1597} loading="lazy" /></div>
				<div className="txt">
					<p>Noro je nastao iz ideje koja nije mogla da čeka i tima koji je znao kako da je pretvori u stvarnost - brzo i bez kompromisa.</p>
					<p>Iza brenda stoje mladi ljudi koji razmišljaju drugačije, rade odlučno i ne pristaju na standardna rešenja, jer verujemo da se prave promene ne dešavaju unutar okvira, već van njih.</p>
					<p>Od samog početka, fokus nam je bio jasan: da razvijamo proizvode koji rešavaju konkretne probleme na jednostavan, ali inovativan način.</p>
				</div>
			</section>
			<section className="two">
				<div className="txt">
					<p>U kratkom vremenskom periodu, Noro je izrastao u prepoznatljiv i prodoran brend, prisutan u hiljadama maloprodajnih objekata širom regiona.</p>
					<p>Naš rast nije bio slučajan, on je rezultat brzine, doslednosti i spremnosti da radimo stvari drugačije od većine.</p>
					<p>Ne gradimo proizvode samo da bismo pratili trendove.</p>
					<p>Gradimo ih da bismo pomerili način na koji ljudi razmišljaju o zdravlju, svakodnevnim navikama i kvalitetu života.</p>
					<p>Naš pristup je jednostavan: brzo testiramo, brzo učimo i još brže unapređujemo.</p>
					<p>Zato Noro nije samo brend - to je način razmišljanja i pristup koji stalno ide napred.</p>
					<p>Mi ne pratimo tržište već ga pomeramo.</p>
					<Link href="/collections/shop" className="np-cta">PORUČI SADA</Link>
				</div>
				<div className="media"><img className="np-img np-img2" src={CMS + 'noro-nasa-prica.jpg'} alt="Noro trakice" width={1420} height={1504} loading="lazy" /></div>
			</section>
			<IgFeed imgs={IG_LIVE} live />
			<style jsx>{styles}</style>
		</div>
	);
}

/* ---------- LOKACIJE ---------- */
function Lokacije() {
	const TRUST = [
		{svg: 'money-back-business-warranty-satisfaction-marketing-guaranted-svgrepo-com.svg', t: '100% Garancija na Povrat Novca'},
		{svg: 'fast-delivery-svgrepo-com.svg', t: 'Brza Isporuka - 1 do 3 dana'},
		{svg: 'people-svgrepo-com.svg', t: 'Preko 75,000 Zadovoljnih Kupaca'},
		{svg: 'kasirka.svg', t: 'Preko 2,000 Prodajnih Mesta'},
		{svg: 'games-podium-with-trophy-for-number-one-svgrepo-com.svg', t: 'Broj #1 Brend u Ovoj Kategoriji', deskOnly: true},
	];
	return (
		<div className="pg">
			<PageHead title="Noro Lokacije" sub="maloprodajni objekti" color="#2e2e2e" subColor="#2e2e2e" subWeight={400} />
			{/* Store locator — Storepoint embed 1:1 sa žive noro.rs (map-id 169c13948e9644). */}
			<section className="wrap sp-wrap">
				<div id="storepoint-container" data-map-id="169c13948e9644" />
				<Script id="storepoint" src="https://cdn.storepoint.co/api/v1/js/169c13948e9644.js" strategy="afterInteractive" />
			</section>
			<section className="trustbar">
				{TRUST.map(x => (
					<div className={`tb ${x.deskOnly ? 'tb-desk' : ''}`} key={x.t}>
						<img className="tb-ic" src={CMS + x.svg} alt="" width={50} height={50} loading="lazy" />
						<span>{x.t}</span>
					</div>
				))}
			</section>
			<section className="wrap">
				<picture>
					<source media="(max-width:768px)" srcSet={CMS + 'noro-srbija-featured-image-telefon.jpg'} />
					<img className="retail" src={CMS + 'noro-srbija-featured-image.jpg'} alt="Noro maloprodajni objekti — 2000+ maloprodaja, Noro Drops, biraj pametnije" width={2233} height={1102} loading="lazy" />
				</picture>
			</section>
			<style jsx>{styles}</style>
			<style jsx global>{`
				.storepoint-container{--storepoint-accent-color:#67337D;--storepoint-accent-text-color:#ffffff;--storepoint-widget-height:700px;--storepoint-link-color:var(--storepoint-accent-color);--storepoint-website-field-color:#67337D;--storepoint-website-field-text-color:#ffffff;--storepoint-directions-color:#67337D;--storepoint-directions-text-color:#ffffff}
			`}</style>
		</div>
	);
}

/* ---------- PRATI POŠILJKU ---------- */
function PratiPosiljku() {
	// Kurirski linkovi 1:1 sa žive noro.rs (gempages izvor). Zastave = kružne slike.
	const COUNTRIES = [
		{n: 'Srbija', f: 'Flag_of_Serbia.svg', url: 'https://www.posta.rs/cir/alati/pracenje-posiljke.aspx'},
		{n: 'Crna Gora', f: 'crnagora_1.svg', url: 'https://send.co.me/'},
		{n: 'Hrvatska', f: 'Flag_of_Croatia.svg', url: 'https://www.dpd.com/de/en/empfangen/sendungsverfolgung-und-live-tracking/'},
		{n: 'BiH', f: 'Flag_of_Bosnia_and_Herzegovina_svg.webp', url: 'https://a2b.ba/'},
		{n: 'Makedonija', f: 'Flag_of_North_Macedonia_1.svg', url: 'https://www.instagram.com/mexposta/'},
		{n: 'Slovenija', f: 'Flag_of_Slovenia.svg', url: 'https://www.dpd.com/de/en/empfangen/sendungsverfolgung-und-live-tracking/'},
	];
	return (
		<div className="pg">
			<PageHead title="Prati Svoju Pošiljku" color="#06629a" />
			<p className="lead">Klikni na državu i odvešće te na sajt kurirske službe gde treba da upišeš broj pošiljke</p>
			<section className="countries">
				{COUNTRIES.map(c => (
					<a className="country" key={c.n} href={c.url} target="_blank" rel="noreferrer">
						<img className="country-flag" src={CMS + c.f} alt={c.n} width={150} height={150} loading="lazy" />
						<span className="country-name">{c.n}</span>
					</a>
				))}
			</section>
			<IgFeed imgs={IG_LIVE} live />
			<style jsx>{styles}</style>
		</div>
	);
}

/* ---------- KONTAKT ---------- */
function Kontakt() {
	const [sent, setSent] = useState(false);
	const [busy, setBusy] = useState(false);
	const [err, setErr] = useState('');
	const [f, setF] = useState({name: '', email: '', message: '', companyName: ''});
	const submit = async (e: React.FormEvent) => {
		e.preventDefault(); setBusy(true); setErr('');
		try {
			await submitContact(f);
			setSent(true);
			track('contact', {content_name: 'Kontakt forma'});
			klaviyoIdentify({email: f.email, firstName: f.name.split(' ')[0], lastName: f.name.split(' ').slice(1).join(' ')});
			klaviyoTrack('Form Submitted', {FormName: 'Kontakt', Source: 'noro.rs/pages/kontakt'});
		} catch (e: any) {setErr(e.message);} finally {setBusy(false);}
	};
	return (
		<div className="pg">
			<section className="two two-top">
				<div className="media kontakt-img"><img className="np-img" src={CMS + 'noro-podrska.jpg'} alt="Noro podrška" width={537} height={693} loading="lazy" /></div>
				<div className="txt">
					<h1 className="form-h">Kontaktiraj Nas</h1>
					<p className="form-sub">Tu smo da Vam pomognemo!</p>
					{sent ? <div className="form-ok">Hvala! Tvoj upit je poslat — javljamo se uskoro.</div> : (
						<form className="kform" onSubmit={submit}>
							<label htmlFor="kf-name" className="sr-only">Tvoje ime</label>
							<input id="kf-name" name="name" autoComplete="name" placeholder="Tvoje Ime" value={f.name} onChange={e => setF(s => ({...s, name: e.target.value}))} required />
							<label htmlFor="kf-email" className="sr-only">Tvoj email</label>
							<input id="kf-email" name="email" type="email" autoComplete="email" placeholder="Tvoj Email" value={f.email} onChange={e => setF(s => ({...s, email: e.target.value}))} required />
							<label htmlFor="kf-message" className="sr-only">Poruka</label>
							<textarea id="kf-message" name="message" placeholder="Napiši poruku" rows={5} value={f.message} onChange={e => setF(s => ({...s, message: e.target.value}))} required />
							<input type="text" tabIndex={-1} autoComplete="off" value={f.companyName} onChange={e => setF(s => ({...s, companyName: e.target.value}))} style={{position: 'absolute', left: '-9999px'}} aria-hidden="true" />
							{err && <div className="form-err" role="alert">{err}</div>}
							<button type="submit" disabled={busy}>{busy ? 'Slanje…' : 'Pošalji Upit'}</button>
						</form>
					)}
					<div className="kinfo"><div>Email: podrska@noro.rs</div><div>SMS: 066/519/0277</div></div>
				</div>
			</section>
			<IgFeed imgs={IG_LIVE} live />
			<style jsx>{styles}</style>
		</div>
	);
}

/* ---------- UTISCI KUPACA ---------- */
// 1:1 sa noro.rs/pages/utisci-kupaca: hero marquee (lifestyle slike) + masonry
// zid pravih screenshotova utisaka (isti CDN kao live sajt).
const UTISCI_HERO = ['noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg', 'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg', 'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-marko-bojkovic.jpg', 'noro-zogom-slika.jpg', 'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg'];
// Tačan živi set (re-scrape 2026-07-07): 183 slike u kolonskom redosledu za masonry.
const UTISCI_WALL = [1, 9, 5, 10, 16, 21, 22, 26, 32, 36, 42, 45, 48, 51, 57, 58, 63, 67, 71, 76, 79, 81, 86, 91, 96, 98, 102, 106, 112, 116, 120, 124, 132, 134, 137, 143, 147, 151, 156, 160, 166, 170, 172, 2, 6, 11, 17, 19, 27, 28, 33, 37, 44, 39, 49, 52, 59, 60, 64, 68, 72, 73, 77, 82, 87, 92, 99, 103, 104, 113, 107, 109, 117, 121, 125, 126, 133, 139, 149, 152, 157, 158, 161, 167, 168, 171, 3, 7, 12, 13, 18, 23, 24, 25, 29, 30, 34, 38, 43, 40, 41, 46, 53, 61, 62, 65, 69, 74, 80, 83, 88, 89, 93, 94, 100, 105, 110, 114, 118, 122, 127, 128, 129, 135, 153, 154, 4, 8, 14, 15, 20, 31, 35, 47, 50, 54, 55, 56, 66, 70, 75, 78, 84, 85, 90, 95, 97, 101, 108, 175, 181, 180, 183, 191, 205, 206, 211, 215, 219, 177, 186, 190, 192, 194, 196, 199, 204, 210, 216, 218, 189, 200, 203, 208, 212, 213, 217, 201, 202, 207, 209, 214, 220];
function Utisci() {
	return (
		<div className="pg">
			<div style={{textAlign: 'center', padding: '54px 24px 8px'}}>
				<p className="uhead-eyebrow">Noro Trakice</p>
				<h1 className="uhead-h1">Utisci Kupaca</h1>
			</div>
			<div className="uhero">
				<div className="uhero-track">
					{[...UTISCI_HERO, ...UTISCI_HERO].map((f, i) => (
						<img key={i} src={`${CDN}${f}?width=420`} alt="Noro kupci" loading="lazy" />
					))}
				</div>
			</div>
			<section className="uwall">
				{UTISCI_WALL.map(n => (
					<img key={n} src={`${CDN}noro-utisak-kupca-${n}.jpg?width=420`} alt={`Utisak kupca ${n}`} loading="lazy" />
				))}
			</section>
			<style jsx>{`
				.uhead-eyebrow{color:#161616;font-weight:400;font-size:20px;line-height:30px;margin:0 0 14px}
				.uhead-h1{font-size:45px;line-height:58px;font-weight:700;margin:0;color:#161616}
				.uhero{overflow:hidden;margin:26px 0 34px}
				.uhero-track{display:flex;gap:14px;width:max-content;animation:uheromove 60s linear infinite}
				.uhero-track img{height:400px;width:auto;border-radius:14px;display:block}
				@keyframes uheromove{from{transform:translateX(0)}to{transform:translateX(-50%)}}
				.uwall{max-width:1200px;margin:0 auto;padding:10px 40px 60px;columns:4;column-gap:14px}
				.uwall img{width:100%;height:auto;border-radius:10px;margin-bottom:14px;break-inside:avoid;display:block;box-shadow:0 2px 10px rgba(0,0,0,.06)}
				@media(max-width:1000px){.uwall{columns:3;padding:10px 20px 50px}}
				@media(max-width:640px){
					.uhead-h1{font-size:36px;line-height:44px}
					.uwall{columns:1;column-gap:10px;padding:10px 18px 50px}
					.uhero-track img{height:245px}
				}
			`}</style>
			<style jsx>{styles}</style>
		</div>
	);
}

const styles = `
	.pg{color:#121212}
	.wrap{max-width:1200px;margin:0 auto;padding:24px 40px}
	.two{max-width:1100px;margin:0 auto;padding:40px;display:grid;grid-template-columns:1fr 1fr;gap:48px;align-items:center}
	.two-top{padding-top:48px}
	.txt p{font-size:1.05rem;color:#151515;line-height:1.6;margin:0 0 16px}
	.media{width:100%}
	.np-img{width:100%;height:auto;border-radius:18px;display:block;object-fit:cover}
	.np-img2{max-width:468px;margin:0 auto}
	.np-cta{display:inline-block;margin-top:14px;background:linear-gradient(90deg,#02639d,#7f4099);color:#fff;font-weight:700;font-size:20px;padding:16px 52px;border-radius:30px;text-transform:uppercase;letter-spacing:.5px}
	/* Naša priča hero */
	.np-hero{background:#fafafa;text-align:center;padding:56px 24px 40px}
	.np-h1{color:#7f4099;font-weight:700;font-size:50px;line-height:1.1;margin:0 0 14px}
	.np-h2{font-family:Archivo,Inter,sans-serif;color:#2e2e2e;font-weight:700;font-size:28px;margin:0 0 30px}
	.np-marq{overflow:hidden;width:100%}
	.np-marq-track{display:flex;gap:26px;width:max-content;animation:npmarq 38s linear infinite;align-items:center}
	.np-marq-track img{height:49px;width:auto;display:block}
	@keyframes npmarq{from{transform:translateX(0)}to{transform:translateX(-50%)}}
	/* Trust traka — full-bleed gradijent, prave ikonice */
	.trustbar{width:100%;margin:0;padding:44px 40px;background:linear-gradient(100deg,#02639d,#7f3f98);display:grid;grid-template-columns:repeat(5,1fr);gap:20px;color:#fff;text-align:center;font-weight:700;font-size:16px;box-sizing:border-box}
	.tb{display:flex;flex-direction:column;align-items:center;gap:14px;line-height:1.35}
	.tb-ic{width:50px;height:50px;object-fit:contain;filter:brightness(0) invert(1)}
	.retail{width:100%;height:auto;border-radius:18px;display:block}
	.lead{text-align:center;max-width:720px;margin:0 auto 10px;color:#2e2e2e;font-weight:700;font-size:20px;line-height:1.5;padding:0 24px}
	.countries{max-width:1000px;margin:0 auto;padding:30px 40px 50px;display:grid;grid-template-columns:repeat(6,1fr);gap:24px}
	.country{display:flex;flex-direction:column;align-items:center;gap:14px}
	.country-flag{width:150px;height:150px;border-radius:50%;object-fit:cover;display:block}
	.country-name{font-weight:700;font-size:25px;color:#2e2e2e}
	.kontakt-img{border-radius:18px;overflow:hidden;max-width:426px;margin:0 auto}
	.form-h{color:#7f4099;font-size:50px;font-weight:700;margin:0 0 10px;text-align:center}
	.form-sub{color:#151515;font-size:25px;margin:0 0 22px;text-align:center}
	.kform{display:flex;flex-direction:column;gap:12px}
	.kform input,.kform textarea{border:1px solid #ddd;border-radius:10px;padding:14px;font-size:.98rem;font-family:inherit}
	.kform input:focus,.kform textarea:focus{outline:none;border-color:#7f4099}
	.kform button{font-family:inherit;background:#7f4099;color:#fff;border:0;border-radius:40px;padding:12px 48px;font-weight:600;font-size:16px;cursor:pointer;align-self:flex-start}
	.form-ok{background:#f0e9f5;border-radius:12px;padding:18px;color:#7f4099;font-weight:700}
	.form-err{color:#dc2626;font-weight:600;font-size:.92rem}
	.kinfo{margin-top:18px;display:flex;flex-direction:column;gap:6px;color:#151515;font-size:20px}
	.note{text-align:center;color:#999;font-size:.85rem;padding:10px 24px 30px}
	@media(max-width:900px){
		.two{grid-template-columns:1fr;padding:30px 18px;gap:24px}
		.np-hero{padding:36px 18px 28px}
		.np-h1{font-size:35px}
		.np-h2{font-size:18px;margin-bottom:22px}
		.np-marq-track img{height:40px}
		.np-hide-mob{display:none}
		.np-img2{max-width:100%}
		.np-cta{width:100%;text-align:center;font-size:14px;padding:14px 0}
		.trustbar{grid-template-columns:1fr 1fr;gap:26px 16px;padding:32px 20px}
		.tb-desk{display:none}
		.countries{grid-template-columns:repeat(2,1fr);padding:24px 18px 40px;gap:26px}
		.country-flag{width:80px;height:80px}
		.country-name{font-size:21px}
		.form-h{font-size:36px}
		.form-sub{font-size:20px}
		.kform button{align-self:stretch}
		.kinfo{font-size:16px}
		.ph-head h1{font-size:2rem!important}
	}
`;

/**
 * Exported individually, and the handle-to-component map lives in `./cmsRegistry` rather than
 * here.
 *
 * Not a stylistic split. A `'use client'` module is a boundary, and a Server Component importing
 * from one receives *client references* — opaque placeholders the client will resolve — not the
 * values themselves. A component reference works that way, which is the point. A plain object
 * does not: `CMS_PAGES[handle]` evaluated on the server against a client reference is
 * `undefined`, and the route then treats a page that exists as a 404. It did, silently, until an
 * end-to-end test asked for `/pages/kontakt` and got the not-found page.
 */
export {Kontakt, Lokacije, NasaPrica, PratiPosiljku, Utisci};
