// PDP Trakice content — 1:1 sa živim noro.rs PDP-om (/collections/shop/products/
// noro-trakice-za-disanje). STATIČKI FALLBACK; PdpTrakice čita
// useShop()?.content_pdp_trakice i pada na ove konstante. Struktura je
// JSON-serijabilna i identična onoj koju CRM seed-uje (page_key
// 'pdp:noro-trakice-za-disanje').
//
// NAMERNE greške sa živog („Performanse" ok, mob „Eleminišu", „kojioji",
// „labaratorijski", „SKOROO", „Očisti se nos", trailing razmaci, razmak pre
// zareza) su 1:1 replika — NE lektorisati. Cene NISU ovde (server-authoritative,
// quantity_tiers; VARIANTS u PdpTrakice.tsx je fallback seed).
const IMG = '/images/shop/pdp-trakice/';

export const PDP_TRAKICE_CONTENT = {
	hero: {
		badge: '#1 IZBOR NAJBOLJIH',
		titleLine1: 'PRODIŠI ZA SEKUND',
		titleLine2: 'DO 80% VIŠE KISEONIKA',
		sub1: 'Mali pokret – Velika razlika u disanju.',
		// sub2 sadrži bold segmente — render u PdpTrakice hardkoduje <b>; ovde je pun tekst.
		sub2: 'Nema više zapušenog nosa, hrkanja i pospanosti. Jedino prirodno, instant olakšanje za disanje.',
		cta: 'POGLEDAJ PONUDU I PRODIŠI',
		chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
	},
	revo: {
		title: 'Revolucija u Disanju na Nos!',
		sub: 'Noro trakice su rešenje za sve probleme. Zato, Otključaj Nos - Zalepi Slobodu!',
	},
	kakoRade: {
		titlePurple: 'KAKO NORO TRAKICE',
		titleDark: 'Uopšte Rade?',
		// Desk i mob pasus se razlikuju (gramatika „prošire/olakšavaju" vs „proširi/olakšava").
		bodyDesk: 'Jednostavan odgovor, dizajnirane su tako da zbog svog oblika pokušavaju da se vrate u prvobitan položaj i time prošire nosne kanale i olakšavaju disanje.',
		bodyMob: 'Jednostavan odgovor, dizajnirane su tako da zbog svog oblika pokušavaju da se vrate u svoj prvobitan položaj i time proširi nosne kanale i olakšava disanje.',
		cta: 'ISPROBAJ NORO',
	},
	breatheskin: {
		titlePurple: 'BREATHESKIN™',
		titleDark: 'MATERIJAL',
		// Bulleti: [boldPre, rest]. Desk prvi bez tačke, mob sa tačkom.
		bullets: [
			{pre: 'Jedini Premium Brend na Tržištu', rest: ' - sa ovom tehnologijom i porama', restMob: ' - sa ovom tehnologijom i porama.'},
			{pre: 'Ultra tanka i providna trakica', rest: ' - skoro neprimetna dok je nosiš'},
			{pre: 'Koža diše i nema iritacija', rest: ' - zbog pora i BreatheSkin™ materijala'},
		],
		ctaDesk: 'OTKLJUČAJ NOS - ZALEPI SLOBODU',
		ctaMob: 'KLIKNI OVDE I PORUČI',
	},
	instant: {
		eyebrow: 'INSTANT REZULTAT',
		title: 'DO 80% VIŠE KISEONIKA',
		body: 'Mnogi misle da su trakice za nos samo za ljude koji imaju devijaciju ili neki drugi problem, ali posle stotine ispitanika smo došli do zaključka da čak iako nemate specifičan problem, NORO će vam olakšati život.',
		ctaDesk: 'IZABERI NORO',
		ctaMob: 'ISPROBAJ NORO',
	},
	steps: {
		title: 'KAKO SE KORISTE?',
		// Korak 1 opis ima desk/mob varijantu (tačka na kraju samo desk).
		items: [
			{n: '1.', t: 'Obrišeš Nos', d: 'Očisti se nos sa sapunom/alkoholom i vodom.', dMob: 'Očisti se nos sa sapunom/alkoholom i vodom'},
			{n: '2.', t: 'Pozicioniraš Trakicu', d: 'Pre nego što je zalepiš, pozicioniraj je malo ispod sredine nosa.'},
			{n: '3.', t: 'Zalepi i Zadrži', d: 'Zalepi trakicu i zadrži je par sekundi.'},
		],
	},
	videoCta: 'PORUČI NORO',
	// „Zašto Ljudi Vole" — desktop (siva) + mobilni (crna). WHY lista ima desk/mob
	// (mob „Eleminišu" typo). CTA samo mobilni.
	wlp: {
		title: 'Zašto Ljudi Vole Noro Trakice?',
		why: ['Prirodno Rešenje', 'Veća Izdržljivost i Performanse', 'Lako se Koriste', 'Ne Izazivaju Iritaciju', 'Eliminišu Hrkanje', 'Veći Fokus i Koncentracija', 'BreatheSkin™ Materijal'],
		whyMob: ['Prirodno Rešenje', 'Veća Izdržljivost i Performanse', 'Lako se Koriste', 'Ne Izazivaju Iritaciju', 'Eleminišu Hrkanje', 'Veći Fokus i Koncentracija', 'BreatheSkin™ Materijal'],
		ctaMob: 'ISPROBAJ NORO',
	},
	utisci: {
		eyebrow: 'Noro Trakice ',
		title: 'Utisci Kupaca',
		cta: 'POGLEDAJ JOŠ STOTINE UTISAKA',
		ctaHref: '/pages/utisci-kupaca',
		cards: [IMG + 'noro-tekst-utisak-1-homepage.jpg', IMG + 'noro-tekst-utisak-2-homepage.jpg', IMG + 'utisci-noro-trakice.jpg', IMG + 'noro-tekst-utisak-3-homepage.jpg'],
	},
	buy: {
		title: 'IZABERITE OPCIJU',
		cta: 'DODAJ U KORPU',
		// Naslov/badge/ship/ribbon labeli po opciji — cene su server-authoritative (VARIANTS fallback).
		options: [
			{title: '1 PAKOVANJE', badge: '30 trakica', ship: '+280rsd dostava', ribbon: ''},
			{title: '2 MESECA ZALIHA', badge: '55rsd/dnevno', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -1720rsd'},
			{title: '3 MESECA ZALIHA', badge: '44rsd/dnevno', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -3510rsd'},
		],
	},
	faq: {
		title: 'Imate Pitanja o Noro Trakicama?',
		titleMob: 'Imate Pitanja o Noro Trakicama?',
		sub: 'Pronađi brze odgovore na česta pitanja',
		// Doslovno sa živog: „- " prefiksi, „kojioji", „labaratorijski", „breathskin",
		// razmak pre zareza (A8 desk), en-crta „1–3". A4 ima link ka lokalnom PDF-u.
		items: [
			{q: 'Garancija na Povrat Novca?', a: '- Ukoliko niste zadovoljni sa noro proizvodom u prvih 30 dana možete vratiti i zatražiti svoj novac nazad. Sve što je potrebno je da nam se javite na email i popunite formu za povraćaj novca.'},
			{q: 'Kada mogu da očekujem isporuku?', a: '- Isporuka se obično vrši u roku od 1–3 radna dana. Isporuka se vrši iz lokalnih magacina u zavisnosti odakle poručite, bez čekanja na međunarodni transport i carinu.'},
			{q: 'Kako se vrši plaćanje?', a: 'Plaćanje se vrši pouzećem, odnosno plaćanje kuriru prilikom preuzimanja paketa.'},
			{q: 'Da li su Noro proizvodi bezbedni za svakodnevnu upotrebu?', qMobile: 'Da li su Noro proizvodi bezbedni?', a: '- Da. Svi noro proizvodi su dokazano bezbedni za svakodnevnu upotrebu, u skladu sa svojom namenom. Napravljeni od pažljivo biranih breathskin materijala, kojioji su prijatni za kožu, dugotrajni, a pre svega labaratorijski ispitani. ', link: {label: 'LINK LABORATORIJSKIH NALAZA', href: '/files/izvestaj-ispitivanje-noro.pdf'}},
			{q: 'Da li proizvodi sadrže lateks ili alergene?', a: '- Ne. Noro proizvodi ne sadrže lateks i ne sadrže poznate alergene.'},
			{q: 'Da li postoji starosno ograničenje za korišćenje proizvoda?', qMobile: 'Da li postoji starosno ograničenje?', a: '- Proizvodi su namenjeni odraslima i tinejdžerima. Za mlađe uzraste preporučuje se konsultacija sa roditeljem ili starateljem.'},
			{q: 'Kako se pravilno koristi Noro proizvod?', a: '- Svaki proizvod dolazi sa jasnim uputstvom za korišćenje koje je jednostavno i brzo za primenu. Uputstvo se dobija prilikom kupovine bilo kog proizvoda.'},
			{q: 'Druga pitanja?', a: 'Možete nas kontaktirati na podrska@noro.rs , bićemo srećni da Vam pomognemo.', aMobile: 'Možete nas kontaktirati na podrska@noro.rs - bićemo srećni da Vam pomognemo.'},
		],
	},
	sticky: {
		title: 'Noro Trakice',
		cta: 'Dodaj u korpu',
	},
};

export type PdpTrakiceContent = typeof PDP_TRAKICE_CONTENT;
