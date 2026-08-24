# H. Cart · I. Pricing · J. Checkout and orders · K. Payments

[← Data model](03-data-model.md) · [Next: Integrations and events →](05-integrations-and-events.md)

---

## H. Cart lifecycle

### Today

```text
localStorage['noro_shop_cart']  →  React Context  →  browser computes subtotal & savings
                                                  →  sends unit_price to CRM
```

`src/lib/cart.tsx` hydrates from `localStorage` in a `useEffect`, holds `unitPrice` per line as a float, and computes `subtotal` and `savings` in the browser. The cart is invisible to the server until checkout.

### Target

```text
visitor → HttpOnly noro_cart cookie (signed) → carts row → pricing engine → priced snapshot
```

The cookie carries an opaque cart token only. No prices, no line data, no market. `HttpOnly`, `Secure`, `SameSite=Lax`, signed, 30-day rolling expiry.

```mermaid
sequenceDiagram
    participant B as Browser
    participant SA as Server Action
    participant CS as cart service
    participant PE as pricing engine
    participant DB as Postgres

    B->>SA: addItem({variantId, quantity})
    Note over B,SA: no price crosses this boundary
    SA->>CS: resolve cart from cookie, or create
    CS->>DB: upsert cart_items
    CS->>PE: price(cart)
    PE->>DB: read prices, tiers, promotions, shipping, VAT
    PE-->>CS: priced snapshot
    CS->>DB: write *_minor columns on cart and items
    SA-->>B: revalidated cart view (server-rendered amounts)
```

### Mutations

All are Server Actions. All accept identifiers and quantities only.

| Action | Input | Notes |
| --- | --- | --- |
| `addItem` | `variantId`, `quantity` | Creates cart if absent, binds market/country/locale |
| `updateQuantity` | `itemId`, `quantity` | `quantity = 0` removes; bundle components move with parent |
| `removeItem` | `itemId` | |
| `applyCoupon` | `code` | Validated against `coupons` for the cart's market |
| `removeCoupon` | — | |
| `setShippingMethod` | `methodId` | Validated against the country's zone |
| `setMarket` | `marketCode`, `countryIso` | Re-quotes the cart; drops unavailable lines with notice |

Each returns the re-priced cart and calls `revalidateTag('cart:<id>', 'seconds')`.

### Optimistic UI without client authority

React may keep an optimistic representation for instant feedback — but only of **quantities and line identity**, never of money. `useOptimistic` shows the item appearing in the drawer immediately; the amounts render from the server response. If the two disagree, the server wins and the UI reconciles. This is what lets the drawer feel as fast as `localStorage` while remaining server-authoritative.

### Identity and merge

- Anonymous carts are keyed by the cookie token.
- On login or on order placement with a recognised email, the anonymous cart merges into the customer's cart: quantities are summed per variant, then the whole cart is re-priced. Never sum the totals — re-derive them, or quantity tiers will be wrong.
- Guest checkout stays fully supported; a `customer_id` is optional on `carts`.

### Migration from `localStorage`

A one-time client bootstrap reads `noro_shop_cart`, posts `{variantId, quantity}[]` to a server action, receives a server cart, and deletes the local key. Only identifiers migrate. Prices are recomputed, which is also the moment any stale or tampered local price is discarded.

### Lifecycle states

`active` → `converted` (order placed) · `abandoned` (contact captured, idle past threshold) · `expired` (idle past TTL, purged by scheduled job).

Abandonment becomes a server-side state transition rather than the current `onBlur` fire-and-forget POST from the checkout form, which fires on every blur and sends prices with it.

---

## I. Pricing lifecycle

### Principle

The browser sends `{variantId, quantity, couponCode?}`. The server returns money. There is no other contract.

### Deterministic order of operations

Order matters, and getting it wrong is how VAT and discounts silently disagree with the invoice.

```mermaid
graph TD
    S1["1. Resolve market, country, locale, currency from cart"] --> S2
    S2["2. Resolve variant base price from the market's price_list"] --> S3
    S3["3. Apply quantity tiers - highest satisfied min_qty wins"] --> S4
    S4["4. Explode bundles into components, price the bundle as a unit"] --> S5
    S5["5. Line subtotal = unit_amount x quantity"] --> S6
    S6["6. Apply line-level promotions by priority and stacking policy"] --> S7
    S7["7. Cart subtotal"] --> S8
    S8["8. Apply cart-level coupon - fixed, percent, or free shipping"] --> S9
    S9["9. Resolve shipping quote from zone, method and free_over threshold"] --> S10
    S10["10. Compute VAT per line using country vat_rate_bp and market vat_mode"] --> S11
    S11["11. Total, then reconcile rounding against the sum of lines"] --> S12
    S12["12. Persist snapshot to cart, stamp priced_at"]
```

### Rounding

One rule, applied everywhere: **compute in minor units with integer arithmetic; round half-up once per line; reconcile the cart total against the sum of line totals and assign any residual cent to the largest line.** This guarantees the displayed lines always add up to the displayed total — the specific defect that makes customers distrust a checkout.

Currency exponent comes from the market (`RSD` and `EUR` both 2). Display formatting is a separate concern from calculation and lives in one function, replacing today's three formatters.

### VAT

`markets.vat_mode` decides whether catalog prices include VAT. RS is inclusive ("Cena sa PDV-om" appears in the current checkout with no rate anywhere in the code). EU countries need per-country rates from `countries.vat_rate_bp`, and the same product will legitimately show different gross prices in Germany and Croatia off one net price. Both modes must be supported from the start: retrofitting exclusive VAT into an inclusive-only engine means touching every total.

### Caching

Catalog prices are cacheable per market. Cart totals are not.

```ts
async function getVariantPricing(variantId: string) {
  'use cache'
  cacheTag(`pricing:${variantId}`)
  cacheLife('hours')
  const m = await market()          // root param joins the cache key automatically
  // …
}
```

Because `next/root-params` getters participate in the cache key, one function serves every market without cross-market leakage. Invalidation on a price change uses `revalidateTag('pricing:<id>', 'hours')` — note the mandatory second argument in Next.js 16.

Cart pricing is always dynamic and never cached.

### What this replaces

| Current | Replaced by |
| --- | --- |
| `PRICE_CONFIG`, `PRICES`, `COUPON_CODES`, `DOSTAVA` in `lib/constants.ts` | `prices`, `price_tiers`, `coupons`, `shipping_methods` |
| Variant prices in `lib/products.ts:191-465` | `prices` per market price list |
| `mergeServerPricing()` and `freeThr = 3000` | Pricing engine + `shipping_methods.free_over_minor` |
| `GIFT_THRESHOLD_RS = 5000` | A promotion rule |
| `calculateDiscount()` in `lib/utils/coupon.ts` | `promotions` module |
| Money math in 12 components | Nothing. Components render server-computed amounts. |
| 3 formatters | 1 `formatMoney(amountMinor, currency, locale)` |

---

## J. Checkout and order lifecycle

### Checkout

A checkout session on top of the cart. Fields validated by shared zod schemas that run on both client and server — the server schema is authoritative and the client one is a UX convenience.

Country-aware validation replaces today's single rule set (`phoneNumber: min(5)`, `zipCode: min(4)` for every country): phone against `countries.phone_prefix`, postal against `countries.postal_pattern`, and a real country selector instead of `<select disabled><option>Serbia</option>`.

### Order creation

The critical path. One short transaction; everything external happens afterwards.

```mermaid
sequenceDiagram
    participant B as Browser
    participant SA as placeOrder action
    participant OS as orders service
    participant DB as Postgres
    participant OB as event_outbox

    B->>SA: placeOrder({idempotencyKey, contact, address, paymentMethodId})
    SA->>OS: validate session, rate limit, honeypot
    OS->>DB: SELECT order WHERE idempotency_key = ?
    alt already exists
        DB-->>OS: existing order
        OS-->>B: same result, no duplicate
    else new
        OS->>OS: re-price cart from scratch, ignore all client amounts
        OS->>DB: BEGIN
        OS->>DB: check availability (FOR UPDATE)
        OS->>DB: insert order + order_items (snapshotted)
        OS->>DB: insert payment intent row
        OS->>DB: decrement inventory, insert inventory_moves
        OS->>DB: insert coupon_redemptions
        OS->>OB: insert outbox rows (same transaction)
        OS->>DB: COMMIT
        OS-->>B: {orderNumber, nextAction}
        Note over OS,OB: after() nudges the drain endpoint
    end
```

Three properties this guarantees:

1. **The cart is re-priced inside order creation.** Nothing the client sends about money is read. This closes P0-1 permanently, not just at the UI layer.
2. **Order and outbox rows commit together.** There is no window where an order exists but its downstream events were lost, and none where events fire for an order that rolled back.
3. **Idempotency is enforced by a unique index.** The key is generated once per checkout attempt on the client and reused across retries. Concurrent duplicates lose the insert race and read back the winner.

### State machine

```text
pending ──payment authorized/COD confirmed──▶ confirmed ──captured──▶ paid
   │                                             │                     │
   └──failed/expired──▶ cancelled                └──▶ fulfilling ──▶ shipped ──▶ delivered
                                                                          │
                                                                          └──▶ refunded
```

Transitions are validated in `modules/orders`; illegal ones throw. Every transition appends to `order_events`.

### After the order

`revalidateTag` on affected catalog and cart tags. Cart marked `converted`. The thank-you page reads the order **from the database by order number**, replacing the current pattern of passing the full order through `sessionStorage` — which is both spoofable and lost on refresh.

### Post-purchase upsells

The existing `orders/{oid}/upsell` flow becomes an order amendment: a new `order_items` row plus a new `payments` row, its own idempotency key, and its own outbox events. Never a mutation of the original totals.

---

## K. Payment abstraction

Both COD and cards are in scope, so the port is defined once and implemented twice.

```ts
// modules/payments/port.ts
export interface PaymentProvider {
  readonly id: string
  createIntent(input: {
    orderId: string
    amountMinor: bigint
    currency: string
    idempotencyKey: string
    customer: { email: string; name: string }
    returnUrl: string
  }): Promise<PaymentIntent>

  capture(intentId: string, amountMinor?: bigint): Promise<PaymentResult>
  void(intentId: string): Promise<PaymentResult>
  refund(intentId: string, amountMinor: bigint, reason?: string): Promise<PaymentResult>
  verifyWebhook(rawBody: string, signature: string): Promise<WebhookVerification>
  parseEvent(payload: unknown): PaymentEvent | null
}

export type PaymentIntent = {
  providerIntentId: string
  status: 'created' | 'requires_action' | 'authorized' | 'captured' | 'failed'
  nextAction?: { kind: 'redirect' | 'sdk'; url?: string; clientSecret?: string }
}
```

### Providers

| Provider | Methods | Flow |
| --- | --- | --- |
| `cod` | Cash on delivery | Intent created and immediately `authorized`. Captured when the courier confirms. The current RS behaviour, now modelled explicitly. |
| `stripe` (recommended) | Cards, SEPA, Klarna, Apple/Google Pay | PaymentIntent, 3DS/SCA via `nextAction.redirect`, capture on authorization or on fulfilment, webhook reconciliation. |

Stripe is recommended for the EU launch because SCA/3DS, SEPA and multi-currency settlement are handled natively and its idempotency-key semantics match the order model exactly. The port makes a local PSP substitutable later if acquiring costs justify it.

### Rules that hold for every provider

- **Payment status changes only via verified webhook**, never from a browser redirect. A redirect proves the customer's browser came back, not that money moved. The redirect only decides which page to show.
- **Every provider call carries an idempotency key** derived from `payments.idempotency_key`.
- **Webhooks are recorded in `webhook_events` before processing**, deduplicated on `(provider, provider_event_id)`. PSPs retry, and a duplicate capture must be a no-op.
- **Amount and currency are re-verified against the order** before a capture is accepted. A webhook claiming a different amount is rejected and alerted on.
- **`raw_payload` is retained** on `payments` for dispute evidence and reconciliation.
- **Card data never touches our server.** Provider-hosted fields or redirect only, keeping PCI scope at SAQ-A.

### Method availability

`payment_methods` is scoped by market, so RS renders COD and the EU renders cards from the same component. The checkout asks `markets.getPaymentMethods(marketId)` — no conditional on a market code anywhere in the UI.

Continue to [05-integrations-and-events.md](05-integrations-and-events.md).
