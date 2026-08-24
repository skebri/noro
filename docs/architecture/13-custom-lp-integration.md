# Custom Landing Page — Integration Specification

[← Order intake boundary](12-order-intake-boundary.md)

**Status:** Specification. The endpoint exists and is dark; **no credential has been provisioned**, so every signed request is currently refused with `unknown_credential`.
**Audience:** whoever builds or maintains a Noro landing page.
**Date:** 2026-08-15

---

## The endpoint

```text
POST https://<noro-host>/api/v1/commerce/orders
Content-Type: application/json
```

One URL, versioned. It is a **commerce** contract, not a storefront contract: it does not change when Noro's own checkout UI changes.

---

## Two supported patterns

### Preferred — your server signs the request

```text
customer's browser
      │  your own form post
      ▼
your backend                 ← the shared secret lives here, and only here
      │  signed HTTPS
      ▼
Noro Intake API
```

Your backend holds a key id and a shared secret, and signs each request. This is the pattern to build against.

### First-party — Noro's own storefront

```text
browser  ──►  Noro's Next.js server  ──►  intake service (in process)
```

Only for pages served by Noro's own application. Nothing crosses the network with a credential, because there is no credential: trust comes from the deployment the code is running in. Not available to an externally hosted landing page.

---

## If your landing page has no backend

**Do not put the integration secret in JavaScript.** A secret in browser code is not a secret — it is a published key with which anyone can submit orders as your landing page, at any price, in any volume, to any address.

There is no adapter for direct-browser submission today, and enabling one is not a matter of relaxing a check. It needs its own design:

- exact trusted host mapping, maintained server-side;
- origin checks as a **secondary** signal only — a browser sets `Origin` honestly, and anything that is not a browser sets it to whatever it likes, so it is not authentication;
- durable, distributed rate limiting keyed on IP;
- bot protection;
- short-lived, server-minted tokens where a page can obtain one.

If your page must submit from the browser, say so before you build. The answer is a dedicated public adapter, not a shared secret shipped to every visitor.

---

## Authentication

Four headers:

| Header | Value |
| --- | --- |
| `x-noro-key-id` | your key identifier, e.g. `lp_drops_01`. Public; sent in the clear. |
| `x-noro-timestamp` | Unix **seconds**. Must be within 300 seconds of Noro's clock. |
| `x-noro-signature` | lowercase hex HMAC-SHA256, see below |
| `x-noro-nonce` | optional; a unique value per request |

### What you sign

Six lines, joined with `\n`:

```text
NORO-INTAKE-V1
POST
/api/v1/commerce/orders
1786800000
lp_drops_01
<lowercase hex SHA-256 of the exact request body bytes>
```

Then `HMAC-SHA256(secret, thatString)`, hex, lowercase.

**Sign the bytes you send.** Serialise your JSON once, hash that exact string, and send that exact string. Re-serialising between hashing and sending changes key order or whitespace, the digest stops matching, and every request fails verification. This is the most common way this goes wrong.

```js
import {createHash, createHmac} from 'node:crypto';

const rawBody = JSON.stringify(submission);        // once
const timestamp = String(Math.floor(Date.now() / 1000));

const signingString = [
  'NORO-INTAKE-V1',
  'POST',
  '/api/v1/commerce/orders',
  timestamp,
  keyId,
  createHash('sha256').update(rawBody, 'utf8').digest('hex'),
].join('\n');

const signature = createHmac('sha256', secret).update(signingString, 'utf8').digest('hex');

await fetch(`${noroHost}/api/v1/commerce/orders`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-noro-key-id': keyId,
    'x-noro-timestamp': timestamp,
    'x-noro-signature': signature,
  },
  body: rawBody,                                   // the same string that was hashed
});
```

---

## Request body

Strict. **Any field not listed is rejected**, at every level of nesting, and the response names it. This is deliberate: a field that is silently discarded is a field a landing page keeps sending for a year, believing it applied.

```jsonc
{
  "source": "landing_page",
  "sourceReference": "lp-2026-000123",

  "customer": {
    "firstName": "Ana",
    "lastName": "Marić",
    "phone": "+381601234567",
    "email": "ana@example.com",        // optional — COD orders often have none
    "address": "Ulica Kneza Miloša 12",
    "city": "Beograd",
    "postalCode": "11000",             // optional
    "country": "Srbija"                // free text; Noro normalises it
  },

  "attribution": {
    "domainOrigin": "drops.noro.rs",   // required
    "landingPageUrl": "…",             // all others optional
    "utmSource": "…", "utmMedium": "…", "utmCampaign": "…",
    "campaignId": "…", "adsetId": "…", "adId": "…",
    "fbclid": "…", "ttclid": "…", "gclid": "…",
    "referrer": "…", "eventId": "…"
  },

  "items": [
    {
      "handle": "noro-tape",           // or channelSku / channelProductId / channelVariantId
      "quantity": 2
    }
  ],

  "selectedOffer": "tier-2",           // optional — for tier-based pages that send no lines
  "couponCode": "SPRING",              // optional
  "marketHint": "RS",                  // optional, advisory only, never decides anything
  "note": "Leave with the neighbour"   // optional
}
```

Maximum body size: **64 KiB**.

### Fields you must not send

These are decided by Noro's server, and sending one is a `422` rather than a silent strip:

```text
channel            trustedMarketScope    market       marketId
marketCountryId    allowedMarkets        priceList    vatRate
commercialStatus   omsRoute              price        unit_price
total              codAmount             currency
```

**Prices in particular.** Noro's server decides price, tax, currency, shipping and the COD amount. A landing page that asserts a price is a landing page anyone can buy from at any price. Send `{handle | channelSku, quantity}` — or `selectedOffer` — and nothing else about money.

`marketHint` is the one exception, and it is advisory: Noro re-derives the market from the destination country and the trusted context, records a mismatch, and never routes by your guess.

---

## `sourceReference` — the most important field

It identifies **the customer's order attempt**, not the HTTP request.

- Generate it once, when the customer first submits.
- **Reuse it for every retry** of that same submission — network timeout, double click, server error.
- Generate a **new** one for the customer's next order.

Get this right and a timeout cannot create a second delivery. Get it wrong — a fresh UUID per HTTP attempt — and the retry that follows a timeout creates a second real order with a second real parcel. That has happened, and it is what this field exists to prevent.

---

## Responses

| Status | Meaning | What to do |
| --- | --- | --- |
| `201` | `order_accepted` — Noro has taken responsibility | show the customer a confirmation |
| `202` | received and retained; Noro cannot complete it yet | show the customer a confirmation. **Do not retry.** |
| `200` | you had already sent this; nothing was created | treat as the state in the body |
| `422` | the submission is stored and something must be corrected | fix and resubmit with a **new** `sourceReference` |
| `400` | the body is not JSON, or has no usable `source` / `sourceReference` | fix the client |
| `401` | authentication failed | check clock skew, key id, signing string |
| `403` | authenticated, not permitted | contact Noro |
| `409` | this `sourceReference` already exists with a **different** order | use a new reference, or resubmit the original unchanged |
| `413` | body over 64 KiB | |
| `429` | rate limited | honour `Retry-After` |
| `503` | **nothing was stored** | retry with the same `sourceReference` |

```json
{
  "submissionId": "0f5c…",
  "state": "needs_operator",
  "reference": "lp-2026-000123",
  "orderAccepted": false,
  "replay": false,
  "failure": {"code": "price_list_unavailable", "origin": "configuration"}
}
```

### `202` is a success

Read this carefully, because it is the case you will see most.

`202` means Noro **received and retained** the order and cannot yet complete it — usually because something in Noro's configuration is incomplete (`origin: "configuration"`). The customer's data is safe, an operator will finish it, and **there is nothing for you to retry**. Retrying will return `200` with the same result.

`503` is the only status that means data was **not** stored, and the only one you should retry with the same reference.

### `orderAccepted`

`true` for exactly one state. If you display "order confirmed" differently from "we have your order", branch on this field rather than on the status code.

### Errors are stored too

A `422` still returns a `submissionId`. The submission is in Noro's inbox and an operator can see it. `issues` names the offending paths and key names:

```json
{
  "submissionId": "…",
  "state": "submission_rejected",
  "reference": "lp-2026-000123",
  "orderAccepted": false,
  "replay": false,
  "failure": {"code": "invalid_submission_schema", "origin": "customer_input"},
  "issues": [{"path": "items.0", "code": "unrecognized_keys", "keys": ["unit_price"]}]
}
```

---

## Failure codes

`origin: "customer_input"` — something in the submission must change:

| Code | Meaning |
| --- | --- |
| `invalid_submission_schema` | a field is missing, malformed, or not part of the contract |
| `unknown_country` | the country text matched no known country |
| `ambiguous_country` | legible, and two countries could claim it |
| `payment_method_not_offered` | that method is not offered where this order is going |

`origin: "configuration"` — Noro's problem. **The order is retained. Do not retry.**

`market_not_found`, `market_not_live`, `market_country_not_found`, `market_country_disabled`, `payment_method_unavailable`, `price_list_unavailable`, `tax_configuration_unverified`, `oms_route_not_found`, `invalid_channel_context`, `market_scope_not_established`, `ambiguous_market_resolution`.

---

## Current state — read before integrating

**The endpoint is dark and no credential exists.** Every signed request today returns `401 unknown_credential`. Contact Noro to be provisioned with a key id and a secret.

**Pricing authority is not connected.** No price list is configured for any live market, so a submission that passes validation and resolves a market is currently held as `202 needs_operator` with `price_list_unavailable`. This is expected, and it is why the endpoint is not yet the production order path. Build against it; do not cut over to it.

**Replay protection inside the 300-second window is not durable.** The timestamp window is enforced; nonce tracking is not yet backed by shared storage.

---

## Checklist

- [ ] The secret is on your server. It is not in JavaScript, not in a bundle, not in a public repository.
- [ ] You serialise the body once and hash and send the same string.
- [ ] Your server clock is synchronised. 300 seconds is the whole tolerance.
- [ ] `sourceReference` is stable across retries of one customer submission, and new for a new order.
- [ ] You send no price, total, currency, market or channel.
- [ ] You treat `202` as success and do not retry it.
- [ ] You retry `503` — and only `503` — with the same `sourceReference`.
- [ ] You branch customer-facing copy on `orderAccepted`, not on the status code.
