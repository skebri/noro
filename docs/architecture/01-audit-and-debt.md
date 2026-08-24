# A. Current-state audit · B. Technical debt ranked

[← Overview](README.md) · [Next: Target architecture →](02-target-architecture.md)

---

## A. Current-state repository audit

### A.1 Verified baseline

Every claim in the original brief was checked against the repository. Corrections are marked.

| Claim | Verified | Note |
| --- | --- | --- |
| Next.js 14.2.4 | Yes | `package.json:21` |
| Pages Router | Yes | `src/pages/` only, no `app/` |
| React 18 | Yes | 18.2.0 |
| ~15k LOC | **Corrected** | 13,671 lines: 9,822 TS/TSX + 3,849 SCSS across 137 files |
| ~20 Pages routes | **Corrected** | 20 files = 18 public routes + `_app` + `_document` |
| 55 React components | **Corrected** | 54 `.tsx` components + 26 `.module.scss` companions |
| Browser calls CRM directly | Yes | 17+ browser-originated call sites |
| CRM base includes `crm.noro.rs` | Yes | Hardcoded in `shopApi.ts:8`, bypassing env |
| Cart in localStorage | Yes | `noro_shop_cart` key, `src/lib/cart.tsx` |
| Hardcoded `noro-rs` / `RS` | Yes | 16 slug + 22 market hits; ~60 blocking sites in 25 files |
| Two overlapping architectures | **Corrected** | **Three** — see A.3 |
| TS/ESLint errors ignored | Yes | `next.config.js:7-8` |
| No commerce DB/ORM | Yes | No driver, no ORM, no migrations |
| `_source/` reference material | Yes | 71 files, 35.57 MB, **zero application imports** |
| **No API routes at all** | New finding | `pages/api/` does not exist |
| **No middleware** | New finding | No `middleware.ts` |

### A.2 Route inventory

18 public routes. No catch-all routes. No `getStaticProps`/`getStaticPaths` anywhere — nothing is statically generated.

| Route | File | Data fetching |
| --- | --- | --- |
| `/` | `pages/index.tsx` | Client-only |
| `/collections/shop` | `pages/collections/shop/index.tsx` | Client `useEffect` |
| `/collections/shop/products/[handle]` | `pages/collections/shop/products/[handle].tsx` | Static config + client |
| `/pages/[handle]` | `pages/pages/[handle].tsx` | Static component lookup |
| `/blogs/noro-blog` | `pages/blogs/noro-blog/index.tsx` | Client `useEffect` |
| `/blogs/noro-blog/[slug]` | `pages/blogs/noro-blog/[slug].tsx` | Client `useEffect` |
| `/checkouts` | `pages/checkouts/index.tsx` | Client |
| `/checkouts/thank-you` | `pages/checkouts/thank-you.tsx` | Client |
| `/thank-you` | `pages/thank-you.tsx` | Client |
| `/[slug]` | `pages/[slug].tsx` | `getServerSideProps` |
| `/shop/[shop]` and 7 nested routes | `pages/shop/[shop]/**` | `getServerSideProps` |

Split: **9 routes on `getServerSideProps`** (the entire `/shop/` tree plus the LP), **9 fully client-rendered** (the entire canonical storefront). The canonical, revenue-bearing storefront is the part with no server rendering.

Missing entirely: `404.tsx`, `500.tsx`, `_error.tsx`, `robots.txt`, any sitemap, `README`, `.github/`, ESLint config, tests. `_document.tsx:` references `/manifest.webmanifest`, which does not exist in the repository.

### A.3 The three architectures

```mermaid
graph TD
    subgraph canonical [Canonical storefront - all nav links point here]
        A1["/"]
        A2["/collections/shop"]
        A3["/pages/[handle]"]
        A4["/blogs/noro-blog"]
        A5["/checkouts"]
    end
    subgraph scaffold [Multi-shop scaffold - zero inbound links]
        B1["/shop/[shop]"]
        B2["/shop/[shop]/collections/[collection]"]
        B3["/shop/[shop]/checkout"]
    end
    subgraph funnel [Landing-page funnel - live paid traffic]
        C1["/[slug]"]
    end
    canonical --> Cart[CartProvider - localStorage]
    scaffold --> Cart
    funnel --> Tier["tier_index only - no cart"]
    Cart --> CRM[crm.noro.rs public API]
    Tier --> CRM
```

Duplication between the first two is roughly **8 parallel route pairs and 1,200+ lines**: `NoroLayout` (224 lines) vs `ShopLayout` (85), `NoroCartDrawer` (237) vs `CartDrawer` (63), two checkouts (294 vs 131), two blog trees, two PDP implementations, two CMS strategies.

The scaffold is the only tree that is market-aware (it accepts `?market=`), and it is the tree nothing links to. The canonical tree is the one hardcoded to `RS`. This inversion is the core structural problem.

### A.4 CRM API surface consumed

15 distinct endpoints, all under `/public/storefront/`. This is the contract the adapter must implement.

| Group | Endpoints |
| --- | --- |
| Shop bootstrap | `GET shop/resolve` |
| Catalog | `GET shop/catalog`, `GET shop/product`, `GET shop/reviews` |
| Content | `GET shop/page`, `GET shop/blog` |
| Pricing | `POST shop/price-cart` |
| Cart recovery | `POST shop/abandoned-cart` |
| Orders | `POST orders`, `GET orders/{oid}`, `GET orders/{oid}/upsell-offers`, `POST orders/{oid}/upsell` |
| Forms | `POST shop/contact` |
| Landing pages | `GET resolve` (by slug/hostname) |

Two separate base-URL implementations exist (`shopApi.ts`, `crmApi.ts`) with different fallback behaviour, which is the root cause of the localhost bug in P0-2.

### A.5 Type safety at the boundary

- ~**75** occurrences of `any` / `any[]` / `Record<string, any>` across 30 files (ESLint counts **80** including generics).
- **6** `as any` casts. **Zero** `@ts-ignore` — the suppression is global via `next.config.js` instead.
- **Zero** runtime validation of any CRM response. Every `fetch().json()` result is trusted.
- `zod` is a dependency but used only for the LP form's input schema (`components/modules/Form/schema.ts`), never for API responses.
- `typescript: { ignoreBuildErrors: true }` means none of this is caught at build time.

#### Measured baseline (Phase 0.3)

`ignoreBuildErrors` had never been lifted, so the hidden type debt was unknown. Measured with `tsc --noEmit` against the untouched tree:

| Metric | Result |
| --- | --- |
| **TypeScript errors** | **1** |
| Location | `src/components/elements/TextInput/index.tsx:32` |
| Cause | `rules?: RegisterOptions` left unparameterized, so `deps` widened to `string` while `register()` expected `Path<TFormValues>`. `name` also intersected with `InputHTMLAttributes['name']`. |

The suppression was hiding a single generic-variance mistake, not a systemic problem. It was fixed by omitting `name` from the inherited attributes and parameterizing `RegisterOptions<TFormValues, Path<TFormValues>>`, after which the tree type-checks clean. **The type gate could therefore be made blocking immediately** rather than after a remediation period.

ESLint (flat config, first run) reports **2 errors and 206 warnings**. Both errors are the deliberate `unit_price` guard described in P0-1. The warnings are the tracked debt above: 80 × `no-explicit-any`, 76 × `no-img-element` (P2-2), 10 × `exhaustive-deps`, and 14 × `react-hooks/set-state-in-effect` from the `localStorage` hydration effects that the server-cart migration removes.

Separately, npm reports that **`next@14.2.4` carries a known security advisory**, which is independent justification for the Phase 1 upgrade.

### A.6 Assets and reference material

| Area | Files | Size | Ships? |
| --- | --- | --- | --- |
| `public/` | 634 | 95.31 MB | Yes |
| `_source/gempages/` | 41 | 14.46 MB | No — reference only |
| `_source/rendered/` | 29 | 21.10 MB | No — reference only |

`public/` contains 38.75 MB of video (41% of the directory), including the **same 17.24 MB MP4 committed twice** at `public/images/shop/pdp-trakice/` and `public/images/shop/home/`. `next/image` is used in 12 files (the LP funnel only); the Noro storefront uses ~70 raw `<img>` tags across 28 files.

`_source/` has zero build-time or runtime imports — only comments reference it. It is safe to keep as design reference and exclude from deployment.

---

## B. Technical debt, ranked

### P0 — Correctness, money and security. Fix before any new feature.

**P0-1 · Client-supplied prices reach order intake.**
`checkouts/index.tsx:31`, `shop/[shop]/checkout.tsx:23` and the abandoned-cart capture all send `unit_price` per line to `POST /public/storefront/orders` directly from the browser, unauthenticated. Whether or not the CRM currently recomputes, the storefront is asserting prices it must not be trusted to assert. *Fix: the browser sends `{variantId, qty}` and nothing else.*

**Fixed in Phase 0.7.** The plan gated this on confirming the CRM recomputes prices, and the codebase supplies that confirmation: the landing-page funnel posts to the **same** `POST /public/storefront/orders` endpoint with `tier_index` and no `items` array at all (`components/modules/Form/index.tsx:142-158`, commented "Lightweight payload — the CRM resolves prices/coupons/bundles server-side"). Those orders succeed in production, so the endpoint does not require `unit_price`. Independently, `POST shop/price-cart` returns authoritative line totals from `{handle, variant_id, qty}`, which would be circular if it needed a price as input.

Both call sites now send `{handle, variant_id, qty}`. Because the `items` array was shared by all three calls in each file, the abandoned-cart capture and the repricing call were fixed by the same edit. An ESLint rule (`no-restricted-syntax` on a `unit_price` property key) now fails the build if a price is reintroduced into a client payload; it was written before the fix and observed to flag exactly these two sites, then drop to zero.

Client-side `unitPrice` remains in the cart for optimistic display and analytics. That is P0-6 and P1-2, deliberately deferred to Phase 5 — it no longer influences what a customer is charged.

**P0-2 · Production browser fetches point at localhost.**
`shopProduct`, `shopPage` and `shopBlog` read server-only `CRM_API_URL`, which is `undefined` in the client bundle and falls back to `http://localhost:3001/api`. Five client call sites are affected and all fail silently behind `.catch(() => {})`, so:

- **PDP prices are frozen at their hardcoded values.** `mergeServerPricing()` never receives server data, so the CRM price-edit path its own comment advertises — "so admin price edits go live without a storefront deploy" — has never worked in production.
- **Legal pages render a permanent loading state.** `LegalPages.tsx` shows section headings above `Učitavanje…` placeholders indefinitely, because `body` never populates. Terms, privacy and refund pages have no content, which is a compliance exposure as well as a bug.
- Blog listing and article bodies silently serve the static `BLOG_POSTS` fallback.

*This is a live bug, not just debt.* **Fixed in Phase 0.5** by resolving the base isomorphically: `process.env.CRM_API_URL || CRM_PUBLIC_BASE`, where the first term is `undefined` in the browser bundle. Verified by building and inspecting the emitted client chunks — zero references to `localhost:3001`, six to the configured host.

**P0-3 · No idempotency on order creation.**
`submitShopOrder` has no idempotency key, no retry policy and no duplicate guard beyond `disabled={busy}`. A double-click inside the same React tick, or a retry after a timeout where the request actually succeeded, creates duplicate orders. *Fix: client-generated idempotency key, unique-indexed server-side.*

**Partially fixed in Phase 0.7.** The double-submit race is closed on both checkouts with a `useRef` lock, which applies synchronously — `setBusy(true)` only takes effect on the next render, so two clicks in one tick both passed the old guard. An `Idempotency-Key` header is now generated per order attempt and held stable across retries of that attempt, cleared only once an order exists.

This is **half a mechanism until the CRM enforces it.** The header is sent (as a header rather than a body field, so a CRM that ignores it is unaffected), but deduplication requires a unique constraint on the key and a response that returns the original order on a repeat. Until then the network-retry duplicate remains possible. Tracked as a Phase 2 requirement.

**P0-4 · Unsanitized remote HTML on the checkout origin.**
Five `dangerouslySetInnerHTML` sites inject CRM-controlled `body_html` and `product.description` with no sanitization and no DOMPurify-equivalent in the dependency tree: `shop/[shop]/pages/[handle].tsx`, `shop/[shop]/collections/[collection]/products/[handle].tsx`, `shop/[shop]/blogs/noro-blog/[article].tsx`, `blogs/noro-blog/[slug].tsx`, `components/noro/pages/LegalPages.tsx`. A CRM compromise or a careless content editor becomes stored XSS on the same origin that will soon handle card payments.

**A sixth site was found during Phase 0.6 that this audit had originally cleared.** `pages/[slug].tsx:65-66` emits JSON-LD via `JSON.stringify`, which does not escape `<`. Both payloads are built from CRM-editable config — `FAQ_ITEMS` carries the comment "runtime iz configa — CRM editable, ne hardkod" — so a FAQ answer containing `</script>` closes the tag and executes. Fixed with `serializeJsonLd()`, which escapes `<`, `>`, `&`, U+2028 and U+2029 as `\uXXXX` while remaining valid JSON.

Resolution: the three server-loaded sites are sanitized in `getServerSideProps`, so the HTML is safe before it enters props and DOMPurify contributes **zero** bytes to those client bundles. The two browser-loaded sites sanitize at the point of derivation and pay ~11 kB, which Phase 3 removes by moving those loads to the server.

Two non-obvious configuration mistakes were caught by testing rather than review, and both are now regression-tested in `src/lib/sanitize.test.ts`:

| Mistake | Consequence |
| --- | --- |
| `USE_PROFILES: {html: true}` alongside `ALLOWED_TAGS` | `USE_PROFILES` **replaces** the allowlist rather than narrowing it (`dompurify/dist/purify.cjs.js:803-826`), re-admitting `<form>`, `<input>` and the `style` attribute — a credential-harvesting form and a full-viewport clickjacking overlay on the checkout origin. |
| `KEEP_CONTENT: false` without `#text` in `ALLOWED_TAGS` | Every text node was dropped. `<h2>Title</h2><p>Some text</p>` sanitized to `<h2></h2><p></p>`, which would have rendered the legal pages as empty headings — replacing one content outage with another. |

A third, non-security issue: a strict `ALLOWED_URI_REGEXP` also silently strips inert attributes, because DOMPurify URI-tests the *value* of every allowed attribute not on its internal safe list (`purify.cjs.js:1858`). `width="600"` and `rel="nofollow"` were being discarded. Fixed with `ADD_URI_SAFE_ATTR`, so only `href`, `src` and `srcset` are URI-checked.

**P0-5 · No server boundary at all.**
No `pages/api/`, no middleware. The CRM's public API is the application's only backend and is reachable from any origin. Backend location, endpoint shapes and payload contracts are all public knowledge.

`shopApi.ts:6-9` hardcoded `https://crm.noro.rs/api` for any non-localhost hostname, overriding environment configuration entirely. The consequence was more serious than a configuration smell: **every non-production deployment submitted real orders into the production CRM**, because a staging or Vercel preview browser is also "not localhost". Removing the override was verified both ways — a build configured for staging now emits six client chunks referencing the staging host and zero referencing production. The boundary itself still does not exist; that arrives in Phase 2.

**P0-7 · An unguarded tracking call aborts the post-order flow.** *(Found in Phase 0.8; not in the original audit.)*

`fpixel.js` called `window.fbq('track', …)` with no existence check, while its TikTok counterpart `tpixel.js` guarded with `typeof window !== 'undefined' && window.ttq`. That asymmetry matters because of where the call sits:

```
components/modules/Form/index.tsx
  162   result = await submitOrder(payload)   ← order is created here
  171   if (attributionSource === 'facebook' || attributionSource === 'direct')
  172       fbq.event('Purchase', …)          ← throws if window.fbq is undefined
  194   await router.push('/thank-you?oid=…') ← never reached
  195   setLoading(false)                     ← never reached
```

Line 172 is outside any `try`/`catch`. `window.fbq` is undefined whenever the pixel script was not rendered, and `_app.tsx:33` renders it only `{tracking.fb_pixel && …}` — so **every landing page without a Facebook pixel configured in the CRM** hits this, and line 171 fires for `direct` attribution as well as `facebook`.

The customer's order is created, then a `TypeError` prevents both the redirect and the loading-state reset. The customer sees a permanently spinning submit button on a checkout that actually succeeded, and the natural response is to submit again — which, with no idempotency key (P0-3), creates a second real order with a second real delivery. Fixed by guarding `event()` in `fpixel.js`.

**P0-6 · Money is floating-point in major units.**
`CartLine.unitPrice: number` holds values like `1890`. Totals are accumulated with `reduce((n, l) => n + l.unitPrice * l.qty, 0)` and there are three different formatters producing three different strings for the same amount. Percentage coupon logic uses `Math.round`. *Fix: integer minor units plus explicit currency, one formatter.*

**P0-7 · Build-error suppression on an order-processing application.**
```7:8:next.config.js
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },
```
Combined with ~75 `any`s and zero response validation, nothing prevents a type error in checkout from reaching production. Note that in Next.js 16 the `eslint` key is removed from config and `next lint` no longer exists, so this becomes a CI-gate task rather than a config edit.

### P1 — Blocks global operation and scale.

**P1-1 · Market and shop identity hardcoded.** ~60 blocking call sites in 25 files. `const SLUG = 'noro-rs', MARKET = 'RS'` at `checkouts/index.tsx:13` is the archetype. `useShop.ts:70` ignores the URL entirely and always resolves `slug=noro-rs&market=RS`.

**P1-2 · Cart is client-authoritative.** `localStorage` under `noro_shop_cart`, hydrated in a `useEffect`, with subtotal and savings computed in the browser. No server cart, no cross-device continuity, no server-side validation of what is in it.

**P1-3 · Three parallel architectures.** See A.3. Every future feature must otherwise be built three times.

**P1-4 · No durable state.** No database, no ORM, no migrations. Carts live in `localStorage`, sessions in `sessionStorage`, attribution in `localStorage`, and everything durable lives in someone else's system.

**P1-5 · Inventory is not modelled or enforced.** No stock field, no availability check at add-to-cart or at submit. JSON-LD hardcodes `availability: InStock`. "RASPRODATO" on the drops PDP is marketing copy in `products.ts`, not a stock state.

**P1-6 · No validated API boundary.** See A.5.

**P1-7 · Missing platform basics.** No error pages, no `robots.txt`, no sitemap, no structured data on shop PDPs (only the LP has JSON-LD), broken manifest reference, no tests, no CI, no ESLint config, no README.

**P1-8 · Availability and pricing cannot vary by country.** The static `PRODUCTS` catalog is flat and global with RS prices baked in; market scoping exists only as a CRM query parameter that the canonical routes never vary.

### P2 — Quality, performance and cleanup.

| ID | Item | Evidence |
| --- | --- | --- |
| P2-1 | Three money formatters | `utils/money.ts`, `shopApi.ts:59`, inline `rsd()` in `checkouts/index.tsx:16` |
| P2-2 | ~70 raw `<img>` tags in 28 files | Bypasses `next/image` entirely on the storefront |
| P2-3 | 38.75 MB video in `public/`, **18.25 MB duplicated across two pairs** | SHA-256 comparison found `7f3af6cb…mp4` (17.24 MB) identical in `shop/home/` and `shop/pdp-trakice/`, and `cc07681c…mp4` (1.01 MB) identical to `videos/hero-trakice.mp4`. Both pairs were live references, so they were consolidated into `public/videos/` rather than deleted; `public/` fell from 95.31 MB to 77.06 MB. |
| P2-4 | 10 dead component folders | `WatchingNow`, `Comments`, `Doctor`, `Gift`, `Icons`, `Offer`, `NumberHelp`, LP `Reviews`, `Checkbox`, `RadioGroupShipping` — several are fully commented-out files |
| P2-5 | Three design-token sources | `_colors.scss` CSS vars, `shop.scss` SCSS vars, hardcoded hex in 27 styled-jsx blocks |
| P2-6 | No i18n framework | ~900–1,200 hardcoded Serbian strings; `<Html lang="sr">` fixed; no `hreflang` |
| P2-7 | `_source/` 35.6 MB in version control | Reference-only, never imported |
| P2-8 | Unused exports | `resolveStorefront()`, `NEXT_PUBLIC_FACEBOOK_PIXEL_ID`, `NEXT_PUBLIC_TIKTOK_PIXEL_ID`, `PREVIEW_HOST` all defined and never used |
| P2-9 | Dead footer link | `NoroLayout` links `/products/noro-sleep-mask`; no such route exists |

### Dependency ordering

P0-1, P0-3 and P0-6 cannot be fixed properly without P0-5 (a server boundary), because the fix is to move the calculation server-side. P0-5 cannot be built sanely without P1-1 (market kernel), because every server call needs to know which market it is for. This ordering is why the phase plan front-loads the boundary and the market kernel and defers the cart engine.

```mermaid
graph LR
    P05[P0-5 server boundary] --> P01[P0-1 no client prices]
    P11[P1-1 market kernel] --> P05
    P05 --> P03[P0-3 idempotency]
    P05 --> P02[P0-2 localhost bug]
    P14[P1-4 database] --> P12[P1-2 server cart]
    P01 --> P12
    P06[P0-6 minor units] --> P01
    P13[P1-3 consolidate routes] --> P12
```

Continue to [02-target-architecture.md](02-target-architecture.md).
