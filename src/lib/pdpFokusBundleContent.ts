// PDP Noro Fokus Bundle content — 1:1 sa živim noro.rs PDP-om (/collections/shop/
// products/noro-fokus-bundle). STATIČKI FALLBACK; PdpProduct čita
// useShop()?.content_pdp_fokus i pada na ove konstante kad nema CRM reda. Struktura
// je JSON-serijabilna i identična onoj koju CRM seed-uje (page_key 'pdp:noro-fokus-bundle').
//
// DRUGI BUNDLE — REUSE bundle-generičkog content-overlay obrasca (sleep). Razlike vs
// sleep (fokus je PROSTIJI): komponente = Trakice + Drops; NEMA Premium/BREATHSKIN blok;
// NEMA Utisci sekciju; 6 benefita (ne 9); whygrid čista foto (luna/anja, bez PRE/POSLE,
// bez purple mob varijante); hero „PRODIŠI ZA SEKUND I FOKUSIRAJ SE"; cena 3.490/5.500.
//
// NAMERNE greške/nekonzistentnosti sa živog SE PRENOSE 1:1 (presuda orkestratora) —
// NE lektorisati:
//   „instnat" (KAKO RADI pasus 2 — „…pomaže ti da se instnat resetuješ…"),
//   FAQ „kojioji", „labaratorijski", „LINK LABORATORIJSKIH NALAZA" placeholder,
//   FAQ Q4/Q6 skraćeni na mob, FAQ Q8 desk „ ," / mob „ - ",
//   „besplatna dostava" malim slovom (živi buy-box), en-dash „–" u hero podnaslovu.
// Cene NISU ovde (server-authoritative, quantity_tiers; VARIANTS fallback u products.ts).

export const PDP_FOKUS_CONTENT = {
  hero: {
    badge: '#1 IZBOR NAJBOLJIH',
    title: 'PRODIŠI ZA SEKUND I\nFOKUSIRAJ SE',
    titleMob: 'PRODIŠI ZA SEKUND\nI FOKUSIRAJ SE',
    // Živo = 2 pasusa (2 <p>); heroSub[] renderuje svaki pasus kao svoj red.
    sub: ['Noro Trakice za Nos + Noro Drops.', 'Instant olakšano disanje i svežina, bistriji um – bez kofeina, bez nervoze.'],
    cta: 'POGLEDAJ PONUDU',
    ctaMob: 'POGLEDAJ PONUDU I PORUČI',
    chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
  },
  // Veliki centriran „Revolucija…" H2 + bold podnaslov (introH/introP). Skinut eyebrow pill.
  intro: {
    title: 'Revolucija u Disanju na Nos i Fokusu!',
    sub: 'Trakice za Nos + Noro Drops',
  },
  // KAKO RADI KOMBINACIJA? — ljubičasti naslov, 2 pasusa (ne 3), PROBLEMI/REŠENJE grafika.
  // „instnat" (sic). CTA desk „ISPROBAJ I UVERI SE" / mob „ISPROBAJ FOKUS PAKET".
  kakoRadi: {
    title: 'KAKO RADI KOMBINACIJA?',
    titleMob: 'KAKO RADI\nKOMBINACIJA',
    paras: [
      'Trakice za nos su dizajnirane da se vraćaju u prvobitan položaj (ispravan) i tako šire nosne kanale, što ti omogućava lakše disanje kroz nos i više kiseonika.',
      'Noro Drops kombinuje mentu, steviju i japansku mentu u formuli koja osvežava dah, otvara disajne puteve i pomaže ti da se instnat resetuješ i povećaš fokus.',
    ],
    cta: 'ISPROBAJ I UVERI SE',
    ctaMob: 'ISPROBAJ FOKUS PAKET',
  },
  // „Koji su Benefiti?" — 3-kolonska kartica (foto luna | 6 ✓ | foto anja), bg #f4f4f4.
  // Fokus NEMA purple mob varijantu — na mobu ostaje svetla stacked kartica (config).
  benefiti: {
    title: 'Koji su Benefiti?',
    items: [
      'Prirodno Rešenje',
      'Instant Efekat - 3s',
      'Lako se Koristi',
      'Oštar Fokus',
      'Lakše Disanje',
      'Bez Stresa i Nervoze',
    ],
  },
  // Buy-box (plavi ATC #03629a). Samo jedna opcija — „1 BUNDLE". Cene server-authoritative.
  // „besplatna dostava" malim slovom (sic — živi buy-box).
  buy: {
    title: 'IZABERITE OPCIJU',
    cta: 'DODAJ U KORPU',
    options: [
      { title: '1 BUNDLE', badge: '', ship: 'besplatna dostava', ribbon: '' },
    ],
  },
  // FAQ — „Imate Pitanja?" + 8 pitanja (identičan tekst sleep-u). Q4/Q6 skraćeni na mob;
  // Q8 desk „ ," / mob „ - ". „kojioji", „labaratorijski", placeholder link (sic).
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
    title: 'Noro Fokus Bundle',
    cta: 'Dodaj u korpu',
  },
};

export type PdpFokusBundleContent = typeof PDP_FOKUS_CONTENT;
