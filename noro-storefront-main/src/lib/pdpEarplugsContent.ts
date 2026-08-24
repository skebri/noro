// PDP Noro Ear Plugs content — 1:1 sa živim noro.rs PDP-om (/collections/shop/
// products/noro-earplugs). STATIČKI FALLBACK; PdpProduct čita useShop()?.content_pdp_earplugs
// i pada na ove konstante. Struktura je JSON-serijabilna i identična onoj koju CRM
// seed-uje (page_key 'pdp:noro-earplugs').
//
// NAMERNE greške/„pogrešan" copy sa živog SE PRENOSE 1:1 (presuda orkestratora) —
// NE lektorisati:
//   „industijski" (Premium sekcija, treba „industrijski"),
//   MOB „Miran san" body = kompletno pogrešan copy prekopiran sa trakica za nos
//     („…proširi nosne kanale i olakšava disanje" — nema veze sa earplugs-om),
//   DESK „Fokus" CTA „OTKLJUČAJ NOS - ZALEPI SLOBODU" (copy sa trakica, nelogičan),
//   „dolazi 4 nastavaka" (steps note, negramatično),
//   MOB benefit „Lako Prenosivi" (bez „ - kao airpods"),
//   „Noro Ear Plugs" razmaknuto (sticky, dok je drugde „EarPlugs"),
//   FAQ Q5 skraćen na mob, FAQ Q7 desk razmak pre zareza / mob „ - ",
//   ravni hyphen „ - " (ne em-dash) u hero podnaslovu, tri tačke „..." (ne …-glif).
// BOJE: „Bež" i „Crna" (NE „Bela" — ne postoji na živom); selektor samo na opciji 1.
// Cene NISU ovde (server-authoritative, quantity_tiers; VARIANTS fallback u products.ts).

export const PDP_EARPLUGS_CONTENT = {
  hero: {
    badge: '#1 IZBOR NAJBOLJIH',
    // Desk 2 reda; mob 3 reda. „ONO" prisutno na oba mesta (živo — lokalno je falilo).
    title: 'ČUJ ONO ŠTO JE VAŽNO,\nZAŠTITI ONO ŠTO JE NEPROCENJIVO',
    titleMob: 'ČUJ ONO ŠTO JE VAŽNO,\nZAŠTITI ONO ŠTO JE\nNEPROCENJIVO',
    // 2 pasusa; hyphen-spojnica „ - " (ne em-dash).
    sub: [
      'Zamisli seosku tišinu i mir iako si u gradu.',
      'Noro EarPlugs - čepići za uši.',
    ],
    cta: 'POGLEDAJ PONUDU',
    chips: ['Garancija 30 Dana', 'Plaćanje Pouzećem', '75,000+ Kupaca'],
  },
  // Intro („Premium Zaštita Sluha") — centriran naslov + 2 boldovana pasusa.
  // „industijski" (sic) se zadržava.
  intro: {
    title: 'Premium Zaštita Sluha',
    paras: [
      'Klasični čepići za uši izgledaju medicinski ili industijski. Noro earplugs imaju premium dizajn, izgledaju kao airpods.',
      'Možeš ih nositi na poslu, na ulici, u kafiću - niko neće ni primetiti, a ako primeti, pitaće te gde si ih kupio.',
    ],
  },
  // Red 1 — MIRAN san (dvotonski naslov: eyebrow ljubičast + crni naslov). MOB body je
  // POGREŠAN copy sa trakica (sic). CTA desk „ISPROBAJ NORO" / mob „PORUČI ODMAH".
  miran: {
    titleTop: 'MIRAN I NEPREKIDAN',
    title: 'DUBOKI SAN',
    para: 'Partner hrče. Komšija buši u 8 ujutru. Ulica ispod prozora. Noro earplugs te ne izoluje potpuno (čuješ alarm), ali ti daje onaj mir koji je dovoljan da stvarno zaspiš i ostaneš u snu.',
    paraMob: 'Jednostavan odgovor, dizajnirane su tako da zbog svog oblika pokušavaju da se vrate u svoj prvobitan položaj i time proširi nosne kanale i olakšava disanje.',
    cta: 'ISPROBAJ NORO',
    ctaMob: 'PORUČI ODMAH',
  },
  // Red 2 — FOKUS (dvotonski naslov). CTA desk „OTKLJUČAJ NOS - ZALEPI SLOBODU" (sic,
  // copy sa trakica) / mob „KLIKNI OVDE I PORUČI".
  fokus: {
    titleTop: 'POVEĆAJ FOKUS I',
    title: 'PRODUKTIVNOST',
    para: 'Razmisli koliko puta ti kolega, kafić, ili saobraćaj prekine misao. Noro čepići ne blokiraju svet oko tebe - samo skidaju onu oštrinu buke koja ti lomi koncentraciju. Radiš u open office-u? Ovo je tvoj nevidljivi zid.',
    cta: 'OTKLJUČAJ NOS - ZALEPI SLOBODU',
    ctaMob: 'KLIKNI OVDE I PORUČI',
  },
  // Red 3 — ZAŠTITI SLUH (gradient-highlight naslov = beli tekst na plavo→ljubičastom
  // highlight-u, NIJE dugme) + crni podnaslov „KONCERTI…" (tri tačke, ne …-glif).
  // CTA desk „IZABERI NORO" / mob „ISPROBAJ NORO EARPLUGS".
  zastiti: {
    titleTop: 'ZAŠTITI SLUH',
    titleSub: 'KONCERTI, KLUBOVI, FESTIVALI...',
    para: 'Noro earplugs smanjuju jačinu zvuka, ali čuvaš kvalitet muzike. Uživaš u basu, čuješ vokal, a sutradan ti ne zvoni u ušima. Ovo je zaštita sluha sa premium dizajnom.',
    cta: 'IZABERI NORO',
    ctaMob: 'ISPROBAJ NORO EARPLUGS',
  },
  // „KAKO SE KORISTE?" — desk plavi border, bez note/CTA; mob purple + note + CTA.
  // „dolazi 4 nastavaka" (sic) se zadržava u note.
  steps: {
    title: 'KAKO SE KORISTE?',
    items: [
      { t: 'Korak 1: Izabereš nastavak koji ti najviše pristaje.' },
      { t: 'Korak 2: Lagano staviš čepiće u uši.' },
      { t: 'Korak 3: Uživaš u tišini.' },
    ],
    note: 'U pakovanju dolazi 4 nastavaka različitih veličina, da možeš tačno prilagoditi svojim ušima.',
    ctaMob: 'ISPROBAJ NORO EARPLUGS',
  },
  // „Benefiti EarPlugs" — slika + 9 stavki (ljubičasti ✓). Desk bez CTA; mob CTA.
  // 9. stavka: desk „Lako Prenosivi - kao airpods" / mob „Lako Prenosivi" (sic).
  benefiti: {
    title: 'Benefiti EarPlugs',
    items: [
      'Premium Dizajn',
      'Manje Buke',
      'Zaštita Sluha',
      'Kvalitetniji i Dublji San',
      'Bolji Fokus',
      'Manje Stresa i Nervoze',
      'Dizajnirani za Spavanje',
      'Udobni za Nošenje',
      'Lako Prenosivi - kao airpods',
    ],
    itemsMob: [
      'Premium Dizajn',
      'Manje Buke',
      'Zaštita Sluha',
      'Kvalitetniji i Dublji San',
      'Bolji Fokus',
      'Manje Stresa i Nervoze',
      'Dizajnirani za Spavanje',
      'Udobni za Nošenje',
      'Lako Prenosivi',
    ],
    ctaMob: 'ISPROBAJ EARPLUGS',
  },
  // Buy-box (plavi ATC #03629a, H2 tamni). „Boja" selektor (Bež/Crna) SAMO na opciji 1.
  buy: {
    title: 'IZABERITE OPCIJU',
    cta: 'DODAJ U KORPU',
    colorLabel: 'Boja',
    colors: ['Bež', 'Crna'],
    options: [
      { title: '1 Par EarPlugs', badge: '', ship: '+280rsd dostava', ribbon: '' },
      { title: '2 Para EarPlugs', badge: '', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -1010rsd' },
      { title: '3 Para EarPlugs', badge: '', ship: 'Besplatna dostava', ribbon: 'UŠTEDI -2210rsd' },
    ],
  },
  // FAQ — „Imate Pitanja?" + 7 pitanja (Q5 skraćen na mob; Q7 desk „ ," / mob „ - ").
  faq: {
    title: 'Imate Pitanja?',
    sub: 'Pronađi brze odgovore na česta pitanja',
    items: [
      { q: 'Garancija na Povrat Novca?', a: '- Ukoliko niste zadovoljni sa noro proizvodom u prvih 30 dana možete vratiti i zatražiti svoj novac nazad. Sve što je potrebno je da nam se javite na email i popunite formu za povraćaj novca.' },
      { q: 'Kada mogu da očekujem isporuku?', a: '- Isporuka se obično vrši u roku od 1–3 radna dana. Isporuka se vrši iz lokalnih magacina u zavisnosti odakle poručite, bez čekanja na međunarodni transport i carinu.' },
      { q: 'Kako se vrši plaćanje?', a: 'Plaćanje se vrši pouzećem, odnosno plaćanje kuriru prilikom preuzimanja paketa.' },
      { q: 'Da li proizvodi sadrže lateks ili alergene?', a: '- Ne. Noro proizvodi ne sadrže lateks i ne sadrže poznate alergene.' },
      { q: 'Da li postoji starosno ograničenje za korišćenje proizvoda?', qMobile: 'Da li postoji starosno ograničenje?', a: '- Proizvodi su namenjeni odraslima i tinejdžerima. Za mlađe uzraste preporučuje se konsultacija sa roditeljem ili starateljem.' },
      { q: 'Kako se pravilno koristi Noro proizvod?', a: '- Svaki proizvod dolazi sa jasnim uputstvom za korišćenje koje je jednostavno i brzo za primenu. Uputstvo se dobija prilikom kupovine bilo kog proizvoda.' },
      { q: 'Druga pitanja?', a: 'Možete nas kontaktirati na podrska@noro.rs , bićemo srećni da Vam pomognemo.', aMobile: 'Možete nas kontaktirati na podrska@noro.rs - bićemo srećni da Vam pomognemo.' },
    ],
  },
  // Sticky ATC (mob) — „Noro Ear Plugs" razmaknuto (sic).
  sticky: {
    title: 'Noro Ear Plugs',
    cta: 'Dodaj u korpu',
  },
};

export type PdpEarplugsContent = typeof PDP_EARPLUGS_CONTENT;
