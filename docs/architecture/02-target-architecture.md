# C. Target system · D. Structure · E. Domain boundaries · G. Market resolution

[← Audit](01-audit-and-debt.md) · [Next: Data model →](03-data-model.md)

---

## C. Target system

One Next.js 16.3 application. One deployable. A modular monolith with enforced internal boundaries.

```mermaid
graph TD
    Browser[Browser]
    Browser --> Proxy["proxy.ts - market resolution, rewrite, redirects"]
    Proxy --> Storefront

    subgraph Storefront [Storefront - App Router]
        RSC[Server Components]
        SA[Server Actions]
        RH[Route Handlers - webhooks and public API]
    end

    Storefront --> Domain

    subgraph Domain [Commerce domain modules]
        M[markets]
        C[catalog]
        P[pricing]
        CA[cart]
        CO[checkout]
        O[orders]
        CU[customers]
        PR[promotions]
        SH[shipping]
        PA[payments]
        CN[content]
        TR[tracking]
        CS[consent]
    end

    Domain --> Ports["Repository and adapter ports - interfaces only"]
    Ports --> PG[(PostgreSQL)]
    Ports --> Outbox[(event_outbox)]
    Ports --> Adapters

    subgraph Adapters [Integration adapters]
        CRM[Noro CRM]
        Shopify[Shopify]
        Klaviyo[Klaviyo]
        Meta[Meta CAPI]
        TikTok[TikTok Events]
        Google[Google]
        Stripe[Payment PSP]
        Courier[Courier]
        N8N[n8n]
    end

    Cron["Vercel Cron"] --> Drain["/api/internal/outbox/drain"]
    Drain --> Outbox
    Drain --> Adapters
```

Two rules make this architecture hold:

**Rule 1 — The browser never names an external system.** It calls our Server Actions and Route Handlers. Whether inventory comes from Postgres, Shopify or the CRM is invisible to it and can change without touching a component.

**Rule 2 — Money is only ever calculated in `modules/pricing`.** No component, no adapter and no Route Handler computes an amount. Anything that needs a total asks the pricing service.

### Why a modular monolith on Vercel

Separate services would each need their own deployment, their own view of the cart, and a network hop inside the checkout critical path. With Server Components the domain layer is already an in-process function call from the render, so a monolith is both simpler and faster. The boundaries that matter — domain does not know about HTTP, storefront does not know about SQL — are enforced by module structure, dependency lint rules and `server-only` imports, not by network partitions.

### Serverless constraints this design accepts

Vercel plus managed Postgres means: no long-lived process, so no in-process queue consumer; short function lifetimes, so no long transactions; and per-invocation isolation, so connection pooling must be external (Neon's pooled endpoint or Supabase's pgBouncer). Consequences, applied throughout:

- The outbox is drained by **Vercel Cron → Route Handler**, and long or retry-heavy work is handed to **n8n**. Nothing depends on a resident worker.
- `after()` is used for post-response work (attribution writes, analytics dispatch, outbox nudges), backed by Vercel's `waitUntil`.
- Order creation is **one short transaction** that writes the order and its outbox rows together, then returns. External calls happen later, never inline.

---

## D. Application structure

```text
noro-storefront/
├── src/
│   ├── app/
│   │   ├── (market)/[market]/            # internal segment, never in a public URL
│   │   │   ├── layout.tsx                # root layout; reads market via next/root-params
│   │   │   ├── page.tsx                  # /
│   │   │   ├── collections/[collection]/
│   │   │   │   ├── page.tsx
│   │   │   │   └── products/[handle]/page.tsx
│   │   │   ├── pages/[handle]/page.tsx
│   │   │   ├── blogs/[blog]/
│   │   │   │   ├── page.tsx
│   │   │   │   └── [slug]/page.tsx
│   │   │   ├── lp/[slug]/page.tsx        # landing-page funnel
│   │   │   ├── (checkout)/
│   │   │   │   ├── checkouts/page.tsx
│   │   │   │   └── thank-you/page.tsx
│   │   │   ├── opengraph-image.tsx
│   │   │   ├── error.tsx
│   │   │   └── not-found.tsx
│   │   ├── api/
│   │   │   ├── webhooks/{payments,klaviyo,shopify,courier,crm}/route.ts
│   │   │   └── internal/outbox/drain/route.ts   # cron target, secret-authenticated
│   │   ├── robots.ts
│   │   ├── sitemap.ts
│   │   └── global-error.tsx
│   │
│   ├── modules/                          # commerce domain — no HTTP, no SQL, no React
│   │   ├── markets/    { resolve, registry, types }
│   │   ├── catalog/    { products, variants, collections, availability }
│   │   ├── pricing/    { engine, tiers, bundles, vat, money }
│   │   ├── cart/       { service, lines, session }
│   │   ├── promotions/ { coupons, rules }
│   │   ├── shipping/   { zones, methods, quotes }
│   │   ├── checkout/   { session, validation }
│   │   ├── orders/     { create, state-machine, idempotency }
│   │   ├── payments/   { provider port, intents, cod, psp }
│   │   ├── customers/  { identity, addresses, consents }
│   │   ├── content/    { pages, posts, blocks, sanitize }
│   │   ├── tracking/   { events, attribution }
│   │   └── consent/    { policy, gating }
│   │
│   ├── server/                           # infrastructure — imports 'server-only'
│   │   ├── db/         { client, schema/, migrations/, repositories/ }
│   │   ├── env/        { server.ts, client.ts }   # zod-validated
│   │   ├── security/   { csrf, ratelimit, hmac, sanitize-html }
│   │   ├── logging/    { logger, redact }
│   │   ├── outbox/     { enqueue, drain, handlers/ }
│   │   └── integrations/{crm,shopify,klaviyo,meta,tiktok,google,payments,courier,n8n}/
│   │
│   ├── components/
│   │   ├── commerce/   # cart drawer, buy box, price display, checkout form
│   │   ├── sections/   # homepage and PDP sections (from components/noro/sections)
│   │   ├── layout/     # header, footer, nav
│   │   └── ui/         # primitives
│   │
│   ├── styles/
│   └── proxy.ts
├── docs/architecture/
├── tests/{unit,integration,e2e}/
└── _source/                              # reference only, excluded from deploy
```

### Enforced dependency direction

```text
app/  →  modules/  →  ports (interfaces)
                          ↑
                     server/  (implements ports)
```

- `modules/` may **not** import from `app/`, `server/` or `components/`. It imports its own types and other modules' public APIs only.
- `modules/` defines the interfaces; `server/` provides the implementations, wired at the composition root.
- `server/` files begin with `import 'server-only'` so a client component importing one fails at build time.
- Enforced mechanically by an `eslint-plugin-boundaries` (or `import/no-restricted-paths`) rule in CI, not by convention.

This is what allows a repository to swap from `CrmProductRepository` to `PostgresProductRepository` without touching a single PDP component.

---

## E. Domain boundaries

| Module | Owns | Must not |
| --- | --- | --- |
| `markets` | Domain→market→country→locale resolution, currency, VAT profile, enabled payment/shipping methods | Know about products or carts |
| `catalog` | Products, variants, media, collections, per-market availability | Compute prices |
| `pricing` | **Every monetary calculation**: base price, tiers, bundles, coupons, VAT, shipping cost, totals | Persist carts or orders |
| `cart` | Server cart lifecycle, line mutation, cart→market binding | Compute money (delegates to `pricing`) |
| `promotions` | Coupon and promotion definitions plus eligibility rules | Apply discounts itself (returns rules to `pricing`) |
| `shipping` | Zones, methods, eligibility, delivery estimates | Decide free-shipping thresholds (a `pricing` rule) |
| `checkout` | Checkout session, address and contact validation, step state | Create orders |
| `orders` | Order transaction, state machine, idempotency, order numbers | Call external systems (emits events) |
| `payments` | Provider-agnostic intent lifecycle, capture, refund, webhook reconciliation | Know which PSP (adapter's job) |
| `customers` | Identity, addresses, consent records | Marketing logic |
| `content` | Pages, posts, structured blocks, HTML sanitization | Fetch from a named CMS |
| `tracking` | Event definitions, attribution capture, event IDs for deduplication | Talk to Meta/TikTok/Google |
| `consent` | Consent state and gating decisions | Fire tags |

**The single most important boundary:** `pricing` is the only module that produces an amount. `cart`, `checkout` and `orders` all call into it. Today the equivalent logic is spread across at least 18 files including 12 components — that is what makes client-side price tampering possible in the first place.

---

## G. Domain → Market → Country → Locale resolution

### The model

```text
Store (Noro)
 └── Domain        noro.rs, noro.eu, noro.de …
      └── Market   RS, EU        (currency, VAT model, price list, payment/shipping methods)
           └── Country  RS | DE | AT | HR | SI | IT | FR …  (VAT rate, shipping zone, availability)
                └── Locale  sr-RS | de-DE | en-EU …          (language and formatting only)
```

Four separate entities. As the brief correctly states: `product != market`, `market != country`, `country != language`. A German customer and an Austrian customer share the EU market, the EUR currency and the German locale but differ in VAT rate and shipping zone — which is exactly why country cannot be folded into market, and why `noro-drops-de` must never exist as a distinct product.

### The URL problem, and how `next/root-params` resolves it

`next/root-params` is the right tool: it lets any Server Component read the market without prop drilling, and it keys `use cache` entries by market automatically. But it requires a dynamic segment **before** the root layout — meaning `/rs/collections/shop`, which would break every existing URL and all accumulated SEO equity.

The resolution is that `proxy.ts` **rewrites** rather than redirects. A rewrite is invisible to the browser, the address bar and search engines:

```text
Public URL                          Internal route
noro.rs/collections/shop        →   /rs/collections/shop
noro.eu/de/collections/shop     →   /eu/collections/shop      (locale from path)
noro.eu/collections/shop        →   /eu/collections/shop      (locale from market default)
```

Public URLs are preserved exactly. Internally every route lives under `app/(market)/[market]/`, so `market` is a root param available everywhere via `import { market } from 'next/root-params'`.

### Resolution algorithm

Runs in `proxy.ts` on every non-asset request.

```mermaid
graph TD
    Req[Incoming request] --> Asset{Static asset or webhook?}
    Asset -->|yes| Skip[Skip proxy]
    Asset -->|no| Cookie{noro_market cookie set<br/>and valid for this domain?}
    Cookie -->|yes| UseCookie[Use cookie market]
    Cookie -->|no| Host[Look up host in domain registry]
    Host --> Found{Domain mapped?}
    Found -->|yes| UseDomain[Use domain default market]
    Found -->|no| Fallback[Use platform default market]
    UseCookie --> Locale
    UseDomain --> Locale
    Fallback --> Locale
    Locale[Resolve locale: path prefix, then cookie,<br/>then Accept-Language within market, then market default] --> Country
    Country[Resolve country: cookie, else market default country] --> Rewrite
    Rewrite["Rewrite to /:market/:rest and set<br/>x-noro-market, x-noro-country, x-noro-locale headers"] --> Render
```

Precedence is deliberate and ordered by explicitness:

1. **Explicit user choice** (`noro_market` / `noro_country` cookie) — always wins, so a Croatian visitor on `noro.eu` who selects Croatia stays on Croatia.
2. **Domain** — `noro.rs` implies the RS market. This is the primary signal and the only one search-engine crawlers see.
3. **Path locale prefix** — sets locale only, never market.
4. **`Accept-Language`** — narrows locale within the already-chosen market. Never changes market.
5. **Platform default.**

Deliberately excluded: **IP geolocation does not select a market.** It may *suggest* one via a dismissible banner. Geo-switching a crawler or a returning customer silently is how stores end up with the wrong currency indexed and abandoned carts in the wrong VAT regime.

### Where market authority lives, and a critical constraint

`next/root-params` **cannot be used in Server Actions, Route Handlers or `unstable_cache`**. Since every cart and order mutation is a Server Action, market cannot come from root params on the write path. The split:

| Context | Market source |
| --- | --- |
| Server Components, `generateMetadata`, `use cache` functions | `await market()` from `next/root-params` |
| Server Actions, Route Handlers | `cart.market_id` from the server cart, resolved via the `noro_cart` cookie |
| Client Components | Props from a server parent, or a `MarketProvider` hydrated once |

The consequence is a rule worth stating explicitly: **the cart row is the authority for market on any write.** A cart is bound to exactly one market and country at creation. If a visitor switches market, the cart is re-quoted — prices, VAT, shipping and availability all change, and lines unavailable in the new market are removed with an explicit notice. This is also what makes the pricing engine safe: it never has to guess which market an amount belongs to.

### Retiring the RS hardcoding

The ~60 blocking call sites collapse to three access patterns:

```ts
// Server Component
import { market } from 'next/root-params'
const m = await getMarket(await market())

// Server Action / Route Handler
const cart = await cartService.current()   // cart.marketId is authoritative

// Client Component
const { currency, country } = useMarket()  // from MarketProvider
```

`const SLUG = 'noro-rs', MARKET = 'RS'` and every `?slug=noro-rs&market=RS` query string disappear. The `/shop/[shop]/` tree, whose only real capability was accepting a market parameter, becomes redundant because market is now resolved for every route.

Continue to [03-data-model.md](03-data-model.md).
