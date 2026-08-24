// PDP Noro Sleep Bundle content — 1:1 sa živim noro.rs PDP-om (/collections/shop/
// products/noro-sleep-bundle). STATIČKI FALLBACK; PdpProduct čita
// useShop()?.content_pdp_sleep i pada na ove konstante kad nema CRM reda. Struktura
// je JSON-serijabilna i identična onoj koju CRM seed-uje (page_key 'pdp:noro-sleep-bundle').
//
// PRVI BUNDLE — uspostavlja BUNDLE-GENERIČKI content-overlay obrazac (fokus/deep/ultra
// će reuse-ovati istu strukturu, samo drugi tekst/asseti). Sleep-specifično: veliki
// „Revolucija…" H2, KAKO RADI (trakice+mouth tape), Premium BREATHSKIN/BREATHABLE blok,
// 9 benefita, PRE/POSLE grafika, cene 2.690/5.000.
//
// NAMERNE greške/nekonzistentnosti sa živog SE PRENOSE 1:1 (presuda orkestratora) —
// NE lektorisati:
//   „ - " sa razmacima oko obične crtice (naslov „…Snu - Noro Sleep Bundle", pasus
//     „…energije i mira - rezultat…", trust „Brza Isporuka - 1 do 3 dana"),
//   „30% više se odmori" (NE „odmoriš" — lokalno je ranije bila greška),
//   desk↔mob razlike: KAKO RADI CTA „ISPROBAJ I UVERI SE" / „ISPROBAJ KOMBINACIJU",
//     benefit „Lako se Koristi" / „Lako se Koriste", „Ne izazivaju Iritaciju" /
//     „Ne izazivaju Iritacije", benefiti mob CTA „ISPROBAJ NORO SLEEP",
//   „+280rsd dostava" spojeno malim slovima, cene „2,690.00 RSD" (Shopify format),
//   FAQ „kojioji", „labaratorijski", „LINK LABORATORIJSKIH NALAZA" placeholder,
//   FAQ Q4/Q6 skraćeni na mob, FAQ Q8 desk „ ," / mob „ - ".
// Cene NISU ovde (server-authoritative, quantity_tiers; VARIANTS fallback u products.ts).

export const PDP_SLEEP_CONTENT = {
  hero: {
    badge: '#1 IZBOR NAJBOLJIH',
    title: 'PRODIŠI ZA SEKUND I\nPROBUDI SE NASPAVAN',
    sub: 'Otvoren nos + zatvorena usta = dublji san, lakše disanje na nos i odmorno jutro puno energije.',
    cta: 'POGLEDAJ PONUDU',
    chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
  },
  // Veliki centriran H2 „Revolucija…" + bold podnaslov (introH/introP). Skinut eyebrow
  // pill — na živom je to veliki naslov, ne pilula. „ - " sa razmacima (sic).
  intro: {
    title: 'Revolucija u Disanju na Nos i Kvalitetnom Snu - Noro Sleep Bundle',
    sub: 'Trakice za Nos + Mouth Tape',
  },
  // KAKO RADI KOMBINACIJA? — ljubičasti naslov, 3 pasusa, PROBLEMI/REŠENJE grafika desno.
  // „30% više se odmori" (sic). CTA desk „ISPROBAJ I UVERI SE" / mob „ISPROBAJ KOMBINACIJU".
  kakoRadi: {
    title: 'KAKO RADI KOMBINACIJA?',
    titleMob: 'KAKO RADI\nKOMBINACIJA?',
    paras: [
      'Trakice za nos su dizajnirane da se vraćaju u prvobitan položaj (ispravan) i tako šire nosne kanale, što ti omogućava lakše disanje kroz nos i više kiseonika.',
      'Mouth tape nežno zatvara usta tokom spavanja i vraća telo u prirodan ritam disanja na nos.',
      'Kada dišeš na nos, telo efikasnije koristi kiseonik, 30% više se odmori, a mozak dobija više energije i mira - rezultat je odmorno jutro puno energije.',
    ],
    cta: 'ISPROBAJ I UVERI SE',
    ctaMob: 'ISPROBAJ KOMBINACIJU',
  },
  // Premium blok — „Noro Premium Materijali" eyebrow je UPEČEN u sliku (nije tekst).
  // Crni naslov BREATHSKIN + pasus, pa ljubičasti među-naslov BREATHABLE + pasus, CTA.
  premium: {
    title: 'BREATHSKIN™ MATERIJAL',
    para1: 'Jedine Trakice za nos sa ovom tehnologijom i porama zbog kojih koža diše. Ultra tanke i providne, skoro neprimetne.',
    midTitle: 'BREATHABLE™ MATERIJAL = BEZBEDNOST',
    para2: 'Mouth tape je napravljen od materijala kroz koji zbog bezbednosti i sigurnosti može da prođe vazduh i može da se diše. Potpuno su bezbedne i ispitane.',
    cta: 'PORUČI ODMAH',
  },
  // „Koji su Benefiti?" — 3-kolonska kartica (foto | 9 ✓ | PRE/POSLE foto), bg #f4f4f4.
  // Mob: purple varijanta + CTA „ISPROBAJ NORO SLEEP". Copy desk↔mob razlike (sic).
  benefiti: {
    title: 'Koji su Benefiti?',
    items: [
      'Prirodno Rešenje',
      'Budiš se Odmoran',
      'Lako se Koristi',
      'Kvalitetan San i REM Faza',
      'Ne izazivaju Iritaciju',
      'Eliminišu Hrkanje',
      'Veći Fokus i Koncentracija',
      'Breathable™ Materijal',
      'BreathSkin™ Materijal',
    ],
    itemsMob: [
      'Prirodno Rešenje',
      'Budiš se Odmoran',
      'Lako se Koriste',
      'Kvalitetan San i REM Faza',
      'Ne izazivaju Iritacije',
      'Eliminišu Hrkanje',
      'Veći Fokus i Koncentracija',
      'Breathable™ Materijal',
      'BreathSkin™ Materijal',
    ],
    ctaMob: 'ISPROBAJ NORO SLEEP',
  },
  // Utisci — eyebrow „Noro Trakice" + „Utisci Kupaca". Slike su fiksni asseti (config).
  // Bez CTA; cela sekcija sakrivena na mobu (config).
  utisci: {
    eyebrow: 'Noro Trakice',
    title: 'Utisci Kupaca',
  },
  // Buy-box (plavi ATC #03629a). Samo jedna opcija — „1 BUNDLE". Cene server-authoritative.
  buy: {
    title: 'IZABERITE OPCIJU',
    cta: 'DODAJ U KORPU',
    options: [
      { title: '1 BUNDLE', badge: '', ship: '+280rsd dostava', ribbon: '' },
    ],
  },
  // FAQ — „Imate Pitanja?" + 8 pitanja. Q4/Q6 skraćeni na mob; Q8 desk „ ," / mob „ - ".
  // „kojioji", „labaratorijski", „LINK LABORATORIJSKIH NALAZA" (sic — NE ispravljati).
  faq: {
    title: 'Imate Pitanja?',
    sub: 'Pronađi brze odgovore na česta pitanja',
    items: [
      { q: 'Garancija na Povrat Novca?', a: '- Ukoliko niste zadovoljni sa noro proizvodom u prvih 30 dana možete vratiti i zatražiti svoj novac nazad. Sve što je potrebno je da nam se javite na email i popunite formu za povraćaj novca.' },
      { q: 'Kada mogu da očekujem isporuku?', a: '- Isporuka se obično vrši u roku od 1–3 radna dana. Isporuka se vrši iz lokalnih magacina u zavisnosti odakle poručite, bez čekanja na međunarodni transport i carinu.' },
      { q: 'Kako se vrši plaćanje?', a: 'Plaćanje se vrši pouzećem, odnosno plaćanje kuriru prilikom preuzimanja paketa.' },
      { q: 'Da li su Noro proizvodi bezbedni za svakodnevnu upotrebu?', qMobile: 'Da li su Noro proizvodi bezbedni?', a: '- Da. Svi noro proizvodi su dokazano bezbedni za svakodnevnu upotrebu, u skladu sa svojom namenom. Napravljeni od pažljivo biranih breathskin materijala, kojioji su prijatni za kožu, dugotrajni, a pre svega labaratorijski ispitani.', link: { label: 'LINK LABORATORIJSKIH NALAZA', href: '/files/izvestaj-ispitivanje-noro.pdf' } },
      { q: 'Da li proizvodi sadrže lateks ili alergene?', a: '- Ne. Noro proizvodi ne sadrže lateks i ne sadrže poznate alergene.' },
      { q: 'Da li postoji starosno ograničenje za korišćenje proizvoda?', qMobile: 'Da li postoji starosno ograničenje?', a: '- Proizvodi su namenjeni odraslima i tinejdžerima. Za mlađe uzraste preporučuje se konsultacija sa roditeljem ili starateljem.' },
      { q: 'Kako se pravilno koristi Noro proizvod?', a: '- Svaki proizvod dolazi sa jasnim uputstvom za korišćenje koje je jednostavno i brzo za primenu. Uputstvo se dobija prilikom kupovine bilo kog proizvoda.' },
      { q: 'Druga pitanja?', a: 'Možete nas kontaktirati na podrska@noro.rs , bićemo srećni da Vam pomognemo.', aMobile: 'Možete nas kontaktirati na podrska@noro.rs - bićemo srećni da Vam pomognemo.' },
    ],
  },
  // Sticky ATC (mob) — naziv bundle-a + „Dodaj u korpu".
  sticky: {
    title: 'Noro Sleep Bundle',
    cta: 'Dodaj u korpu',
  },
};

export type PdpSleepBundleContent = typeof PDP_SLEEP_CONTENT;
