# CorvusPay card checkout — frontend contract

**Status: frozen (backend Phase 1).** The shapes below are what the storefront front end
consumes and what the backend guarantees. Changing any of them is a contract change that
touches both sides at once; adding an optional field is not.

Types for every shape live in `src/modules/payments/types.ts` and are importable from
`@/modules/payments` in client code (pure TypeScript, no server dependency):
`CheckoutFormContract`, `PublicPaymentStatus`, `PaymentStatus`, `PaymentMessageCode`,
`CheckoutErrorCode`, `cardCheckoutRequestSchema`.

## Principles the front end must respect

1. **No amount, ever.** The browser sends what the customer chose — products, quantities, a
   coupon code, their details, the destination country. The server prices the cart and signs
   the provider form. A request body carrying `amount`, `total`, `currency`, `price` or any
   monetary field is refused (`422 invalid_request`), not ignored.
2. **The form is opaque.** The checkout response contains a signed form. Render every field
   as a hidden input, exactly as received, and submit it. Do not add, drop, reorder-for-effect
   or alter a field; the signature covers all of them and CorvusPay refuses a mismatch.
3. **A redirect proves nothing.** When CorvusPay sends the customer back, the backend verifies
   the return and then asks CorvusPay what happened. The result page must read the status
   endpoint and show what *it* says. Never infer success from being on the success path.
4. **One idempotency key per checkout.** Mint a key (`newIdempotencyKey()` from
   `src/lib/idempotency.ts`) when the customer first submits, reuse it for every retry of that
   same submission, and discard it when the cart changes or the payment ends. Reusing a key
   with different content is refused (`409 idempotency_conflict`).
5. **The attempt id is the only thing the browser holds.** It is opaque and unguessable; it
   unlocks a status word and nothing else. Keep it in memory or session storage for the
   result page; never treat it as an order number.

## 1. Start a card checkout

`POST /api/v1/payments/corvus/checkout`

Headers: `Content-Type: application/json`, `Idempotency-Key: <key>` (8–128 characters).

The market (EU / RS) is resolved from the host and the market cookie, exactly as pages
resolve it. It is **not** taken from the body.

### Request body

```jsonc
{
  "items": [{"handle": "noro-drops", "variant_id": null, "qty": 3}], // 1–50 lines
  "coupon_code": "WELCOME",              // optional; a code, never a discount amount
  "customer": {
    "first_name": "Ana",
    "last_name": "Horvat",
    "email": "ana@example.com",          // required for card payments
    "phone": "+385911234567",
    "address": "Ilica 1",
    "city": "Zagreb",
    "zip": "10000",
    "country": "HR"                       // ISO 3166-1 alpha-2, must be served by the market
  },
  "payment_type": "one_time",            // or "subscription"
  "subscription_consent": {"accepted": true, "version": "2026-08"}, // required for subscription
  "companyName": "",                     // honeypot: leave empty
  "cart_token": null,                    // optional
  "landing_page_url": null               // optional
}
```

`items[]` and `customer` mirror the cash-on-delivery order body (`/api/v1/shop/orders`), plus
the required `country`. Unknown keys are refused.

### Success — `200`

```json
{
  "paymentAttemptId": "1f3c9a2e-…",
  "status": "pending_redirect",
  "form": {
    "action": "https://wallet.test.corvuspay.com/checkout/",
    "method": "POST",
    "fields": {
      "version": "1.6",
      "store_id": "…",
      "order_number": "N…",
      "language": "en",
      "currency": "EUR",
      "amount": "43.90",
      "cart": "noro-dropsx3",
      "require_complete": "false",
      "cardholder_country_code": "HR",
      "success_url": "https://noro.eu/api/v1/payments/corvus/return/success",
      "cancel_url": "https://noro.eu/api/v1/payments/corvus/return/cancel",
      "best_before": "1787834100",
      "cardholder_name": "Ana",
      "cardholder_surname": "Horvat",
      "cardholder_email": "ana@example.com",
      "signature": "…"
    }
  }
}
```

Render:

```html
<form method="POST" action="{form.action}">
  <!-- one hidden input per entry of form.fields, name = key, value = value -->
</form>
```

and submit it (programmatically or with a button). `best_before` is a UNIX timestamp; the
form is valid for at most 15 minutes. A repeat `POST` with the same key and content before
that returns the **same** form; after it, or after the customer cancelled on the hosted
form, a **new** attempt (new `paymentAttemptId`, new `order_number`) under the same
checkout.

The response never contains a secret. `store_id` is the one identifier CorvusPay requires in
the form and is not confidential.

### Refusals

Envelope: `{"ok": false, "error": "<code>", "detail"?: {…}, "paymentAttemptId"?: "…"}`.

| HTTP | `error` | Meaning | Front-end action |
| --- | --- | --- | --- |
| 400 | `idempotency_key_required` | Header missing or malformed | Mint a key and retry. |
| 422 | `invalid_request` | Body failed validation (`issues[]` lists paths and codes; never values) | Fix the form; if `items[…].price`-like keys are present, remove them. |
| 403 | `card_payments_unavailable` | Card payments are not offered on this market (`detail.reason`: `market_disabled` — RS today — or a membership/currency reason) | Offer cash on delivery where the market has it; do not retry. |
| 422 | `country_not_served` | `customer.country` is not a country of this market | Ask for a served country. |
| 503 | `payment_provider_unconfigured` | The market's provider account is not configured on this deployment | Show "card payments temporarily unavailable"; do not retry in a loop. |
| 503 | `payments_unavailable` | The deployment has no database for the payment boundary | Same as above. Also answered by the status and return routes. |
| 409 | `subscriptions_unavailable` | Subscriptions are not enabled on this deployment | Offer one-time purchase. |
| 422 | `subscription_consent_required` | `payment_type: subscription` without `subscription_consent` | Show the consent checkbox. |
| 422 / 503 | `pricing_failed` | The cart could not be priced (`detail.code` is a pricing failure code, e.g. `coupon_expired`, `unknown_product`, `price_list_not_resolved`; `detail.origin` is `customer_input`, `configuration` or `authority`) | `customer_input`: tell the customer. `authority` (503): retry later. `configuration`: not retryable. |
| 500 | `pricing_invalid` | The priced result failed the server's own consistency checks | Report; do not retry. |
| 409 | `idempotency_conflict` | Same key, different content — or the same cart now prices differently (`detail.reason: price_changed`) | Mint a new key; show the customer the current price. |
| 409 | `checkout_closed` | This checkout already has a payment in flight or completed; `paymentAttemptId` names it | Go to the result page for that attempt. |
| 500 | `internal_error` | — | Report. |

The honeypot (`companyName` non-empty) is answered with `200 {"ok": true}` and no form.

## 2. The customer comes back

CorvusPay sends the browser to one of two backend routes (POST or GET; the backend accepts
both). **The front end never handles these URLs.** Each verifies what it can, records what
happened, and redirects (`303`) to:

```
{CORVUSPAY_RESULT_PATH}?attempt=<paymentAttemptId>
```

— by default `/checkouts/payment-result?attempt=…` on the same origin. When the return
cannot be matched to an attempt or fails verification, the redirect is
`{CORVUSPAY_RESULT_PATH}?outcome=invalid` with no attempt id.

The query string carries **nothing else**: no outcome, no order number, no amount. A
customer who cancelled and a customer who paid arrive at the same page with an attempt id;
the status endpoint tells them apart.

## 3. Read the status

`GET /api/v1/payments/{paymentAttemptId}/status` — no headers required, never cached.

```json
{
  "paymentAttemptId": "1f3c9a2e-…",
  "status": "pending_confirmation",
  "terminal": false,
  "orderId": null,
  "messageCode": "awaiting_confirmation"
}
```

| Field | Meaning |
| --- | --- |
| `status` | One of `created`, `pending_redirect`, `pending_confirmation`, `authorized`, `paid`, `declined`, `cancelled`, `expired`, `refund_pending`, `partially_refunded`, `refunded`, `failed`. |
| `terminal` | `false` while `status` is `created`, `pending_redirect` or `pending_confirmation` — keep polling (suggested: every 2–3 s for up to ~60 s, then show the "still confirming" copy with a refresh action). `true` otherwise — stop. |
| `orderId` | The order-of-record identifier once the paid checkout has been handed to it. **Always `null` today**: the CRM has no prepaid-order contract yet (see below). Do not show "order number" copy that depends on it. |
| `messageCode` | Which copy to show. Stable identifiers, never provider text. |

`404 {"ok": false, "error": "not_found"}` for an unknown or malformed id.

### `messageCode` → what to say

| `messageCode` | Typical `status` | Copy intent |
| --- | --- | --- |
| `awaiting_redirect` | `pending_redirect` | The customer has not paid yet (form issued, no return). Offer "continue to payment" or "start again". |
| `awaiting_confirmation` | `pending_confirmation` | "Confirming your payment…" Keep polling. |
| `confirmation_delayed` | `pending_confirmation` | The provider could not be asked yet. "Your payment is being confirmed; you will receive an email." Stop polling after the window; do not say it failed. |
| `payment_confirmed` | `paid` | Success. |
| `payment_authorized` | `authorized` | Amount reserved (preauthorization mode only). Treat as success for the customer. |
| `payment_declined` | `declined` | Declined by the bank. Offer to try again (new checkout with a **new** idempotency key). |
| `payment_cancelled` | `cancelled` | Voided. Offer to try again. |
| `cancelled_by_customer` | `pending_redirect` | The customer left the hosted form. Offer to try again; the backend issues a fresh attempt on the next checkout with the same key. |
| `payment_expired` | `expired` | Nothing conclusive arrived in time. Offer to try again. |
| `payment_refund_pending` / `payment_partially_refunded` / `payment_refunded` | refund states | Not reachable from the checkout flow; operator states. |
| `payment_failed` | `failed` | An inconsistency the backend refused to call paid. "Please contact us"; do not retry automatically. |

## 4. What is **not** in this contract

- **Any CorvusPay URL, store id, secret key or certificate in client code.** The browser
  learns the hosted-form URL and the store id only inside a signed form, per checkout.
- **`orderId` being set.** Until the CRM offers a prepaid-order endpoint, a paid card checkout
  is recorded as `paid` with `handoff_status = 'blocked'` and no order exists in the CRM.
  Confirmation emails and the thank-you page's order lookup (`/api/v1/shop/orders/{oid}`)
  therefore do not apply to card payments yet.
- **The RS market.** `POST …/checkout` on `noro.rs` answers `403 card_payments_unavailable`
  until CorvusPay confirms the merchant structure. The checkout page should not offer a card
  option there.
- **Subscriptions beyond the first charge.** `payment_type: subscription` performs the initial
  payment only; recurring charges are not sent until CorvusPay confirms the hash formula.
- **Live `/status` confirmation.** Without the client certificate every verified return sits
  in `pending_confirmation` → `confirmation_delayed`. The front end must handle that state as
  "in progress", not as failure.

## 5. Sequence

```
browser                       storefront backend                     CorvusPay
  │  POST /checkout (+key)         │                                      │
  │ ──────────────────────────────▶│ price cart, persist intent+attempt,  │
  │                                │ sign form (secret key stays here)    │
  │ ◀────────────────────────────── 200 {paymentAttemptId, form}          │
  │  auto-submit form ───────────────────────────────────────────────────▶│ hosted card form
  │                                │                                      │
  │ ◀─────────────────────────────────────────── redirect to success_url ─│
  │  POST/GET /return/success ────▶│ verify signature → pending_confirmation
  │                                │ ask /status (if certificate) → paid/declined
  │ ◀── 303 /checkouts/payment-result?attempt=<id>                        │
  │  GET /payments/<id>/status ───▶│                                      │
  │ ◀── {status, terminal, messageCode}                                   │
```
