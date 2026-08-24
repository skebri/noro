// PDP Noro Drops content — 1:1 sa živim noro.rs PDP-om (/collections/shop/products/
// noro-drops). STATIČKI FALLBACK; PdpProduct čita useShop()?.content_pdp_drops i pada
// na ove konstante. Struktura je JSON-serijabilna i identična onoj koju CRM seed-uje
// (page_key 'pdp:noro-drops').
//
// NAMERNE greške sa živog SE PRENOSE 1:1 (presuda orkestratora) — NE lektorisati:
//   kudravi navodnici „", „Aleksanda" (marquee, deo slike — ne ovde), literal strelice
//   „->", „kojioji", „labaratorijski", „LINK LABORATORIJSKIH NALAZA", „Mali ritual koji
//   dugo." (mob, bez „traje"), „0.10ml" (desk) vs „2–3 kapi" (mob), „Noro Trakice"
//   leftover u utiscima, „Zaslađivač" sa đ, razmak pre zareza kod emaila (desk FAQ),
//   engleski curly quotes „teške glave"/„crasha", trailing razmaci.
//
// POSLOVNA ODLUKA (presuda, kao 75k/100k): „RASPRODATO"/„DROP15" baner + buy-box
// podnaslov „05.05. NOVA TURA" se implementiraju 1:1 KAO ŽIVO, ali su CRM-editabilni —
// korisnik jednim editom gasi kad krene aktivna prodaja.
// Cene NISU ovde (server-authoritative, quantity_tiers; VARIANTS fallback u products.ts).

export const PDP_DROPS_CONTENT = {
	hero: {
		badge: '#1 IZBOR NAJBOLJIH',
		// Desk 2 reda; mob forsira drugačiji H1 (živo: „PRODIŠI U 3 SEKUNDE").
		title: 'FOKUSIRAJ SE I PRODIŠI\nZA 3 SEKUNDE',
		titleMob: 'FOKUSIRAJ SE I\nPRODIŠI U 3 SEKUNDE',
		sub: 'Instant svežina, lakše disanje i bistriji um – bez kofeina, bez nervoze.',
		cta: 'POGLEDAJ PONUDU',
		chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
	},
	// Mobile-only prodajni baner (bg #67337d) odmah ispod hero-a. Ravni navodnici
	// „DROP15" (živo, ne srpski „").
	saleBanner: {
		title: 'RASPRODATO',
		lines: [
			'Nova tura Noro Drops nam stiže 05.05.',
			'Iskoristi kod "DROP15" za 15% popusta i obezbedi svoj drops na vreme.',
		],
	},
	// Intro rečenica = veliki centriran naslov (bold „Noro Drops"); „ZAŠTO NORO DROPS?"
	// je ljubičasti levi heading unutar dvokolonskog bloka (ne ovde — u `zasto`).
	intro: {
		title: 'Noro Drops su prirodne kapi, koje sipaš ispod jezika i osetiš razliku – u disanju, fokusu i energiji.',
	},
	// „ZAŠTO NORO DROPS?" — ljubičasti eyebrow levo + „Umoran si od:" lista (crveni X)
	// + zaključne bold rečenice. Comparison slika desno.
	zasto: {
		eyebrow: 'ZAŠTO NORO DROPS?',
		title: 'Umoran si od:',
		// Crveni circle-X stavke (negative liste).
		bullets: [
			'kafe koja udara pa obara',
			'energetskih pića punih hemije',
			'osećaja „teške glave" i plitkog disanja',
		],
		paras: [
			'Vreme je za nešto prirodno.',
			'Noro Drops kombinuju mentu, steviju i japansku mentu u formuli koja osvežava dah, otvara disajne puteve i pomaže ti da se resetuješ – trenutno.',
		],
		cta: 'ISPROBAJ NORO',
		ctaMob: 'ISPROBAJ NORO DROPS',
	},
	// „OSETI EFEKAT / ZA 3 SEKUNDE" — ceo naslov ljubičast (2 reda), drops.gif.
	// Bulleti (ljubičasti ✓) pa para ispod. Strelice literal „->" (živo).
	oseti: {
		titleTop: 'OSETI EFEKAT',
		titleSub: 'ZA 3 SEKUNDE',
		bullets: [
			'Svež, čist dah',
			'Lakše i dublje disanje',
			'Osećaj mentalne jasnoće',
			'Bez kofeina i „crasha"',
			'Bez čekanja, bez pripreme',
		],
		paras: ['Samo otvori bočicu -> par kapi -> gotovo.'],
		cta: 'KLIKNI OVDE I PORUČI',
		ctaMob: 'PORUČI ODMAH',
	},
	// „7 RAZLOGA ZAŠTO / NORO DROPS MENJAJU IGRU" — gradient traka-naslov + crni
	// podnaslov + 7 dvorednih stavki sa tematskom ikonicom.
	razlozi: {
		band: '7 RAZLOGA ZAŠTO',
		sub: 'NORO DROPS MENJAJU IGRU',
		// icon = ključ tematske SVG ikone (mapiran u PdpProduct DROPS_ICONS).
		items: [
			{icon: 'brain', title: 'OŠTRI FOKUS I KLARITET', desc: 'Prirodni sastojci pomažu ti da se osećaš prisutnije, bistrije i smirenije.'},
			{icon: 'leaf', title: '100% PRIRODNA FORMULA', desc: 'Bez veštačkih boja, bez hemije, bez zavisnosti.'},
			{icon: 'bolt', title: 'INSTANT DELOVANJE', desc: 'Sublingvalna apsorpcija – deluje odmah, ne za 20 minuta.'},
			{icon: 'breath', title: 'LAKŠE DISANJE', desc: 'Japanska menta daje snažan osećaj otvaranja i svežine.'},
			{icon: 'calm', title: 'BEZ STRESA I NERVOZE', desc: 'Bez kofeina – nema lupanja srca, nema padova energije.'},
			{icon: 'smile', title: 'SAVRŠENO ZA SOCIJALNE MOMENTE', desc: 'Svež dah + samopouzdanje, bilo da si na sastanku, treningu ili u gradu.'},
			{icon: 'recycle', title: 'DUGOTRAJNA BOČICA', desc: 'Jedna bočica = veliki broj korišćenja. Mali ritual koji dugo traje.'},
		],
		// Mob: poslednja stavka skraćena „Mali ritual koji dugo." (sic — bez „traje").
		itemsMob: [
			{icon: 'brain', title: 'OŠTRI FOKUS I KLARITET', desc: 'Prirodni sastojci pomažu ti da se osećaš prisutnije, bistrije i smirenije.'},
			{icon: 'leaf', title: '100% PRIRODNA FORMULA', desc: 'Bez veštačkih boja, bez hemije, bez zavisnosti.'},
			{icon: 'bolt', title: 'INSTANT DELOVANJE', desc: 'Sublingvalna apsorpcija – deluje odmah, ne za 20 minuta.'},
			{icon: 'breath', title: 'LAKŠE DISANJE', desc: 'Japanska menta daje snažan osećaj otvaranja i svežine.'},
			{icon: 'calm', title: 'BEZ STRESA I NERVOZE', desc: 'Bez kofeina – nema lupanja srca, nema padova energije.'},
			{icon: 'smile', title: 'SAVRŠENO ZA SOCIJALNE MOMENTE', desc: 'Svež dah + samopouzdanje, bilo da si na sastanku, treningu ili u gradu.'},
			{icon: 'recycle', title: 'DUGOTRAJNA BOČICA', desc: 'Jedna bočica = veliki broj korišćenja. Mali ritual koji dugo.'},
		],
		cta: 'KLIKNI OVDE I ISPROBAJ',
		ctaMob: 'POGLEDAJ PONUDU',
	},
	// „KAKO SE KORISTE?" — desk plavi border, bez CTA; mob purple + CTA. Živi typo-i:
	// korak 1 dvotačka „1:", desk korak 2 „0.10ml" / mob „2–3 kapi", crtica vs crta.
	steps: {
		title: 'KAKO SE KORISTE?',
		items: [
			{t: '1: Promućkaj bočicu'},
			{t: '2. Nakapaj 0.10ml ispod jezika', tMob: '2. Nakapaj 2–3 kapi ispod jezika'},
			{t: '3. Sačekaj par sekundi i - prodiši', tMob: '3. Sačekaj par sekundi i – prodiši'},
		],
		note: 'Bez vode. Bez čekanja - instant efekat.',
		ctaMob: 'ISPROBAJ NORO',
	},
	// „Sastav Noro Drops / 100% PRIRODNO" — UPPERCASE nazivi, „Zaslađivač" sa đ.
	// Desk CTA sakriven; mob CTA „ISPROBAJ DROPS". Mob skraćeni opisi za 2 sastojka.
	sastav: {
		title: 'Sastav Noro Drops',
		sub: '100% PRIRODNO',
		items: [
			{n: 'PEPPERMINT', d: 'Pitoma Nana'},
			{n: 'SPEARMINT', d: 'Nana'},
			{n: 'JAPANSKA MENTA', d: 'Divlja Nana'},
			{n: 'STEVIA', d: 'Zero Calories Zaslađivač', dMob: 'Zero Calories'},
			{n: 'KOKOSOVO ULJE', d: 'Ulje iz ploda kokosove palme', dMob: 'Plod kokosove palme'},
			{n: 'MCT ULJE', d: 'Ulje dobijeno iz palme'},
		],
		ctaMob: 'ISPROBAJ DROPS',
	},
	// „Utisci Kupaca" — eyebrow „Noro Trakice" (sic, leftover), bez CTA.
	utisci: {
		eyebrow: 'Noro Trakice',
		title: 'Utisci Kupaca',
	},
	// Buy-box (plavi ATC #03629a, H2 #06629a). Podnaslov „05.05. NOVA TURA" (poslovna
	// odluka — CRM-editabilan). „1 DROPS" pa „X PAKOVANJA" (mešano — NE unifikovati).
	buy: {
		title: 'IZABERITE OPCIJU',
		subheading: '05.05. NOVA TURA',
		cta: 'DODAJ U KORPU',
		options: [
			{title: '1 DROPS', badge: '50 doza', ship: '+280rsd dostava', ribbon: ''},
			{title: '2 PAKOVANJA', badge: '100 doza', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -2410rsd'},
			{title: '3 PAKOVANJA', badge: '150 doza', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -4210rsd'},
		],
	},
	// FAQ — desk drops-specifičan set (kofein/sport/bezbedne); mob generički set
	// (breathskin/lateks/starosno/uputstvo). Prva 3 pitanja ista na obe širine.
	// Namerne greške: Q3 bez „- " prefiksa, desk email razmak pre zareza, mob „kojioji"/
	// „labaratorijski"/„LINK LABORATORIJSKIH NALAZA", mob email sa „-".
	faq: {
		title: 'Imate Pitanja o Noro Drops?',
		sub: 'Pronađi brze odgovore na česta pitanja',
		items: [
			{q: 'Garancija na Povrat Novca?', a: '- Ukoliko niste zadovoljni sa noro proizvodom u prvih 30 dana možete vratiti i zatražiti svoj novac nazad. Sve što je potrebno je da nam se javite na email i popunite formu za povraćaj novca.'},
			{q: 'Kada mogu da očekujem isporuku?', a: '- Isporuka se obično vrši u roku od 1–3 radna dana. Isporuka se vrši iz lokalnih magacina u zavisnosti odakle poručite, bez čekanja na međunarodni transport i carinu.'},
			{q: 'Kako se vrši plaćanje?', a: 'Plaćanje se vrši pouzećem, odnosno plaćanje kuriru prilikom preuzimanja paketa.'},
			{q: 'Da li Noro Drops sadrže kofein?', qMobile: 'Da li su Noro proizvodi bezbedni?', a: '- Ne. Potpuno su bez kofeina.', aMobile: '- Da. Svi noro proizvodi su dokazano bezbedni za svakodnevnu upotrebu, u skladu sa svojom namenom. Napravljeni od pažljivo biranih breathskin materijala, kojioji su prijatni za kožu, dugotrajni, a pre svega labaratorijski ispitani. ', link: {label: 'LINK LABORATORIJSKIH NALAZA', href: '/files/izvestaj-ispitivanje-noro.pdf'}},
			{q: 'Koliko često mogu da ih koristim?', qMobile: 'Da li proizvodi sadrže lateks ili alergene?', a: '- Po potrebi, tokom dana.', aMobile: '- Ne. Noro proizvodi ne sadrže lateks i ne sadrže poznate alergene.'},
			{q: 'Da li su samo za sport?', qMobile: 'Da li postoji starosno ograničenje?', a: '- Ne. Idealne su za posao, fokus, učenje i svakodnevni život.', aMobile: '- Proizvodi su namenjeni odraslima i tinejdžerima. Za mlađe uzraste preporučuje se konsultacija sa roditeljem ili starateljem.'},
			{q: 'Da li su bezbedne?', qMobile: 'Kako se pravilno koristi Noro proizvod?', a: '- Formula je bazirana na prirodnim sastojcima i ne izaziva zavisnost.', aMobile: '- Svaki proizvod dolazi sa jasnim uputstvom za korišćenje koje je jednostavno i brzo za primenu. Uputstvo se dobija prilikom kupovine bilo kog proizvoda.'},
			{q: 'Druga pitanja?', a: 'Možete nas kontaktirati na podrska@noro.rs , bićemo srećni da Vam pomognemo.', aMobile: 'Možete nas kontaktirati na podrska@noro.rs - bićemo srećni da Vam pomognemo.'},
		],
	},
	sticky: {
		title: 'Noro Drops',
		cta: 'Dodaj u korpu',
	},
};

export type PdpDropsContent = typeof PDP_DROPS_CONTENT;
