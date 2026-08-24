# Noro Global Commerce — Architecture Proposal

**Status:** First pass, architecture only. No application code has been modified.
**Repository:** `noro-storefront-main`
**Date:** 2026-08-14
**Baseline verified:** Next.js 14.2.4, Pages Router, React 18.2.0, 104 TS/TSX files (9,822 lines) + 33 SCSS files (3,849 lines) = **13,671 lines of source**.

---

## Locked decisions

These four decisions were confirmed before this proposal was written. Every section below assumes them.

1. **PostgreSQL becomes the system of record.** We own the CRM. Orders, catalog and pricing migrate to Postgres progressively; `crm.noro.rs` is reduced to an operations UI and a downstream consumer fed by our event outbox.
2. **Vercel + managed Postgres (Neon/Supabase).** No long-running worker process. The event outbox is drained by scheduled cron hitting a Route Handler, plus n8n for retryable external work.
3. **COD + a real card provider are both in scope.** The EU launch needs cards/SCA, so the payment abstraction is built and at least two providers are implemented.
4. **The landing-page funnel migrates too.** LP orders and shop orders share one pricing engine, one cart service and one order service.

## Documents

| Doc | Covers |
| --- | --- |
| [01-audit-and-debt.md](01-audit-and-debt.md) | A. Current-state audit. B. Technical debt ranked P0/P1/P2. |
| [02-target-architecture.md](02-target-architecture.md) | C. Target system. D. Folder structure. E. Domain boundaries. G. Market resolution. |
| [03-data-model.md](03-data-model.md) | F. PostgreSQL model. L. Inventory strategy. |
| [04-commerce-lifecycles.md](04-commerce-lifecycles.md) | H. Cart. I. Pricing. J. Checkout/order. K. Payment abstraction. |
| [05-integrations-and-events.md](05-integrations-and-events.md) | N. Integrations. O. Outbox. P. CRM migration. Q. Shopify. R. Klaviyo. S. Analytics. |
| [06-platform.md](06-platform.md) | M. Content. T. Security. U. GDPR. V. Caching. W. SEO. X. Observability. Y. Testing. |
| [07-migration-plan.md](07-migration-plan.md) | Z. Phased plan, file-by-file disposition, Phase 0 and Phase 1 task lists. |
| [08-decisions-and-provisioning.md](08-decisions-and-provisioning.md) | Phase 0.9–0.10. Part A: settled architecture decisions. Part B: provisioning that needs account access. |
| [09-integration-audit.md](09-integration-audit.md) | Integration discovery pass: current integration inventory, capability matrix across all 15 external systems, contradictions between the owner brief and the code, the provider-by-provider unblock list, and the geography/commerce schema split those findings forced. |
| [10-commercial-resolution.md](10-commercial-resolution.md) | The commercial resolution algorithm: channel ≠ domain ≠ market, trusted versus untrusted inputs, the channel ceiling model, market-selection precedence, and the payment, pricing, VAT and OMS-route rules. Croatia worked through step by step. |
| [11-order-intake-lifecycle.md](11-order-intake-lifecycle.md) | Why `submission_received` is not `order_accepted`, the four lifecycle states, and which failures belong to the customer versus to Noro. Vocabulary for the order-intake phase; no persistence. |
| [12-order-intake-boundary.md](12-order-intake-boundary.md) | The versioned intake endpoint: per-caller trust models, the unforgeable `AuthenticatedIntakeContext`, the `order_submissions` durable inbox and its constraints, semantic idempotency, PII and retention, HTTP status semantics, and the transaction model. Dark and not a production cutover — pricing authority is still missing. |
| [13-custom-lp-integration.md](13-custom-lp-integration.md) | Integration specification for landing-page developers: the two supported topologies, HMAC signing, the request contract, `sourceReference` and idempotency, and what each response status means. |
| [15-storefront-api-and-tracking.md](15-storefront-api-and-tracking.md) | **Built and live.** The storefront API (`/api/v1/shop/*`) that removed every browser→CRM call, the pack-aware cart model (`quoted` amounts, tier stepping), the buffered tracking layer with Klaviyo onsite and first/last-touch attribution, robots/sitemap/structured data, and the end-to-end purchase suite. |
| [16-system-status.md](16-system-status.md) | **NORO SHOP — SYSTEM STATUS.** The audit-and-completion report: checkpoint log, architecture as built, route table, ecommerce/CRM/admin/tracking/attribution status, integrations, environment variables, files changed, remaining blockers by severity, final verification. Its operational companion is [`../deployment-checklist.md`](../deployment-checklist.md): variables per environment, the pre-deploy gate and the post-deploy CRM probe. |
| [14-crm-current-state.md](14-crm-current-state.md) | **Read from CRM source, and it supersedes the CRM sections of 09.** What the CRM actually owns: its two databases, the two *separate* pricing implementations (shop `priceShopCart` versus landing-page `processOrder`), the `unit_price × quantity ≠ pack total` defect in `order_items`, the absence of order-intake idempotency, per-provider OMS capability, and the security findings. Ends with the anti-corruption layer this repository gained and the guard each part of it exists for. |

---

## Executive summary

The frontend is worth keeping. The commerce architecture is not, and one finding makes that urgent.

### The finding that sets the priority

`src/pages/checkouts/index.tsx` builds order line items in the browser including the price, and posts them straight to the CRM:

```31:31:src/pages/checkouts/index.tsx
	const items = cart.lines.map(l => ({handle: l.handle, variant_id: l.variantId || null, qty: l.qty, unit_price: l.unitPrice}));
```

That array goes to `POST https://crm.noro.rs/api/public/storefront/orders` with no server hop, no authentication and no idempotency key. Anyone can set `unit_price` to `1`. The same payload shape is used by `src/pages/shop/[shop]/checkout.tsx` and by the abandoned-cart capture.

The correct pattern already exists elsewhere in the same codebase. The cart drawer's repricing call deliberately omits prices, and the landing-page form sends only a `tier_index`. So the fix is to make the whole system behave the way two thirds of it already does.

### Three architectures, not two

The brief identified two overlapping storefronts. There are three:

| System | Routes | Size | Data fetching | Status |
| --- | --- | --- | --- | --- |
| Flat Shopify-compatible storefront | `/`, `/collections/shop`, `/pages/*`, `/blogs/noro-blog/*`, `/checkouts` | `components/noro/` — 3,420 lines | Almost entirely client-side `useEffect` | Canonical. All navigation links here. |
| Multi-shop scaffold | `/shop/[shop]/...` | `components/shop/` — 215 lines | 8 routes on `getServerSideProps` | Zero inbound links from navigation. Prototype. |
| Landing-page funnel | `/[slug]` | `components/modules/` — 4,179 lines | `getServerSideProps` | Live, drives paid traffic, own tier pricing and order path. |

The funnel is the largest single component tree in the repository and the brief did not mention it. It is also the only system that already does pricing correctly. Its ordering pattern should become the model for the whole platform rather than being treated as a legacy branch.

### A live production bug

Five client components call `shopProduct`, `shopPage` and `shopBlog`, which read `process.env.CRM_API_URL`. That variable is not `NEXT_PUBLIC_`, so in the browser bundle it is undefined and falls back to `http://localhost:3001/api`. These fetches cannot succeed in production; the pages only appear to work because each has static fallback content. Affected: `PdpProduct.tsx:660`, `PdpTrakice.tsx:91`, `LegalPages.tsx:40`, `blogs/noro-blog/index.tsx:13`, `blogs/noro-blog/[slug].tsx:19`.

This means some PDP pricing and all legal-page copy are silently served from stale hardcoded fallbacks today.

### What the migration actually is

Not a rewrite. The visual layer is custom React with styled-jsx and SCSS, both of which work unchanged in the App Router. The 35.6 MB `_source/` reference library is never imported by application code and does not ship. The real work is three things:

1. **Insert a server boundary.** Today the browser talks to the CRM. Everything else follows from fixing that.
2. **Collapse three architectures into one** while preserving every public URL.
3. **Move money, cart and market from the client to the server**, with Postgres underneath.

### Next.js 16.3 specifics that shape the design

Verified against the 16.3 release (published 2026-08-03) and the 16.3.1 documentation:

- **`middleware.ts` is now `proxy.ts`.** Market resolution belongs there.
- **`next/root-params`** (new in 16.3.0) gives any Server Component access to root-level segments without prop drilling — ideal for market/locale, but it requires a dynamic segment *before* the root layout. Section G resolves this against the requirement to keep bare URLs like `/collections/shop`.
- **`next lint` has been removed** and the `eslint` key in `next.config.js` no longer exists. The requested removal of `eslint: { ignoreDuringBuilds: true }` therefore is not a config edit but a move to ESLint flat config run as a CI gate.
- **Async request APIs are mandatory.** `params`, `searchParams`, `cookies()` and `headers()` are async-only; the synchronous compatibility window closed in 16.0.
- **`revalidateTag` now requires a `cacheLife` profile argument.** New `updateTag` and `refresh` APIs change how post-mutation invalidation is written.
- **`after()`** works in Server Components, Server Functions, Route Handlers and Proxy, backed by Vercel `waitUntil`. This is what makes an outbox viable without a long-running worker.

### Sequencing principle

Phase 0 and Phase 1 deliberately contain **no commerce features**. They establish the server boundary, the type gates and the market kernel. Building the cart engine before the market kernel exists would bake `market_code: 'RS'` into the new architecture the same way it is baked into the current one — the specific outcome this migration exists to prevent.

## Amendments from building Phase 1

Two design decisions in the documents below did not survive contact with the framework. Both are recorded here because the next phase will read the originals and should know what changed and why. Both are reversible, and both are annotated at the code that implements them.

**The market travels as a request header, not as a root URL segment.** Section G (and [02-target-architecture.md](02-target-architecture.md)) specify `app/(market)/[market]/…` read through `next/root-params`, with `proxy.ts` rewriting `/pages/x` to `/rs/pages/x` so no public URL changes. A root dynamic segment in the App Router cannot coexist with the one the Pages Router already has — `src/pages/[slug].tsx`, the landing-page funnel — because Next.js permits only one name per dynamic path position. With both present, *every* route in the application returns 500, not just the migrated ones: `You cannot use different slug names for the same dynamic path ('slug' !== 'market')`. The proxy now resolves the market once and forwards it as `x-noro-market`; `@/modules/markets/request` reads it back. The cost is that the storefront frame cannot be prerendered per market. When the funnel moves to the App Router, the root segment becomes available and that one module is what changes.

**`cacheComponents` is off, so `use cache` is `unstable_cache` for now.** [06-platform.md](06-platform.md) standardises the caching table on `'use cache'` with `cacheTag` and `cacheLife`. Enabling it makes every App Router response streamed, and Next.js documents that streamed responses return 200 — measured, not assumed: with it on, a missing page rendered the not-found UI under a 200, and a page whose CRM read threw did the same. A soft 404 is partly mitigated by the framework's injected `noindex`; a 500 served as 200 is not mitigated at all and is invisible to every status-code alert. Tag-invalidated caching, which is the capability the architecture needs, works through `unstable_cache`. Tracked upstream as vercel/next.js#93253 and #87041; see the note in `next.config.ts`.

Start at [01-audit-and-debt.md](01-audit-and-debt.md).
