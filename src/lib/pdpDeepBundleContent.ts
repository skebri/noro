// PDP Noro Deep Sleep Bundle content — 1:1 sa živim noro.rs PDP-om (/collections/shop/
// products/noro-deep-sleep-bundle). STATIČKI FALLBACK; PdpProduct čita
// useShop()?.content_pdp_deep i pada na ove konstante kad nema CRM reda. Struktura
// je JSON-serijabilna i identična onoj koju CRM seed-uje (page_key 'pdp:noro-deep-sleep-bundle').
//
// TREĆI BUNDLE — REUSE bundle-generičkog content-overlay obrasca (sleep). Deep je
// NAJBLIŽI sleep-u: IMA Premium/BREATHSKIN blok, IMA Utisci sekciju, 9 benefita,
// PRE/POSLE grafika, purple mob whygrid varijanta — sve kao sleep. Razlike vs sleep:
//   - 3 komponente (Trakice + Mouth Tape + EarPlugs), ne 2;
//   - hero desktop H1 = „Deep Sleep Bundle" (kratko ime), mob H1 = hook „PRODIŠI…";
//   - KAKO RADI = 3 pasusa po komponenti (treći = EarPlugs) + 4. zaključni pasus;
//   - buy-box cena 4.690 BEZ compareAt, „besplatna dostava" (≥3.000 prag);
//   - sticky bar naziv = „Noro Deep Bundle" (živi interni naziv, razlikuje se od H1).
//
// NAMERNE greške/nekonzistentnosti sa živog SE PRENOSE 1:1 (presuda orkestratora) —
// NE lektorisati:
//   „ - " sa razmacima oko obične crtice (naslov „…Snu - Noro Deep Sleep Bundle",
//     pasus „…energije i mira - rezultat…"),
//   „30% više se odmori" (NE „odmoriš"),
//   desk↔mob razlike: KAKO RADI CTA „ISPROBAJ I UVERI SE" / „ISPROBAJ KOMBINACIJU",
//     benefit „Lako se Koristi" / „Lako se Koriste", „Ne izazivaju Iritaciju" /
//     „Ne izazivaju Iritacije", benefiti mob CTA „ISPROBAJ NORO SLEEP" (NE „DEEP" —
//     živi mob kaže „SLEEP", šablon iz Sleep bundle-a nije prilagođen na Deep, sic),
//   „besplatna dostava" malim slovom (živi buy-box), cene „4,690.00 RSD" (Shopify format),
//   FAQ „kojioji", „labaratorijski", „LINK LABORATORIJSKIH NALAZA" placeholder,
//   FAQ Q4/Q6 skraćeni na mob, FAQ Q8 desk „ ," / mob „ - ".
// Cene NISU ovde (server-authoritative, quantity_tiers; VARIANTS fallback u products.ts).

export const PDP_DEEP_CONTENT = {
  hero: {
    badge: '#1 IZBOR NAJBOLJIH',
    // Desktop H1 = ime proizvoda „Deep Sleep Bundle"; mob H1 = hook (živi mob i:3).
    title: 'Deep Sleep Bundle',
    titleMob: 'PRODIŠI ZA SEKUND I\nPROBUDI SE NASPAVAN',
    sub: 'Trakice za Nos + Mouth Tape + EarPlugs',
    cta: 'POGLEDAJ PONUDU',
    chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
  },
  // Veliki centriran H2 „Revolucija…" + bold podnaslov (introH/introP). „ - " sa razmacima (sic).
  intro: {
    title: 'Revolucija u Disanju na Nos i Kvalitetnom Snu - Noro Deep Sleep Bundle',
    sub: 'Trakice za Nos + Mouth Tape + EarPlugs',
  },
  // KAKO RADI KOMBINACIJA? — ljubičasti naslov, 3 pasusa po komponenti (treći = EarPlugs)
  // + 4. zaključni pasus. „30% više se odmori" (sic). CTA desk „ISPROBAJ I UVERI SE" /
  // mob „ISPROBAJ KOMBINACIJU". PROBLEMI/REŠENJE grafika desno (deljena sa sleep).
  kakoRadi: {
    title: 'KAKO RADI KOMBINACIJA?',
    titleMob: 'KAKO RADI\nKOMBINACIJA?',
    paras: [
      'Trakice za nos su dizajnirane da se vraćaju u prvobitan položaj (ispravan) i tako šire nosne kanale, što ti omogućava lakše disanje kroz nos i više kiseonika.',
      'Mouth tape nežno zatvara usta tokom spavanja i vraća telo u prirodan ritam disanja na nos.',
      'Ear plugs blokiraju spoljašnje zvuke i daju mozgu mir koji mu treba za dubok, neprekinut san.',
      'Kada dišeš na nos, telo efikasnije koristi kiseonik, 30% više se odmori, a mozak dobija više energije i mira - rezultat je odmorno jutro puno energije.',
    ],
    cta: 'ISPROBAJ I UVERI SE',
    ctaMob: 'ISPROBAJ KOMBINACIJU',
  },
  // Premium blok — „Noro Premium Materijali" eyebrow je UPEČEN u sliku (nije tekst).
  // Crni naslov BREATHSKIN + pasus, pa ljubičasti među-naslov BREATHABLE + pasus, CTA.
  // Identičan sleep-u (isti materijali: trakice + mouth tape).
  premium: {
    title: 'BREATHSKIN™ MATERIJAL',
    para1: 'Jedine Trakice za nos sa ovom tehnologijom i porama zbog kojih koža diše. Ultra tanke i providne, skoro neprimetne.',
    midTitle: 'BREATHABLE™ MATERIJAL = BEZBEDNOST',
    para2: 'Mouth tape je napravljen od materijala kroz koji zbog bezbednosti i sigurnosti može da prođe vazduh i može da se diše. Potpuno su bezbedne i ispitane.',
    cta: 'PORUČI ODMAH',
  },
  // „Koji su Benefiti?" — 3-kolonska kartica (foto | 9 ✓ | PRE/POSLE foto), bg #f4f4f4.
  // Mob: purple varijanta + CTA „ISPROBAJ NORO SLEEP" (živi mob kaže „SLEEP", sic).
  // Copy identičan sleep-u (deljeni 9-checklist); desk↔mob razlike (sic).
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
  // Utisci — eyebrow „Deep Sleep Bundle" (živi nadnaslov) + „Utisci Kupaca". Slike su
  // fiksni asseti (config). Bez CTA; cela sekcija sakrivena na mobu (config).
  utisci: {
    eyebrow: 'Deep Sleep Bundle',
    title: 'Utisci Kupaca',
  },
  // Buy-box (plavi ATC #03629a). Samo jedna opcija — „1 BUNDLE" / „besplatna dostava"
  // (≥3.000 prag). Cene server-authoritative, BEZ compareAt (deep nema precrtano).
  buy: {
    title: 'IZABERITE OPCIJU',
    cta: 'DODAJ U KORPU',
    options: [
      { title: '1 BUNDLE', badge: '', ship: 'besplatna dostava', ribbon: '' },
    ],
  },
  // FAQ — „Imate Pitanja?" + 8 pitanja (identičan tekst sleep/fokus). Q4/Q6 skraćeni na
  // mob; Q8 desk „ ," / mob „ - ". „kojioji", „labaratorijski", placeholder link (sic).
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
  // Sticky ATC (mob) — živi interni naziv „Noro Deep Bundle" (razlikuje se od H1
  // „Deep Sleep Bundle", sic) + „Dodaj u korpu".
  sticky: {
    title: 'Noro Deep Bundle',
    cta: 'Dodaj u korpu',
  },
};

export type PdpDeepBundleContent = typeof PDP_DEEP_CONTENT;
