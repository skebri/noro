# Z. Phased migration plan · File disposition · Phase 0 and Phase 1 tasks

[← Platform](06-platform.md) · [Overview](README.md)

---

## File-by-file disposition

Four dispositions: **Keep** (moves, otherwise unchanged), **Adapt** (structural edits, visual output preserved), **Rewrite** (logic replaced), **Delete**.

### Routes — `src/pages/`

| File | Lines | Disposition | Target |
| --- | --- | --- | --- |
| `_app.tsx` | 62 | Rewrite | `app/(market)/[market]/layout.tsx` + a thin client providers component |
| `_document.tsx` | 50 | Rewrite | Root layout `<html>` shell; `lang` from resolved locale, not `"sr"` |
| `index.tsx` | 44 | Adapt | `app/(market)/[market]/page.tsx`, Server Component |
| `collections/shop/index.tsx` | 70 | Adapt | `collections/[collection]/page.tsx`; remove client catalog fetch |
| `collections/shop/products/[handle].tsx` | 20 | Adapt | `collections/[collection]/products/[handle]/page.tsx` |
| `pages/[handle].tsx` | 15 | Adapt | `pages/[handle]/page.tsx` — **Phase 1 pilot route** |
| `blogs/noro-blog/index.tsx` | 54 | Adapt | `blogs/[blog]/page.tsx`; fixes P0-2 |
| `blogs/noro-blog/[slug].tsx` | 68 | Adapt | `blogs/[blog]/[slug]/page.tsx`; fixes P0-2 and P0-4 |
| `checkouts/index.tsx` | 294 | **Rewrite** | `(checkout)/checkouts/page.tsx`. Visual layout preserved; all pricing and submission logic replaced by Server Actions. Source of P0-1. |
| `checkouts/thank-you.tsx` | 44 | Adapt | Read order from DB by number, not `sessionStorage` |
| `thank-you.tsx` | 28 | **Delete** | Consolidate into one thank-you route; 301 preserved |
| `[slug].tsx` | 99 | Adapt | `lp/[slug]/page.tsx`; keep public URL via proxy rewrite |
| `shop/[shop]/**` (8 files) | 482 | **Delete** | 301 → flat equivalents. Zero inbound nav links. |

### Components — `src/components/`

| Path | Files / Lines | Disposition | Notes |
| --- | --- | --- | --- |
| `noro/sections/*` | 13 / ~800 | **Keep** | Highest-value visual work. Data arrives as props instead of `useShop()`; most become Server Components. |
| `noro/pdp/PdpProduct.tsx` | 970 | Adapt | Keep markup and styled-jsx verbatim. Extract buy box as a Client Component; remove all price math and the `unit_price` construction. |
| `noro/pdp/PdpTrakice.tsx` | 366 | Adapt | Same treatment. |
| `noro/NoroLayout.tsx` | 224 | Adapt | Split into server layout + client nav/cart trigger. |
| `noro/NoroCartDrawer.tsx` | 237 | Adapt | Rewire to server cart actions with `useOptimistic`; drop `localStorage` and the direct `price-cart` fetch. |
| `noro/ProductCard.tsx` | 51 | Adapt | Add-to-cart calls a Server Action. |
| `noro/ThankYouOrder.tsx` | 206 | Adapt | Props from DB order. |
| `noro/TyUpsells.tsx` | 158 | Adapt | Upsell accept becomes a Server Action with its own idempotency key. |
| `noro/pages/CmsPages.tsx` | 309 | Adapt | Keep layouts, move the 5 pages' copy to `content_entries`; contact form becomes a Server Action. |
| `noro/pages/LegalPages.tsx` | 81 | Adapt | Server-fetch + sanitize. Fixes P0-2 and P0-4. |
| `noro/NoroPlaceholder.tsx` | 10 | Keep | Still needed for the 3 unbuilt instruction pages. |
| `shop/*` | 4 / 215 | **Delete** | Dies with the `/shop/[shop]` tree. |
| `modules/*` (LP funnel, live) | ~29 / ~4,000 | Adapt | Keep all visuals. Rewire `Form/index.tsx` (525 lines) to the shared order service; its `tier_index` pattern is already correct and becomes the model. |
| `modules/` dead folders | 8 | **Delete** | `WatchingNow`, `Comments`, `Doctor`, `Gift`, `Icons`, `Offer`, `NumberHelp`, LP `Reviews` |
| `elements/*` | 6 / ~380 | Keep | Promote to `components/ui/`. |
| `elements/Checkbox`, `elements/RadioGroupShipping` | 2 | **Delete** | Fully commented-out files. |
| `layouts/Default.tsx` | 18 | Rewrite | Becomes an App Router layout. |
| `templates/index.tsx` | 52 | Adapt | LP block composer; `dynamic()` imports reconsidered under RSC. |

### Library — `src/lib/`

| File | Lines | Disposition | Target |
| --- | --- | --- | --- |
| `shopApi.ts` | 61 | **Rewrite** | `server/integrations/crm/` with zod schemas. Delete the hardcoded `crm.noro.rs` fallback. |
| `crmApi.ts` | ~90 | **Rewrite** | Merge into the same CRM adapter; removes the dual base-URL bug. |
| `cart.tsx` | 81 | **Rewrite** | `modules/cart` + a thin client provider holding no money. |
| `useShop.ts` / `useCatalog.ts` | ~110 | **Delete** | Replaced by server data loading and `MarketProvider`. |
| `products.ts` | 504 | Migrate → Delete | Becomes `products`/`variants`/`prices`/`price_tiers`/`bundle_components` seed data. |
| `constants.ts` | 312 | Migrate → Delete | Becomes `prices`, `price_tiers`, `coupons`, `shipping_methods`, `content_entries`. |
| `homeContent.ts`, `shopListaContent.ts`, 8 × `pdp*Content.ts` | ~1,190 | Migrate → Delete | `content_entries` keyed by market and locale. |
| `blog.ts` | ~60 | Migrate → Delete | `blog_posts`. |
| `tyOrder.ts` | ~120 | **Rewrite** | DB read by order number. |
| `shopTrack.ts` | ~60 | Adapt | `modules/tracking`; attribution moves server-side. |
| `config.tsx` | ~40 | Adapt | Typed market/shop config from the DB, not `Record<string, any>`. |
| `logger.ts` | ~20 | Rewrite | `server/logging` with redaction and correlation IDs. |
| `utils/money.ts` | ~25 | **Rewrite** | One formatter in `modules/pricing/money`. |
| `utils/coupon.ts` | ~20 | **Rewrite** | `modules/promotions`. |
| `fpixel.js`, `tpixel.js` | ~10 | **Delete** | Exports referenced nowhere. |

### Styles and assets

| Item | Disposition |
| --- | --- |
| `styles/globals.scss`, `_colors.scss`, `_variables.scss` | Keep — works unchanged in App Router |
| `styles/shop.scss` (137 lines) | **Delete** with the `/shop` tree |
| 26 `*.module.scss` | Keep; delete those belonging to deleted components |
| 27 styled-jsx blocks | Keep — supported in App Router; consolidate hardcoded hex into tokens in a later phase |
| `public/` (95.31 MB) | Keep. Delete the duplicated 17.24 MB MP4; move video to a CDN or blob storage. |
| `_source/` (35.57 MB) | Keep as reference. Exclude from deployment via `.vercelignore`. |

### Consolidation summary

| Duplicated system | Winner | Deleted |
| --- | --- | --- |
| Three storefronts | Flat routes under `app/(market)/[market]/` | `/shop/[shop]` tree + `components/shop/` |
| Two cart drawers | `NoroCartDrawer` (adapted) | `shop/CartDrawer.tsx` |
| Two layouts | `NoroLayout` (adapted) | `ShopLayout` |
| Two checkouts | `/checkouts` (rewritten) | `/shop/[shop]/checkout` |
| Three thank-you pages | One `(checkout)/thank-you` | Two others, 301'd |
| Two CRM clients | One adapter | `shopApi.ts` + `crmApi.ts` |
| Three money formatters | `modules/pricing/money` | `utils/money.ts`, `shopApi.money`, inline `rsd()` |
| Two order paths (shop, LP) | One order service | Both call sites rewired |
| Three token sources | One token module | Ad-hoc SCSS vars and inline hex |

Net effect: roughly **700 lines deleted outright** (dead components, `/shop` tree, unused exports), ~2,700 lines of content **converted to data**, and the ~5,600 lines of genuine visual work **preserved**.

---

## Z. Phased plan with acceptance criteria

Each phase is independently shippable. No phase leaves the storefront non-functional.

| Phase | Scope | Acceptance criteria |
| --- | --- | --- |
| **0 · Guardrails** | Stop the bleeding on Pages Router. No App Router yet. | P0-2 and P0-4 fixed in production; CI running; type-debt baseline measured; infrastructure provisioned; this document signed off |
| **1 · Foundation** | Next 16.3, App Router skeleton, market kernel, CRM adapter, DB, one pilot route | Build passes with type errors blocking; `/pages/[handle]` served by App Router in production; no browser→CRM call remains on that route; market resolution unit-tested |
| **2 · Market kernel completion** | All routes market-aware; RS hardcoding eliminated | Zero `noro-rs` / `'RS'` literals outside seed data; second market resolvable on a second domain; every legacy URL returns 200 or 301 |
| **3 · Server data layer** | All CRM/Shopify access behind repositories; zero browser→CRM | Network tab shows no third-party API calls from the browser; every adapter response zod-validated; `any` count reduced by >80% |
| **4 · Catalog migration** | Home, collections, PDPs as Server Components | Visual parity vs `_source/rendered/` captures; LCP improved; JSON-LD on all PDPs; PPR enabled |
| **5 · Cart and pricing engine** | Server cart, pricing engine, promotions, bundles, shipping, advisory inventory | `unit_price` absent from every request payload; property tests prove lines sum to totals; `localStorage` cart migrated without loss |
| **6 · Checkout and orders** | Order transaction, idempotency, customers, addresses, COD provider | Double-submit E2E yields exactly one order; order + outbox atomicity proven; country-aware validation live |
| **7 · Payments** | PSP integration, 3DS/SCA, webhooks, refunds | Card purchase with 3DS passes E2E; duplicate webhook is a no-op; status changes only via verified webhook |
| **8 · Events and integrations** | Outbox drain, Klaviyo, Meta/TikTok/Google CAPI, courier, n8n | Order succeeds with every integration disabled; outbox depth and dead-letter alerting live; server/client event dedup verified |
| **9 · Content, consent, SEO, parity** | Content in DB, consent gating, sitemap/robots/hreflang, EU launch readiness | Consent gates all tags; sitemap and hreflang correct per domain; Lighthouse budgets met; full purchase E2E green in both markets |

Two ordering constraints are load-bearing. **The market kernel precedes the cart engine** — building the cart first would bake `market_code: 'RS'` into the new architecture exactly as it is baked into the current one. **The pricing engine precedes checkout** — otherwise checkout gets built against CRM pricing and has to be rewritten.

---

## PHASE 0 — Exact implementation tasks

**Goal:** make the existing application safe to change, and fix the two P0 issues that are already causing harm in production. Everything here ships on the current Next.js 14 Pages Router. No App Router, no database reads, no visual change.

### 0.1 Repository and tooling baseline
- Add `README.md`: setup, env vars, architecture pointer, deploy process. None exists.
- Confirm version-control access. `git` is not on the current shell's PATH and `noro-storefront-main/` has no `.git` of its own — the repository root is the parent directory. Resolve before any branch work.
- Add `.vercelignore` excluding `_source/` (35.57 MB, zero imports).
- Add `.nvmrc` pinning Node 20.9+, which Next.js 16 will require.
- Delete the duplicated 17.24 MB MP4 (`public/images/shop/home/7f3af6cb…mp4` or the `pdp-trakice/` copy).

### 0.2 Continuous integration
- Add `.github/workflows/ci.yml`: install, `tsc --noEmit`, build, on every PR.
- Add ESLint flat config (`eslint.config.mjs`) with `eslint-config-next`. The repository has **no ESLint config at all** despite a `lint` script.
- Add Prettier or Biome for formatting, matching existing tab indentation.
- Type and lint jobs start **reporting, not blocking** — they become blocking in Phase 1 once the baseline is cleared.

### 0.3 Measure the hidden type debt
- Run `npx tsc --noEmit` and record the error count and file distribution. This number is currently unknown because `ignoreBuildErrors` has hidden it since the project began. It sizes the Phase 1 work and must be measured before Phase 1 is estimated.

### 0.4 Environment validation
- Add `src/server/env.ts` with a zod schema for `CRM_API_URL`, `NEXT_PUBLIC_CRM_API_URL`, and new `DATABASE_URL` / `STRIPE_*` placeholders. Fail fast at startup on a missing variable.
- **Remove the hardcoded production override** at `src/lib/shopApi.ts:6-9` that forces `https://crm.noro.rs/api` for any non-localhost hostname, overriding configuration.
- Update `.env.example` to match, and delete the documented-but-unused `PREVIEW_HOST`.

### 0.5 Fix P0-2 — the live production bug
Five client call sites read server-only `CRM_API_URL` and silently fall back to `http://localhost:3001/api` in the browser, so they cannot succeed in production:
`PdpProduct.tsx:660`, `PdpTrakice.tsx:91`, `LegalPages.tsx:40`, `blogs/noro-blog/index.tsx:13`, `blogs/noro-blog/[slug].tsx:19`.
- Route them through `CRM_PUBLIC_BASE` (immediate fix) or `getServerSideProps` (better, and a step toward Phase 1).
- Verify PDP pricing and legal-page copy are actually live afterward, not stale fallbacks.
- Add a temporary telemetry log on fallback usage to confirm the fix in production.

### 0.6 Fix P0-4 — sanitize remote HTML
- Add `isomorphic-dompurify` (or `sanitize-html`).
- Wrap all five `dangerouslySetInnerHTML` sites carrying CRM content with a shared `sanitizeHtml()` helper using a tag/attribute allowlist: `shop/[shop]/pages/[handle].tsx`, `shop/[shop]/collections/[collection]/products/[handle].tsx`, `shop/[shop]/blogs/noro-blog/[article].tsx`, `blogs/noro-blog/[slug].tsx`, `LegalPages.tsx`.
- Sanitize server-side where the content is already server-fetched.
- Leave the tracking-script and JSON-LD sites alone — they are hardcoded templates, not remote content.

### 0.7 Reduce P0-1 and P0-3 exposure now
Full fixes need the server boundary, but the window can be narrowed immediately:
- **Stop sending `unit_price`.** Remove it from the item payloads at `checkouts/index.tsx:31`, `shop/[shop]/checkout.tsx:23` and the abandoned-cart capture. First confirm with the CRM team that order intake recomputes prices server-side; if it does not, that is a CRM-side fix and it is urgent.
- **Add an idempotency key.** Generate a UUID per checkout attempt, send it as `Idempotency-Key`, and add a unique constraint on the CRM side. We own the CRM, so this is available now.
- **Harden the submit guard.** Replace the `busy` state check with a `useRef` lock that closes the same-tick double-click race.

### 0.8 Delete dead code
- 10 component folders: `WatchingNow`, `Comments`, `Doctor`, `Gift`, `Icons`, `Offer`, `NumberHelp`, LP `Reviews`, `Checkbox`, `RadioGroupShipping` (several are entirely commented out), plus their `.module.scss` companions.
- Unused exports: `resolveStorefront()` in `crmApi.ts`, `fpixel.js`, `tpixel.js`, `NEXT_PUBLIC_FACEBOOK_PIXEL_ID`, `NEXT_PUBLIC_TIKTOK_PIXEL_ID`.
- Fix or redirect the dead footer link `/products/noro-sleep-mask`.
- Add the missing `public/manifest.webmanifest` referenced by `_document.tsx:`, or remove the reference.

### 0.9 Provision infrastructure
- Vercel project with preview deployments; production domains `noro.rs` and `noro.eu` planned.
- Managed Postgres (Neon or Supabase) with **EU data residency**; capture the pooled connection string.
- Stripe account in test mode; confirm the entity supports the target EU countries.
- Klaviyo and n8n credentials scoped for server-side use only.
- Sentry project.

### 0.10 Sign off the P0 architecture contract
- Review this document set and record decisions on: ORM (Drizzle recommended), PSP (Stripe recommended), the market and country list for the EU launch, VAT mode per market, and the domain-to-market mapping.
- **This is a gate.** Phase 1 does not start until it closes, because Phase 1 creates the schema those decisions define.

**Phase 0 acceptance:** production no longer serves stale fallback content on PDPs or legal pages; no unsanitized remote HTML renders; no request body contains a price; every checkout carries an idempotency key; CI runs on every PR; the type-debt baseline is a known number; infrastructure exists; decisions are recorded.

---

## PHASE 1 — Exact implementation tasks

**Goal:** Next.js 16.3 on App Router, with the market kernel, the database, the CRM adapter and real type gates in place — proven end to end on one low-risk route. No commerce logic changes.

### 1.1 Upgrade to Next.js 16.3.x and React 19.2
- Node 20.9+ (16 drops Node 18). TypeScript 5.1+ minimum; consider TypeScript 7 for the ~10x faster type checking now supported by `next build`.
- Run `npx @next/codemod@canary upgrade latest`, then the two it does not include:
  `npx @next/codemod@canary next-async-request-api .` and `npx @next/codemod@canary next-lint-to-eslint-cli .`
- Turbopack is now the default; verify the SCSS pipeline builds under `sass-loader` v16's modern API.
- Address async request APIs: `params`, `searchParams`, `cookies()` and `headers()` are async-only in 16. Affects all 9 `getServerSideProps` routes and 4 `router.query` sites.
- `next/image`: `images.domains` is deprecated; the current `remotePatterns: [{hostname: '**'}]` is also too permissive and should be narrowed to real CDN hosts.
- Verify the app still builds and serves on Pages Router before adding `app/`.

### 1.2 Turn on the type gate
- Delete `typescript: { ignoreBuildErrors: true }` from `next.config.js`.
- Fix the errors measured in 0.3. Expect the concentration to be in `shopApi.ts`, `crmApi.ts`, the `/shop` pages (many of which are being deleted anyway) and `checkouts/index.tsx`.
- Note for planning: `eslint: { ignoreDuringBuilds: true }` **cannot be deleted** — the `eslint` key no longer exists in Next.js 16 config and `next lint` has been removed. It disappears with the config, and linting becomes the separate CI job from 0.2.

### 1.3 Make the gates blocking
- CI blocks on `tsc --noEmit`, ESLint, and build.
- Add `eslint-plugin-boundaries` (or `import/no-restricted-paths`) encoding the dependency direction from [E](02-target-architecture.md): `modules/` must not import `app/`, `server/` or `components/`.
- Add Vitest with a placeholder suite so the test job exists from the start.

### 1.4 App Router skeleton alongside Pages Router
App Router and Pages Router coexist per-route, so this is incremental and reversible.
- `src/app/(market)/[market]/layout.tsx` — root layout reading `market` from `next/root-params`; `<html lang>` from resolved locale.
- `error.tsx`, `not-found.tsx`, `global-error.tsx`. The application currently has **no error pages at all**.
- `app/robots.ts` and `app/sitemap.ts` (minimal; expanded in Phase 9).
- Move global SCSS imports from `_app.tsx` into the root layout.
- A client `<Providers>` component for what genuinely needs context.

### 1.5 `proxy.ts`
- Domain → market → country → locale resolution per the algorithm in [G](02-target-architecture.md).
- **Rewrite** `/:path` → `/:market/:path` so public URLs are unchanged.
- Set `x-noro-market`, `x-noro-country`, `x-noro-locale` and `x-correlation-id` headers.
- Security headers: HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.
- A matcher excluding `_next/static`, `_next/image`, `public/` assets and `/api/webhooks/*`. Without a matcher, proxy runs on every asset request.
- Redirect map for `/shop/[shop]/**` → flat equivalents (301).

### 1.6 Database and market kernel
- Drizzle + Neon serverless driver; migrations in `server/db/migrations/`; use the **pooled** endpoint.
- Create and seed `domains`, `markets`, `countries`, `locales`, `market_locales`: the RS market (RSD, VAT-inclusive, COD) and the EU market (EUR, per-country VAT, cards) with the launch country list.
- `modules/markets`: registry, resolver, typed `Market` / `Country` / `Locale`.
- Unit tests covering every branch and precedence conflict in the resolution algorithm.

### 1.7 Server infrastructure
- `server/env/{server,client}.ts` — zod-validated, `server-only` on the server module.
- `server/logging` — structured JSON logging with a PII redaction allowlist and correlation IDs.
- `server/security` — `sanitizeHtml` (promoted from 0.6), HMAC verification, rate limiting.
- Sentry wired for server and client.

### 1.8 CRM adapter
- `server/integrations/crm/` implementing the 15-endpoint surface from [A.4](01-audit-and-debt.md), one zod schema per response.
- Timeouts, bounded retries with jittered backoff, a circuit breaker on reads.
- `import 'server-only'` at the top of every file.
- Delete `lib/shopApi.ts` and `lib/crmApi.ts`, which removes the dual base-URL divergence permanently.
- Define the repository **ports** in `modules/catalog` and `modules/content` and have the CRM adapter implement them, so Phase 3's swap to Postgres is a wiring change.

### 1.9 Pilot route, end to end
`/pages/[handle]` is the proving ground: no money, low traffic, and it exercises the whole stack.
- Serve it from `app/(market)/[market]/pages/[handle]/page.tsx` as a Server Component.
- Content via `modules/content` → CRM adapter → sanitized server-side.
- `generateMetadata` replaces `next/head`; canonical derived from the request domain.
- `'use cache'` with `cacheTag('page:<handle>')` and `cacheLife('days')`.
- Delete `pages/pages/[handle].tsx`.
- **Assert:** the URL is byte-identical, the rendered output matches the `_source/rendered/pages/` capture, zero CRM calls appear in the browser network tab, and legal pages show live content rather than fallbacks.

### 1.10 Money primitives
- `modules/pricing/money.ts`: integer minor units, currency exponent from market, one `formatMoney(amountMinor, currency, locale)`, half-up rounding, and a total-reconciliation helper.
- Full unit tests including RSD and EUR.
- Not yet wired into the UI — locked in first so Phase 5 has one correct implementation to build on rather than three to reconcile.

### 1.11 Test harness
- Vitest for unit and integration, with an ephemeral Postgres service in CI running real migrations.
- Playwright against preview deployments, with a first spec asserting every legacy URL returns 200 or 301.
- Visual regression comparing the pilot route against its `_source/rendered/` capture.

**Phase 1 acceptance:** the build fails on type errors; ESLint and boundary rules block merges; `proxy.ts` resolves market from domain and rewrites without changing any public URL; RS and EU markets exist in Postgres with passing resolution tests; every CRM call is server-side and zod-validated; `/pages/[handle]` is served by App Router in production with identical URL and output; money primitives are implemented and tested; CI runs unit, integration and E2E jobs.

---

## Not in Phase 0 or Phase 1, deliberately

Listed so the boundary is explicit: no cart changes, no checkout changes, no order or payment work, no pricing migration, no PDP or collection migration, no content extraction beyond the pilot route, no i18n string extraction, no Klaviyo, no CAPI, no consent banner. Those begin at Phase 2 and are ordered by the dependency graph in [B](01-audit-and-debt.md).

**Neither phase has been executed.** This document set is the first-pass architecture deliverable only.
