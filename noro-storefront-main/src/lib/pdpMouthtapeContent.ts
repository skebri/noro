// PDP Mouth Tape content — 1:1 sa živim noro.rs PDP-om (/collections/shop/products/
// noro-mouth-tape). STATIČKI FALLBACK; PdpProduct čita useShop()?.content_pdp_mouthtape
// i pada na ove konstante. Struktura je JSON-serijabilna i identična onoj koju CRM
// seed-uje (page_key 'pdp:noro-mouth-tape').
//
// NAMERNE greške sa živog SE PRENOSE 1:1 (presuda orkestratora) — NE lektorisati:
//   „DEOFRMIŠE" (mob vilica naslov), „Eleminišu Hrkanje" (mob zašto lista),
//   „kojioji", „labaratorijski", „LINK LABORATORIJSKIH NALAZA", „MouthTape" spojeno,
//   tri varijante Breathable/BreatheSkin/breathskin, razmak pre zareza, trailing razmaci.
// Cene NISU ovde (server-authoritative, quantity_tiers; VARIANTS fallback u products.ts).
const IMG = '/images/shop/pdp-mouth-tape/';

export const PDP_MOUTHTAPE_CONTENT = {
	hero: {
		badge: '#1 IZBOR NAJBOLJIH',
		// Desk prelom je prirodan (kolona ~55%); mob forsira 2 reda kroz titleLine1/2.
		title: 'PRESTANI DA SE BUDIŠ UMORAN',
		titleLine1: 'PRESTANI DA SE',
		titleLine2: 'BUDIŠ UMORAN',
		// 2 pasusa (bold delovi se renderuju hardkodovano u PdpProduct-u).
		sub: [
			'Bez lekova za spavanje, Noro Mouth Tape poboljšava san, podstiče REM fazu sna i povećava naspavanost.',
			'Konačno se probudi pun energije, svaki dan.',
		],
		cta: 'POGLEDAJ PONUDU',
		chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
	},
	// „Ključ do Perfektnog Sna!" — desk crta „—", mob obična crtica „-".
	intro: {
		title: 'Ključ do Perfektnog Sna!',
		sub: 'Noro MouthTape sprečavaju disanje na usta i pomažu telu da se zaista odmori — bez lekova, bez nuspojava i potpuno bezbedno.',
		subMob: 'Noro MouthTape sprečavaju disanje na usta i pomažu telu da se zaista odmori - bez lekova, bez nuspojava i potpuno bezbedno.',
	},
	// „KAKO NORO MOUTH TAPE / Uopšte Radi?" + mp4 (PROBLEMI vs REŠENJE).
	kakoRadi: {
		titleTop: 'KAKO NORO MOUTH TAPE',
		title: 'Uopšte Radi?',
		paras: [
			'Noro trakice nežno zatvaraju usta tokom spavanja i tako vraćaju tvoje telo u prirodan ritam disanja na nos.',
			'Kada dišeš na nos, telo koristi kiseonik efikasnije, cirkulacija se poboljšava i mozak dobija više energije.',
			'Istovremeno se aktivira sistem za opuštanje (parasimpatički nervni sistem), telo se umiruje, srce kuca sporije, a san postaje dublji i mirniji.',
			'Rezultat? Manje hrkanja, nema suvih usta, i budiš se stvarno odmoran, bistar i naspavan.',
		],
		cta: 'ISPROBAJ I UVERI SE',
		ctaMob: 'POGLEDAJ PONUDU',
	},
	// „DA LI SU BEZBEDNE? / BREATHABLE™ MATERIJAL" — crni naslov + ljubičasti podnaslov.
	breathable: {
		title: 'DA LI SU BEZBEDNE?',
		titleSub: 'BREATHABLE™ MATERIJAL',
		// 3 reda sa „- " prefiksom (uključujući prvi pasus).
		bullets: [
			'- Napravljene su od posebnog materijala kroz koji zbog bezbednosti i sigurnosti može da prođe vazduh i može da se diše. Potpuno su bezbedne i ispitane.',
			'- Bez neželjenih efekata',
			'- Koža diše i nema iritacija',
		],
		cta: 'PORUČI NORO MOUTH TAPE',
		ctaMob: 'PORUČI SADA',
	},
	// „...DEFORMIŠE I VILICA" — desk ispravno DEFORMIŠE, mob typo DEOFRMIŠE.
	vilica: {
		title: 'DISANJEM NA USTA SE PORED NENASPAVANOSTI DEFORMIŠE I VILICA',
		titleMob: 'DISANJEM NA USTA SE PORED NENASPAVANOSTI DEOFRMIŠE I VILICA',
		paras: ['Hronično disanje na usta pomera položaj jezika i vilice, sužava disajne puteve i menja oblik lica tokom vremena.'],
		cta: 'PORUČI TRAKICE I IZBEGNI OVO',
		ctaMob: 'KLIKNI OVDE I PORUČI',
	},
	// „KAKO SE KORISTE?" — POSLE TrustBar-a. Desk belo bez CTA; mob purple + CTA.
	steps: {
		title: 'KAKO SE KORISTE?',
		items: [
			{n: '1.', t: '1. Jednostavno ih pozicioniraš na usta i zalepiš'},
			{n: '2.', t: '2. Skidanje', d: 'Ujutru prilikom skidanja je najbolje da se upotrebi topla voda, i pokret polako od dole ka gore.'},
		],
		ctaMob: 'PORUČI I UVERI SE',
	},
	// „Zašto Ljudi Vole Noro Trakice?" — whygrid (siva 3-kolona). Mob purple + druga lista.
	zasto: {
		title: 'Zašto Ljudi Vole Noro Trakice?',
		items: ['Prirodno Rešenje', 'Budiš se Odmoran', 'Kvalitetan San i REM Faza', 'Lako se Koristi', 'Ne izazivaju Iritaciju', 'Eliminišu Hrkanje', 'Breathable™ Materijal'],
		// Mobilna živa (leftover) lista SE PRENOSI 1:1 (presuda) — uklj. „Eleminišu".
		itemsMob: ['Prirodno Rešenje', 'Veća Izdržljivost i Performanse', 'Lako se Koriste', 'Ne Izazivaju Iritaciju', 'Eleminišu Hrkanje', 'Veći Fokus i Koncentracija', 'BreatheSkin™ Materijal'],
		ctaMob: 'POGLEDAJ PONUDU',
	},
	// „Utisci Kupaca" — 3 ljubičaste kolone (stacked slike), BEZ CTA.
	utisci: {
		eyebrow: 'Noro Trakice ',
		title: 'Utisci Kupaca',
	},
	buy: {
		title: 'IZABERITE OPCIJU',
		cta: 'DODAJ U KORPU',
		options: [
			{title: '1 PAKOVANJE', badge: '30 trakica', ship: '+280rsd dostava', ribbon: ''},
			{title: '2 MESECA ZALIHA', badge: '58rsd/dnevno', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -1510rsd'},
			{title: '3 MESECA ZALIHA', badge: '55rsd/dnevno', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -2510rsd'},
		],
	},
	faq: {
		title: 'Imate Pitanja?',
		sub: 'Pronađi brze odgovore na česta pitanja',
		// Doslovno sa živog: „- " prefiksi (Q3 bez), „kojioji", „labaratorijski",
		// „LINK LABORATORIJSKIH NALAZA", razmak pre zareza (Q8 desk), en-crta „1–3".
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
		title: 'Noro Mouth Tape',
		cta: 'Dodaj u korpu',
	},
};

export type PdpMouthtapeContent = typeof PDP_MOUTHTAPE_CONTENT;
