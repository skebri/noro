# 14. CRM current state and the compatibility layer

Supersedes the CRM sections of [09-integration-audit.md](./09-integration-audit.md), which was
written without CRM source. Where the two disagree, this document wins: it is read from
`noro-crm-main`, and every claim below cites a file and a function.

The CRM was audited read-only. No CRM file was modified.

---

## A. Commerce architecture

The CRM is an Express 5 + React 19 monolith. Its commerce surface is the "Storefront" module,
which is a **separate subsystem** from the retail/finance/affiliate CRM proper — different
databases, different tables, different conventions.

```text
Browser (noro.rs, LP domains)
  └── GET/POST /api/public/storefront/*        server/routes/storefront-public.js   (no auth)
        ├── shop reads      → storefront.db  (better-sqlite3)
        ├── shop pricing    → priceShopCart()          ─┐
        ├── shop orders     → processShopOrder()  ──────┤ server/storefront/order-intake.js
        └── LP orders       → processOrder()      ──────┘
                                    │
                                    └── createOrder()   server/storefront/orders-service.js
                                            └── noro_orders (PostgreSQL)
                                                    │
                        setInterval schedulers ──────┤
                          oms-retry.js   (5 min)     │
                          status-sync.js (15 min)    │
                                    └── oms/index.js router → TOPOMS | Trackify | EcomSoft
```

Two facts about this diagram matter more than the rest.

**Order creation is not synchronous with fulfilment.** `POST /orders` persists and returns.
`oms-retry.js` picks the order up **after `OMS_SEND_DELAY_MIN` (default 10 minutes)** — the
"delayed first send" that keeps the thank-you upsell window open. Both schedulers are
`setInterval`, started in `server/index.js` inside `app.listen`, so they run **once per
process**. Any horizontal scaling of the CRM duplicates every OMS send.

**There are two pricing implementations, not one.** See E and F.

---

## B. Databases and ownership

| Database | Engine | Commerce role | Authoritative for | New shop needs direct access |
|---|---|---|---|---|
| `storefront.db` | SQLite (WAL) | Commerce **configuration** | markets, catalog, prices, tiers, bundles, coupons, LPs, shops, CMS, tracking config, OMS routes **and OMS API keys** | **No** |
| `noro_orders` | PostgreSQL | Commerce **operations** | customers, orders, order items, status history, OMS send log, coupon usage, abandoned carts | **No** |
| `crm.db` | SQLite (WAL) | Not storefront | users/auth, retail wholesale, finance, inventory, `countries.Country_VAT` (an **analytics divisor**, unrelated to storefront tax) | No |
| `notion.db` | SQLite | None | internal tasks | No |
| `affiliate.db` | SQLite | Adjacent | influencers, `affiliate_settings.apify_api_key` | No |

`storefront.db` and `noro_orders` are joined only by convention: `coupon_usages.coupon_id` in
Postgres refers to a SQLite row with no constraint, and `oms_routes` is looked up by
`markets.country_code` matching `orders.market_code` as a string.

Both are created idempotently at require-time. `orders-pg.js` swallows a failed init
(`initPromise.catch`), so a Postgres outage disables order features while the CRM keeps serving.

---

## C. `storefront.db` capability map

| Table | Semantics | Duplicates in new kernel | Classification |
|---|---|---|---|
| `markets` | 9 rows: `RS BIH MNE MK HR SI BG AL KS`. `currency`, `shipping_fee` (REAL), `free_shipping_threshold` (REAL), `cod_enabled`, `vat_rate` (REAL, **dead**), `status` | `markets` + `market_countries` | MIGRATE LATER |
| `products` | `handle`, `name`, `type` (`simple`\|`bundle`), `status`. **No SKU, no price** | catalog | MIGRATE LATER |
| `product_variants` | `variant_name`, `attributes` JSON | catalog | MIGRATE LATER |
| `product_markets` | The price/SKU table. `UNIQUE(product_id, variant_id, market_id)`, `sku`, `sell_price`, `compare_at_price`, `cost_price`, `supplier_*`, `available` | price list | MIGRATE LATER |
| `bundle_items` | bundle → child + qty. Bundle has **one** `sell_price`; ships as N lines | offer/bundle model | MIGRATE LATER |
| `quantity_tiers` | `min_qty`, `price`, `label`, optional `market_id`. **`price` is a pack total and `min_qty` is matched exactly** | `QuantityTier` | MIGRATE LATER |
| `coupons` | `market_id`, nullable `lp_id`, `pct`\|`fixed`, validity dates, `usage_limit` | none yet | MIGRATE LATER |
| `lp_pages` / `lp_content` | LP definition + per-market `price_tiers_json`, `content_json`, A/B columns | `modules/landing` | KEEP IN CRM |
| `domains` / `shop_domains` | hostname → LP/shop, `pinned`\|`geo` | `domains` | ADAPT TEMPORARILY |
| `shops` | slug, template, `default_market_id`, `config_json` | none | ADAPT TEMPORARILY |
| `collections`, `product_collections`, `product_images` | merchandising | catalog | MIGRATE LATER |
| `cms_pages`, `blog_posts`, `nav_menus`, `redirects`, `shop_content`, `reviews` | content | `modules/content` | ADAPT TEMPORARILY |
| `tracking_configs` | per market/LP/shop pixels **and `klaviyo_api_key` / `fb_capi_token` in plaintext** | none | KEEP IN CRM |
| `oms_providers`, `oms_routes` | routing + **`api_key` plaintext** | `oms_routes` (metadata only) | KEEP IN CRM |
| `cart_upsells`, `ty_upsell_offers` | upsell rules | none | KEEP IN CRM |
| `contact_messages`, `lp_visits`, `currency_rates` | ancillary | none | KEEP IN CRM |

### Concept mapping

| CRM concept | New concept | Compatibility problem | Strategy |
|---|---|---|---|
| `markets.country_code` | `market` + `market_country` | Alias codes; market conflates geography and commerce | Translate at adapter ([market-codes.ts](../../src/server/integrations/crm/market-codes.ts)) |
| `product_markets.sell_price` REAL | price list, minor units | Float; nullable → priced as 0 | Validate + convert ([crm-money.ts](../../src/modules/pricing/crm-money.ts)) |
| `quantity_tiers.price` | `PriceAdjustment{kind:'quantity_tier'}` | Pack total, not per unit; not divisible | `baseUnit × qty + negative adjustment` |
| `bundle_items` + bundle `sell_price` | bundle offer | Component prices ≠ bundle price | Model as its own priced product |
| `products.handle` | `channelHandle` | Editable, product-level, CRM-local | Never promote to `canonicalSku` |
| `coupons` (`lp_id` null vs set) | coupon | Two namespaces | Keep separate; shop adapter uses market-wide only |
| `markets.vat_rate` | `vatRateBp` | Column exists, **read by nothing**, defaults to 0 | Ignore entirely |

---

## D. `noro_orders` capability map

`server/storefront/orders-pg.js` defines seven tables. `orders` is the operational system of
record: OMS routing, status sync, thank-you, upsells and the admin all read it.

| Column group | Columns | Canonical concept | Compatibility issue |
|---|---|---|---|
| Identity | `id`, `internal_order_id` (`WEB-<ms>-<8hex>`), `source_system` + `source_reference` + `source_payload_hash` | `orderId`, `sourceReference` | Intake identity added 2026-08-15 — see O–P. Null for all historical rows |
| Market | `market_code`, `currency` | `marketCode`, `destinationCountry`, `currency` | CRM alias; **no destination country column at all** |
| Customer | `customer_id` + denormalised name/phone/email/address | `customer` | Snapshot and link can disagree |
| Attribution | `source_type`, `source_name`, `landing_page_url`, `utm` (JSON string), `campaign_id`, `adset_id`, `ad_id`, `funnel` | `attribution` | Shop stringifies all UTMs into `utm`; LP does not |
| Money | `total_amount`, `shipping_amount`, `discount_amount`, `cod_amount`, `coupon_code` — all `NUMERIC(14,2)` | `OrderMoney` | **No subtotal, no tax, no currency exponent** |
| Status | `status`, `oms_provider`, `oms_order_id`, `oms_order_status`, `oms_status_raw`, `oms_status_synced_at` | `state`, `route`, shipment status | `status` is overwritten by OMS-normalised values |
| Lines | `order_items(product_id, variant_id, name, sku, quantity, unit_price, supplier_*)` | `CanonicalOrderLine` | **`unit_price × quantity ≠ line total`** — see J |

`order_items` has **no line total column**. The line total is only ever `unit_price × quantity`,
which is precisely the model the corrected `CanonicalOrderLine` abandoned.

---

## E. Shop pricing — source-verified

`server/storefront/order-intake.js`:

```js
function priceShopCart(payload) { … }                  // quote
async function processShopOrder(payload) {
  const priced = priceShopCart(payload);               // order
  …
}
```

**Quote and order share one function.** This supersedes the previous `UNKNOWN`.

Per line, `shopLine(handle, variantId, qty, market)`:

1. `products WHERE handle = ?`; **`if (!product) return null`**.
2. Bundle → `lineTotal = bundle.sell_price × qty`, expanded into child `items` priced at each
   child's own `sell_price`.
3. Simple → `baseUnit = pm.sell_price ?? 0`; tier lookup
   `quantity_tiers WHERE product_id=? AND (market_id IS NULL OR market_id=?) AND min_qty = ?`;
   `lineTotal = tier?.price ?? baseUnit × qty`.
4. `unit_price = round2(lineTotal / qty)` ← **the money defect (J)**.

Cart level: `if (!r) continue` (drops unknown handles), market-wide coupon
(`lp_id IS NULL`, **no `usage_limit` check**), `shipping = base >= free_shipping_threshold ? 0 :
shipping_fee` (compared **pre-discount**), `total = round2(base - discount + shipping)`
(**no floor at zero**).

Response contract (`POST /public/storefront/shop/price-cart`):
`{currency, base, subtotal, discount, shipping, total, coupon, couponError, coupon_error,
free_shipping_threshold, lines:[{handle, variant_id, qty, line_total}]}`.

`lines` is what makes requested-line completeness checkable. It carries **no unit price**, which
is why the adapter must also read the catalogue — see AA.

---

## F. LP pricing — a different implementation

`processOrder(payload)`, same file, **no shared code with `priceShopCart` beyond `createOrder`**:

1. `lp_content.price_tiers_json` for `(lp_id, market_id)`; fallback to a single tier from
   `product_markets.sell_price` when empty; `throw 'no pricing for market'` if still empty.
2. `tier = tiers[clamp(tier_index)]` — the client picks by **index**, not by quantity.
3. `qty = tier.qty`, `base = tier.price`, `shipping = tier.shipping ?? market.shipping_fee`
   (**no free-shipping threshold in this path**).
4. `validateCoupon` — LP-scoped (`lp_id IS NULL OR lp_id = ?`, `ORDER BY lp_id DESC`) **and it
   does enforce `usage_limit`**.
5. Bundle expansion via `buildLineItems`; for a simple product
   `unit_price = round2(base / qty)`.
6. `total = round2(base - discount + shipping)`.

## G. Shop vs LP divergence

| | Shop | LP |
|---|---|---|
| Price source | `product_markets` + `quantity_tiers` | `lp_content.price_tiers_json` |
| Client sends | `items[{handle, variant_id, qty}]` | `lp_id` + `tier_index` |
| Quantity | client-chosen | **implied by the tier** |
| Coupon scope | market-wide only | LP-scoped, falls back to market |
| `usage_limit` | **not enforced** | enforced |
| Free-shipping threshold | applied | **not applied** |
| Quote endpoint | `/shop/price-cart` | none — LP prices in the browser from `resolve` |
| `source_type` | `shop` | `landing_page` |
| Abandoned-cart recovery | `markRecovered` | **not wired** |
| 3+1 (`ordered ≠ fulfilled`) | not expressible | expressible via tier `qty` |

They must not be consolidated in this phase, and one adapter cannot serve both.

---

## H. Product identity

| Identity | CRM source | Stable? |
|---|---|---|
| `products.id` | integer PK | Yes, CRM-local |
| `products.handle` | nullable, added by migration, editable | Yes in practice, **not global** |
| `product_variants.id` | integer PK | Yes, CRM-local |
| `product_markets.sku` | **per market**: RS `0001…`, others `noro-001…`, EarPlugs `0004-1`/`0004-2` | Yes, market-scoped |
| OMS code | the same `sku` — TOPOMS/Trackify/EcomSoft all receive `it.sku` | Yes |
| LP identity | `lp_pages.product_id` → one product or bundle | Yes |
| Canonical cross-channel SKU | **does not exist** | — |

Mapping onto the canonical model: `channelHandle ← handle`, `channelProductId ← products.id`,
`channelVariantId ← product_variants.id`, `channelSku`/`omsProductCode ← product_markets.sku`
(market-scoped), **`canonicalSku` unresolved and deliberately left null**. Recorded in
[crm-order-bridge.ts](../../src/modules/commerce/crm-order-bridge.ts).

## I. Market code translation

`BIH→BA`, `MNE→ME`, `KS→XK`; `RS MK HR SI BG AL` coincide. Nine CRM markets are seeded because
the previous platform intended nine — the seed inserts **no prices** and **empty OMS API keys**,
so a code is not an activation. Commercial activation stays with `modules/markets/registry.ts`,
which today activates `RS` and `BALKAN_COD{BA, ME, MK, HR}` only.

## J. Money — the reconciliation defect

`storefront.db` uses SQLite `REAL`; `noro_orders` uses `NUMERIC(14,2)`.

The defect, in `shopLine` and again in `processOrder`:

```js
unit_price: qty ? round2(lineTotal / qty) : baseUnit
```

`order_items` then stores that rounded unit price, while `orders.total_amount` stores the
authoritative total. For the verified three-packs:

| Offer | Pack total | Stored `unit_price` | `unit_price × qty` | Drift |
|---|---|---|---|---|
| Drops 3-pack | 4790 RSD | 1596.67 | 4790.01 | **+0.01** |
| MouthTape 3-pack | 4990 RSD | 1663.33 | 4989.99 | **−0.01** |
| EarPlugs 3-pack | 5290 RSD | 1763.33 | 5289.99 | **−0.01** |

**Yes — existing CRM order items can contain `unit_price × quantity ≠ pack total`.** Bundles are
worse: the line items carry each component's own `sell_price`, which has no arithmetic relation
to the bundle's price at all.

Nothing is corrupted operationally — the OMS is paid from `cod_amount`/`total_amount`, not from
line arithmetic — but any migration that reconstructs an order from `order_items` will disagree
with `orders.total_amount`. **The authoritative figure is `orders.total_amount`; `order_items`
line values are derived and lossy.** No historical data was mutated.

## K–M. Coupons, shipping, tax

**Coupons.** Two namespaces (`lp_id IS NULL` vs set). Shop path does not enforce `usage_limit`;
LP path does. Percentage discount is `Math.round(base × value / 100)` — **rounded to a whole
major unit**, which in EUR markets rounds to the whole euro. Active codes are exposed publicly on
`GET /resolve`. No floor: a fixed coupon larger than the cart yields a negative total.

**Shipping.** `markets.shipping_fee` with `free_shipping_threshold` (shop only, compared against
the pre-discount subtotal), or a per-tier `shipping` override (LP). Correctly independent of OMS
routing.

**Tax.** `markets.vat_rate REAL NOT NULL DEFAULT 0` exists and is editable via
`routes/storefront/markets.js`. **No pricing or order code reads it** — verified by grep across
`server/`. The CRM computes no tax and stores no tax. `crm.db`'s `countries.Country_VAT` is an
unrelated analytics divisor used in `dashboard.js`/`analytics.js`. The column default of `0` must
never be read as an authoritative zero-rate.

## N. Customers

`findCustomerTx` matches **phone first, then email, globally** — not scoped by market:

- The same phone in RS and HR merges into one customer.
- If phone matches customer A and email matches customer B, A wins and A's email is then
  **overwritten** with B's via `COALESCE(NULLIF(...))`.
- No phone normalisation: `+381601234567`, `0601234567` and `060 123 4567` are three customers.
- `orders.customer_id` is `ON DELETE SET NULL`, so an order can outlive its customer.

Aggregates (`orders_count`, `total_ltv`) are recomputed in-transaction and respect a
`status_manual` override.

## O–P. Orders and idempotency

**`noro_orders.orders` is the canonical operational order store for CRM storefront orders**, and
it should stay that way for this phase.

**Idempotency: present since 2026-08-15. This section supersedes the audit above.** What the
audit found — `internal_order_id` minted inside `createOrder` on every call, no
`source_reference`, no natural key, and an `Idempotency-Key` header read by nothing — was the
P0 blocker for the order bridge. It has been fixed in the CRM, additively:

| CRM artefact | What it does |
|---|---|
| `orders.source_system` | Intake namespace, server-established: `legacy_shop`, `legacy_lp`, `noro_commerce`, `shopify_webhook`, `migration`. **Not** `source_type`, which stays marketing attribution |
| `orders.source_reference` | The source's durable reference for one business submission |
| `orders.source_payload_hash` | `v1:<sha256>` over canonical business facts — market, payment option, coupon, customer contact, address, note, offer/tier, requested lines and quantities. Excludes server-computed money and all attribution |
| `UNIQUE (source_system, source_reference) WHERE both NOT NULL` | The guarantee. Partial, so ~100k legacy NULL rows stay valid |
| `CHECK orders_source_identity_complete` | Identity is all-or-nothing |

`createOrder` inserts with `ON CONFLICT … DO NOTHING` and returns
`{orderId, internalId, created}`. A replay returns the **original** `internal_order_id`; a
reference reused with different content raises `idempotency_conflict` (HTTP 409) and never
overwrites the first order. Coupon usage, `markRecovered`, Klaviyo and Meta CAPI are all gated
on `created === true`, so a replay emits nothing and Meta's `event_id` stays the original.

Verified against PostgreSQL with 25-way concurrency and with a deliberately lost insert race:
`server/storefront/__tests__/` in `noro-crm-main`.

**Not yet active for this repository.** `noro_commerce` is an internal-trust namespace: the
unauthenticated `POST /public/storefront/orders` is refused if it claims one, and no
authenticated server-to-server seam exists yet. Legacy `Idempotency-Key` mapping on the public
endpoint is behind `STOREFRONT_PUBLIC_IDEMPOTENCY`, default off. The bridge contract is recorded
in [crm-order-bridge.ts](../../src/modules/commerce/crm-order-bridge.ts).

The only other intake guard is a honeypot (`payload.companyName`), which returns `{ok: true}`
with no order.

## Q–U. OMS

`getRouteForMarket(orders.market_code)` joins `oms_routes → oms_providers → markets`; no route or
no adapter returns a soft failure. `sendOrderToOms` **does not check order status or an existing
`oms_order_id`** — the scheduler's `WHERE status = 'new'` is the only guard, so the admin
"send" button can duplicate a shipment.

| Capability | TOPOMS (RS) | Trackify (MNE MK HR SI BG AL KS) | EcomSoft (BIH) |
|---|---|---|---|
| Create shipment | VERIFIED `POST /api/webhook/custom/orders` | VERIFIED `POST /api/json/add_shipment_txt_addr.php` | VERIFIED `POST /api/orders` |
| Auth | `X-API-Key` | `AuthKey` header | `Authorization: Bearer` |
| Provider order id | **PARTIAL** — returns `null`; status keyed on `internal_order_id` + `brand_id` | VERIFIED `tracking_id` | PARTIAL — tries `id\|order_id\|orderID\|orderId`, "confirm exact key" |
| Status read | VERIFIED batch `status-by-brand-order-id` | VERIFIED single `get_current_status.php` | VERIFIED `GET /api/orders/{id}/status` |
| Status mapping | VERIFIED substring | VERIFIED id (`2`,`7`,`8`) + substring | VERIFIED substring |
| Error semantics | VERIFIED HTTP status | VERIFIED **HTTP 200 + `authenticated:'FALSE'`** | VERIFIED HTTP status |
| Timeout | **PARTIAL** — 8 s in `testConnection` only; send/status have **none** | PARTIAL, same | PARTIAL, same |
| Idempotency | PARTIAL — sends `order_id` | PARTIAL — `sender_reference` + `order_id` | **UNSUPPORTED** |
| COD | PARTIAL — `total_price` + `financial_status:'pending'`, no COD field | VERIFIED `cod` (no currency field) | **UNSUPPORTED** — EcomSoft prices from its own catalogue |
| Returns | UNSUPPORTED | UNSUPPORTED | UNSUPPORTED |
| Settlement | UNSUPPORTED | UNSUPPORTED | UNSUPPORTED |

**Retry** (`oms-retry.js`): `setInterval` every 5 min, first run 90 s after boot. Selects
`status='new' AND created_at > now() - 2 days`, max 5 attempts, 5 min backoff, 10 min first-send
delay, batch 50, 300 ms spacing. Exhausted orders stay `new` forever with no alert.

**Status sync** (`status-sync.js`): every 15 min, first run 60 s after boot. Selects
`status IN ('sent_to_oms','processing','shipped')` ordered by `oms_status_synced_at NULLS FIRST`,
batch 100. Writes `order_status_history` only when the normalised status changes — and
**overwrites `orders.status` with the provider's normalised value**, so a provider vocabulary
change rewrites the CRM's own state machine.

**The missing timeout is the highest-impact OMS defect**: an OMS that accepts a connection and
never answers holds a Node request handle indefinitely.

## V. Security findings

| # | Finding | Sev |
|---|---|---|
| 1 | `JWT_KEY = process.env.JWT_SECRET \|\| 'noro-crm-dev-fallback-key'` (`server/middleware.js:9`) — every unconfigured deployment shares one signing key | **P0** |
| 2 | `db.js:218` seeds `aleksa/admin123` whenever `users` is empty, with **no `NODE_ENV` guard**, and it is documented in `CLAUDE.md` | **P0** |
| 3 | ~~No order intake idempotency~~ — **fixed 2026-08-15**, see O–P | ~~P0~~ closed |
| 4 | `oms_routes.api_key`, `tracking_configs.klaviyo_api_key`, `tracking_configs.fb_capi_token`, `affiliate_settings.apify_api_key` all stored **plaintext**. OMS keys are masked on read (`has_key`); **Klaviyo, Meta CAPI and Apify keys are returned in full** by their admin GET endpoints | **P1** |
| 5 | JWT accepted from `?token=` query param (`middleware.js:27`) — leaks into access logs and `Referer` | **P1** |
| 6 | `GET /public/storefront/orders/:oid` returns full customer PII keyed on a 32-bit-random id; rate-limited 20/10 min | **P1** |
| 7 | `POST /shop/price-cart` and all public GET reads have **no rate limit** | **P1** |
| 8 | `GET /resolve` exposes **all active coupon codes** and serves **draft** LPs via `?slug=` | **P1** |
| 9 | `routes/ai.js:129` executes LLM-generated SQL with a keyword blocklist only; `users` is excluded from the schema hint but not blocked | **P1** |
| 10 | `cors({origin: process.env.CORS_ORIGIN \|\| true, credentials: true})` — reflects any origin when unset | **P2** |
| 11 | `err.message` returned to clients on public routes | **P2** |
| 12 | No `helmet`; `ORDERS_PG_SSL` uses `rejectUnauthorized: false` | **P2** |
| 13 | Abandoned-cart value trusts client `unit_price` | **P2** |
| 14 | Both schedulers are per-process `setInterval` — horizontal scaling duplicates OMS sends | **P1** |

Controls that are correct: order totals are recomputed server-side, `trust proxy = 1` is set,
public tracking responses omit secrets, `.env` and `*.db` are git- and docker-ignored.

## W–Y. Marketing and abandoned carts

**Klaviyo.** Private key in `tracking_configs.klaviyo_api_key`, scoped `scope='market'`. Two
events: `Placed Order` (both order paths) and `Abandoned Checkout` (needs an email). Payload
carries `OrderId`, product **names** only, and a `value` with **no currency field**. Fire-and-
forget: `.catch(() => {})`, no retry, no logging, no HTTP status check. **No `$event_id`** — no
server-side deduplication.

**Meta CAPI.** `fb_pixel` + `fb_capi_token`, per market. `Purchase` only. `event_id =
String(internalId)`, which is the browser/server dedupe key and is minted inside `createOrder`.
`user_data` is SHA-256 of trimmed-lowercased email/phone/name/city/country, plus `fbc` from
`fbclid`. **Absent**: `fbp`, `client_ip_address`, `client_user_agent`, `test_event_code`. Same
fire-and-forget handling.

That `event_id` is minted inside `createOrder` is what forces the ownership rule: a Next.js event
fired before the bridge returns cannot carry it, so the two would not deduplicate. **The CRM owns
the purchase event for the whole transitional period.**

**Google Sheets / TikTok / GA server-side: NOT PRESENT.** `tracking_configs.google_sheet_id`
exists and is read by nothing.

**Abandoned carts.** `abandoned_carts` in Postgres, upsert on a client `token` guarded by
`status='open'`; `open|recovered|contacted|lost`; `markRecovered` linked from the shop path only.
Value computed from **client-supplied `unit_price`**.

## Z. Content

CRM-authoritative today: `shop_content` per-page JSON, `cms_pages`, `blog_posts`, `nav_menus`,
`collections`, `product_images`, `reviews`, `redirects`, `shop_domains`. The Next.js repository
already has static fallbacks for all of it (`src/lib/*Content.ts`), and
`modules/catalog/crm-repository.ts` already reads catalogue content through the adapter. Nothing
here blocks a cutover; public SEO routes must be preserved regardless of source.

---

## AA. The Next.js compatibility layer

```text
React components
      │  Noro read models only
      ▼
src/modules/{catalog,pricing,commerce}          ← domain, port definitions
      │  ports: CatalogRepository, PricingAuthority
      ▼
src/modules/pricing/crm-authority.ts            ← server-only adapter
src/modules/catalog/crm-repository.ts           ← server-only adapter (pre-existing)
      │
      ▼
src/server/integrations/crm/                    ← HTTP, schemas, errors, market codes
      │  timeout · retry · circuit breaker · zod
      ▼
CRM  /api/public/storefront/*
```

Adapters live in the module layer, not in `src/server`, because ESLint forbids
`src/server/**` from importing `@/modules/**` — dependencies point inward, and `Money` lives in
`modules/pricing`. This mirrors the pre-existing `modules/catalog` split exactly.

**Why the pricing adapter also reads the catalogue.** `price-cart` returns a line *total* and no
unit price. `PricingLine` requires `lineSubtotal = baseUnitAmount × quantity + Σ adjustments`,
and no arithmetic recovers a list price from a pack total. So the adapter joins the quote with
`GET /shop/product` and turns the difference into a `quantity_tier` adjustment — which is what
makes the three-pack representable losslessly *and* makes the saving reportable. One extra read
per distinct handle; it disappears when a Postgres price list answers both questions.

## AB. Guards implemented

| Guard | CRM behaviour it stops | Failure code |
|---|---|---|
| Market translation | `BIH`/`MNE`/`KS` leaking into geography; RS fallback for EU | `price_list_not_resolved` |
| Money boundary | `REAL` floats, NaN, third decimal place, float artefacts | `authority_response_invalid` |
| Currency check | a EUR list priced onto an MKD order | `price_list_currency_mismatch` |
| Zero-price | `sell_price ?? 0` in `shopLine` | `price_not_configured` |
| Line completeness | `if (!r) continue` | `unknown_product` |
| Duplicate/extra line | — | `authority_response_invalid` |
| Variant exactness | `marketRowAny` falling back to another variant | `unknown_product` |
| Tier above list | a misconfigured `quantity_tiers` row | `tier_configuration_invalid` |
| Negative total | no floor on `base - discount + shipping` | `coupon_not_applicable` |
| Reconciliation | a subtotal or total inconsistent with the CRM's own lines | `authority_response_invalid` |
| Coupon mapping | Serbian rejection strings | `coupon_not_found` / `_expired` / `_not_applicable` |
| Offer scope | an LP tier index reaching shop pricing | `offer_not_applicable` |
| Tax | `markets.vat_rate` default `0` | null tax, never zero |
