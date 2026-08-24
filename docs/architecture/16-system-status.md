# NORO SHOP — SYSTEM STATUS

**Date:** 2026-08-24 · **Repository:** `skebri/noro` (the RS storefront) · **Audit + completion pass.**
The checkpoint log is persisted after every checkpoint so an interrupted session resumes without redoing work.

## Checkpoint log

| Checkpoint | State | Evidence |
| --- | --- | --- |
| A · Repository audit | **PASS** | §1 architecture; `15-storefront-api-and-tracking.md` |
| B · Runtime audit | **PASS** | typecheck 0 errors · lint 0 errors / 137 warnings (cap lowered 148 → 137; was 157 and failing CI) · vitest 1116/1116 · `next build` OK (21 pages, 15 App Router routes) |
| C · Storefront | **PASS** | 28 routes × 1440/390 swept in Chromium (no overflow, no console errors); every internal link 200; purchase journey e2e green |
| D · CRM / backend | **PASS** (live CRM: BLOCKED — EXTERNAL) | server boundary live on every path; contracts stub-verified; sandbox cannot reach `crm.noro.rs` |
| E · Admin / CRM side | **PARTIAL** (admin lives in the CRM repo) | §5: contracts audited, ops health endpoint added, CRM-side P0s listed as external blockers |
| F · Tracking & attribution | **PASS** | §6–7; `purchase-flow.spec.ts`, `shopTrack.test.ts`, `attribution.test.ts` |
| G · Quality | **PASS** with P2/P3 notes | §12 responsive/a11y/SEO/perf/security |
| H · End-to-end verification | **PASS** | §12 final gate results |
| I · Deployment gate (cleanup re-run) | **PASS** | §12 "Deployment gate re-run": deprecated files and `NEXT_PUBLIC_CRM_API_URL` gone from the branch; typecheck 0 · lint 0/137 · vitest 1116/1116 · build OK · e2e 53/53 · health probe verified live against the stub; `docs/deployment-checklist.md` |

---

## 1. Architecture

```text
Ad / campaign (utm_*, fbclid/gclid/ttclid)
   │  captured on every page load → localStorage first-touch + last-touch (src/lib/attribution.ts)
   ▼
Landing page /[slug] (Pages Router, SSR from CRM bundle)      Storefront /, /collections/shop, PDPs (Pages Router)
   │  tier_index + lp market_code                                 │  cart: {handle, qty, quoted, offer.tiers} (localStorage)
   ▼                                                              ▼
POST /api/v1/shop/orders  ◀───────────────────────────  /checkouts (Pages Router) ── POST /api/v1/shop/price-cart
   │  Idempotency-Key required · zod .strict() · no money fields · market from host · client ip/UA added
   ▼
src/server/integrations/crm  (timeout · 3 attempts · circuit breaker · zod response · x-request-id)
   ▼
CRM crm.noro.rs  /api/public/storefront/*   ──  prices every line (exact-quantity tiers, coupons, shipping)
   │  noro_orders (Postgres) = order of record · customers · OMS routing (TOPOMS / Trackify / EcomSoft)
   ├─▶ Klaviyo `Placed Order` (private key, server-side)
   └─▶ Meta CAPI `Purchase` (event_id = internal_order_id)
   ▼
Thank-you page  ──  browser Purchase to Meta/TikTok/GA4 with the same event_id (dedup) · Klaviyo identify
```

Two routers coexist deliberately (README "Routing during the migration"). App Router serves `/pages/[handle]`
(server-rendered CMS/legal, cached and tagged), `robots.txt`, `sitemap.xml`, the storefront API `/api/v1/shop/*`
and the still-dark intake boundary `/api/v1/commerce/orders`. Pages Router serves everything customers buy from.
Postgres (Drizzle) holds market configuration and the `order_submissions` inbox; it is not on the live order path.

**Source-of-truth answers (§43 of the brief)**

| Question | Answer |
| --- | --- |
| Products / prices / tiers / coupons | CRM `storefront.db` (`product_markets`, `quantity_tiers`, `coupons`); storefront static config in `src/lib/products.ts` is the outage fallback and the marketing copy |
| Inventory | CRM (`product_markets.available`); storefront has no stock UI (COD business, no stock gating today) |
| Customers | CRM `noro_orders.customers` (matched phone-first, then email) |
| Orders | CRM `noro_orders.orders` — the only order ledger; `order_submissions` here is an inbox for the future intake boundary |
| Fulfilment state | CRM (`orders.status`, `oms_*` columns, `status-sync.js`) |
| Acquisition attribution | Storefront captures (first/last touch) → sent in `attribution` → CRM `orders.utm` JSON + `landing_page_url`, `campaign_id`, `adset_id`, `ad_id` |
| Klaviyo events | Browser: Viewed Product / Added to Cart / Started Checkout / identify (storefront). Server: Placed Order, Abandoned Checkout (CRM) |
| Ad conversion events | Browser pixels (storefront, ids from CRM config) + Meta CAPI (CRM). TikTok Events API / GA4 MP: none |
| Admin operations | CRM UI at `crm.noro.rs` (orders, customers, products, prices, coupons, LPs, OMS routes, tracking configs) |

## 2. Storefront

| Route | Status | Data source | Notes |
| --- | --- | --- | --- |
| `/` | WORKING | CRM resolve (copy, tracking, upsells) + catalog via `/api/v1/shop/*`; static fallback | Organization/WebSite JSON-LD, canonical, OG added |
| `/collections/shop` | WORKING | `/api/v1/shop/catalog` → static catalog on outage | was empty on CRM outage; now skeleton → data → fallback; h1 added |
| `/collections/shop/products/[handle]` (8) | WORKING | static config + `/api/v1/shop/product` overlay (CRM prices/tiers) | prerendered; unknown handle = real 404 (was placeholder 200); Product JSON-LD; keyboard pack selector |
| Cart drawer | WORKING | `/api/v1/shop/price-cart` (server totals) over quoted amounts | pack-aware stepper; tier merge rules; footer reachable on short screens |
| `/checkouts` | WORKING | `/api/v1/shop/price-cart`, `/api/v1/shop/orders` | idempotency key kept across retries; labelled fields; noindex |
| `/checkouts/thank-you`, `/thank-you` | WORKING | sessionStorage → `/api/v1/shop/orders/{oid}`; upsells via API | Purchase once per order; upsell apply idempotent |
| `/[slug]` landing funnel | WORKING | CRM landing bundle (server) → `/api/v1/shop/orders` | idempotency + double-submit guard; inline errors; ViewContent/InitiateCheckout/Purchase(event_id) |
| `/pages/[handle]` (5 CMS + 6 legal) | WORKING | server-side CRM adapter, cached | unchanged pilot route |
| `/blogs/noro-blog`, `/blogs/noro-blog/[slug]` | WORKING | `/api/v1/shop/blog` + static fallback | description/canonical/BlogPosting JSON-LD; honest "unavailable" state |
| `/pages/kontakt` form | WORKING | `/api/v1/shop/contact` | labelled inputs; Contact + Klaviyo Form Submitted events |
| `/ui-lab` | WORKING (internal) | static | noindex; excluded from sitemap/robots |
| `/robots.txt`, `/sitemap.xml` | WORKING | static sources | new |
| `/shop/**` legacy | WORKING (301) | `next.config.ts` redirects | unchanged |
| `/api/v1/shop/health` | WORKING | env presence + circuit state (+ `?probe=1` CRM read) | new, no secrets echoed |
| `/api/v1/commerce/orders` | DISCONNECTED (dark by design) | Postgres inbox | needs price list + CRM bridge (P1) |
| Search, account, authentication | MISSING (not part of this storefront's design) | — | COD storefront without accounts; not a defect |

## 3. Ecommerce

| Area | Status |
| --- | --- |
| Products | 8 sellable handles, one canonical list `SELLABLE_HANDLES`/`STATIC_CATALOG` (grids, sitemap, fallbacks, cart all read it); CRM catalog filtered to it so no card can 404 |
| PDP | 8 PDPs; CRM price/tier overlay; view/add events with the shown price; a11y radio group |
| Offers / packs | `quoted` pack amounts, `offer.tiers`; stepper only between priced quantities; merge rules per CRM exact-match tiers |
| Cart | persistent (localStorage, upgraded on load), server-repriced on open and on every change, coupon both key spellings |
| Checkout | COD only (RS); server-authoritative totals; required idempotency key; honeypot; zod-validated on the server |
| Payments | COD (CRM `cod_amount`); cards = Phase 7 (EU) — NOT IMPLEMENTED by design for RS |
| Orders | created in CRM through the storefront API; exactly one per attempt (e2e proves double-click and retry) |
| Customers | CRM-owned; storefront identifies to Klaviyo on contact entry / order |
| Inventory | CRM-owned; no storefront stock display (P3: surface `available` on cards when CRM sends it) |

## 4. CRM

All calls go through `src/server/integrations/crm` (14 endpoints, zod-validated). Consumed at runtime now:
`shop.resolve`, `shop.catalog`, `shop.product`, `shop.blog(.index/.post)`, `shop.page`, `shop.price-cart`,
`orders.create`, `orders.get`, `orders.upsell-offers`, `orders.upsell`, `shop.abandoned-cart`, `shop.contact`,
`landing.resolve`. Not consumed: `shop.reviews` (no UI reads reviews yet).

Verified against the repository's CRM stub (`tests/e2e/support/crm-stub.mjs`, which simulates the documented CRM
behaviour). **Live `crm.noro.rs` verification is BLOCKED — EXTERNAL**: this sandbox's network allowlist refuses the
host. Run `GET /api/v1/shop/health?probe=1` on a deployment to verify the live connection and latency.

## 5. Admin

The admin/CRM side is the separate `noro-crm-main` Express + React application at `crm.noro.rs`
(`14-crm-current-state.md`). It is not in this repository and could not be run here. What the storefront guarantees
toward it, and what it needs from it:

| Capability | Where | Storefront status |
| --- | --- | --- |
| Admin login / sessions / roles | CRM (`server/middleware.js`, JWT) | n/a — **CRM P0s open**: dev fallback JWT secret, seeded `aleksa/admin123`, JWT in `?token=` (external) |
| Dashboard, revenue, recent activity | CRM `dashboard.js` | n/a |
| Products, SKUs, tiers, prices, images, availability, publishing | CRM `storefront.db` | storefront reads via adapter; edits go live without deploy (`mergeServerPricing`) |
| Orders list / detail / status / attribution | CRM `noro_orders` | storefront now sends: market, items, coupon, cart token, landing page, first/last-touch attribution, client ip + UA, request id |
| Customers / leads | CRM `customers`, `contact_messages`, `abandoned_carts` | contact and abandoned-cart captures flow through `/api/v1/shop/*` |
| OMS / fulfilment | CRM schedulers → TOPOMS/Trackify/EcomSoft | untouched |
| Storefront-side admin surfaces | none by design | `/api/v1/commerce/orders` internal channel is closed unless `INTERNAL_API_SECRET` is set; `/api/v1/shop/health` for ops |

No admin functionality is duplicated in the storefront; the integration points are the contracts above.

## 6. Tracking

| Event | Klaviyo | Meta | Google (GA4 / Ads) | TikTok |
| --- | --- | --- | --- | --- |
| Viewed Page (incl. SPA nav) | — | PageView | page_view | page |
| Viewed Collection | — | ViewCollection (custom) | view_item_list | — |
| Viewed Product | Viewed Product + trackViewedItem | ViewContent | view_item | ViewContent |
| Added to Cart | Added to Cart | AddToCart | add_to_cart | AddToCart |
| Removed from Cart | — | RemoveFromCart (custom) | remove_from_cart | — |
| Updated Cart (qty) | — | AddToCart/RemoveFromCart delta | add/remove_from_cart | AddToCart |
| Viewed Cart | — | ViewCart (custom) | view_cart | — |
| Started Checkout | Started Checkout | InitiateCheckout | begin_checkout | InitiateCheckout |
| Identify | identify (email/phone/name) | — | — | — |
| Placed Order / Purchase | **Placed Order — CRM server-side** | Purchase (browser, event_id) + **CAPI Purchase — CRM** | purchase (transaction_id) + Ads conversion (when configured) | CompletePayment (event_id); Events API: NOT IMPLEMENTED |
| Form Submitted / Contact | Form Submitted | Contact | contact | Contact |
| Lead Created | via identify + CRM abandoned checkout | — | — | — |

Pixel ids come from the CRM per market/LP. Klaviyo site id: `NEXT_PUBLIC_KLAVIYO_COMPANY_ID` (the live Shopify site's
id was `YwdWhM`) or `tracking.klaviyo_company_id`. Events fired before a pixel loads are buffered and replayed.
No consent gate exists (unchanged; Phase 9).

## 7. Attribution

| Parameter | Captured | Stored | Reaches order |
| --- | --- | --- | --- |
| utm_source/medium/campaign/content/term | every page load (`attribution.ts`) | `localStorage.noro_attrib` flat + `first_touch` + `last_touch` | yes (`attribution`) |
| fbclid / gclid / ttclid | same | same | yes |
| campaign_id / adset_id / ad_id / aff_id / medium (funnel) | same + LP query | same | yes (LP keeps its legacy keys too) |
| landing page, external referrer, timestamps | same | same | yes (`landing_page_url` = first landing) |
| `_fbp`, `_fbc`, `_ttp` cookies | at order time | — | yes |
| client ip, user agent, request id | server, order route | — | yes (for CRM CAPI quality) |

CRM side stores `orders.utm` (JSON string), `landing_page_url`, `campaign_id`, `adset_id`, `ad_id`.

## 8. External integrations

| Integration | Status | Notes |
| --- | --- | --- |
| Noro CRM | LIVE (contracts) / BLOCKED — EXTERNAL (live probe from sandbox) | all traffic server-side now |
| Klaviyo | CONFIGURED (onsite) — needs `NEXT_PUBLIC_KLAVIYO_COMPANY_ID`; server events LIVE in CRM | private key never in storefront |
| n8n | NOT IMPLEMENTED (env declared, no code path) | CRM-side workflows unaffected |
| Google Sheets | NOT IMPLEMENTED in storefront (CRM-side flows untouched) | |
| Trackify / TopOMS / EcomSoft | LIVE via CRM schedulers; storefront never calls an OMS | |
| Payment provider | COD (CRM); Stripe NOT IMPLEMENTED (EU phase) | |
| Meta | LIVE pixel (CRM ids) + CAPI in CRM, deduped by event_id | |
| Google | LIVE GA4/GTM (CRM ids); Ads conversion CONFIGURED via env | |
| TikTok | LIVE pixel (CRM ids); Events API NOT IMPLEMENTED | |
| Sentry | CONFIGURED (inert without `SENTRY_DSN`) | |
| Postgres | CONFIGURED (intake boundary, seed); not on the order path | |

## 9. Environment variables (names only)

Server: `CRM_API_URL` (required in production), `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `INTERNAL_API_SECRET`,
`KLAVIYO_PRIVATE_KEY` (reserved), `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`SENTRY_DSN`, `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN`, `LOG_LEVEL`.
Browser: `NEXT_PUBLIC_KLAVIYO_COMPANY_ID`, `NEXT_PUBLIC_GOOGLE_ADS_ID`, `NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL`,
`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (reserved). **Removed:** `NEXT_PUBLIC_CRM_API_URL`.

Which of these RS production requires (`CRM_API_URL`; `NEXT_PUBLIC_KLAVIYO_COMPANY_ID` for Klaviyo onsite), which are
optional, and which are reserved for the EU market or later phases is tabulated in
[`../deployment-checklist.md`](../deployment-checklist.md), together with the post-deploy CRM probe.

## 10. Files changed

**Added (28):** `src/app/api/v1/shop/{_shared.ts,_shared.test.ts,resolve,catalog,product,blog,price-cart,orders,orders/[oid],orders/[oid]/upsell-offers,orders/[oid]/upsell,abandoned-cart,contact,health}/route.ts`,
`src/app/robots.ts`, `src/app/sitemap.ts`, `src/components/shop/SeoHead.tsx`, `src/lib/{attribution,klaviyo,offers}.ts`,
`src/lib/{attribution,cart,offers,shopTrack}.test.ts`, `tests/e2e/purchase-flow.spec.ts`,
`public/images/shop/global/noro-logo-boje.svg`, `docs/architecture/15-storefront-api-and-tracking.md`, `docs/architecture/16-system-status.md`.

**Modified (49):** `.env.example`, `.github/workflows/ci.yml`, `README.md`, `next.config.ts`, `package.json`, `playwright.config.ts`,
`src/components/elements/TextInput/index.tsx`, `src/components/layouts/types.ts`, `src/components/modules/Faq/index.tsx`,
`src/components/modules/Form/index.tsx`, `src/components/noro/{NoroCartDrawer,NoroLayout,ProductCard,ThankYouOrder,TyUpsells}.tsx`,
`src/components/noro/pages/CmsPages.tsx`, `src/components/noro/pdp/{PdpProduct,PdpTrakice}.tsx`,
`src/components/noro/sections/{BundleGrid,ProductGrid,RoutinesSection}.tsx`, `src/components/shop/ShopTracking.tsx`,
`src/lib/{cart.tsx,crmPublic.ts,homeContent.ts,pdpDeepBundleContent.ts,pdpFokusBundleContent.ts,pdpMouthtapeContent.ts,pdpSleepBundleContent.ts,pdpUltraBundleContent.ts,products.ts,shopTrack.ts,tyOrder.ts,useCatalog.ts,useShop.ts}`,
`src/pages/{_app,_document,index,ui-lab/index}.tsx`, `src/pages/blogs/noro-blog/{index,[slug]}.tsx`, `src/pages/checkouts/index.tsx`,
`src/pages/collections/shop/index.tsx`, `src/pages/collections/shop/products/[handle].tsx`, `src/server/integrations/crm/schemas.ts`,
`src/styles/globals.scss`, `tests/crm-compatibility-boundary.test.ts`, `tests/e2e/content-pilot.spec.ts`, `tests/e2e/support/crm-stub.mjs`.

**Deleted (4):** `src/lib/env.public.ts`, `src/lib/fpixel.js`, `src/lib/tpixel.js`, `src/components/noro/NoroPlaceholder.tsx`.

**Deployment-gate pass (added 1 / modified 4):** `docs/deployment-checklist.md` (added — variables per environment,
pre-deploy gate, post-deploy CRM probe, external blockers, rollback); `README.md` and `docs/architecture/README.md`
(link to it); `docs/architecture/08-decisions-and-provisioning.md` (provisioning step names `CRM_API_URL`, not the
removed public variable); `tests/migration-market-countries.test.ts` (per-file 30 s timeout — every test boots its own
PGlite and replays migrations, 3–4 s each on two cores, so the 5 s default failed under a parallel full run; no
assertion changed).

*Branch vs. working copy.* On the `audit/storefront-api-and-tracking` branch the four deletions and the
`.github/workflows/ci.yml` change are committed. A working copy written through the desktop bridge (which cannot
delete files or write under `.github/`) still needs
`git rm src/lib/env.public.ts src/lib/fpixel.js src/lib/tpixel.js src/components/noro/NoroPlaceholder.tsx`
(a deprecation stub was left in `env.public.ts` so the boundary test cannot fail before then) and the removal of the
`NEXT_PUBLIC_CRM_API_URL: http://localhost:3001/api` line from `.github/workflows/ci.yml` — or `git am` of the
delivered patch, which contains both. Nothing in the repository reads that variable any more; the boundary test
(`tests/crm-compatibility-boundary.test.ts`) fails if a source file ever does again.

## 11. Remaining production blockers

| Sev | Item | Owner / where |
| --- | --- | --- |
| P0 | CRM: `JWT_SECRET` dev fallback key; seeded `aleksa/admin123` without `NODE_ENV` guard | CRM repo — BLOCKED — EXTERNAL |
| P0 | Set `CRM_API_URL=https://crm.noro.rs/api` on the production deployment and confirm `GET /api/v1/shop/health?probe=1` is `ok` | deployment config |
| P1 (go-live condition) | CRM `STOREFRONT_PUBLIC_IDEMPOTENCY` is default **off**. The storefront always sends `Idempotency-Key` and its client guards stop double clicks, but only the CRM can make a *retry* safe: while the flag is off, an order the CRM completed but answered too slowly (adapter write timeout 12 s) or with a 5xx is retried with the same key — by the adapter's bounded retry, then by the customer — and would be created again. Enable the flag before paid traffic and prove it on staging (same body + same key twice → one order). | CRM config — BLOCKED — EXTERNAL |
| P1 | Klaviyo onsite is inert until `NEXT_PUBLIC_KLAVIYO_COMPANY_ID` (or CRM `tracking.klaviyo_company_id`) is set | deployment config |
| P1 | `/api/v1/commerce/orders` remains dark: needs an RS price list ref + the CRM order bridge before it can replace `/api/v1/shop/orders` | product decision + CRM seam |
| P1 | No durable rate limiting on public write routes (`/api/v1/shop/orders`, `contact`) — needs a shared store (Upstash/KV/Postgres) | infra |
| P2 | No Content-Security-Policy (inline pixel snippets need a nonce) | storefront |
| P2 | ~200 marketing images (testimonials wall, IG feed, avatars) still hotlink `noro.rs/cdn` (Shopify CDN); logo/pack/catalog images are local now | assets — could not be fetched from the sandbox |
| P2 | TikTok Events API / GA4 Measurement Protocol not sent server-side (CRM sends Meta CAPI only) | CRM or outbox phase |
| P2 | `public/` is 79 MB (60 MB images, 19 MB video) shipped in the deploy artifact | assets/CDN |
| P3 | 71 `<img>` (no `next/image`) and 47 `any` lint warnings remain (ratchet at 137); heading levels skip h1→h3 in several sections | storefront |
| P3 | Two money formatters (`4,790.00 RSD` in cart/PDP vs `4.311 RSD` on thank-you) — both deliberate live-site matches | design decision |

## 12. Final verification

| Gate | Result |
| --- | --- |
| typecheck (`next typegen && tsc --noEmit`) | PASS — 0 errors |
| lint (`eslint . --max-warnings 137`) | PASS — 0 errors, 137 warnings (cap lowered from 148) |
| unit/integration (`vitest run`) | PASS — 41 files, 1116 tests |
| build (`next build`) | PASS (sandbox: Google Fonts mocked via `NEXT_FONT_GOOGLE_MOCKED_RESPONSES`, network-only limitation) |
| browser sweep | PASS — 28 routes × 4 widths: no horizontal overflow, no page/console errors, all internal links 200 |
| storefront E2E (`playwright test`) | PASS — 53/53 (legacy URLs, content pilot, purchase flow) |
| checkout → order | PASS — one order per attempt (double-click and failed-retry cases), quoted 4 790 → server 4 311 with coupon |
| CRM | PASS against stub contracts; live probe BLOCKED — EXTERNAL (sandbox network) |
| admin | PARTIAL — CRM not in repo; contracts + ops health endpoint delivered |
| tracking | PASS — ViewContent/AddToCart/InitiateCheckout/Purchase(event_id) to Meta, TikTok, GA4; Klaviyo queue; attribution on the order |

**Deployment gate re-run (2026-08-24, after cleanup)**

| Gate | Result |
| --- | --- |
| Git | branch `audit/storefront-api-and-tracking`; deprecated files absent from the index, no import references them; `NEXT_PUBLIC_CRM_API_URL` read nowhere (only the boundary test that forbids it and historical audit records) |
| typecheck | PASS — 0 errors |
| lint | PASS — 0 errors, 137 warnings (cap unchanged at 137) |
| vitest | PASS — 41 files, 1116 tests |
| build | PASS — 21 pages, 17 App Router routes; client bundles contain no CRM host/URL, no `CRM_API_URL`, no private key names, no `/public/storefront/` path |
| Playwright | PASS — 53/53; all 69 CRM stub requests during the run carried the server adapter's origin marker, none came from the browser |
| CRM contract (live, against the stub) | `price-cart` with a price field → 422; order without `Idempotency-Key` → 400 `idempotency_key_required`; order with `total` → 422 `unrecognized_keys`; CRM down → 503 + `Retry-After`, body `crm_unavailable` only |
| Health | `GET /api/v1/shop/health` → 200, presence booleans + circuit state, `cache-control: no-store`, no values; `?probe=1` → 200 with `probe.ok`, market/currency/tracking booleans; with the CRM stopped → 503 `probe.kind: unavailable` |
| Tracking | `purchase-flow.spec.ts`: Purchase once per order with `eventID` = internal order id on Meta/TikTok/GA4, nothing on reload; `shopTrack.test.ts`: Klaviyo events queue until the site id is known and replay once |

**Responsive / accessibility / SEO / performance / security summary (Checkpoint G)**
Responsive: 1440/1280/768/390 — no overflow; drawer footer pinned. Accessibility: pack selectors are keyboard radio
groups; every checkout/contact/LP input labelled; menu and cart panels `inert` when closed; footer accordion is a
button with `aria-expanded`; cart button announces count; skip link present; testimonial images remain images of text
(P3). SEO: robots, sitemap, canonical on every storefront route (market origin, not request host), OG/Twitter, JSON-LD
(Product ×8, BlogPosting, Organization, WebSite, LP Product/FAQ), real 404s, checkout/thank-you/ui-lab noindex.
Performance: catalog fetched once per page (was 3×), reads edge-cached 60 s, product pages prerendered, TikTok/GA
lazy on the funnel; `<img>` debt and 79 MB `public/` remain (P2/P3). Security: browser holds no CRM URL or
credential; storefront API validates every body (`.strict()`, no money), requires idempotency keys on writes, limits
bodies to 64 KiB, answers honeypots as success, never echoes values in errors; CRM nav hrefs sanitised; security
headers unchanged (HSTS, nosniff, frame, referrer, permissions); no CSP (P2); client bundle scanned — no CRM host,
no private key names.
