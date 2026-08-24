# 15. The storefront API, pack pricing in the cart, and tracking

[← CRM current state](14-crm-current-state.md) · [Overview](README.md) · [System status →](16-system-status.md)

**Status:** Built, tested, and **live on every storefront route** — the browser no longer calls the CRM.
**Date:** 2026-08-24
**Code:** `src/app/api/v1/shop/**`, `src/lib/{crmPublic,cart,offers,attribution,shopTrack,klaviyo}.ts`, `src/components/shop/{ShopTracking,SeoHead}.tsx`, `src/app/{robots,sitemap}.ts`, `tests/e2e/{purchase-flow.spec.ts,support/crm-stub.mjs}`

---

## A. The server boundary

Phase 2 of the plan was "insert a server boundary; everything else follows from fixing that". Until this
step, the boundary existed for two reads (CMS pages, landing-page resolve) and the entire money path —
`price-cart`, `orders`, order lookup, upsells, abandoned carts, the contact form, the catalogue — was a
raw `fetch` from the browser to `crm.noro.rs` with no timeout, no retry, no validation, and the CRM
hostname inlined into the bundle through `NEXT_PUBLIC_CRM_API_URL`.

```text
browser ──/api/v1/shop/*──▶ route handlers ──▶ src/server/integrations/crm ──▶ crm.noro.rs
           same origin        zod request        timeout · retry · breaker      /public/storefront/*
           no CRM URL         schemas; no        zod response · request-id
           no credential      prices accepted
```

| Route | CRM endpoint | Method | Notes |
| --- | --- | --- | --- |
| `GET /api/v1/shop/resolve` | `shop/resolve` | read | edge-cached 60 s / SWR 600 s |
| `GET /api/v1/shop/catalog` | `shop/catalog` | read | edge-cached |
| `GET /api/v1/shop/product?handle=` | `shop/product` | read | edge-cached |
| `GET /api/v1/shop/blog[?handle=]` | `shop/blog` | read | edge-cached |
| `POST /api/v1/shop/price-cart` | `shop/price-cart` | write (no side effect) | identity + quantity + coupon only |
| `POST /api/v1/shop/orders` | `orders` | write | **`Idempotency-Key` required**; market from host; client ip + UA added to `attribution` |
| `GET /api/v1/shop/orders/{oid}` | `orders/{oid}` | read | `no-store`; id pattern-checked |
| `GET …/{oid}/upsell-offers` | `orders/{oid}/upsell-offers` | read | |
| `POST …/{oid}/upsell` | `orders/{oid}/upsell` | write | `Idempotency-Key` required |
| `POST /api/v1/shop/abandoned-cart` | `shop/abandoned-cart` | write | always answers `{ok:true}`; no value sent |
| `POST /api/v1/shop/contact` | `shop/contact` | write | honeypot answered as success |

Every request schema is `.strict()` and carries no money field. A body with `unit_price`, `price`,
`total` or `market_code` (shop path) is refused with `422` and the offending path — the same rule the
intake boundary applies, now on the live order path. The route resolves the market with the same pure
`resolveMarket` the proxy uses (the proxy excludes `/api/`), so a page and the route it calls cannot
disagree. Landing-page orders carry their own `market_code` from the CRM bundle: it is identity, not
money — the CRM prices the tier from its `(landing page, market)` configuration.

Failure mapping is uniform (`_shared.ts`): CRM `not_found` → 404; `bad_request` → 400; transient →
503 with `Retry-After`; contract failure → 502 and a Sentry report. The browser client
(`src/lib/crmPublic.ts`) turns those into customer-facing Serbian messages and, for orders, keeps the
idempotency key so a retry is the same attempt.

`NEXT_PUBLIC_CRM_API_URL` and `src/lib/env.public.ts` are gone. `tests/crm-compatibility-boundary.test.ts`
now asserts that no component, library or page mentions `/public/storefront/` and that nothing reads a
public CRM URL.

### What did not move

The order of record is still the CRM's `noro_orders`; pricing is still the CRM's; the Klaviyo
`Placed Order` and Meta CAPI `Purchase` are still the CRM's. `/api/v1/commerce/orders` (the intake
boundary of doc 12) is unchanged and still dark — it needs a price list and the CRM bridge before it
can take over from `/api/v1/shop/orders`.

## B. Pack pricing in the cart

The CRM prices a shop line by matching the **exact** quantity against `quantity_tiers`; any other
quantity is `base × qty`. The cart used to store `unitPrice = packPrice / qty` and step quantity by
±1, so "+" on a three-pack of Drops turned 4 790 RSD into four units at 7 960 RSD, and adding the same
pack twice produced a quantity of six that no tier prices.

`CartLine` now carries `quoted` — the pack amount exactly as the product page showed it — and
`offer.tiers`, the tier table the buy box displayed (CRM overrides included). `src/lib/offers.ts` is
the pure rule set:

- `quoteFor(line, qty)` returns the tier price for an exact-match quantity, `null` for a quantity no
  tier covers, and `unit × qty` for linear products (bundles, unknown handles).
- `stepQty` moves only between offered quantities; the stepper is disabled at either end.
- `mergeAdd` merges two lines of one product only when the combined quantity is priced (1 + 1 → the
  two-pack); otherwise the second pack is its own line, because that is what the CRM will price.

Server totals from `price-cart` are matched to lines by product and quantity rather than by position,
so a stale answer never shows one product's price under another's name. Carts stored before this change
are upgraded on load (`normalizeLine`), and `4790/3 × 3` reconstructs 4 790 exactly, which is the only
reason the old representation ever displayed the right number.

## C. Tracking

`src/lib/shopTrack.ts` dispatches to Meta, TikTok and GA4/Google Ads, and bridges to Klaviyo
(`src/lib/klaviyo.ts`). Two properties matter more than the event list:

1. **Nothing is dropped to load order.** Pixels are injected after hydration; a product page's mount
   effect runs at the same moment. Events are buffered per destination and flushed when the pixel exists
   (`onReady` of each loader plus a bounded poll). Before this, `ViewContent` on a direct landing and
   `InitiateCheckout` on `/checkouts` were lost while `PageView` went through.
2. **Purchase is deduplicated with the CRM.** The browser `Purchase` carries `eventID` / `event_id` =
   `internal_order_id`, the id the CRM's Conversions API event uses. The landing-page funnel now does
   this too; it used to fire without an id and only for `?medium=fb|tt`.

| Event | Meta | TikTok | GA4 | Klaviyo (onsite) |
| --- | --- | --- | --- | --- |
| page view (incl. SPA navigation) | PageView | page | page_view | — |
| view_collection | ViewCollection (custom) | — | view_item_list | — |
| view_product | ViewContent | ViewContent | view_item | Viewed Product + trackViewedItem |
| add_to_cart | AddToCart | AddToCart | add_to_cart | Added to Cart |
| remove_from_cart | RemoveFromCart (custom) | — | remove_from_cart | — |
| view_cart | ViewCart (custom) | — | view_cart | — |
| begin_checkout | InitiateCheckout | InitiateCheckout | begin_checkout | Started Checkout |
| identify (checkout contact, order, contact form) | — | — | — | identify |
| purchase | Purchase (event_id) | CompletePayment (event_id) | purchase (transaction_id) + Ads conversion when configured | *(CRM: Placed Order)* |
| contact form | Contact | Contact | contact | Form Submitted |

Klaviyo loads by public site id only (`NEXT_PUBLIC_KLAVIYO_COMPANY_ID`, or `tracking.klaviyo_company_id`
when the CRM supplies it); the private key stays in the CRM. Pixel ids remain CRM-configured per market
and per landing page.

## D. Attribution

`src/lib/attribution.ts` captures on every page load: `utm_*`, `fbclid`/`gclid`/`ttclid`, the funnel's
`campaign_id`/`adset_id`/`ad_id`/`aff_id`/`medium`, the landing path and an external referrer. Two touch
records are kept — **first** and **last** — and the flat last-touch keys mirror what the CRM already
stores in `orders.utm`. `_fbp`, `_fbc` and `_ttp` cookies are read at order time. The order route adds
`client_ip`, `user_agent` and `request_id` server-side for the CRM's CAPI event quality. Landing-page
orders keep sending `attribution.utm` (= medium), `campaign_id`, `adset_id`, `ad_id` so the CRM's
existing reports do not change, with the full record alongside.

## E. Verified by

`tests/e2e/purchase-flow.spec.ts` against the CRM stub: three-pack from an ad → cart shows 4 790 → "+"
disabled at the top tier, "−" steps to 3 590 → checkout reprices, coupon validated server-side → double
submit creates **one** order at 4 311 with the campaign, click id, first/last touch, landing page and
client context → thank-you fires Purchase once with the order id to Meta, TikTok and GA4 → a reload fires
nothing → the browser made zero `/public/storefront/` requests. Plus: a failed submission retries with the
same key; the landing-page funnel creates one order with full attribution; the API refuses a price and a
missing key; robots, sitemap, 404 and Product JSON-LD.
