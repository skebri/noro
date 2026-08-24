export const APP_NAME = 'Noro Srbija';
export const APP_DESCRIPTION = 'Noro Trakice za Nos za Lakše Disanje';
export const APP_URL = 'noro.rs';

/**  ---- Max Ljudi na Sajtu ---- */
export const MAX_PEOPLE_WATCHING = 56;

/**  ---- Cene ---- */
export const PRODUCT_NAME = 'Noro Trakice za Nos';
export const CURRENCY = 'RSD';
export const DOSTAVA = '280';
// Price configuration with quantity, shipping, savings, and description mapping
export const PRICE_CONFIG: Record<string, { 
	quantity: number; 
	topomsQuantity?: number;
	shipping: number; 
	noDiscountPrice: number; 
	description: string;
}> = {
	'1890': { quantity: 1, shipping: 280, noDiscountPrice: 2000, description: 'Dostava +280 RSD' },
	'3290': { quantity: 2, shipping: 0, noDiscountPrice: 4000, description: 'BESPLATNA DOSTAVA' },
	// Ponuda "3+1" (poslovna odluka 2026-07-12): kupac bira treći tier, dobija 4
	// pakovanja. description sadrži "PAKOVANJE" pa ga RadioGroup koristi kao
	// naslov kartice (isti mehanizam kao CRM tier label).
	'4490': { quantity: 4, topomsQuantity: 4, shipping: 0, noDiscountPrice: 8000, description: '3+1 PAKOVANJE' }
};

// Dynamic arrays derived from PRICE_CONFIG
export const PRICES = Object.keys(PRICE_CONFIG);  // ['1890', '3290', '4490']
export const PRICES_NO_DISCOUNT = Object.values(PRICE_CONFIG).map(config => config.noDiscountPrice.toString()); // ['2000', '4000', '8000']

/**  ---- A/B šablonski flagovi (override po LP-u kroz CRM content_json) ---- */
// 1-based podrazumevani tier (1–3); default = 2 (srednji, "NAJPOPULARNIJE").
// CRM content_json: form.defaultTier
export const FORM_DEFAULT_TIER = 2;
// #26a cenovni teaser u heroju — CRM content_json: flags.heroTeaser
// VIZUELNA runda: default ISKLJUČEN — admin ga po LP-u pali kroz CRM checkbox
// (flags.heroTeaser: true); markup u Hero/index.tsx ostaje iza flaga
export const FLAG_HERO_TEASER = false;
// #26b mini blok ponude — CRM content_json: flags.offerMini
export const FLAG_OFFER_MINI = true;

// Price per piece is calculated dynamically: totalPrice / quantity
// No need for hardcoded PCS array anymore
export const UPSELL_NAME = 'DOPLATA';
export const UPSELL_NASLOV = 'Poklon Proizvod (vrednost 2000rsd)';
export const UPSELL_PRICE = '400';
// export const SHIPPING_PRICE = ['Zlatna Mašinica', 'Crna Mašinica'];

// Site configuration for multi-subdomain deployment
export const SITE_CONFIG = {
	showCouponField: true,  // Set to false to hide coupon code input field
	autoApplyCoupon: null,  // Automatically apply this coupon code on page load (set to null or '' to disable)
};

// Coupon configuration - supports both fixed amounts (number) and percentages (string with '%')
// Fixed amount example: 'BOJKOVIC': 100 (100 RSD discount)
// Percentage example: 'DISCOUNT10': '10%' (10% discount)
export const COUPON_CODES: Record<string, number | string> = {
	'BOJKOVIC': '10%',
	'CLUB10': 250,
	'FANDF': '25%',
	'HVALA350': 350,
	'IVV10': 200,
	'STEFANOVPECAT': 200,
	'GLADOVIC': 200,
	'MP11': 200,
	'MILANBT': '10%',
	'NOLEX':'10%',
	'GILEBJJ':'10%',
	'JOKER':'10%',
	'CVETA':'10%',
	'DUSANMMA':'10%',
	'ZPRICE':'10%',
	'GHOST':'10%',
	'TEO10':'10%',
	'KNELEUS10':'10%',
	'STEVA':'10%',
	'YOVANA10':'10%',
	'IWMW':'10%',
	'CUPAVI':'10%',
	'HONDA':'10%',
	'DOBRIJEVIC':'10%',
	'MINA67':'10%',
	'DENY':'10%',
	'FOKUS':'10%',
	'KUMARICA':'10%',
	'BATA10':'10%',
	// 'BLACKFRIDAY':'300'
};


// Legacy constants (kept for backward compatibility)
export const COUPON_CODE = 'BOJKOVIC';
export const COUPON_DISCOUNT = '100';

// Notify Sekcija
export const NOTIFY_PRVI = 'NAUČNO DOKAZANO';
export const NOTIFY_DRUGI = '#1 PO KVALITETU';

// Hero Sekcija
// TIPOGRAFIJA runda (2026-07-05): H1 kao dve rečenice (Grüns stil) — title tag prati H1 („… | Noro")
export const HERO_TITLE = 'Prodiši za Sekund. Do 80% Više Kiseonika. | Noro';
export const HERO_DESCRIPTION =
	'Mali pokret — velika razlika u disanju. Uz Noro nema više zapušenog nosa, hrkanja i pospanosti. Ne vidi se i ne oseća na koži, ne izaziva iritacije. Prirodno i instant — bez spreja, bez lekova, bez navikavanja.';
export const HERO_BUTTON = 'PORUČI SADA I PRODIŠI';
// icons[0] = tekst garancija čipa ispod CTA dugmeta (BUILD runda)
export const HERO_ICONS = ['Isprobaj sa Garancijom od 30 dana', 'Plaćanje Pouzećem', '100.000+ Kupaca'];

// Benefiti Sekcija
export const LOOK_AT_PRODUCT_TITLE = 'UMORNI STE OD NISKOG PRITISKA I SLABOG PROTOKA VODE?';
export const LOOK_AT_PRODUCT_BUTTON = 'Poruči Šampon na Popustu';
export const LOOK_AT_PRODUCT_PRVI_NASLOV = '👉 UŠTEDI NOVAC BEZ MAJSTORA';
export const LOOK_AT_PRODUCT_PRVI_TEKST = 'Povratite sjaj farovima sami, bez majstora i nepotrebnog troška.';

export const LOOK_AT_PRODUCT_DRUGI_NASLOV = '👉 KAKO RADI?';

export const LOOK_AT_PRODUCT_DRUGI_TEKST =
	'Dovoljno je poprskati sprej, ostaviti ga 5 minuta i postigli ste željeni efekat.';
export const LOOK_AT_PRODUCT_DRUGI_TEKST_2 =
	'Glava tuša se takođe rotira za 360 stepeni, omogućavajući vam da uživate u svestranim iskustvima kupanja.';

export const LOOK_AT_PRODUCT_TRECI_NASLOV = '👉 BEZBEDAN? Tehniči Pregled?';
export const LOOK_AT_PRODUCT_TRECI_TEKST = '';

export const LOOK_AT_PRODUCT_CETVRTI_NASLOV = '👉 LAKO MONTIRANJE';
export const LOOK_AT_PRODUCT_CETVRTI_TEKST =
	'Sigurno već znate da morate da operete bar 2 krpe nakon svakog brisanja prašine i potrošite brdo hemije. Sa Mini Mop-om ćete zaboraviti na magične krpe i hemiju, jer sa malo vode i jednim prelaskom učinićete da svaka površina zablista.';

// export const LOOK_AT_PRODUCT_PETI_NASLOV = '👉 Ocedite ga za sekund';
// export const LOOK_AT_PRODUCT_PETI_TEKST =
// 	'Jedna od najvećih prednosti Mini Mop-a je da ga možete skroz ocediti samo jednim potezom, što znači da nema mukotrpnog ceđenja rukama i viška tečnosti koja ide na sve strane.';

// Preko X Zadovoljnih Kupaca
export const TRUST_NASLOV_ZADOVOLJNI_KUPCI = '100.000+ Zadovoljnih Ljudi';

// Prednosti Ukratko
export const CONSEQUENCES_TITLE = 'Koje su to Prednosti?';
export const CONSEQUENCES_LIST = [
	'Prirodno Rešenje',
	'Veća Izdržljivost i Performanse',
	'Lako se Koriste',
	'Ne Izazivaju Iritaciju',
	'Eliminišu Hrkanje',
	'Veći Fokus i Koncentracija',
	'BreatheSkin™ Materijal',
];
export const CONSEQUENCES_CONCLUSION = 'Noro — broj 1 po kvalitetu i najprodavanije trakice u regionu, dostupne na 2.000+ prodajnih mesta.';
export const CONSEQUENCES_BUTTON = 'ISPROBAJ 30 NOĆI BEZ RIZIKA';
// Naslov iznad WHOOP pre/posle slike (CONSEQUENCES_IMAGE)
export const CONSEQUENCES_IMAGE_CAPTION = 'Izmereno, ne obećano: oporavak jednog korisnika 43% → 97% (WHOOP)';

// Komentari Kupaca
export const KOMENTARI_KUPACA = 'Evo šta kaže jedan od kupaca';

// // Forma
// export const FORMA_PRVI = 'Poruči danas i Uštedi 70%';
// export const FORMA_DRUGI = 'Poklon uz Svaku 5. Narudžbu';

// FAQ — 8 pitanja sa prodajnim uverenjem (LP audit runda 1, 2026-07);
// editable per LP kroz CRM (content.faq)
export const FAQ_ITEMS: {q: string; a: string}[] = [
	{
		q: 'Kako radi garancija od 30 dana?',
		a: 'Isprobaj trakice 30 noći. Ako ti ne odgovaraju, javi se na podrska@noro.rs i vraćamo ti novac — bez ispitivanja i bez komplikacija, a do sada je povraćaj tražilo manje od 1% kupaca.',
	},
	{
		q: 'Da li ostaje trag na nosu?',
		a: 'Ne. Trakice su hipoalergene i blage prema koži — skidaju se bez bola i ne ostavljaju nikakav trag. Zato ih ljudi nose svaku noć, mesecima.',
	},
	{
		q: 'Hoće li se odlepiti tokom noći?',
		a: 'Neće — drži se 24–36 h i izdrži znoj, tuširanje, čak i trening. Bitno je samo da nos bude čist i suv kad je lepiš. Ujutru je skineš za sekund.',
	},
	{
		q: 'Kako se plaća?',
		a: 'Pouzećem: ništa ne plaćaš unapred — platiš kuriru kad ti paket stigne u ruke. Bez kartica i bez plaćanja preko interneta.',
	},
	{
		q: 'Kada stiže paket?',
		a: 'Šaljemo isti ili sledeći radni dan, kurir ti ga donosi za 1–3 radna dana. Već ove nedelje spavaš sa otvorenim nosom.',
	},
	{
		q: 'Šta ako stigne oštećen?',
		a: 'Javi nam se i šaljemo novi paket odmah, o našem trošku. Ti ne snosiš nikakav rizik.',
	},
	{
		q: 'Koliko traje jedno pakovanje?',
		a: '30 trakica = 30 noći. Zato većina kupaca uzima 2 ili 3 pakovanja — jeftinije po komadu, besplatna dostava i ne ostaješ bez njih.',
	},
	{
		q: 'Da li mogu da ih koristim ako imam osetljivu kožu?',
		a: 'Da — BreatheSkin™ materijal ima mikropore kroz koje koža diše, bez lateksa i bez iritacija. Ako ti ipak ne prija, važi garancija od 30 dana.',
	},
];

// Hero (h1/description were inline in try.noro — now editable, defaults kept)
// TIPOGRAFIJA runda (2026-07-05): H1 kao dve rečenice (Grüns stil) — split na
// „. ": prva rečenica navy (sa tačkom), druga ljubičasta (sa završnom tačkom)
export const HERO_H1 = 'Prodiši za Sekund. Do 80% Više Kiseonika.';
// Podnaslov — poseban red ispod H1, pre check liste
export const HERO_SUBTITLE =
	'Nema više zapušenog nosa, hrkanja i pospanosti. Jedino prirodno, instant olakšanje za disanje.';
export const HERO_P =
	'Mali pokret — Velika razlika u disanju. Nema više zapušenog nosa, hrkanja i pospanosti. Prirodno i instant — bez spreja, bez lekova, bez navikavanja.';
// Check lista u heroju — TAČNO 3 stavke (BUILD runda); kad je prazna, Hero pada
// nazad na rečenice iz HERO_P (staro ponašanje za LP-ove bez hero.checks)
export const HERO_CHECKS = ['Prirodno Rešenje', 'Lako za Korišćenje', 'Ne vidi se i jedva se oseti'];
// Drugi red Grüns rating bloka iznad H1 (brojevi se bolduju u komponenti)
export const HERO_RATING_LINE2 = '100.000+ kupaca • 10M+ prodatih trakica';
// Hero vizual = video (autoplay loop); HERO_IMAGE služi kao poster/fallback.
// LP koji u CRM-u ima hero.image bez hero.video i dalje prikazuje sliku
// (buildConfig tada gasi video override-om na '').
export const HERO_VIDEO = '/videos/hero-trakice.mp4';

// Reviews
export const REVIEWS_TITLE = 'Otključaj Nos - Zalepi Slobodu';

// Images (per-LP / per-market editable; defaults = try.noro assets)
export const HERO_IMAGE = '/images/hero-strikla.jpg';
// Okrugli sticker preko hero vizuala (Grüns-stil) — VIZUELNA runda: default
// ISKLJUČEN (prazan niz = Hero ga ne renderuje); vraća se po LP-u kroz CRM
// content_json hero.badge: ['lenta', 'Do X% popusta', 'podnaslov']
export const HERO_BADGE: string[] = [];
// Pilula iznad hero CTA dugmeta (Grüns "100M+ GUMMIES SOLD" stil)
export const HERO_CTA_BADGE = '10M+ Prodatih Trakica';
// Tekst u promo baru pored tajmera
export const NOTIFY_SALE = 'LETNJA AKCIJA';
export const CONSEQUENCES_IMAGE = '/images/benefiti-noro.jpg';
export const TRUST_IMAGE_1 = '/images/utisci.jpg';
export const TRUST_IMAGE_2 = '/images/bojkovic-ads.jpg';
export const REVIEWS_IMAGE = '/images/bojkovic.gif';
export const LOOK_IMAGE_1 = '/images/noro-slika-02-hp.jpg';
export const LOOK_IMAGE_2 = '/images/gif-prikaz-trakice.webp';
export const LOOK_IMAGE_3 = '/images/noro-slika-03-hp.jpg';

// 'How it works' section — headlines, 3 blocks, slider + steps (all editable per LP)
export const LOOK_HEADLINE = 'Zašto ceo region lepi trakice na nos?';
export const LOOK_SUBHEADLINE = 'Noro trakice su rešenje za sve probleme. Zato, Otključaj Nos - Zalepi Slobodu!';
export const LOOK_B1_TITLE = 'Kako Noro trakice rade?';
export const LOOK_B1_TEXT = 'Jednostavno: trakica je od elastičnog materijala koji stalno pokušava da se ispravi. Kad je zalepiš, taj povratni pritisak nežno širi nozdrve i otvara nosne kanale. Vazduh prolazi slobodnije — odmah, čim je staviš.';
export const LOOK_B1_BUTTON = 'PORUČI SADA';
export const LOOK_B2_TITLE = 'BreatheSkin™ Materijal';
export const LOOK_B2_TEXT = 'BreatheSkin™ materijal sa mikroporama — koža ispod trakice diše celu noć.\n\n- Ultratanka i providna — ne vidi se ni izbliza.\n\n- Bez iritacija i crvenila, čak i na osetljivoj koži.\n\n- Drži se 24–36 h — izdrži znoj, tuširanje i trening.';
export const LOOK_B2_BUTTON = 'PORUČI SADA';
export const LOOK_B3_TITLE = 'Instant rezultat — do 80% više protoka vazduha';
export const LOOK_B3_TEXT = 'Misliš da su trakice samo za ljude sa devijacijom? Testirali smo ih na stotinama korisnika bez ikakvog problema sa nosom — i skoro svi su osetili razliku prve noći: lakši san, mirnije disanje, više energije ujutru.';
export const LOOK_B3_BUTTON = 'PORUČI SADA';
export const LOOK_SLIDER_TITLE = 'KAKO SE KORISTI?';
export const LOOK_STEPS_SUB = 'Tri jednostavna koraka — i dišeš slobodno cele noći.';
export const LOOK_STEPS_STATS: {v: string; l: string}[] = [
	{v: '10 sek', l: 'za postavljanje'},
	{v: 'do 80%', l: 'više protoka vazduha'},
	{v: '24–36 h', l: 'drži se na nosu'},
];
export const LOOK_STEPS: {title: string; desc: string; image: string}[] = [
	{title: 'Očisti nos', desc: 'Operi ga vodom i sapunom ili obriši vlažnom maramicom, pa ga osuši.', image: '/images/kako-1.jpg'},
	{title: 'Postavi trakicu', desc: 'Malo ispod sredine nosa, pre nego što je zalepiš.', image: '/images/kako-2.jpg'},
	{title: 'Pritisni par sekundi', desc: 'I to je to. Dišeš.', image: '/images/kako-3.jpg'},
];

// Package thumbnails in the price selector (per LP)
export const PKG_IMAGE_1 = '/images/1kom.png';
export const PKG_IMAGE_2 = '/images/2kom.png';
export const PKG_IMAGE_3 = '/images/3kom.png';

// "Moć disanja" sekcija (posle plave trake, pre "Kako rade") — tu se plava završava
export const POWER_TITLE_1 = 'Nos je napravljen za disanje.';
export const POWER_TITLE_2 = 'Noro ga samo otvori.';
export const POWER_SUBTITLE = 'Kada nos konačno prodiše, celo telo to oseti — evo šta ti Noro donosi:';
export const POWER_ITEMS: {title: string; desc: string}[] = [
	{title: 'Dublji San', desc: 'Više kiseonika tokom noći znači dublji san — bez hrkanja i jutarnjeg umora.'},
	{title: 'Više Energije', desc: 'Lakše disanje smanjuje pospanost i vraća energiju tokom celog dana.'},
	{title: 'Fokus i Smirenost', desc: 'Disanje na nos smiruje um, smanjuje stres i podiže koncentraciju.'},
	{title: 'Bolje Performanse', desc: 'Do 80% više protoka vazduha za veću izdržljivost na treningu i terenu.'},
];
export const POWER_IMAGE = '/images/moc-disanja.jpg';

// Testimonijali (zamena stare Trust sekcije): tabovi po temi (3 recenzije po
// kategoriji) + video kartice (Vimeo)
export const TESTI_TABS: {label: string; reviews: {title: string; text: string; name: string}[]}[] = [
	{
		label: 'San',
		reviews: [
			{title: 'Em diskretne, em bolje spavam!', text: 'Pa ovo čudo je savršeno 😍 Em su diskretne trakice, em bolje spavam dišući na nos, bez suvih usta — budim se odmorna kao nikad.', name: 'Jovana R.'},
			{title: 'Spavam kao beba posle 10 godina', text: 'Imam devijaciju i godinama sam se budio po 3-4 puta noću. Sa Noro trakicama prespavam celu noć — i zaspim duplo brže nego ranije.', name: 'Nemanja P.'},
			{title: 'Jutra su potpuno drugačija', text: 'Nisam verovala dok nisam probala. Ne budim se više sa suvim ustima i glavoboljom. Sad ih naručujem i roditeljima.', name: 'Tamara Đ.'},
		],
	},
	{
		label: 'Hrkanje',
		reviews: [
			{title: 'Muž više ne hrče. Čudo.', text: 'Posle 15 godina konačno spavamo u istoj sobi bez čepića za uši 😂 Prve noći sa trakicom — tišina. Pomislila sam da ne diše!', name: 'Sanja M.'},
			{title: 'Cimeri su mi zahvalni', text: 'Ceo stan je znao kad spavam. Stavio sam trakicu iz zezanja — i hrkanje je bukvalno nestalo. Sad je deo večernje rutine.', name: 'Luka V.'},
			{title: 'Snimali smo pre i posle', text: 'Žena me snimila aplikacijom za hrkanje: pre trakice — 4 sata hrkanja, sa trakicom — 12 minuta. Brojke ne lažu.', name: 'Dragan S.'},
		],
	},
	{
		label: 'Energija',
		reviews: [
			{title: 'Popodnevni pad energije nestao', text: 'Otkad i noću dišem na nos, dan mi je potpuno drugačiji — nema one pospanosti posle ručka, glava bistra do večeri.', name: 'Ivana K.'},
			{title: 'Sa dve kafe spao na jednu', text: 'Zvuči preterano, ali kad se telo stvarno naspava, energija dođe sama. Druga kafa mi jednostavno više ne treba.', name: 'Miloš J.'},
			{title: 'Budim se pre alarma', text: 'Ranije sam odlagao alarm po pola sata. Sad se budim pre njega i ustajem odmah — toliko mi se san popravio.', name: 'Andrej T.'},
		],
	},
	{
		label: 'Sport',
		reviews: [
			{title: 'Lični rekord na polumaratonu', text: 'Trčim godinama i skeptičan sam na "gedžete", ali sa trakicom držim disanje kroz nos mnogo duže. Skinuo sam 4 minuta na polumaratonu.', name: 'Vladimir C.'},
			{title: 'Treniram ispravnim udisajima', text: 'Na treninzima više ne otvaram usta ni na intervalima, a oporavak između serija je primetno brži. Izdržljivije su maksimalno.', name: 'Katarina B.'},
			{title: 'Izdržava i znoj i vodu', text: 'Testirao na kupanju — izdržava i pod vodom, svaka čast. A na terenu ne mrda ni kad se totalno oznojim.', name: 'Filip N.'},
		],
	},
	{
		label: 'Disanje',
		reviews: [
			{title: 'Prvi kontakt — instant olakšanje', text: 'Bukvalno prvi kontakt kad sam zalepio, osetio sam kako mi se nos širi i prodisao sam. A imam totalnu devijaciju.', name: 'Marko L.'},
			{title: 'Ne pamtim da sam ovako disala', text: 'Iskreno sam oduševljena! Što mi pre niste rekli za ovo... Baš se jednostavno koriste, efekat se oseti čim se stavi. Hvala vam od srca! 🥰', name: 'Milica S.'},
			{title: 'Olakšanje bar do operacije', text: 'Imam devijaciju i mesecima ne mogu da dišem kako treba. Čim sam stavila trakice, osetila sam veliko olakšanje — pomažu mi jako.', name: 'Jelena D.'},
		],
	},
	{
		label: 'Vrednost',
		reviews: [
			{title: 'Najbolja trakica koju sam probao', text: 'Probao sam tri brenda pre Noro — nijedna se ne drži ovako i nijedna nema ovakve pore kroz koje koža diše. Definitivno najbolja od svih.', name: 'Stefan L.'},
			{title: 'Isplati se svaki dinar', text: 'Kad podeliš cenu na 30 noći, ispadne manje od kafe — a dobiješ san, energiju i mir u kući. Najbolja kupovina ove godine.', name: 'Ana V.'},
			{title: 'Zaliha za 3 meseca = mir', text: 'Uzeo sam odmah zalihu za 3 meseca sa popustom i poklonima. Jeftinije po pakovanju, a znam da ne ostajem bez njih.', name: 'Nikola R.'},
		],
	},
];
export const TESTI_VIDEOS: {id: string; label: string}[] = [
	{id: '1159923652', label: 'ISKUSTVO'},
	{id: '1159925976', label: 'RECENZIJA'},
	{id: '1159924777', label: 'PRVI UTISAK'},
	{id: '1159924863', label: 'UTISAK'},
	{id: '1159926359', label: 'PREPORUKA'},
];

// Trust ikonice ispod dugmeta za poručivanje (kratko — jedan red)
export const FORM_BADGES = ['Garancija 30 Dana', 'Plaćanje Pouzećem', 'Dostava 1–3 Dana'];

// FAQ naslov (levo od pitanja)
export const FAQ_TITLE = 'Imaš još pitanja?';
