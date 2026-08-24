# N. Integrations · O. Outbox · P. CRM migration · Q. Shopify · R. Klaviyo · S. Analytics

[← Commerce lifecycles](04-commerce-lifecycles.md) · [Next: Platform →](06-platform.md)

---

## N. Integration architecture

Every external system sits behind an interface owned by a domain module and implemented in `server/integrations/`. The domain never names a vendor.

```ts
// modules/catalog/ports.ts — owned by the domain
export interface ProductRepository {
  byHandle(handle: string, market: MarketId): Promise<Product | null>
  listByCollection(collection: string, market: MarketId): Promise<Product[]>
}
```

```text
server/integrations/crm/product-repository.ts       implements ProductRepository  (today)
server/db/repositories/product-repository.ts        implements ProductRepository  (target)
```

Swapping them is a one-line change at the composition root. No PDP, no collection page and no pricing call site changes. That property is the entire reason for the layer.

### Rules for every adapter

1. **Validate at the boundary.** Every response is parsed with a zod schema before entering the domain. An adapter returns a domain type or throws — never `any`. This is where the current ~75 `any`s and zero-validation policy get fixed, at one chokepoint per integration.
2. **Timeout and budget.** Explicit timeout, bounded retries with jittered backoff, and a circuit breaker for read paths. A slow CRM must degrade a page, not hang a checkout.
3. **Server-only.** Every file starts with `import 'server-only'`. Credentials live in `server/env/server.ts` and are unreachable from the client bundle by construction.
4. **No adapter in the order transaction.** Adapters are called from outbox handlers or from cached reads. Never inside `BEGIN … COMMIT`.
5. **Correlated logging.** Every outbound call logs `{integration, operation, durationMs, status, correlationId}` with credentials and PII redacted.

### Integration map

| System | Direction | Path | Criticality |
| --- | --- | --- | --- |
| Noro CRM | Read + write | Adapter now, outbox push later | Degrades reads; never blocks orders |
| Shopify | Read | Catalog/inventory sync | Optional |
| Payment PSP | Read + write + webhook | Inline for intents, webhook for status | **Blocking** — the only external call in the checkout path |
| Klaviyo | Write | Outbox | Never blocking |
| Meta CAPI | Write | Outbox | Never blocking |
| TikTok Events | Write | Outbox | Never blocking |
| Google (GA4/Ads) | Write | Outbox | Never blocking |
| Courier | Write + webhook | Outbox + webhook | Never blocking |
| n8n | Write | Outbox handoff | Never blocking |

Exactly one external system is allowed to block a purchase: the payment provider, and only when a card payment is chosen. Everything else is asynchronous by construction.

---

## O. Event and outbox architecture

### The problem it solves

Order creation must not depend on Klaviyo, Meta, TikTok, Google, n8n, the CRM or Shopify being reachable. Today an order is a single browser POST; if any downstream step were added inline, an outage in a marketing tool would cost sales.

### Transactional outbox

Events are inserted **in the same transaction as the order**. Either both commit or neither does.

```mermaid
graph TD
    T["Order transaction: order + items + inventory + outbox rows"] --> C{COMMIT}
    C -->|success| R[Return to customer immediately]
    C -->|failure| N[Nothing happened - no order, no events]
    R --> A["after() nudges drain endpoint"]
    Cron["Vercel Cron - every minute"] --> D
    A --> D["/api/internal/outbox/drain"]
    D --> Claim["Claim batch: FOR UPDATE SKIP LOCKED"]
    Claim --> H[Dispatch to handlers]
    H --> K[Klaviyo]
    H --> M[Meta CAPI]
    H --> TT[TikTok]
    H --> G[Google]
    H --> CR[CRM]
    H --> FF[Fulfilment / n8n]
    H --> Res{Success?}
    Res -->|yes| P[processed_at set]
    Res -->|no| B["attempts++, exponential backoff via available_at"]
    B --> DLQ{attempts >= max?}
    DLQ -->|yes| Dead[Dead letter - alert]
    DLQ -->|no| Claim
```

### Claiming without a worker

Serverless means many short invocations rather than one long consumer, so claiming must be safe under concurrency:

```sql
UPDATE event_outbox SET locked_at = now(), locked_by = $1, attempts = attempts + 1
WHERE id IN (
  SELECT id FROM event_outbox
  WHERE processed_at IS NULL AND available_at <= now()
    AND (locked_at IS NULL OR locked_at < now() - interval '5 minutes')
  ORDER BY id
  FOR UPDATE SKIP LOCKED
  LIMIT 50
)
RETURNING *;
```

`FOR UPDATE SKIP LOCKED` lets two concurrent cron invocations process disjoint batches with no coordination. The `locked_at` staleness window reclaims rows from invocations that timed out mid-flight.

The drain endpoint is authenticated by a shared secret header, rate limited, and returns quickly with a bounded batch size so it never approaches the function timeout. `after()` nudges it right after checkout so the common case is near-real-time rather than waiting for the next cron tick.

### Delivery semantics

At-least-once. Every handler must therefore be idempotent, and `dedupe_key` plus provider-side deduplication (Klaviyo event IDs, Meta `event_id`) makes replays harmless. Exactly-once is not achievable across HTTP boundaries and designing as if it were is how duplicate purchase events get reported to ad platforms.

### Core events

`CartCreated` · `CartItemAdded` · `CheckoutStarted` · `CartAbandoned` · `OrderCreated` · `OrderConfirmed` · `PaymentAuthorized` · `PaymentCaptured` · `PaymentFailed` · `OrderShipped` · `OrderDelivered` · `OrderCancelled` · `OrderRefunded` · `CustomerCreated` · `ConsentChanged`

Each is a versioned, typed payload in `modules/tracking/events.ts` — a domain contract, not an ad-hoc object literal per call site.

### Where n8n fits

The outbox handler does the smallest reliable thing: deliver the event. Multi-step business workflows — fulfilment orchestration, courier label creation, escalations, ops notifications — are handed to n8n via a signed webhook. This keeps branching business logic out of the deploy cycle while the durability guarantee stays in Postgres, where it belongs.

---

## P. CRM migration strategy

The decision is that **Postgres becomes the system of record** and the CRM is progressively reduced to an operations UI and a downstream consumer. Since we own the CRM, we can add an ingest endpoint rather than being constrained by its current public API.

### Four stages, per entity

```mermaid
graph LR
    S1["1. Wrap: browser to CRM becomes browser to Next to CRM adapter"] --> S2
    S2["2. Mirror: write to Postgres, CRM still authoritative"] --> S3
    S3["3. Flip: Postgres authoritative, CRM fed by outbox"] --> S4
    S4["4. Retire: CRM endpoint deleted"]
```

Stage 1 changes no behaviour and no data ownership — it only inserts the server boundary. That is deliberate: it is the lowest-risk change with the highest security payoff, and it must land before anything else.

### Per-entity sequence

Ordered by risk, lowest first.

| Order | Entity | Why here |
| --- | --- | --- |
| 1 | Content (pages, blog) | No money. Also fixes the localhost bug in P0-2 and lets HTML be sanitized on the way in. |
| 2 | Catalog and media | Read-mostly, cacheable, easy to compare against the CRM output. |
| 3 | Pricing and promotions | Must be ours before the cart engine, or the cart engine gets built on CRM pricing. |
| 4 | Cart | No CRM equivalent — `price-cart` is a stateless call. Net-new in Postgres. |
| 5 | Customers and consent | GDPR obligations are easier to satisfy in our own schema. |
| 6 | Orders and payments | Highest risk. Requires the dual-write and reconciliation period below. |
| 7 | Inventory | Follows orders, since order creation is what decrements it. |

### The orders cutover

The only stage that needs real care. Sequence:

1. **Shadow.** Every order is written to Postgres *and* forwarded to the CRM. The CRM stays authoritative. A nightly reconciliation job compares totals, item counts and statuses, and reports drift. Run until drift is zero for a sustained period.
2. **Flip.** Postgres becomes authoritative. The CRM receives orders via an outbox handler calling its ingest endpoint. `orders.crm_order_id` preserves correlation so ops can still find any order in either system.
3. **Backfill.** Historical CRM orders are imported so reporting, customer history and repeat-purchase logic have one complete view.

The rollback path throughout stage 1 is a feature flag that reverts the authority direction — which is only possible because both systems hold the same data during shadow mode.

### What stays in the CRM

Operational tooling that has no reason to move: order management screens, customer support views, fulfilment workflows, back-office reporting. The migration removes the CRM from the *customer request path*, not from the business.

---

## Q. Shopify coexistence

The live site's URL structure, the `_source/rendered/` captures and the GemPages JSON all indicate Shopify origins. Shopify itself is not currently called from application code.

The strategy is that Shopify, if reintroduced, is **one more implementation of `ProductRepository` and `InventoryRepository`** — never a parallel source of truth.

| Concern | Approach |
| --- | --- |
| Catalog | Optional sync into `products` / `variants`, matched on `sku`. Postgres remains authoritative. |
| Inventory | Webhook-driven updates into `inventory_items` with `reason = 'sync'`. |
| Orders | If Shopify handles fulfilment, an outbox handler pushes orders and stores `shopify_order_id`. |
| Checkout | Never Shopify's. Owning checkout is the point of this architecture. |
| URLs | Shopify-compatible paths are preserved as our own routes (see [W](06-platform.md)). |

`_source/gempages/` (14.46 MB of page JSON) stays reference material for visual parity. It is not a runtime content source; it has zero imports today and should keep zero. Anything worth keeping from it becomes a `content_entries` row.

---

## R. Klaviyo architecture

Currently absent from the codebase entirely — a greenfield integration, which means it can be built correctly rather than retrofitted.

All Klaviyo traffic is **server-side via the outbox**. No client SDK, no API key in the browser.

| Event | Trigger | Purpose |
| --- | --- | --- |
| `Viewed Product` | `after()` on PDP render | Browse abandonment |
| `Added to Cart` | `CartItemAdded` | Cart abandonment |
| `Started Checkout` | `CheckoutStarted` | The highest-value flow |
| `Placed Order` | `OrderCreated` | Confirmation, receipts |
| `Fulfilled Order` | `OrderShipped` | Tracking |
| `Refunded Order` | `OrderRefunded` | Service |
| Profile upsert | `CustomerCreated`, `ConsentChanged` | List and consent state |

Design points:

- **Profiles are identified by `(email, market)`.** A subscriber in RS and one in the EU are different marketing contexts even at the same address — different currency, language and legal basis.
- **Consent is enforced before send.** `customer_consents` is checked in the handler; a missing `marketing` grant means the profile update happens without list subscription. Enforcing this in the handler rather than the UI means it cannot be bypassed.
- **Cart abandonment moves server-side.** Today `recordAbandoned()` fires on every email/phone blur, from the browser, with prices attached. It becomes a cart state transition producing one `CartAbandoned` event with a server-computed total and a signed recovery URL that rehydrates the actual server cart.
- **Inbound webhooks** (unsubscribes, profile edits) land on `/api/webhooks/klaviyo`, are HMAC-verified, recorded in `webhook_events`, and update `customer_consents`.

---

## S. Analytics: Meta, TikTok, Google

### Current state

Pixel IDs come from the CRM at runtime. Four inline script blocks are injected via `dangerouslySetInnerHTML` in `_app.tsx` and `ShopTracking.tsx`. Events fire from ~10 client call sites with hardcoded `currency: 'RSD'`. Comments reference server-side CAPI deduplication, but **no CAPI implementation exists in this repository**. Consent is not checked anywhere before firing.

### Target: dual-path with deduplication

```mermaid
graph TD
    Domain["Domain event, e.g. OrderCreated"] --> ID["Server generates commerce_events.event_id"]
    ID --> Server[Server path via outbox]
    ID --> Client[Client path via pixel]
    Server --> CAPI[Meta CAPI]
    Server --> TTE[TikTok Events API]
    Server --> GA[GA4 Measurement Protocol]
    Client --> FB["fbq with eventID"]
    Client --> TT["ttq with event_id"]
    Client --> G[gtag]
    CAPI --> Dedupe[Platform deduplicates on shared event_id]
    FB --> Dedupe
```

The server path is the reliable one — immune to ad blockers, ITP and network failures — and it is durable because it runs through the outbox. The client path adds browser signals the server does not have. The shared `event_id` prevents double counting, which is why it becomes a real column rather than an ad-hoc reuse of the order ID.

### Rules

- **Purchase is server-authoritative.** Fired from the `OrderCreated` outbox handler with the server-computed total. A pixel-only Purchase is a revenue number derived from client state.
- **Currency and value come from the order**, never a hardcoded literal. This is a correctness requirement the moment EUR exists.
- **Consent gates the client path.** No marketing or analytics tag loads before a consent decision. The server path sends only what the recorded legal basis permits.
- **PII is hashed** before leaving our infrastructure (SHA-256 email and phone for advanced matching).
- **Configuration is server-resolved** per market. Different markets can legitimately have different pixels, and pixel IDs stop being pulled through a CRM response at runtime.
- **No inline `dangerouslySetInnerHTML` script blocks.** `next/script` with a strict CSP and nonces replaces them, removing four injection sites and making a real CSP possible.

Attribution capture (`utm_*`, `fbclid`, `ttclid`, `gclid`) moves from `localStorage['noro_attrib']` into `attribution_sessions`, written server-side on first landing via `after()` and linked to the cart and then the order. Attribution then survives cleared storage and cross-device journeys, and cannot be tampered with before it reaches the ad platform.

Continue to [06-platform.md](06-platform.md).
