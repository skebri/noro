# M. Content · T. Security · U. GDPR · V. Caching · W. SEO · X. Observability · Y. Testing

[← Integrations](05-integrations-and-events.md) · [Next: Migration plan →](07-migration-plan.md)

---

## M. Content and CMS strategy

### Current state

Content is spread across four incompatible mechanisms:

| Mechanism | Location | Volume |
| --- | --- | --- |
| Static TypeScript | `lib/constants.ts`, `homeContent.ts`, `products.ts`, 8 × `pdp*Content.ts`, `blog.ts`, `shopListaContent.ts` | ~2,100 lines |
| Hardcoded JSX | `CmsPages.tsx` (5 pages), `LegalPages.tsx` (6 pages) | ~390 lines |
| Remote HTML | CRM `body_html`, injected unsanitized | 5 call sites |
| Reference captures | `_source/rendered/`, `_source/gempages/` | 35.6 MB, unused |

Three CMS pages referenced in `_source/MAP.md` (`uputstvo-za-upotrebu`, `uputstvo-za-upotrebu-mouthtape`, `uputstvo-drops`) have no implementation and render a placeholder.

### Target: structured content in Postgres

`pages`, `blog_posts` and `content_entries` keyed by `(key, market_id, locale_id)` with market-null fallback. Resolution order: exact market + locale → market + fallback locale → market-null + locale → market-null + default locale.

`blocks JSONB` holds a typed, discriminated block union — the same shape as the existing `ExtraSection` union in `products.ts` (`twocol` / `steps` / `whygrid` / `ingredients` / `pills` / `imgpair`), which is already a reasonable schema and should be preserved rather than reinvented. Each block type maps to a Server Component.

`body_html` remains alongside `blocks` so legacy CRM HTML can be carried over sanitized while structured authoring is adopted incrementally.

### HTML sanitization, non-negotiable

All five injection sites are sanitized **on write and on read**, server-side, using an allowlist (`sanitize-html` or `isomorphic-dompurify`): permitted tags and attributes only, no `<script>`, no `on*` handlers, no `javascript:` URLs, no inline `style` beyond a safe subset, `rel="noopener noreferrer"` forced on external links. Sanitizing on the server rather than the client means the guarantee does not depend on where the content is rendered.

Copy extraction: catalog and content tables reference `*_key` columns resolved through `translations`. The ~900–1,200 hardcoded Serbian strings move out of components in tranches, not in one pass — checkout and PDP first, because those are the pages the EU launch needs.

---

## T. Security model

| Control | Implementation |
| --- | --- |
| Server boundary | No browser call reaches the CRM, Postgres or any privileged API. Closes P0-5. |
| Secrets | `server/env/server.ts` validated with zod, `import 'server-only'`. `NEXT_PUBLIC_*` limited to genuinely public values. No hardcoded `https://crm.noro.rs/api` fallback. |
| Price integrity | Server re-prices inside order creation. Client amounts are never read. Closes P0-1. |
| Idempotency | Unique index on `orders.idempotency_key` and `payments.idempotency_key`. Closes P0-3. |
| XSS | Server-side allowlist sanitization; CSP with nonces; no inline pixel scripts. Closes P0-4. |
| CSRF | Server Actions carry framework protection. Route Handlers verify `Origin` plus a double-submit token. |
| Webhook auth | HMAC signature verification on raw body before parsing, replay window enforced, `UNIQUE (provider, provider_event_id)`. |
| Internal endpoints | `/api/internal/*` requires a shared secret header and is excluded from public routing. |
| Rate limiting | Per-IP and per-cart on cart mutations, coupon attempts, order submission, contact forms. Coupon brute-forcing is currently unbounded. |
| Bot defence | Keep the existing `companyName` honeypot; add a challenge on the order endpoint. |
| Cookies | `HttpOnly`, `Secure`, `SameSite=Lax`, signed. Cart token opaque and unguessable. |
| PII in logs | Structured logging with a redaction allowlist. Email, phone, address and payment payloads never logged raw. |
| Headers | HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, frame-ancestors, set in `proxy.ts`. |
| PCI | Provider-hosted card fields only. Card data never reaches our server. SAQ-A scope. |
| Dependencies | Lockfile audit in CI; Dependabot or Renovate. |

### Type and lint gates

The requested removal of build-error suppression works differently on Next.js 16, and this matters for planning:

- `typescript: { ignoreBuildErrors: true }` is deleted from `next.config.js`. Type errors then fail the build.
- `eslint: { ignoreDuringBuilds: true }` **cannot** be deleted, because the `eslint` key no longer exists in Next.js 16 config, and `next lint` has been removed. `next build` does not lint at all any more.
- Therefore linting becomes an explicit CI job running ESLint flat config directly. A codemod exists: `npx @next/codemod@canary next-lint-to-eslint-cli .`

Required CI gates, all blocking: `tsc --noEmit`, ESLint, unit tests, integration tests, build, and E2E purchase flow on preview deployments.

---

## U. GDPR, consent and retention

Serving Germany, Austria, Italy and France makes this a launch requirement, not a follow-up. The current app has no consent mechanism at all while loading Meta, TikTok and GA4 unconditionally — non-compliant for EU traffic today.

### Consent

- Prior opt-in for analytics and advertising cookies in EU countries; no non-essential tag before a decision.
- Granular purposes: `functional`, `analytics`, `marketing`, `ads`.
- Every decision appended to `customer_consents` with `policy_version`, `source`, hashed IP and user agent, and timestamps. Append-only, because the obligation is to prove the state at a past moment.
- Withdrawal is as easy as granting, and propagates through `ConsentChanged` to Klaviyo and the ad platforms.
- Consent state is enforced in the **outbox handlers**, so the server path cannot leak data the customer refused.

### Data subject rights

| Right | Implementation |
| --- | --- |
| Access / portability | Export job assembling customer, orders, addresses, consents from Postgres. |
| Erasure | Anonymise `customers` and `customer_addresses`; **retain orders** with pseudonymised references, since tax law requires the transaction record. Propagate erasure downstream via the outbox. |
| Rectification | Ops UI writes to Postgres, propagates via the outbox. |
| Objection | Consent revocation stops all marketing processing. |

### Retention

| Data | Period | Basis |
| --- | --- | --- |
| Orders, payments, invoices | 7–10 years per jurisdiction | Legal obligation |
| Customer profile | Until erasure or inactivity threshold | Contract / consent |
| Active carts | 30 days | Legitimate interest |
| Abandoned carts | 90 days | Consent-dependent |
| Attribution sessions | 90 days, then aggregate | Consent |
| `commerce_events` | 24 months | Analytics |
| `webhook_events` raw payloads | 90 days | Reconciliation |
| Application logs | 30 days | Operations |

Retention is enforced by scheduled jobs, not policy documents. Data processing agreements are needed with each processor (Vercel, Neon/Supabase, Stripe, Klaviyo, Meta, TikTok, Google, courier), and EU data residency should be selected for Postgres.

---

## V. Caching and revalidation

Next.js 16 is dynamic by default with no implicit caching, so caching is opt-in and deliberate.

| Data | Strategy | Tags |
| --- | --- | --- |
| Product / variant / price | `'use cache'` + `cacheLife('hours')` | `product:<handle>`, `pricing:<variantId>` |
| Collection listings | `'use cache'` + `cacheLife('hours')` | `collection:<handle>` |
| Content pages / blog | `'use cache'` + `cacheLife('days')` | `page:<handle>`, `post:<slug>` |
| Market / country / locale config | `'use cache'` + `cacheLife('days')` | `market:<code>` |
| Navigation, footer | `'use cache'` + `cacheLife('days')` | `nav:<market>` |
| Cart and totals | **Never cached** | — |
| Checkout, order, thank-you | **Never cached** | — |
| Inventory | `cacheLife('minutes')` or uncached when enforcing | `inventory:<variantId>` |

Because `next/root-params` getters participate in the cache key, one cached function serves every market with no cross-market leakage and no manual key composition.

Invalidation notes specific to Next.js 16:

- `revalidateTag(tag, profile)` **requires the second argument**; the single-argument form is a type error.
- `updateTag` and `refresh` are the new post-mutation primitives and are the right choice after a Server Action, since they refresh the current render rather than only marking the tag stale.
- Cart mutations use `revalidateTag('cart:<id>', 'seconds')`; price changes use `revalidateTag('pricing:<id>', 'hours')`.

Partial Prerendering suits PDPs well: a static shell of images and copy with the buy box and stock state streaming in via `Suspense`. Anything reading `cookies()` — cart badge, market banner — must sit inside `Suspense` so the shell stays prerenderable.

---

## W. SEO and redirects

SEO equity is the main asset at risk in this migration, and the current state gives room to improve: no sitemap, no `robots.txt`, one hardcoded canonical, and structured data only on landing pages.

### URL preservation

Every public URL is preserved exactly. The internal `[market]` segment is introduced by a **rewrite**, never a redirect, so it is invisible to crawlers.

| Public URL | Status |
| --- | --- |
| `/` | Preserved |
| `/collections/shop` | Preserved |
| `/collections/shop/products/[handle]` | Preserved |
| `/pages/[handle]` | Preserved |
| `/blogs/noro-blog` | Preserved |
| `/blogs/noro-blog/[slug]` | Preserved |
| `/checkouts`, `/checkouts/thank-you` | Preserved |
| `/thank-you` | Preserved |
| `/[slug]` (landing pages) | Preserved |
| `/shop/[shop]/**` | **301 → flat equivalent** |
| `/products/noro-sleep-mask` | Fix the dead footer link or add a 301 |

The `/shop/[shop]/**` tree has no inbound links from navigation and no organic equity worth preserving, so a 301 to the flat equivalent is safe. A permanent redirect map lives in `proxy.ts` with a test asserting every legacy path resolves to 200 or 301, never 404.

### Additions

- `app/sitemap.ts` — generated per domain from the database, only published and market-available entities.
- `app/robots.ts` — per-domain, with the sitemap reference. Checkout and thank-you disallowed.
- **Canonicals** derived from the request domain, replacing the hardcoded `https://noro.rs/collections/shop`.
- **`hreflang`** across domains and locales with `x-default`. Currently absent, and required the moment a second market exists.
- **Structured data** via `generateMetadata` and JSON-LD: `Product` with `offers`, real `availability` from inventory, and `AggregateRating`; `BreadcrumbList`; `Organization`; `Article` on blog posts; `FAQPage` where FAQs exist. Shop PDPs have none today.
- **`noindex`** on checkout, thank-you and cart.
- **OG images** via `opengraph-image.tsx` per route.

---

## X. Observability

Currently a single `logger.ts` gated on `NODE_ENV`. No error tracking, no metrics, no tracing.

| Layer | Approach |
| --- | --- |
| Structured logging | JSON with `correlationId`, `cartId`, `orderId`, `market`, `route`. Redaction allowlist for PII. |
| Correlation | ID generated in `proxy.ts`, propagated through domain calls, outbox rows and outbound integration calls. |
| Error tracking | Sentry with source maps, server and client, release-tagged. |
| Business metrics | Orders, revenue by market, conversion by step, cart abandonment, coupon usage. |
| Technical metrics | Route latency (p50/p95/p99), DB pool saturation, slow queries, integration latency and error rates, cache hit ratio. |
| **Outbox health** | Depth, oldest unprocessed age, dead-letter count, per-handler failure rate. |
| Web vitals | LCP, INP, CLS per route via Vercel Analytics. |
| Audit trail | `order_events` and `inventory_moves` are append-only and queryable. |

Alerts worth waking someone for: order creation failure rate above threshold, payment webhook failures, outbox oldest-unprocessed age exceeding an SLA, dead-letter growth, DB connection exhaustion, and a drop in order rate versus the trailing baseline. That last one catches silent failures — like the current localhost bug — that no error rate would reveal.

---

## Y. Testing strategy

There is currently no test of any kind, no test runner, no ESLint config and no CI. For an application that will take card payments across multiple VAT jurisdictions, the pricing engine alone justifies the investment.

### Unit — Vitest

Priority is the code where a bug silently costs money:

- **Pricing engine.** Tier boundaries, bundle explosion, coupon kinds, stacking and priority, free-shipping thresholds, VAT inclusive vs exclusive, per-country rates, and rounding reconciliation. Property-based tests asserting that line totals always sum to the cart total, in every currency.
- **Money.** Minor-unit arithmetic, currency exponents, formatting per locale.
- **Market resolution.** Every branch of the algorithm in [G](02-target-architecture.md), including precedence conflicts.
- **Order state machine.** Legal and illegal transitions.
- **Adapter schemas.** Malformed, partial and hostile CRM/PSP responses.
- **Sanitizer.** A corpus of XSS payloads against the allowlist.

### Integration — Vitest + ephemeral Postgres

Real database, real migrations, no mocks at the repository layer:

- Cart mutation → repricing → persisted snapshot.
- Order creation transaction: correct rows, correct outbox rows, atomic rollback on failure.
- **Idempotency: the same key twice yields one order.** Concurrent submissions race safely.
- Inventory decrement under concurrency.
- Outbox claiming with `SKIP LOCKED` under parallel drains.
- Webhook deduplication and signature rejection.

### E2E — Playwright

Against a preview deployment, per market:

- Full purchase: home → PDP → add to cart → checkout → order → thank-you, asserting the order in the database.
- COD in RS and card with 3DS in the EU (PSP test mode).
- Coupons, quantity tiers and bundles reflected in the final total.
- Market switching re-quotes the cart correctly.
- Cart survives reload and a new browser session.
- **Double-click submit creates exactly one order.**
- Every legacy URL returns 200 or 301.
- Consent banner gates tag loading.

### Non-functional

Visual regression against `_source/rendered/` captures for parity during migration; Lighthouse budgets in CI; `axe` accessibility checks on the checkout path; and a load test of the pricing and cart endpoints before the EU launch.

Continue to [07-migration-plan.md](07-migration-plan.md).
