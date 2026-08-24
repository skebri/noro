// Per-product PDP config (hero + buy box + bundle components). Drives PdpProduct.
// Trakice has its own bespoke page (PdpTrakice); the other 7 use this config.
const CDN = 'https://noro.rs/cdn/shop/files/';
// Pack images are served locally: they are the cart's line thumbnails and the buy-box stack,
// and must not depend on the Shopify CDN this storefront replaces.
export const PKG = {
	trakice: '/images/shop/home/noro-trakice-pakovanje.png',
	drops: '/images/shop/home/noro-drops-pakovanje.png',
	mouthtape: '/images/shop/home/noro-mouthtape-pakovanje.png',
	earplugs: '/images/shop/home/noro-earplugs-pakovanje.png',
};

export type Variant = {pack: number; title: string; badge?: string; ship: string; price: number; compare?: number; ribbon?: string};
export type Component = {name: string; img: string};
// Marketing sekcije 1:1 sa live PDP-ova (tekst+slike skinuti sa noro.rs).
// PdpProduct proširenja (mouth-tape runda; reuse za drops/earplugs/bundles):
//  - twocol: `video?` (mp4 na sivoj kartici umesto img), `titleTop?` (ljubičasti
//    prvi red naslova), `titleSub?` (ljubičasti podnaslov ispod crnog naslova),
//    `titleMob?` (mob varijanta naslova — npr. živi typo), `ctaMob?`,
//    `bgOverride?` (bg sekcije), `ctaMobileOnly?` (CTA se prikazuje samo ≤900px).
//  - steps: `icon?` po koraku (SVG levo od naslova), `imgBorder?` (obojen okvir
//    slike), `mobileVariant?` (≤900px: bg/CTA/note/steps override — purple sekcija),
//    `afterTrust?` (sentinel: sekcija se renderuje POSLE <TrustBar />).
//  - whygrid (NOVO): 3-kolonska siva kartica (leftImg / items[] sa ljubičastim ✓
//    krugovima / rightImg); `mobileVariant?` (purple stacked: bg/items/cta/imgs).
// DROPS runda proširenja (reuse za buduće PDP-ove):
//  - twocol: `eyebrowPlain?` (ljubičasti levi tekst, BEZ gradient badge-a — „ZAŠTO
//    NORO DROPS?"), `bulletIcon?:'x-red'` (crveni circle-X umesto ljubičastog ✓),
//    `bulletsFirst?` (bulleti PRE para; za „OSETI EFEKAT"), `titlePurple?` (dvoredni
//    ljubičasti naslov titleTop/titleSub bez badge-a, oba reda ista boja).
//  - whygrid: `reasons?` mod — gradient traka-naslov (`band`) + crni podnaslov (`sub`)
//    + niz {icon,title,desc} dvorednih stavki (ikona=ključ tematske SVG) + `sideImg`
//    + CTA. Kad je `reasons` set, renderuje se umesto 3-kolonske sive kartice.
//  - steps: `steps[].tMob?` (mob varijanta teksta koraka).
//  - ingredients: `items[].dMob?` (mob skraćeni opis), `upper?` (UPPERCASE nazivi),
//    `ctaMobileOnly?` (CTA samo ≤900px).
// EARPLUGS runda proširenja (reuse za buduće PDP-ove):
//  - twocol: `titleHighlight?` — `titleTop` se renderuje kao BELI tekst na
//    inline plavo→ljubičastom gradient highlight-u (NIJE dugme; „ZAŠTITI SLUH"),
//    `titleSub` ispod kao tamni podnaslov; `paraMob?` (mob varijanta pasusa —
//    živi „pogrešan" copy prekopiran sa trakica).
//  - whygrid: `checklist?` mod — slika levo + jedna kolona ✓-stavki desno (9),
//    naslov centriran iznad; `bgOverride?` (sekcija bg #f4f4f4); mob purple sa
//    CTA-only (kroz mobileVariant.items/cta). Za razliku od 3-kolonskog whygrid-a
//    (2 slike) ovaj ima 1 sliku (`leftImg`) i CTA samo na mobilu.
// SLEEP BUNDLE runda proširenja (PRVI BUNDLE — reuse za fokus/deep/ultra):
//  - twocol: `midTitle?` + `paras2?` — DRUGI među-naslov (ljubičasti caps) između
//    prvog i drugog pasus-bloka; koristi Premium blok BREATHSKIN (para) →
//    BREATHABLE=BEZBEDNOST (midTitle) → para2. `titleTopMob?` (KAKO RADI mob prelom).
//  - config: `isBundle` + `contentKey:'sleep'` → bundle-generički render (NE renderuj
//    „Šta Dobijaš u Paketu" ni golu „Benefiti" listu; veliki „Revolucija…" H2 iz
//    introH/introP; Utisci hide-on-mobile). Sve preko flagova, bez per-bundle koda.
// FOKUS BUNDLE runda (DRUGI BUNDLE — reuse sleep obrasca sa prostijom strukturom):
//  - config: `contentKey:'fokus'` → isti bundle-generički render (applyFokusBundleContent),
//    ali fokus content NEMA `premium`/`utisci`, ima 6 benefita i whygrid BEZ mobileVariant.
//  - whygrid: kad NEMA `mobileVariant`, na mobu se prikazuje svetla stacked kartica
//    (`.xw-desk` ostaje, 1 kolona) umesto purple mob varijante — čista foto (luna/anja).
export type ExtraSection =
	| {kind: 'twocol'; eyebrow?: string; eyebrowPlain?: string; titleTop?: string; titleTopMob?: string; title: string; titleSub?: string; titleMob?: string; titlePurple?: boolean; titleHighlight?: boolean; midTitle?: string; paras?: string[]; paras2?: string[]; paraMob?: string; bullets?: string[]; bulletIcon?: 'x-red'; bulletsFirst?: boolean; cta?: string; ctaMob?: string; ctaMobileOnly?: boolean; video?: string; img?: string; side: 'left' | 'right'; bgOverride?: string}
	| {kind: 'steps'; title: string; steps: {t: string; tMob?: string; d?: string; icon?: string}[]; note?: string; noteFirst?: boolean; img?: string; imgBorder?: string; cta?: string; ctaMob?: string; ctaMobileOnly?: boolean; afterTrust?: boolean; mobileVariant?: {bg?: string; cta?: string; note?: string}}
	| {kind: 'whygrid'; title: string; leftImg?: string; items: string[]; itemsMob?: string[]; rightImg?: string; afterTrust?: boolean; checklist?: boolean; bgOverride?: string; mobileVariant?: {bg?: string; items?: string[]; cta?: string; imgs?: string[]}; reasons?: {band: string; sub: string; items: {icon: string; title: string; desc: string}[]; itemsMob?: {icon: string; title: string; desc: string}[]; sideImg: string; cta?: string; ctaMob?: string}}
	| {kind: 'ingredients'; title: string; sub: string; img: string; items: {n: string; d: string; dMob?: string}[]; upper?: boolean; cta?: string; ctaMobileOnly?: boolean; afterTrust?: boolean}
	| {kind: 'pills'; title: string; items: string[]; cta?: string}
	| {kind: 'imgpair'; title?: string; imgs: string[]};
export type ProductCfg = {
	handle: string;
	name: string;
	image: string;
	// Kad je set, PdpProduct overlaje CRM-editabilan copy (content_pdp_<key>) preko
	// strukture/asseta iz configa. Ostali proizvodi (bez ključa) rade po starom.
	contentKey?: 'mouthtape' | 'drops' | 'earplugs' | 'sleep' | 'fokus' | 'deep' | 'ultra';
	// `plainImage` (drops): gola zaobljena hero slika bez `.hero-card` omotača — kao
	// mouth-tape heroBare, ali eksplicitno (drops slika ima cardTop/cardBot fallback
	// koji NE želimo). `saleBanner` (drops): mobile-only prodajni baner ispod hero-a.
	hero: {badge: string; title: string; titleMob?: string; sub: string; cardTop: string; cardBot: string; cardImgs: string[]; cardPhoto?: string; plainImage?: boolean};
	saleBanner?: {title: string; lines: string[]};
	introH: string;
	introP: string;
	isBundle?: boolean;
	components?: Component[];
	benefits?: string[];
	uniqueSections: string[];
	extras?: ExtraSection[];
	showWhyLove?: boolean;
	showUtisci?: boolean;
	utisciImgs?: string[];
	// Utisci kao ljubičaste kolone (svaka = jedna kartica sa stacked slikama);
	// prisutno → koristi se umesto `utisciImgs` grida. `showUtisciCta:false` skida CTA.
	utisciCols?: string[][];
	showUtisciCta?: boolean;
	variants: Variant[];
	// Jedna sličica po opciji u buy-boxu (živi mouth-tape/trakice); bez → stack render.
	variantThumbs?: string[];
	buyHeading?: string;
	// Buy-box stil: 'small' = mali sivi 14px heading + ljubičasti full-width ATC bez
	// ikone i bez gradijent bordera (mouth-tape); undefined = stari plavi stil.
	buyStyle?: 'small';
	// Živi UGC grid (@noro.rs) — lokalne slike; bez → homepage IgFeed default.
	igImgs?: string[];
	// Marquee avatari (bare varijanta) — lokalne slike; bez → TopChoice BARE_ITEMS.
	marqueeImgs?: string[];
	// Homepage VideoCarousel; default true (stari PDP-ovi), false skida karusel+CTA.
	showVideoCarousel?: boolean;
	// Per-PDP video set (drops = 11 vimeo). Bez → VideoCarousel homepage set.
	videos?: {id: string; poster: string}[];
	// Buy-box: `buyBlue` = plavi ATC/H2 (drops #03629a/#06629a) + selektovano #d4e8fb +
	// bela cart SVG ikona (ne 🛒 emoji); `buySubheading` = podnaslov ispod H2.
	buyBlue?: boolean;
	buySubheading?: string;
	// `buyHeadingDark` = H2 taman (#121212) umesto plavog (earplugs); heading nije plav
	// na živom earplugs-u ali box je plavi buyBlue stil (selektovano #d4e8fb).
	buyHeadingDark?: boolean;
	// Selektor boje unutar SAMO prve opcije (earplugs: Bež/Crna). `buyColorLabel` = label
	// „Boja"; izabrana boja se prosleđuje u cart.add kao deo variantName-a.
	buyColorLabel?: string;
	buyColors?: string[];
	// FAQ per-page items (prošireni Faq); bez → homepage FAQ.
	faqItems?: {q: string; qMobile?: string; a: string; aMobile?: string; link?: {label: string; href: string}}[];
	faqSub?: string;
	faqTitle: string;
};

const MTIMG = '/images/shop/pdp-mouth-tape/'; // mouth-tape lokalni asseti
const DRIMG = '/images/shop/pdp-drops/'; // drops lokalni asseti (nema hotlinkova)
const EPIMG = '/images/shop/pdp-earplugs/'; // earplugs lokalni asseti (nema hotlinkova)
const SBIMG = '/images/shop/pdp-sleep-bundle/'; // sleep-bundle lokalni asseti (nema hotlinkova)
const FBIMG = '/images/shop/pdp-fokus-bundle/'; // fokus-bundle lokalni asseti (nema hotlinkova)
const DBIMG = '/images/shop/pdp-deep-sleep-bundle/'; // deep-sleep-bundle lokalni asseti (nema hotlinkova)
const UBIMG = '/images/shop/pdp-ultimate-focus-bundle/'; // ultra-focus-bundle lokalni asseti (nema hotlinkova)
// Marquee (11 avatara) + @noro.rs (14 fotki) su isti set na svim bundle-ovima —
// deljene konstante da fokus/deep/ultra samo pokažu na svoj IMG folder.
const BUNDLE_MARQUEE = ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png', '4399.png', '4397.png'];
const BUNDLE_IGFEED = [
	'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
	'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
	'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-zogom-slika.jpg',
	'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
];
// Drops UGC video set — 11 vimeo (živi redosled iz sections i=13: 5× 2136407xxx +
// 6× 2114xxx); poster N ↔ video N (vimeo/NN.jpg, lokalne kopije).
const DROPS_VIDEOS = [
	'2136407472', '2136407945', '2136407796', '2136407715', '2136407567',
	'2114485280', '2114487506', '2114482402', '2114481095', '2114481514', '2114479027',
].map((id, i) => ({id, poster: `${DRIMG}vimeo/${String(i + 1).padStart(2, '0')}.jpg`}));
const KACHING_DROPS3 = 'Kaching-Bundles-drops3_89780628-c79c-452c-8d2a-223aacf1e102_300x300.webp';
// Utisci kartice na bundle stranicama (live koristi ovaj set)
export const UTISCI_BUNDLE = [CDN + 'mouth-tape-utisci-kupaca.jpg', CDN + 'utisci-noro-trakice.jpg', CDN + 'mouth-tape-noro-ambasadori-2.jpg'];

export const PRODUCTS: Record<string, ProductCfg> = {
	// Drops: config je STRUKTURA + ASSETI; sav tekst dolazi iz content_pdp_drops
	// (fallback PDP_DROPS_CONTENT) kad je contentKey set. Živi redosled sekcija:
	// hero (gola slika) → RASPRODATO baner (mob) → marquee → intro (veliki naslov) →
	// ZAŠTO (twocol, crveni X) → OSETI EFEKAT (drops.gif) → 7 RAZLOGA (whygrid reasons)
	// → TrustBar → KAKO SE KORISTE (afterTrust) → Sastav (afterTrust) → video (11 vimeo)
	// → utisci (5, bez CTA) → buy-box (plavi) → @noro.rs → FAQ.
	'noro-drops': {
		handle: 'noro-drops', name: 'Noro Drops', image: PKG.drops,
		contentKey: 'drops',
		// Gola zaobljena hero slika (bez „NOVO — Noro Drops" omotača i dupliranog captiona).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'FOKUSIRAJ SE I PRODIŠI\nZA 3 SEKUNDE', titleMob: 'FOKUSIRAJ SE I\nPRODIŠI U 3 SEKUNDE', sub: 'Instant svežina, lakše disanje i bistriji um – bez kofeina, bez nervoze.', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: DRIMG + 'noro-drops-hero-1.jpg', plainImage: true},
		saleBanner: {title: 'RASPRODATO', lines: ['Nova tura Noro Drops nam stiže 05.05.', 'Iskoristi kod "DROP15" za 15% popusta i obezbedi svoj drops na vreme.']},
		introH: 'Noro Drops su prirodne kapi, koje sipaš ispod jezika i osetiš razliku – u disanju, fokusu i energiji.', introP: '',
		uniqueSections: [],
		showUtisci: true, showUtisciCta: false,
		utisciImgs: ['noro-drops-utisak-1.jpg', 'noro-drops-utisak-4.jpg', 'utisci-noro-trakice.jpg', 'noro-drops-utisak-3.jpg', 'noro-drops-utisak-2.jpg', 'noro-drops-utisak-5.jpg'].map(f => DRIMG + f),
		showVideoCarousel: true, videos: DROPS_VIDEOS,
		buyBlue: true, buySubheading: '05.05. NOVA TURA',
		marqueeImgs: ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png', '4399.png', '4397.png'].map(f => DRIMG + f),
		igImgs: [
			'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
			'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
			'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-zogom-slika.jpg',
			'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
		].map(f => DRIMG + f),
		variantThumbs: [DRIMG + 'Kaching-Bundles-drops1_300x300.webp', DRIMG + 'Kaching-Bundles-drops2_300x300.webp', DRIMG + KACHING_DROPS3],
		extras: [
			// ZAŠTO NORO DROPS? — ljubičasti levi eyebrow (bez badge-a) + „Umoran si od:"
			// (crveni circle-X) + bold zaključne rečenice; comparison slika desno.
			{kind: 'twocol', side: 'right', eyebrowPlain: 'ZAŠTO NORO DROPS?', title: 'Umoran si od:', bulletIcon: 'x-red', bullets: [], paras: [], cta: 'ISPROBAJ NORO', ctaMob: 'ISPROBAJ NORO DROPS', img: DRIMG + 'uporedjivanje-noro-drops.jpg'},
			// OSETI EFEKAT / ZA 3 SEKUNDE — dvoredni ljubičasti naslov (bez badge-a),
			// bulleti (ljubičasti ✓) PA para ispod; drops.gif na sivoj kartici.
			{kind: 'twocol', side: 'left', titlePurple: true, titleTop: 'OSETI EFEKAT', title: '', titleSub: 'ZA 3 SEKUNDE', bulletsFirst: true, bullets: [], paras: [], cta: 'KLIKNI OVDE I PORUČI', ctaMob: 'PORUČI ODMAH', img: DRIMG + 'drops.gif'},
			// 7 RAZLOGA ZAŠTO — whygrid `reasons` mod (gradient traka + crni podnaslov +
			// 7 dvorednih stavki sa tematskom ikonom + slika desno + CTA).
			{kind: 'whygrid', title: '', items: [], reasons: {band: '7 RAZLOGA ZAŠTO', sub: 'NORO DROPS MENJAJU IGRU', sideImg: DRIMG + 'noro-drops-slika.png', items: [], cta: 'KLIKNI OVDE I ISPROBAJ', ctaMob: 'POGLEDAJ PONUDU'}},
			// KAKO SE KORISTE? — POSLE TrustBar-a; SVG ikone, plavi okvir slike, desk bez
			// CTA (ctaMobileOnly), mob purple varijanta + CTA + note iznad koraka.
			{kind: 'steps', afterTrust: true, title: 'KAKO SE KORISTE?', steps: [{t: '', icon: DRIMG + 'noro-drops-step-one.svg'}, {t: '', icon: DRIMG + 'noro-drops-step-two.svg'}, {t: '', icon: DRIMG + 'noro-drops-step-three.svg'}], note: '', noteFirst: true, img: DRIMG + 'noro-drops-anja.jpg', imgBorder: '#03629a', ctaMobileOnly: true, mobileVariant: {bg: '#7f4099'}},
			// Sastav — POSLE TrustBar-a; UPPERCASE nazivi, sastav.jpg, desk bez CTA.
			{kind: 'ingredients', afterTrust: true, title: 'Sastav Noro Drops', sub: '100% PRIRODNO', upper: true, img: DRIMG + 'noro-drops-sastav.jpg', items: [], ctaMobileOnly: true},
		],
		variants: [
			{pack: 1, title: '1 DROPS', badge: '50 doza', ship: '+280rsd dostava', price: 1990, compare: 3000},
			{pack: 2, title: '2 PAKOVANJA', badge: '100 doza', ship: 'Besplatna dostava', price: 3590, compare: 6000, ribbon: 'UŠTEDI -2410rsd'},
			{pack: 3, title: '3 PAKOVANJA', badge: '150 doza', ship: 'Besplatna dostava', price: 4790, compare: 9000, ribbon: 'UŠTEDI -4210rsd'},
		],
		faqTitle: 'Imate Pitanja o Noro Drops?',
	},
	// Earplugs: config je STRUKTURA + ASSETI; sav tekst dolazi iz content_pdp_earplugs
	// (fallback PDP_EARPLUGS_CONTENT) kad je contentKey set. Živi redosled sekcija:
	// hero (gola slika) → marquee → intro („Premium Zaštita Sluha" + 2 pasusa) →
	// MIRAN/DUBOKI SAN (twocol dvoton) → POVEĆAJ FOKUS (twocol dvoton) → ZAŠTITI SLUH
	// (twocol highlight naslov) → TrustBar → KAKO SE KORISTE (afterTrust, ikone, plavi
	// okvir, mob purple+note+CTA) → Benefiti (whygrid checklist 9, slika levo, mob
	// purple+CTA) → buy-box (plavi, dropdown Bež/Crna na opciji 1) → @noro.rs → FAQ(7).
	// BEZ video karusela (showVideoCarousel:false).
	'noro-earplugs': {
		handle: 'noro-earplugs', name: 'Noro Ear Plugs', image: PKG.earplugs,
		contentKey: 'earplugs',
		// Gola zaobljena hero slika (bez „Noro EarPlugs / ČEPIĆI ZA UŠI" gradient okvira).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'ČUJ ONO ŠTO JE VAŽNO,\nZAŠTITI ONO ŠTO JE NEPROCENJIVO', titleMob: 'ČUJ ONO ŠTO JE VAŽNO,\nZAŠTITI ONO ŠTO JE\nNEPROCENJIVO', sub: '', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: EPIMG + 'earplugs-hero.jpg', plainImage: true},
		introH: 'Premium Zaštita Sluha', introP: '',
		uniqueSections: [],
		showVideoCarousel: false,
		marqueeImgs: ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png', '4399.png', '4397.png'].map(f => EPIMG + f),
		igImgs: [
			'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
			'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
			'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-zogom-slika.jpg',
			'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
		].map(f => EPIMG + f),
		buyBlue: true, buyHeadingDark: true,
		variantThumbs: [EPIMG + 'Kaching-Bundles-earplugs1_300x300.webp', EPIMG + 'Kaching-Bundles-earplugs2_300x300.webp', EPIMG + 'Kaching-Bundles-earplugs3_300x300.webp'],
		extras: [
			// Red 1 — MIRAN I NEPREKIDAN / DUBOKI SAN (dvoton titleTop/title, slika desno).
			// paraMob = živi „pogrešan" copy sa trakica (sic).
			{kind: 'twocol', side: 'right', titleTop: 'MIRAN I NEPREKIDAN', title: 'DUBOKI SAN', paras: [], cta: 'ISPROBAJ NORO', ctaMob: 'PORUČI ODMAH', img: EPIMG + 'DSC00557_1.jpg'},
			// Red 2 — POVEĆAJ FOKUS I / PRODUKTIVNOST (dvoton, slika levo). CTA sa trakica (sic).
			{kind: 'twocol', side: 'left', titleTop: 'POVEĆAJ FOKUS I', title: 'PRODUKTIVNOST', paras: [], cta: 'OTKLJUČAJ NOS - ZALEPI SLOBODU', ctaMob: 'KLIKNI OVDE I PORUČI', img: EPIMG + 'earplugs.webp'},
			// Red 3 — ZAŠTITI SLUH (highlight naslov = beli tekst na gradientu, NE dugme) +
			// crni podnaslov „KONCERTI…"; slika desno.
			{kind: 'twocol', side: 'right', titleHighlight: true, titleTop: 'ZAŠTITI SLUH', title: '', titleSub: 'KONCERTI, KLUBOVI, FESTIVALI...', paras: [], cta: 'IZABERI NORO', ctaMob: 'ISPROBAJ NORO EARPLUGS', img: EPIMG + 'earplugs-3.jpg'},
			// KAKO SE KORISTE? — POSLE TrustBar-a; SVG ikone, plavi okvir slike, desk bez
			// note/CTA (ctaMobileOnly), mob purple + note + CTA.
			{kind: 'steps', afterTrust: true, title: 'KAKO SE KORISTE?', steps: [{t: '', icon: EPIMG + 'noro-ear-plugs-step-one.svg'}, {t: '', icon: EPIMG + 'noro-ear-plugs-step-two.svg'}, {t: '', icon: EPIMG + 'noro-ear-plugs-step-three.svg'}], note: '', img: EPIMG + 'earplugs-2.jpg', imgBorder: '#03629a', ctaMobileOnly: true, mobileVariant: {bg: '#7f4099'}},
			// Benefiti EarPlugs — POSLE TrustBar-a; whygrid checklist (slika levo + 9 ✓),
			// desk bg #f4f4f4 bez CTA; mob purple + CTA.
			{kind: 'whygrid', afterTrust: true, checklist: true, bgOverride: '#f4f4f4', title: 'Benefiti EarPlugs', leftImg: EPIMG + 'DSC00665_1.jpg', items: [], mobileVariant: {bg: '#7f4099', items: [], cta: 'ISPROBAJ EARPLUGS'}},
		],
		variants: [
			{pack: 1, title: '1 Par EarPlugs', ship: '+280rsd dostava', price: 2190, compare: 2500},
			{pack: 2, title: '2 Para EarPlugs', ship: 'Besplatna dostava', price: 3990, compare: 5000, ribbon: 'UŠTEDI -1010rsd'},
			{pack: 3, title: '3 Para EarPlugs', ship: 'Besplatna dostava', price: 5290, compare: 7500, ribbon: 'UŠTEDI -2210rsd'},
		],
		faqTitle: 'Imate Pitanja?',
	},
	// Mouth-tape: config je STRUKTURA + ASSETI; sav tekst dolazi iz
	// content_pdp_mouthtape (fallback PDP_MOUTHTAPE_CONTENT) kad je contentKey set.
	'noro-mouth-tape': {
		handle: 'noro-mouth-tape', name: 'Noro Mouth Tape', image: MTIMG + 'Kaching-Bundles-mt1_300x300.webp',
		contentKey: 'mouthtape',
		// Gola hero slika (bez „Otključaj Miran San" okvira i dupliranog captiona).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'PRESTANI DA SE\nBUDIŠ UMORAN', sub: '', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: MTIMG + 'trakice-za-usta-mouth-tape-noro.jpg'},
		introH: 'Ključ do Perfektnog Sna!', introP: 'Noro MouthTape sprečavaju disanje na usta i pomažu telu da se zaista odmori — bez lekova, bez nuspojava i potpuno bezbedno.',
		uniqueSections: [],
		// Živi mouth-tape NEMA video karusel + homepage WhyLove; koristi sopstveni whygrid.
		showVideoCarousel: false, showWhyLove: false, showUtisci: true,
		marqueeImgs: ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png', '4399.png', '4397.png'].map(f => MTIMG + f),
		extras: [
			// 1) KAKO NORO MOUTH TAPE / Uopšte Radi? — twocol + mp4 (novi capability).
			{kind: 'twocol', side: 'right', titleTop: 'KAKO NORO MOUTH TAPE', title: 'Uopšte Radi?', paras: [], cta: 'ISPROBAJ I UVERI SE', video: MTIMG + '54d5f0dc3456413a8d5b1836d7f0d247.mp4'},
			// 2) DA LI SU BEZBEDNE? / BREATHABLE™ MATERIJAL — crni naslov + ljubičasti podnaslov.
			{kind: 'twocol', side: 'left', title: 'DA LI SU BEZBEDNE?', titleSub: 'BREATHABLE™ MATERIJAL', bullets: [], cta: 'PORUČI NORO MOUTH TAPE', img: MTIMG + 'zasto-noro-mouth-tape.jpg'},
			// 3) VILICA — slika desno; caps naslov (desk/mob varijanta u contentu).
			{kind: 'twocol', side: 'right', title: 'DISANJEM NA USTA SE PORED NENASPAVANOSTI DEFORMIŠE I VILICA', paras: [], cta: 'PORUČI TRAKICE I IZBEGNI OVO', img: MTIMG + 'zasto-ne-treba-disati-na-usta-noro.jpg'},
			// 4) KAKO SE KORISTE — POSLE TrustBar-a; ikone, plavi okvir slike, mob purple + CTA.
			{kind: 'steps', afterTrust: true, title: 'KAKO SE KORISTE?', steps: [{t: '', icon: MTIMG + 'noro-mouth-tape-step-one.svg'}, {t: '', icon: MTIMG + 'noro-mouth-tape-step-two.svg'}], img: MTIMG + 'noro-mouth-tape-kako-se-koristi.jpg', imgBorder: '#03629a', mobileVariant: {bg: '#7f4099', cta: 'PORUČI I UVERI SE'}},
			// 5) ZAŠTO LJUDI VOLE — whygrid (siva 3-kolona); mob purple + druga lista + CTA.
			{kind: 'whygrid', afterTrust: true, title: 'Zašto Ljudi Vole Noro Trakice?', leftImg: MTIMG + 'noro-mouth-tape-zasto.jpg', items: [], rightImg: MTIMG + 'noro-mouth-tape-benefiti.jpg', mobileVariant: {bg: '#7f4099', items: [], cta: 'POGLEDAJ PONUDU', imgs: [MTIMG + 'noro-sleep-bundle-benefiti.jpg', MTIMG + 'noro-mouth-tape-zasto.jpg']}},
		],
		// Utisci: 3 ljubičaste kolone (stacked composite slike), bez CTA.
		utisciCols: [
			[MTIMG + 'utisak-mouth-tape-3.jpg', MTIMG + 'utisak-mouth-tape-4.jpg', MTIMG + 'utisak-mouth-tape-5.jpg'],
			[MTIMG + 'noro-mouth-tape-1.png', MTIMG + 'mouth-tape-utisci-kupaca.jpg'],
			[MTIMG + 'utisak-mouth-tape-2.jpg', MTIMG + 'utisak-mouth-tape-1.jpg'],
		],
		showUtisciCta: false,
		buyStyle: 'small',
		variantThumbs: [MTIMG + 'Kaching-Bundles-mt1_300x300.webp', MTIMG + 'Kaching-Bundles-mt2_300x300.webp', MTIMG + 'Kaching-Bundles-mt3_300x300.webp'],
		igImgs: [
			'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
			'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
			'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-zogom-slika.jpg',
			'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
		].map(f => MTIMG + f),
		variants: [
			{pack: 1, title: '1 PAKOVANJE', badge: '30 trakica', ship: '+280rsd dostava', price: 1990, compare: 2500},
			{pack: 2, title: '2 MESECA ZALIHA', badge: '58rsd/dnevno', ship: 'Besplatna dostava', price: 3490, compare: 5000, ribbon: 'UŠTEDI -1510rsd'},
			{pack: 3, title: '3 MESECA ZALIHA', badge: '55rsd/dnevno', ship: 'Besplatna dostava', price: 4990, compare: 7500, ribbon: 'UŠTEDI -2510rsd'},
		],
		faqTitle: 'Imate Pitanja?',
	},
	// Fokus Bundle (DRUGI BUNDLE) — REUSE sleep bundle-generičkog obrasca; config je
	// STRUKTURA + ASSETI, sav tekst iz content_pdp_fokus (fallback PDP_FOKUS_CONTENT)
	// kad je contentKey='fokus'. Fokus je PROSTIJI od sleep-a: komponente = Trakice +
	// Drops; NEMA Premium/BREATHSKIN twocol; NEMA Utisci sekciju; 6 benefita (ne 9);
	// whygrid čista foto (luna/anja, bez PRE/POSLE, bez purple mob varijante). Živi
	// redosled: hero (gola slika) → marquee → intro (veliki „Revolucija…" H2 + podnaslov)
	// → KAKO RADI (twocol, PROBLEMI/REŠENJE) → TrustBar → „Koji su Benefiti?" (whygrid
	// afterTrust, foto|6✓|foto) → buy-box (plavi, 1 opcija) → @noro.rs → FAQ(8). BEZ
	// video karusela, BEZ „Šta Dobijaš u Paketu" grida, BEZ Premium/Utisci.
	'noro-fokus-bundle': {
		handle: 'noro-fokus-bundle', name: 'Noro Fokus Bundle', image: FBIMG + 'Kaching-Bundles-noro-fokus_300x300.webp', isBundle: true,
		contentKey: 'fokus',
		// Gola hero slika (kompozit „Focus Bundle / Paket za Fokus" upečen u sliku).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'PRODIŠI ZA SEKUND I\nFOKUSIRAJ SE', sub: '', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: FBIMG + 'noro-fokus-bundle.jpg'},
		introH: 'Revolucija u Disanju na Nos i Fokusu!', introP: 'Trakice za Nos + Noro Drops',
		// components ostaju za checkout intake (BUNDLE_COMPONENTS); NE renderuju se na PDP-u.
		components: [{name: 'Noro Trakice za Nos', img: PKG.trakice}, {name: 'Noro Drops', img: PKG.drops}],
		uniqueSections: [],
		showVideoCarousel: false,
		marqueeImgs: BUNDLE_MARQUEE.map(f => FBIMG + f),
		igImgs: BUNDLE_IGFEED.map(f => FBIMG + f),
		buyBlue: true,
		variantThumbs: [FBIMG + 'Kaching-Bundles-noro-fokus_300x300.webp'],
		extras: [
			// KAKO RADI KOMBINACIJA? — ljubičasti naslov, 2 pasusa (fokus, ne 3), PROBLEMI/
			// REŠENJE grafika (fokus-specifičan asset). „instnat" sic. NEMA Premium twocol.
			{kind: 'twocol', side: 'right', titleTop: 'KAKO RADI KOMBINACIJA?', title: '', paras: [], cta: 'ISPROBAJ I UVERI SE', ctaMob: 'ISPROBAJ FOKUS PAKET', img: FBIMG + 'noro-fokus-bundle-problemi.jpg'},
			// „Koji su Benefiti?" — 3-kolonska kartica POSLE TrustBar-a (foto luna | 6 ✓ |
			// foto anja). Desk bg #f4f4f4. BEZ mobileVariant → na mobu ostaje svetla stacked
			// kartica (fokus NEMA purple varijantu; PRE/POSLE grafike nema — čista foto).
			{kind: 'whygrid', afterTrust: true, title: 'Koji su Benefiti?', leftImg: FBIMG + 'noro-trakice-luna.jpg', items: [], rightImg: FBIMG + 'noro-drops-anja.jpg'},
		],
		variants: [{pack: 1, title: '1 BUNDLE', ship: 'besplatna dostava', price: 3490, compare: 5500}],
		faqTitle: 'Imate Pitanja?',
	},
	// Sleep Bundle: PRVI BUNDLE — config je STRUKTURA + ASSETI; sav tekst dolazi iz
	// content_pdp_sleep (fallback PDP_SLEEP_CONTENT) kad je contentKey='sleep'. Živi
	// redosled: hero (gola slika) → marquee → intro (veliki „Revolucija…" H2 + podnaslov)
	// → KAKO RADI (twocol, PROBLEMI/REŠENJE) → Premium (twocol, BREATHSKIN+BREATHABLE)
	// → TrustBar → „Koji su Benefiti?" (whygrid afterTrust, foto|9✓|PRE-POSLE, mob purple
	// + CTA) → Utisci (3 kolone, bez CTA, skriveno na mobu) → buy-box (plavi, 1 opcija)
	// → @noro.rs → FAQ(8). BEZ video karusela i BEZ „Šta Dobijaš u Paketu" grida.
	'noro-sleep-bundle': {
		handle: 'noro-sleep-bundle', name: 'Noro Sleep Bundle', image: SBIMG + 'Kaching-Bundles-sleep-bundle_300x300.webp', isBundle: true,
		contentKey: 'sleep',
		// Gola hero slika (kompozit „Sleep Bundle / Paket za savršen san" upečen u sliku).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'PRODIŠI ZA SEKUND I\nPROBUDI SE NASPAVAN', sub: 'Otvoren nos + zatvorena usta = dublji san, lakše disanje na nos i odmorno jutro puno energije.', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: SBIMG + 'sleep-bundle-hero.jpg'},
		introH: 'Revolucija u Disanju na Nos i Kvalitetnom Snu - Noro Sleep Bundle', introP: 'Trakice za Nos + Mouth Tape',
		// components ostaju za checkout intake (BUNDLE_COMPONENTS); NE renderuju se na PDP-u.
		components: [{name: 'Noro Trakice za Nos', img: PKG.trakice}, {name: 'Noro Mouth Tape', img: PKG.mouthtape}],
		uniqueSections: [],
		showVideoCarousel: false,
		showUtisci: true, showUtisciCta: false,
		marqueeImgs: BUNDLE_MARQUEE.map(f => SBIMG + f),
		igImgs: BUNDLE_IGFEED.map(f => SBIMG + f),
		buyBlue: true,
		variantThumbs: [SBIMG + 'Kaching-Bundles-sleep-bundle_300x300.webp'],
		extras: [
			// KAKO RADI KOMBINACIJA? — ljubičasti naslov, 3 pasusa, PROBLEMI/REŠENJE grafika.
			{kind: 'twocol', side: 'right', titleTop: 'KAKO RADI KOMBINACIJA?', title: '', paras: [], cta: 'ISPROBAJ I UVERI SE', ctaMob: 'ISPROBAJ KOMBINACIJU', img: SBIMG + 'problemi-resenje-noro.jpg'},
			// Premium — BREATHSKIN (crni naslov + para) → BREATHABLE=BEZBEDNOST (midTitle) →
			// para2 → CTA. Eyebrow „Noro Premium Materijali" je UPEČEN u sliku (nije tekst).
			{kind: 'twocol', side: 'left', title: 'BREATHSKIN™ MATERIJAL', midTitle: 'BREATHABLE™ MATERIJAL = BEZBEDNOST', paras: [], paras2: [], cta: 'PORUČI ODMAH', img: SBIMG + 'noro-premium-kvalitet.jpg'},
			// „Koji su Benefiti?" — 3-kolonska kartica POSLE TrustBar-a (foto | 9 ✓ | PRE/POSLE
			// composite). Desk bg #f4f4f4; mob purple + CTA „ISPROBAJ NORO SLEEP".
			{kind: 'whygrid', afterTrust: true, title: 'Koji su Benefiti?', leftImg: SBIMG + 'noro-mouth-tape-zasto.jpg', items: [], rightImg: SBIMG + 'noro-sleep-bundle-benefiti.jpg', mobileVariant: {bg: '#7f4099', items: [], cta: 'ISPROBAJ NORO SLEEP', imgs: [SBIMG + 'noro-sleep-bundle-benefiti.jpg', SBIMG + 'noro-mouth-tape-zasto.jpg']}},
		],
		// Utisci: 3 ljubičaste kolone (treća = ambasadori + traka stacked), bez CTA, skriveno na mobu.
		utisciCols: [
			[SBIMG + 'mouth-tape-utisci-kupaca.jpg'],
			[SBIMG + 'utisci-noro-trakice.jpg'],
			[SBIMG + 'mouth-tape-noro-ambasadori-2.jpg', SBIMG + 'noro-mouth-tape-1.png'],
		],
		variants: [{pack: 1, title: '1 BUNDLE', ship: '+280rsd dostava', price: 2690, compare: 5000}],
		faqTitle: 'Imate Pitanja?',
	},
	// Deep Sleep Bundle (TREĆI BUNDLE) — REUSE bundle-generičkog obrasca (sleep); config je
	// STRUKTURA + ASSETI, sav tekst iz content_pdp_deep (fallback PDP_DEEP_CONTENT) kad je
	// contentKey='deep'. Deep je NAJBLIŽI sleep-u: IMA Premium/BREATHSKIN twocol, IMA Utisci
	// sekciju, 9 benefita, PRE/POSLE grafika, purple mob whygrid varijantu — sve kao sleep.
	// Razlike vs sleep: 3 komponente (Trakice + Mouth Tape + EarPlugs); hero desktop H1 =
	// „Deep Sleep Bundle" (kratko ime), mob H1 = hook (titleMob); KAKO RADI = 3 pasusa +
	// zaključni (EarPlugs 3. pasus); cena 4.690 BEZ compareAt, „besplatna dostava". Živi
	// redosled: hero (gola composite slika) → marquee → intro (veliki „Revolucija…" H2) →
	// KAKO RADI (twocol) → Premium (twocol) → TrustBar → „Koji su Benefiti?" (whygrid afterTrust,
	// foto|9✓|PRE-POSLE, mob purple + CTA) → Utisci (3 kolone, bez CTA, skriveno na mobu) →
	// buy-box (plavi, 1 opcija, bez precrtane cene) → @noro.rs → FAQ(8). BEZ video karusela i
	// BEZ „Šta Dobijaš u Paketu" grida (kao sleep §7.2/§9).
	'noro-deep-sleep-bundle': {
		handle: 'noro-deep-sleep-bundle', name: 'Deep Sleep Bundle', image: DBIMG + 'Kaching-Bundles-bundle2_300x300.webp', isBundle: true,
		contentKey: 'deep',
		// Gola hero composite slika (kompozit „NORO" + kese lete upečen u sliku; bez gradient okvira).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'Deep Sleep Bundle', titleMob: 'PRODIŠI ZA SEKUND I\nPROBUDI SE NASPAVAN', sub: 'Trakice za Nos + Mouth Tape + EarPlugs', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: DBIMG + 'bundle2_f2e9e96f-4180-4700-9ea5-3f177c3edc53.jpg'},
		introH: 'Revolucija u Disanju na Nos i Kvalitetnom Snu - Noro Deep Sleep Bundle', introP: 'Trakice za Nos + Mouth Tape + EarPlugs',
		// components ostaju za checkout intake (BUNDLE_COMPONENTS); NE renderuju se na PDP-u.
		components: [{name: 'Noro Trakice za Nos', img: PKG.trakice}, {name: 'Noro Mouth Tape', img: PKG.mouthtape}, {name: 'Noro EarPlugs', img: PKG.earplugs}],
		uniqueSections: [],
		showVideoCarousel: false,
		showUtisci: true, showUtisciCta: false,
		marqueeImgs: BUNDLE_MARQUEE.map(f => DBIMG + f),
		igImgs: BUNDLE_IGFEED.map(f => DBIMG + f),
		buyBlue: true,
		variantThumbs: [DBIMG + 'Kaching-Bundles-bundle2_300x300.webp'],
		extras: [
			// KAKO RADI KOMBINACIJA? — ljubičasti naslov, 3 pasusa + zaključni (EarPlugs 3.),
			// PROBLEMI/REŠENJE grafika (deljena sa sleep).
			{kind: 'twocol', side: 'right', titleTop: 'KAKO RADI KOMBINACIJA?', title: '', paras: [], cta: 'ISPROBAJ I UVERI SE', ctaMob: 'ISPROBAJ KOMBINACIJU', img: DBIMG + 'problemi-resenje-noro.jpg'},
			// Premium — BREATHSKIN (crni naslov + para) → BREATHABLE=BEZBEDNOST (midTitle) →
			// para2 → CTA. Eyebrow „Noro Premium Materijali" je UPEČEN u sliku (nije tekst).
			{kind: 'twocol', side: 'left', title: 'BREATHSKIN™ MATERIJAL', midTitle: 'BREATHABLE™ MATERIJAL = BEZBEDNOST', paras: [], paras2: [], cta: 'PORUČI ODMAH', img: DBIMG + 'noro-premium-kvalitet.jpg'},
			// „Koji su Benefiti?" — 3-kolonska kartica POSLE TrustBar-a (foto | 9 ✓ | PRE/POSLE
			// composite). Desk bg #f4f4f4; mob purple + CTA „ISPROBAJ NORO SLEEP". Iste slike kao sleep.
			{kind: 'whygrid', afterTrust: true, title: 'Koji su Benefiti?', leftImg: DBIMG + 'noro-mouth-tape-zasto.jpg', items: [], rightImg: DBIMG + 'noro-sleep-bundle-benefiti.jpg', mobileVariant: {bg: '#7f4099', items: [], cta: 'ISPROBAJ NORO SLEEP', imgs: [DBIMG + 'noro-sleep-bundle-benefiti.jpg', DBIMG + 'noro-mouth-tape-zasto.jpg']}},
		],
		// Utisci: 3 ljubičaste kolone (treća = ambasadori + traka stacked), bez CTA, skriveno na mobu.
		utisciCols: [
			[DBIMG + 'mouth-tape-utisci-kupaca.jpg'],
			[DBIMG + 'utisci-noro-trakice.jpg'],
			[DBIMG + 'mouth-tape-noro-ambasadori-2.jpg', DBIMG + 'noro-mouth-tape-1.png'],
		],
		// Cena 4.690 BEZ compareAt (deep nema precrtanu cenu — za razliku od sleep-a).
		variants: [{pack: 1, title: '1 BUNDLE', ship: 'besplatna dostava', price: 4690}],
		faqTitle: 'Imate Pitanja?',
	},
	// Ultra Focus Bundle (ČETVRTI = POSLEDNJI BUNDLE) — REUSE bundle-generičkog obrasca
	// (sleep/deep); config je STRUKTURA + ASSETI, sav tekst iz content_pdp_ultra (fallback
	// PDP_ULTRA_CONTENT) kad je contentKey='ultra'. Ultra je NAJBLIŽI deep-u: IMA Premium/
	// BREATHSKIN twocol, IMA Utisci sekciju, 9 benefita, PRE/POSLE grafika, purple mob
	// whygrid varijantu — sve kao deep. Razlike vs deep: 3 komponente (Trakice + Mouth Tape
	// + DROPS umesto EarPlugs); KAKO RADI 3. pasus = Drops (menta/stevija/japanska menta →
	// fokus); hero desktop H1 = „Ultra Focus Bundle", mob H1 = hook (titleMob); cena 4.590
	// BEZ compareAt, „besplatna dostava"; sticky naziv „Noro Ultra Bundle". Živi redosled:
	// hero (gola composite slika) → marquee → intro (veliki „Revolucija…" H2) → KAKO RADI
	// (twocol) → Premium (twocol) → TrustBar → „Koji su Benefiti?" (whygrid afterTrust,
	// foto|9✓|PRE-POSLE, mob purple + CTA) → Utisci (3 kolone, bez CTA, skriveno na mobu) →
	// buy-box (plavi, 1 opcija, bez precrtane cene) → @noro.rs → FAQ(8). BEZ video karusela
	// i BEZ „Šta Dobijaš u Paketu" grida (kao sleep/deep).
	'noro-ultimate-focus-bundle': {
		handle: 'noro-ultimate-focus-bundle', name: 'Ultra Focus Bundle', image: UBIMG + 'Kaching-Bundles-bundle1_300x300.webp', isBundle: true,
		contentKey: 'ultra',
		// Gola hero composite slika (kompozit 3 proizvoda upečen; bez gradient okvira).
		hero: {badge: '#1 IZBOR NAJBOLJIH', title: 'Ultra Focus Bundle', titleMob: 'PRODIŠI ZA SEKUND I\nPROBUDI SE NASPAVAN', sub: 'Trakice za Nos + Mouth Tape + Drops', cardTop: '', cardBot: '', cardImgs: [], cardPhoto: UBIMG + 'bundle1_1322a0f7-49aa-4132-94ca-4a57a517ebce.jpg'},
		introH: 'Revolucija u Disanju na Nos i Kvalitetnom Snu - Noro Ultra Focus Bundle', introP: 'Trakice za Nos + Mouth Tape + Drops',
		// components ostaju za checkout intake (BUNDLE_COMPONENTS); NE renderuju se na PDP-u.
		components: [{name: 'Noro Trakice za Nos', img: PKG.trakice}, {name: 'Noro Mouth Tape', img: PKG.mouthtape}, {name: 'Noro Drops', img: PKG.drops}],
		uniqueSections: [],
		showVideoCarousel: false,
		showUtisci: true, showUtisciCta: false,
		marqueeImgs: BUNDLE_MARQUEE.map(f => UBIMG + f),
		igImgs: BUNDLE_IGFEED.map(f => UBIMG + f),
		buyBlue: true,
		variantThumbs: [UBIMG + 'Kaching-Bundles-bundle1_300x300.webp'],
		extras: [
			// KAKO RADI KOMBINACIJA? — ljubičasti naslov, 3 pasusa + zaključni (Drops 3.),
			// PROBLEMI/REŠENJE grafika (deljena sa sleep/deep).
			{kind: 'twocol', side: 'right', titleTop: 'KAKO RADI KOMBINACIJA?', title: '', paras: [], cta: 'ISPROBAJ KOMBINACIJU', ctaMob: 'ISPROBAJ KOMBINACIJU', img: UBIMG + 'problemi-resenje-noro.jpg'},
			// Premium — BREATHSKIN (crni naslov + para) → BREATHABLE=BEZBEDNOST (midTitle) →
			// para2 → CTA. Eyebrow „Noro Premium Materijali" je UPEČEN u sliku (nije tekst).
			{kind: 'twocol', side: 'left', title: 'BREATHSKIN™ MATERIJAL', midTitle: 'BREATHABLE™ MATERIJAL = BEZBEDNOST', paras: [], paras2: [], cta: 'PORUČI ODMAH', img: UBIMG + 'noro-premium-kvalitet.jpg'},
			// „Koji su Benefiti?" — 3-kolonska kartica POSLE TrustBar-a (foto | 9 ✓ | PRE/POSLE
			// composite „Sleep Bundle Benefiti", sic). Desk bg #f4f4f4; mob purple + CTA
			// „ISPROBAJ NORO SLEEP" (sic). Iste slike kao sleep/deep.
			{kind: 'whygrid', afterTrust: true, title: 'Koji su Benefiti?', leftImg: UBIMG + 'noro-mouth-tape-zasto.jpg', items: [], rightImg: UBIMG + 'noro-sleep-bundle-benefiti.jpg', mobileVariant: {bg: '#7f4099', items: [], cta: 'ISPROBAJ NORO SLEEP', imgs: [UBIMG + 'noro-sleep-bundle-benefiti.jpg', UBIMG + 'noro-mouth-tape-zasto.jpg']}},
		],
		// Utisci: 3 ljubičaste kolone (treća = ambasadori + traka stacked), bez CTA, skriveno na mobu.
		utisciCols: [
			[UBIMG + 'mouth-tape-utisci-kupaca.jpg'],
			[UBIMG + 'utisci-noro-trakice.jpg'],
			[UBIMG + 'mouth-tape-noro-ambasadori-2.jpg', UBIMG + 'noro-mouth-tape-1.png'],
		],
		// Cena 4.590 BEZ compareAt (ultra nema precrtanu cenu — kao deep).
		variants: [{pack: 1, title: '1 BUNDLE', ship: 'besplatna dostava', price: 4590}],
		faqTitle: 'Imate Pitanja?',
	},
};

// Bundle component lists for checkout summary expansion (handle -> "1 × Name").
export const BUNDLE_COMPONENTS: Record<string, string[]> = {
	'noro-fokus-bundle': ['Noro Drops', 'Noro Trakice'],
	'noro-sleep-bundle': ['Noro Trakice', 'Noro Mouth Tape'],
	'noro-deep-sleep-bundle': ['Noro Trakice', 'Noro Mouth Tape', 'Noro EarPlugs'],
	'noro-ultimate-focus-bundle': ['Noro Trakice', 'Noro Mouth Tape', 'Noro Drops'],
};

// Noro Trakice has a bespoke PDP (PdpTrakice) rather than a `PRODUCTS` entry; its pack
// offers live here so the cart, the static catalog and the PDP read one table.
export const TRAKICE_HANDLE = 'noro-trakice-za-disanje';
export const TRAKICE_VARIANTS: Variant[] = [
	{pack: 1, title: '1 PAKOVANJE', ship: '+280rsd dostava', price: 1890, compare: 2500},
	{pack: 2, title: '2 MESECA ZALIHA', ship: 'Besplatna dostava', price: 3290, compare: 5000},
	{pack: 3, title: '3 MESECA ZALIHA', ship: 'Besplatna dostava', price: 3990, compare: 7500},
];

/** Every handle the storefront has a product page for — the only products it can sell. */
export const SELLABLE_HANDLES: readonly string[] = [TRAKICE_HANDLE, ...Object.keys(PRODUCTS)];
export const isSellableHandle = (handle: unknown): handle is string =>
	typeof handle === 'string' && SELLABLE_HANDLES.includes(handle);

/** The pack offers for a handle: `pack` units for `price`, as the PDP buy box shows them. */
export function offerVariantsFor(handle: string): Variant[] {
	if (handle === TRAKICE_HANDLE) return TRAKICE_VARIANTS;
	return PRODUCTS[handle]?.variants ?? [];
}

export type StaticCatalogProduct = {
	handle: string;
	title: string;
	image: string;
	price: number;
	compareAt: number | null;
	type: 'simple' | 'bundle';
	isBundle: boolean;
};

const LOCAL_CARD_IMAGES: Record<string, string> = {
	[TRAKICE_HANDLE]: '/images/shop/home/noro-trakice-product-image.jpg',
	'noro-mouth-tape': '/images/shop/home/noro-mouth-tape-product-image.jpg',
	'noro-drops': '/images/shop/home/noro-drops-slika_38b23d96-33ae-42de-8043-fc0183cbeea9.jpg',
	'noro-earplugs': '/images/shop/home/noro-earplugs-product.png',
	'noro-sleep-bundle': '/images/shop/home/sleep-bundle.jpg',
	'noro-fokus-bundle': '/images/shop/home/noro-fokus.jpg',
	'noro-deep-sleep-bundle': '/images/shop/home/bundle2.jpg',
	'noro-ultimate-focus-bundle': '/images/shop/home/bundle1.jpg',
};

/**
 * The catalog as cards, from the static configuration. Prices are the single-pack price of
 * each product's buy box, so a card and its PDP can never disagree when the CRM is down.
 * Served only when the CRM catalog cannot be read; the CRM's prices win whenever available.
 */
const UNORDERED_STATIC_CATALOG: StaticCatalogProduct[] = SELLABLE_HANDLES.map(handle => {
	const first = offerVariantsFor(handle)[0]!;
	const cfg = PRODUCTS[handle];
	const isBundle = cfg?.isBundle === true;
	return {
		handle,
		title: cfg?.name ?? 'Noro Trakice',
		image: LOCAL_CARD_IMAGES[handle] ?? cfg?.image ?? '',
		price: first.price,
		compareAt: first.compare ?? null,
		type: isBundle ? 'bundle' : 'simple',
		isBundle,
	};
});

// Merge CRM catalog pricing (product_markets + quantity_tiers) into the static
// pack config, so admin price edits go live without a storefront deploy. The
// static values above are the fallback when the API is unreachable.
// `freeShippingThreshold` comes from the market config (`shop.market.free_shipping_threshold`);
// the RS default is only used until the shop config has loaded.
export function mergeServerPricing(
	variants: Variant[],
	server: {price?: number | null; compareAt?: number | null; tiers?: {min_qty: number; price: number; label?: string | null}[] | null} | null,
	freeShippingThreshold: number | null = null,
): Variant[] {
	if (!server || server.price == null) return variants;
	const freeThr = freeShippingThreshold ?? 3000; // RS: besplatna dostava od 3.000 RSD (market config)
	return variants.map(v => {
		// Both are assigned on every path that reaches their use below; the `else`
		// branch returns early when no matching tier exists.
		let price: number, compare: number | undefined;
		if (v.pack === 1) {
			price = server.price!;
			compare = server.compareAt ?? v.compare;
		} else {
			const tier = (server.tiers || []).find(t => t.min_qty === v.pack);
			if (!tier) return v;
			price = tier.price;
			compare = server.compareAt != null ? server.compareAt * v.pack : v.compare;
		}
		// Same numbers as the static config → keep the live-site ribbon text 1:1;
		// admin-changed prices → recompute. Pack 1 never gets an auto ribbon.
		const same = price === v.price && (compare ?? null) === (v.compare ?? null);
		const ribbon = same
			? (v.ribbon || undefined)
			: (v.pack > 1 && compare && compare > price ? `UŠTEDI -${Math.round(compare - price)}rsd` : undefined);
		const ship = price >= freeThr ? 'Besplatna dostava' : '+280rsd dostava';
		return {...v, price, compare: compare ?? undefined, ribbon, ship};
	});
}

// Redosled proizvoda kao na live noro.rs (homepage grid + shop lista).
export const SHOP_ORDER = ['noro-trakice-za-disanje', 'noro-mouth-tape', 'noro-drops', 'noro-earplugs', 'noro-sleep-bundle', 'noro-fokus-bundle', 'noro-deep-sleep-bundle', 'noro-ultimate-focus-bundle'];
export const orderProducts = <T extends {handle: string}>(items: T[]): T[] =>
	[...items].sort((a, b) => {
		const ia = SHOP_ORDER.indexOf(a.handle), ib = SHOP_ORDER.indexOf(b.handle);
		return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
	});

export const STATIC_CATALOG: StaticCatalogProduct[] = orderProducts(UNORDERED_STATIC_CATALOG);
