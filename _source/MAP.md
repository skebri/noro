# Noro site — route → source map

Build each page as **custom Next.js code**, one by one. For each route use:
- **Rendered HTML** (`_source/rendered/...`) = definitive visual + content (captured from live noro.rs, exact compiled GemPages output, mapped by URL).
- **GemPages JSON** (`_source/gempages/<id>.json`) = design tree (exact spacing/colors/text/structure), reference for clean rebuild.
- `_source/gempages/image_urls.txt` = all real image URLs (Shopify CDN).

## Routes

| Route | Rendered source | GemPages JSON |
|---|---|---|
| `/` (home) | `rendered/home.html` | `1_600934994864505701.json` (Homepage Noro) |
| `/collections/shop` (product listing) | `rendered/collections-shop.html` | theme collection (not GemPages) |
| `/collections/shop/products/noro-trakice-za-disanje` | `rendered/products/noro-trakice-za-disanje.html` | `p2_*` Trakice za Nos PP |
| `/collections/shop/products/noro-mouth-tape` | `rendered/products/noro-mouth-tape.html` | `p2_*` Trakice za Usta PP |
| `/collections/shop/products/noro-drops` | `rendered/products/noro-drops.html` | `9_611360705215463955.json` (Drops PP) |
| `/collections/shop/products/noro-earplugs` | `rendered/products/noro-earplugs.html` | `p2_*` Earplugs PP |
| `/collections/shop/products/noro-sleep-bundle` | `rendered/products/noro-sleep-bundle.html` | `p2_*` Sleep Bundle PP |
| `/collections/shop/products/noro-fokus-bundle` | `rendered/products/noro-fokus-bundle.html` | `p2_*` Focus Bundle PP |
| `/collections/shop/products/noro-deep-sleep-bundle` | `rendered/products/noro-deep-sleep-bundle.html` | `14_611548206072857387.json` |
| `/collections/shop/products/noro-ultimate-focus-bundle` | `rendered/products/noro-ultimate-focus-bundle.html` | `19/20_*` |
| `/pages/nasa-prica-noro` | `rendered/pages/nasa-prica-noro.html` | `12_611530038646407699.json` |
| `/pages/noro-lokacije` | `rendered/pages/noro-lokacije.html` | `11_611529259193729901.json` |
| `/pages/prati-svoju-noro-posiljku` | `rendered/pages/prati-svoju-noro-posiljku.html` | `10_611499817276801901.json` |
| `/pages/kontakt` | `rendered/pages/kontakt.html` | `8_607734795694244407.json` |
| `/pages/utisci-kupaca` | `rendered/pages/utisci-kupaca.html` | `13_611532767309595501.json` |
| `/pages/uputstvo-za-upotrebu` | `rendered/pages/uputstvo-za-upotrebu.html` | `16_616165815187669749.json` |
| `/pages/uputstvo-za-upotrebu-mouthtape` | `rendered/pages/uputstvo-za-upotrebu-mouthtape.html` | `17_616165815271555829.json` |
| `/pages/uputstvo-drops` | `rendered/pages/uputstvo-drops.html` | `18_616166188027740917.json` |
| `/pages/uslovi-poslovanja` | `rendered/pages/uslovi-poslovanja.html` | `3_601942476063769522.json` |
| `/pages/politika-dostave` | `rendered/pages/politika-dostave.html` | `4_601946157219840946.json` |
| `/pages/politika-privatnosti` | `rendered/pages/politika-privatnosti.html` | `2_601931755775066842.json` |
| `/pages/politika-otkazivanja-porudzbine` | `rendered/pages/politika-otkazivanja-porudzbine.html` | `5_601946200807047767.json` |
| `/pages/povrat-i-refundacije` | `rendered/pages/povrat-i-refundacije.html` | `6_601946230334947927.json` |
| `/pages/politika-pretplate` | `rendered/pages/politika-pretplate.html` | `7_601946251793007538.json` |
| `/blogs/noro-blog` (index) | `rendered/blogs/index.html` | theme blog (not GemPages) |
| `/blogs/noro-blog/zasto-alergije-zatvaraju-nos` | `rendered/blogs/zasto-alergije-zatvaraju-nos.html` | theme article |
| `/blogs/noro-blog/zasto-ne-mozete-da-disete-kako-treba` | `rendered/blogs/zasto-ne-mozete-da-disete-kako-treba.html` | theme article |
| `/blogs/noro-blog/kako-da-za-30-sekundi-proveris-da-li-zapravo-dises-kako-treba` | `rendered/blogs/kako-da-za-30-sekundi-proveris.html` | theme article |
| `/blogs/noro-blog/zasto-si-stalno-umoran-a` | `rendered/blogs/zasto-si-stalno-umoran-a.html` | theme article |
| `/checkouts` | custom React (existing checkout logic) | — |

## Brand tokens (from live noro.rs)
- Logo: `https://noro.rs/cdn/shop/files/noro-logo-boje.svg` (color), white version in footer
- Font: **Inter**
- Accent purple: `#7F3F98` · text `#121212` · backgrounds `#FFFFFF` / `#F4F4F4`
- Header: announcement bar (blue gradient) + logo + nav (PROIZVODI, NAŠA PRIČA, LOKACIJE, PRATI POŠILJKU, KONTAKT) + cart
- Footer: purple, 4 columns (logo+contact, Shop, Bitni Linkovi, Legal Stranice) + payment icons

## Build order (custom, one by one)
1. Shared Header + Footer (NoroLayout) — used by all pages
2. Home `/`
3. Product pages `/collections/shop/products/[handle]`
4. `/collections/shop`
5. Static `/pages/[handle]`
6. Blog `/blogs/noro-blog` + articles
7. `/checkouts` (wire to existing cart/pricing/order intake)
