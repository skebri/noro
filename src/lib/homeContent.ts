// Homepage content — 1:1 sa živim noro.rs (copy transkript, shop-parity specs).
// Ovo je STATIČKI FALLBACK; sekcije čitaju `useShop()?.content_home` (CRM resolve,
// shop_content('home') — stiže u misiji B) i padaju na ove konstante. Struktura je
// JSON-serijabilna i identična onoj koju misija B seed-uje u CRM.
// NAPOMENA: namerne greške sa živog sajta („Eleminišu", „kojioji", „labaratorijski",
// „3sek.", „LINK LABORATORIJSKIH NALAZA") su 1:1 replika — NE lektorisati.
const IMG = '/images/shop/home/';

export const HOME_CONTENT = {
	seo: {
		title: 'Noro Srbija',
		description: 'Noro Trakice za Nos za Lakše Disanje i drugi proizvodi.',
	},
	hero: {
		eyebrow: '75,000+ Zadovoljnih Kupaca',
		titleLines: ['Najbolje Trakice za Nos', 'na Balkanu - NORO'],
		sub: 'Diši Bolje, Spavaj Bolje, Živi Bolje.',
		cta: 'POGLEDAJ PONUDU',
		ctaHref: '/collections/shop',
		pauseLabel: 'Pauziraj animaciju',
		playLabel: 'Pokreni animaciju',
		imgDesktop: IMG + 'noro-hero-final.jpg',
		imgMobile: IMG + 'noro-hero-slika-bojkovic-telefon.jpg',
	},
	topChoice: {
		title: '#1 IZBOR NAJBOLJIH',
		// Tačno 10 slika, živi redosled.
		items: ['4393.png', '1.png', '4394.png', '4398.png', '484917996.png', '4391.png', '4388.png', '4390.png', '4389.png', '4399.png'].map(f => IMG + f),
	},
	banner: {
		imgDesktop: IMG + 'noro-trakice-zanos-disanje-drops.jpg',
		// Mobil nema desktop kolaž — dve zasebne slikovne sekcije.
		imgMobileRender: IMG + 'render-3d.webp',
		imgMobileFeatured: IMG + 'noro-srbija-featured-image-telefon.jpg',
	},
	problems: {
		// Trailing razmak posle „disanje " je u živom DOM-u.
		titleTop: 'Kako otežano disanje ',
		titleBottomPre: 'krade ',
		titleAccent: 'tvoj maksimum.',
		sub: 'Kada nos ne može potpuno da se otvori, dišeš glasnije, sporije se oporavljaš i funkcionišeš na pola brzine.',
		label: 'EFEKAT BLOKADE NOSA',
		cards: [
			{img: IMG + '1-s_800x_1fe7052e-1373-480e-925c-5dbf658593a2.webp', title: 'Visok Krvni Pritisak', desc: 'Simpatička preaktivacija'},
			{img: IMG + 'sleep_800x_b104ebab-adfd-4abb-b6e0-3aaab46c9c9f.webp', title: 'Hrkanje', desc: 'Problemi u odnosima'},
			{img: IMG + 're_800x_1fa4b354-da66-4be2-853b-080d23cb9441.webp', title: 'Zadah i Suva Usta', desc: 'Veliki higijenski problemi '},
			{img: IMG + 'ChatGPT_Image_9_dic_2025_20_12_25_800x_d72a5e79-c9e2-4cb4-a9fc-c3733cb534d3.webp', title: 'Rizik od Apneje', titleMobile: 'Rizik Sindroma Apneje', desc: 'Opšti pad zdravlja'},
			{img: IMG + 'ChatGPT_Image_9_dic_2025_20_42_06_800x_e1b29f24-8012-43d5-8c42-a5d4007e364b.webp', title: 'Deformacija Lica', desc: 'Sindrom disanja na usta'},
		],
	},
	trust: {
		desktop: [
			{icon: IMG + 'money-back-business-warranty-satisfaction-marketing-guaranted-svgrepo-com.svg', label: '100% Garancija na Povrat Novca'},
			{icon: IMG + 'fast-delivery-svgrepo-com.svg', label: 'Brza Isporuka - 1 do 3 dana'},
			{icon: IMG + 'people-svgrepo-com.svg', label: 'Preko 75,000 Zadovoljnih Kupaca'},
			{icon: IMG + 'games-podium-with-trophy-for-number-one-svgrepo-com.svg', label: 'Broj #1 Brend u Ovoj Kategoriji'},
			{icon: IMG + 'kasirka.svg', label: 'Preko 2,000 Prodajnih Mesta'},
		],
		// Mobil: 2×2, samo 4 stavke, tekst u dva reda — doslovno („Preko 2000+" bez zareza).
		mobile: [
			{icon: IMG + 'money-back-business-warranty-satisfaction-marketing-guaranted-svgrepo-com.svg', line1: '100% Garancija', line2: 'na Povrat Novca'},
			{icon: IMG + 'people-svgrepo-com.svg', line1: 'Preko 75,000', line2: 'Zadovoljnih Kupaca'},
			{icon: IMG + 'fast-delivery-svgrepo-com.svg', line1: 'Brza Isporuka', line2: '1 do 3 dana'},
			{icon: IMG + 'kasirka.svg', line1: 'Preko 2000+', line2: 'Prodajnih Mesta'},
		],
	},
	benefits: {
		title: 'Benefiti Noro Proizvoda',
		cards: [
			{title: 'Trakice za Nos', img: IMG + 'noro-trakice-pakovanje.png', bg: IMG + 'pozadina3.svg',
				rows: ['Instant olakšanje disanja', '80% više kiseonika', 'Bolje performanse', 'Prirodno rešenje', 'Lako za korišćenje'],
				rowsMobile: ['Instant olakšanje', '80% više kiseonika', 'Bolje performanse', 'Prirodno rešenje', 'Lako za korišćenje']},
			{title: 'Mouth Tape', img: IMG + 'noro-mouthtape-pakovanje.png', bg: IMG + 'pozadina4.svg',
				rows: ['Kvalitetni san i REM faza', 'Eleminišu hrkanje', 'Breathable™ Materijal', 'Prirodno rešenje', 'Lako za korišćenje'],
				rowsMobile: ['Kvalitetan san & REM', 'Eleminišu hrkanje', 'Breathable™ Materijal', 'Prirodno rešenje', 'Lako za korišćenje']},
			{title: 'Noro Drops', img: IMG + 'noro-drops-pakovanje.png', bg: IMG + 'pozadina2.svg',
				rows: ['Instant boost u 3sek.', 'Otključava dublje disanje', 'Veći fokus', 'Prirodno rešenje', 'Ostani bistar i bez stresa'],
				rowsMobile: ['Instant boost u 3sek.', 'Dublje disanje', 'Veći fokus', 'Prirodno rešenje', 'Bistar i bez stresa']},
			{title: 'Noro EarPlugs', titleMobile: 'Noro Earplugs', img: IMG + 'noro-earplugs-pakovanje.png', bg: IMG + 'pozadina.svg',
				rows: ['Premium zaštita sluha', 'Umanjuje -25dB', 'Čist zvuk', 'Premium dizajn', 'Lako za korišćenje'],
				rowsMobile: ['Premium zaštita sluha', 'Umanjuje -25dB', 'Čist zvuk', 'Premium dizajn', 'Lako za korišćenje']},
		],
	},
	bundlesTitle: 'Uštedi na Našim Paketima',
	// UGC video karusel — vimeo ID-jevi u ŽIVOM redosledu (page source noro.rs),
	// poster N ↔ video N (oEmbed verifikovano: 01→2114485280, 04→2114480789, 18→2114481924).
	videos: [
		'1159923652', '1159925976', '1159924777', '1159923751', '1159924863', '1159926359',
		'1159925631', '1159923690', '1159926462', '1159925835', '1159926203', '1159926059',
		'1159923834', '1159925756', '1159924673', '1159924943', '1159923564', '1159925062',
	].map((id, i) => ({id, poster: `${IMG}vimeo/${String(i + 1).padStart(2, '0')}.jpg`})),
	whyLove: {
		title: 'Zašto Ljudi Vole Noro Trakice?',
		cards: [
			{title: 'Naučno Dokazano', text: 'Pored naučnih studija, trakice su jedino prirodno rešenje koje rešava mnogobrojne probleme.'},
			{title: 'Lako za Korišćenje', text: 'Potrebno je svega par sekundi da se trakica stavi na nos, a dejstvo i efekat su instant.'},
		],
		video: {src: '/videos/noro-why-love.mp4', poster: IMG + 'thumbnail-noro-marko-dimitrijevic.png'},
		render: IMG + 'render-3d.webp',
		infographic: IMG + 'zasto-noro.jpg',
	},
	utisci: {
		eyebrow: 'Noro Trakice ',
		title: 'Utisci Kupaca',
		// Mešani string sa živog — uppercase se radi kroz CSS.
		cta: 'POGLEDAJ JOŠ stotine utisaka',
		ctaHref: '/pages/utisci-kupaca',
		cardsDesktop: [IMG + 'noro-tekst-utisak-1-homepage.jpg', IMG + 'utisci-noro-trakice.jpg', IMG + 'noro-tekst-utisak-3-homepage.jpg'],
		// Živi mobilni DOM redosled (4 stacked).
		cardsMobile: [IMG + 'utisci-noro-trakice.jpg', IMG + 'noro-tekst-utisak-1-homepage.jpg', IMG + 'noro-tekst-utisak-2-homepage.jpg', IMG + 'noro-tekst-utisak-3-homepage.jpg'],
	},
	igFeed: {
		title: '@noro.rs',
		images: [
			'noro-djina-dzinovic.jpg', 'noro-marko-bojkovic_021a1d46-7d7a-4d4d-a76d-7a2b5ea6157a.jpg', 'noro-crvena-zvezda.jpg',
			'noro-voyage-trakice.jpg', 'noro-joker-ilic.jpg', 'noro-devojka2.jpg', 'noro-stefan-peachperfect-slika.jpg',
			'noro-mikigym.jpg', 'noro-honda-slika.jpg', 'noro-dijalog.jpg', 'noro-marko-bojkovic.jpg', 'noro-zogom-slika.jpg',
			'noro-stefanovpecat-slika.jpg', 'noro-devojka1.jpg', 'noro-baba-i-deda-slika.jpg',
		].map(f => IMG + f),
	},
	faq: {
		title: 'Imate Pitanja o Noro?',
		sub: 'Pronađi brze odgovore na česta pitanja',
		// qMobile/aMobile = breakpoint copy varijante sa živog; odgovori doslovno
		// („- " prefiksi, „kojioji", „labaratorijski", razmak pre zareza kod emaila).
		items: [
			{q: 'Garancija na Povrat Novca?', a: '- Ukoliko niste zadovoljni sa noro proizvodom u prvih 30 dana možete vratiti i zatražiti svoj novac nazad. Sve što je potrebno je da nam se javite na email i popunite formu za povraćaj novca.'},
			{q: 'Kada mogu da očekujem isporuku?', a: '- Isporuka se obično vrši u roku od 1–3 radna dana. Isporuka se vrši iz lokalnih magacina u zavisnosti odakle poručite, bez čekanja na međunarodni transport i carinu.'},
			{q: 'Kako se vrši plaćanje?', a: 'Plaćanje se vrši pouzećem, odnosno plaćanje kuriru prilikom preuzimanja paketa.'},
			{q: 'Da li su Noro proizvodi bezbedni za svakodnevnu upotrebu?', qMobile: 'Da li su Noro proizvodi bezbedni?', a: '- Da. Svi noro proizvodi su dokazano bezbedni za svakodnevnu upotrebu, u skladu sa svojom namenom. Napravljeni od pažljivo biranih breathskin materijala, kojioji su prijatni za kožu, dugotrajni, a pre svega labaratorijski ispitani.', link: {label: 'LINK LABORATORIJSKIH NALAZA', href: '/files/izvestaj-ispitivanje-noro.pdf'}},
			{q: 'Da li proizvodi sadrže lateks ili alergene?', a: '- Ne. Noro proizvodi ne sadrže lateks i ne sadrže poznate alergene.'},
			{q: 'Da li postoji starosno ograničenje za korišćenje proizvoda?', qMobile: 'Da li postoji starosno ograničenje?', a: '- Proizvodi su namenjeni odraslima i tinejdžerima. Za mlađe uzraste preporučuje se konsultacija sa roditeljem ili starateljem.'},
			{q: 'Kako se pravilno koristi Noro proizvod?', a: '- Svaki proizvod dolazi sa jasnim uputstvom za korišćenje koje je jednostavno i brzo za primenu. Uputstvo se dobija prilikom kupovine bilo kog proizvoda.'},
			{q: 'Druga pitanja?', a: 'Možete nas kontaktirati na podrska@noro.rs , bićemo srećni da Vam pomognemo.', aMobile: 'Možete nas kontaktirati na podrska@noro.rs - bićemo srećni da Vam pomognemo.'},
		],
	},
};

// Motion control labels are optional in existing CRM payloads.
export type HomeContent = Omit<typeof HOME_CONTENT, 'hero'> & {
	hero: Omit<typeof HOME_CONTENT.hero, 'pauseLabel' | 'playLabel'> &
		Partial<Pick<typeof HOME_CONTENT.hero, 'pauseLabel' | 'playLabel'>>;
};
