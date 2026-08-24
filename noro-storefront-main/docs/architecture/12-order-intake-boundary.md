# Versioned Unified Order Intake Boundary

[← Order intake lifecycle](11-order-intake-lifecycle.md) · [Commercial resolution](10-commercial-resolution.md) · [Custom LP integration →](13-custom-lp-integration.md)

**Status:** Built, tested, and **dark**. Nothing routes traffic to it. No credential is provisioned. Production order flow is unchanged.
**Not:** a production-complete order API. Pricing authority is not connected — see [§ Pricing](#pricing).
**Date:** 2026-08-15
**Code:** `src/app/api/v1/commerce/orders/route.ts`, `src/modules/commerce/{ingress,intake-service,intake-http,submissions,submission-repository,postgres-submission-repository,intake-server}.ts`, `src/server/db/schema/submissions.ts`

---

## What this is

The first durable, internet-facing boundary for Noro commerce. It receives a submission, establishes who the caller is **server-side**, stores the submission before doing any commercial work, resolves what Noro can sell, and records one of three dispositions. Then it stops.

```text
Commerce entry
      ↓
POST /api/v1/commerce/orders        transport only
      ↓
Ingress adapter                     channel + trusted scope, from the credential
      ↓
processOrderSubmission              everything below is transport-independent
      ↓
  identity                          source + sourceReference, before validation
      ↓
  strict validation                 orderSubmission, .strict() at every level
      ↓
  semantic fingerprint              sha256 of canonical content
      ↓
  claim                             one atomic statement; durable from here on
      ↓
  resolveCommercialContext          country normalisation, market, payment, price, VAT
      ↓
  submissionDispositionFor
      ↓
 ┌────────────────────┬────────────────────┬────────────────────┐
 │ submission_rejected│   needs_operator   │   order_accepted   │
 └────────────────────┴────────────────────┴────────────────────┘
      ↓
     STOP
```

There is no next arrow. No OMS is called, no shipment is created, no credential is resolved, no canonical order is written.

---

## The endpoint

```text
POST /api/v1/commerce/orders
```

Exactly one route. No unversioned alias, no `/api/commerce/v1/...` variant, no trailing-slash form — two URLs that do the same thing become two behaviours the day one of them is patched.

The version sits before the domain (`/api/v1/commerce/...` rather than `/api/commerce/v1/...`) so that a second commerce resource does not have to invent its own scheme. `commerce` names the domain rather than the storefront, which is the point: a landing page integrating against this contract must not have to change when Noro's own checkout UI is rebuilt.

`src/proxy.ts` already excludes `/api/` from its matcher, so nothing rewrites the path between a client and this handler. That matters because the path is part of the signed material.

---

## Trust: different callers, different models

**The single most important rule: a request body cannot decide what its caller is.** `resolveCommercialContext` trusts `channel` and `trustedMarketScope` by contract; this boundary is where that trust is made real.

There is deliberately **no universal `X-Noro-API-Key`**. Noro's callers are not one kind of thing, and pretending they are is how a shared secret ends up in browser JavaScript.

| Caller | Ingress | Trust established by | State |
| --- | --- | --- | --- |
| Noro's own server, for a browser | `first_party_server` | the deployment the code runs in; no credential travels | **implemented**, not wired to any page |
| Partner landing page with a backend | `server_integration` | HMAC over method, path, timestamp, key id, body digest | **implemented**, no credential provisioned |
| Shopify | `shopify_webhook` | Shopify's own base64 HMAC over the raw body | **implemented**, no shop registered |
| Admin / migration / system / n8n | `internal_service` | `INTERNAL_API_SECRET`, then an explicitly named internal channel | **implemented and live** where the secret is set |
| Landing page with no backend | `public_browser` | — | **no adapter**; see [13-custom-lp-integration.md](13-custom-lp-integration.md) |

### `AuthenticatedIntakeContext`

```ts
type AuthenticatedIntakeContext = {
  readonly channel: IntakeChannel;
  readonly ingressType: IngressType;
  readonly trustedMarketScope: readonly CommercialMarketCode[] | null;
  readonly trustedDomain: string | null;
  readonly credentialIdentity: string | null;
} & {readonly [serverIssued]: 'noro-ingress'};
```

Unforgeable twice over:

1. **At the type level** — the brand is a `unique symbol` this module does not export, so an object literal cannot satisfy the type from outside.
2. **At runtime** — every issued context is recorded in a module-private `WeakSet`. `processOrderSubmission` checks membership before doing anything, so a cast, a spread copy or a body-derived object is refused with `untrusted_context`.

The second is what actually holds. A cast gets past the compiler; it does not get past the check.

**None of the five factories reads a request body.** That is the property that makes a public submission unable to nominate `admin`, widen its market scope, or reach `EU`.

### First-party is not an HTTP strategy

Worth stating plainly, because it is the design decision most likely to be misread. A browser cannot hold a secret — anything a browser can present, anyone can present — so first-party trust cannot come from the request. It comes from *where the code is running*:

```text
browser  ──►  Noro Next.js server  ──►  processOrderSubmission   (in process)
```

`firstPartyIntakeContext({host})` is callable only from Noro's own server code, and it derives scope from the deployment's hostname matched against `TRUSTED_COMMERCIAL_DOMAINS`. It is **not** registered as a strategy on the public endpoint, so a browser posting directly to `/api/v1/commerce/orders` is refused with `no_credential_presented`.

An unrecognised host — a preview deployment, `localhost` — yields a null scope rather than a guess. `global_store` requires trusted scope, so the submission is received, stored, and held as `needs_operator` with `market_scope_not_established`. The customer's data survives a deployment nobody finished configuring; the sale is not silently accepted on one.

### HMAC

The signed material:

```text
NORO-INTAKE-V1
POST
/api/v1/commerce/orders
1786800000
lp_drops_01
<sha256 hex of the raw body>
```

Every line prevents a specific attack: the version stops scheme confusion, method and path stop a signature being replayed on another endpoint, the timestamp is *signed* so it cannot be moved forward, the key id stops a signature being replayed under another identity, and the body digest is fixed-length so comparison cost does not scale with payload size. Comparison is constant-time via `safeEqual`.

The credential must name a **public** channel. A registry row naming `admin` is refused with `channel_not_permitted` — so even a write to the credential store does not reach an internal context.

**Replay:** the timestamp window (300s) is always enforced. Nonce tracking exists as an interface (`IntakeReplayGuard`) with a process-local implementation for tests. The production guard is `noReplayGuard`, because durable nonce storage needs shared state that is not provisioned. Inside the window, a captured request can be replayed. **This is a real gap** — recorded rather than papered over with an in-process cache that does nothing across instances.

### Secrets

Credentials are referenced, never stored. `IntakeCredential.secretReference` takes the same `env:` / `secret:` / `vault:` / `n8n:` scheme that `oms_routes.credentials_reference` already enforces with a check constraint. `environmentSecretResolver` resolves `env:` only; the other three return null and the request is refused with `credential_secret_unavailable`. Refusing is the point — an unresolvable secret must never fall back to a weaker check.

No credential value is created in any Postgres commerce table.

---

## The shared service

```ts
function processOrderSubmission(
  deps: OrderIntakeDependencies,
  request: {context: AuthenticatedIntakeContext; body: unknown},
): Promise<OrderIntakeResult>;
```

Business logic does not live in the route handler. The handler does transport — size, raw body, authentication, rate limiting, parse, serialise — and everything that has to be *decided* about a customer's order is in the service. A Shopify webhook, an internal call, an admin action and a migration converge on identical behaviour without the route being involved.

`OrderIntakeResult` is one of: `untrusted_context`, `unidentifiable`, `recorded`, `idempotency_conflict`, `persistence_unavailable`.

---

## `order_submissions`

A durable inbox, **not** a canonical `orders` table, and named so it cannot be mistaken for one.

```sql
id                  uuid  primary key
source              order_source              -- enum, mirrors ORDER_SOURCES
source_reference    text
idempotency_key     text                      -- derived; check enforces it
content_hash        text                      -- sha256 of canonical content

ingress_type        order_submission_ingress
trusted_channel     intake_channel
credential_identity text                      -- key id; never a secret
trusted_domain      text
trusted_market_scope text[]
reported_domain_origin text                   -- attribution only

payload_version     text
received_payload    jsonb  not null           -- forensic
normalized_submission jsonb                   -- null only for a schema refusal

state               order_submission_state
failure_code        text
failure_origin      submission_failure_origin
commercial_commitment boolean

country_iso2        char(2)                   -- normalised, not what was typed
market_id           uuid
market_country_id   uuid
market_code         text
currency            char(3)
payment_method      payment_method
commercial_resolution_snapshot jsonb

canonical_order_id  text                      -- nullable, unbound. See below.

received_at         timestamptz
resolved_at         timestamptz
updated_at          timestamptz
```

### Constraints, and the failure each one prevents

| Constraint | Prevents |
| --- | --- |
| `UNIQUE (source, source_reference)` | one customer order becoming two parcels |
| `UNIQUE (idempotency_key)` | the same, by the key every lookup uses |
| `idempotency_key = source::text \|\| ':' \|\| source_reference` | a key that disagrees with the identity it claims |
| `commercial_commitment = (state = 'order_accepted')` | a retained submission recorded as a sale |
| `(failure_code is not null) = (state in ('needs_operator','submission_rejected'))` | a held row with no reason, or an accepted row with one |
| `(failure_code is null) = (failure_origin is null)` | a failure with no owner |
| `failure_code ~ '^[a-z][a-z0-9_]{2,60}$'` | free text where a vocabulary belongs |
| `(resolved_at is null) = (state = 'submission_received')` | a row claiming to be resolved and received at once |
| `content_hash ~ '^[a-f0-9]{64}$'` | a fingerprint computed some other way |
| `normalized_submission is not null or coalesce(failure_code,'') = 'invalid_submission_schema'` | a stored submission with nothing normalised |

The `coalesce` in the last one is load-bearing: a check constraint **passes** when it evaluates to `NULL`, so a bare `failure_code = '…'` against a null code would let any row through. A test asserts exactly that case.

### No foreign keys

Deliberate, and there are two different reasons.

**`canonical_order_id`** has no target. The order of record is the CRM's `noro_orders`, in a database this repository cannot reach and whose ownership and schema are unverified (Contradiction 3 in [09-integration-audit.md](09-integration-audit.md)). The seam is written down; the constraint is not invented.

**`market_id`, `market_country_id`** are recorded facts about what was true at receipt. A foreign key would give configuration two ways to damage an audit record: a cascade would delete a customer's submission because a market was retired, and `on delete set null` would rewrite history. `market_code` is stored alongside so the answer stays readable after the configuration it came from is gone.

A test asserts the table has zero foreign keys, and that no `orders`, `noro_orders` or `order_items` table was created.

---

## PII

`received_payload` and `normalized_submission` contain the customer's **name, phone, optional email, street address, city and postal code**, plus their order lines and marketing attribution.

**Why it is stored:** an order Noro cannot yet accept has to be recoverable by an operator who phones the customer, which is how most of the Balkan operation already works. Storing less would mean that a Noro configuration gap — a missing price list — destroys a sale rather than delaying it. That is the failure this whole phase exists to prevent.

**What never enters a log:**

- `IntakeDiagnostics` is PII-free **by construction, not by redaction**. Every field is an identifier Noro minted, a code from a closed vocabulary, or a boolean.
- **`sourceReference` is deliberately not logged.** It is a string a third party chose, and a landing page that used a phone number as its reference would put one in every line. `submissionId` correlates just as well.
- No payload, no country text, no truncated address. `countryIso2` is the *normalised* two-letter code.
- `OrderSubmissionRecord` — what application code holds after a write — **does not carry the payload at all**. The repository selects an explicit column list. The cheapest PII control available is for the service never to receive the data back.
- Errors go through `src/server/logging.ts`, whose deny-list and redaction are a second layer, not the first.

**Not in an idempotency key:** the key is `source:sourceReference`. The content fingerprint is a SHA-256 that is never returned to a caller — publishing it would let an attacker confirm a guessed address.

**Not in API errors:** validation issues carry paths, codes and offending *key names* — never submitted values.

**Retention:** no deletion schedule is implemented, because no current requirement defines one. What is written down is what the table holds and why, so that a retention decision can be made against facts. A GDPR erasure path will need to cover this table.

*Known cosmetic effect:* the shared logger redacts runs of nine or more digits. A UUID whose final hex group happens to be all digits (~0.5% of ids) is partially redacted in logs. Over-redaction is the fail-safe direction.

---

## Raw versus normalized

Both are stored, and they are not two competing truths.

`received_payload` is forensic: what arrived, after JSON parsing and before anything else. It exists because the interesting failures are the ones where normalisation is what went wrong — a legacy page sending a field it believes has effect, a country alias whose meaning changed, an operator who needs to see what the customer actually typed.

`normalized_submission` is the validated `orderSubmission`. It is null in exactly one case: the schema refused the body, so there was nothing valid to normalise.

**Neither is ever commercial authority.** A price in the received payload is refused by `.strict()` and never reaches storage, and nothing downstream reads money from either column.

---

## Idempotency

### The database invariant

`UNIQUE (source, source_reference)`, plus `UNIQUE (idempotency_key)`.

### The claim is one statement

```sql
with attempted as (
  insert into order_submissions (…) values (…)
  on conflict (source, source_reference) do nothing
  returning …, true as created
)
select … from attempted
union all
select …, false from order_submissions
where idempotency_key = $1 and not exists (select 1 from attempted)
```

One statement, one snapshot, no window between "is it there" and "put it there". `SELECT`-then-`INSERT` is the race two simultaneous submissions actually take, and it ends in two rows.

The `union all` arm makes the loser's answer *correct*, not merely harmless: `ON CONFLICT DO NOTHING` blocks while a conflicting insert is uncommitted and returns no row once it commits, so by the time the second arm runs the winner's row is visible. The loser reads the winner's identity rather than an empty result it would have to poll for.

### Semantic equality

The fingerprint is SHA-256 over a **canonical normalised form**, never over raw JSON text — so key ordering and whitespace cannot make one order look like two.

**Material** (changes what ships, to whom, or what it costs): `source`, `sourceReference`, every `customer` field, `items`, `selectedOffer`, `couponCode`, `note`. A delivery note is included because an operator acts on it.

**Not material:** the whole `attribution` object and `marketHint`. Attribution contains the fields that vary per attempt — `eventId` is server-generated when absent, click identifiers change between a submission and its retry — so including it would turn ordinary retries into conflicts, which is how people end up switching idempotency off. `marketHint` is never load-bearing anywhere else.

**Normalisation is per field, not blanket:**

| Field | Rule | Why |
| --- | --- | --- |
| names, address, city, country, note | case-folded, whitespace collapsed | `Ulica  5` and `ulica 5` are one address |
| `phone` | digits and a leading `+` | `+381 60 123-4567` is not a different number |
| `email`, `postalCode`, `couponCode` | case-folded, de-spaced | conventionally case-insensitive |
| `channelSku`, `channelVariantId`, `handle` | **case preserved** | merging two SKUs a catalogue distinguishes sends the wrong parcel |
| `items` | sorted by canonical form | line order is a property of the request, not the order |

A body that failed validation has no canonical form, so it is fingerprinted by its bytes under a domain-separated prefix — two identical refused bodies are one row, and it cannot collide with a valid submission's fingerprint.

### Replay behaviour

| Situation | Result |
| --- | --- |
| Same identity, same content, already decided | `200`, the recorded state. Resolution is **not** re-run — a configuration change must not silently rewrite a recorded acceptance. |
| Same identity, same content, still `submission_received` | Resolution is completed now. This makes an interrupted attempt self-healing. |
| Same identity, different content | `409 idempotency_conflict`. The original is not overwritten, not merged, not re-resolved. |
| Different source, same reference | Two rows. Shopify order `1001` and spreadsheet row `1001` are different orders. |

---

## Lifecycle

| Resolution outcome | State | Commitment | Who acts |
| --- | --- | --- | --- |
| resolved | `order_accepted` | **yes** | fulfilment |
| failed, origin `configuration` | `needs_operator` | no | Noro |
| failed, origin `customer_input` | `submission_rejected` | no | the customer |
| resolution not completed | `submission_received` | no | nobody yet |

`submissionDispositionFor` is the whole mapping, and `commercialCommitment` is true in exactly one branch. The database checks the same thing again.

### Customer-input versus configuration

The line is drawn at **identity**, not at validity:

- **No usable `source` / `sourceReference`** → `400`, nothing stored. There is nothing to be idempotent about, and storing it would accept unbounded unaddressable rows from anything that can reach the endpoint.
- **Identity present, schema refused** → stored as `submission_rejected` / `invalid_submission_schema`.
- **Valid submission, resolution failed on customer input** → stored as `submission_rejected` with the resolver's code.
- **Valid submission, resolution failed on Noro's configuration** → stored as `needs_operator`.

The rule is not ad hoc: *if there is enough identity to store it idempotently, it is stored.*

### Configuration failure never loses data

The order of operations is the safety property. **Claim before resolve.** The customer's data is durable before Noro asks itself any question it might not be able to answer.

Two writes, not one transaction, and that is deliberate: if the insert and the disposition were one transaction, a crash or a database error during resolution would roll the receipt back too. Two writes mean the worst case is a row in `submission_received` — honest, recoverable, and completed by the next retry.

---

## Pricing

**Requirement: `pricing: true`. An explicit application decision.**

An order Noro accepts is an order Noro can price. Without a price list there is no total, no COD amount, nothing to tell a courier to collect — accepting one would record precisely the invisible false acceptance the lifecycle exists to prevent.

**Consequence today, stated plainly:** every live membership has `price_list_ref = null` and every market has `default_price_list_ref = null`. So **every submission that reaches resolution is held as `needs_operator` with `price_list_unavailable`.**

That is the honest current state of Noro's configuration. It is not a bug in intake, and it must not be "fixed" by inventing a price. Nothing here trusts a browser total, trusts a browser unit price, hard-codes an LP price, scrapes Shopify or invents a price list — a price in the body is refused by `.strict()` before it reaches anything.

A test asserts that adding a price list is the only change needed to reach `order_accepted`.

**This is why the endpoint is dark.** It is production-shaped, durable and safe; it is not a production cutover.

---

## VAT

**Requirement: `tax: true`. Also an explicit decision, and the safer one.**

A null `vat_rate_bp` means nobody has established Noro's fiscal position for that membership, not that the sale is tax-free. With `tax: false`, a future in which a price list exists but VAT is still null would produce an accepted, silently tax-free sale — exactly the failure §20 warns about.

Balkan memberships are all null. Today `price_list_unavailable` fires first (pricing is step 9, tax is step 10), so that is the code recorded. Given a membership with a price list and null VAT, the result is `tax_configuration_unverified` → `needs_operator`. A test pins that case directly.

**Zero is never substituted.** Held submissions record no rate at all; a test asserts the resolution snapshot has no `resolved` block.

---

## Commercial resolver integration

```ts
resolveCommercialContext(repository, {
  channel:             context.channel,              // trusted, from the adapter
  trustedMarketScope:  context.trustedMarketScope,   // trusted, from the adapter
  countryInput:        submission.customer.country,  // untrusted free text
  reportedDomainOrigin: submission.attribution.domainOrigin,  // untrusted
  marketHint:          submission.marketHint,        // untrusted, never load-bearing
  requires: {pricing: true, tax: true, omsRoute: false},
})
```

`explicitMarket` and `allowNonLiveMarkets` are **never passed**. Intake derives a market from the trusted context and the destination country; it does not let any caller dictate one, and it cannot reach a market that is not open for business. **So `EU` is unreachable through this boundary even from an `admin` context** — a test asserts a German address from `admin` returns `market_not_live`, not a resolved EU market.

Country normalisation happens inside the resolver via `classifyCountryInput`, which distinguishes `unknown_country` from `ambiguous_country`. Both are stored; the normalised code lands in `country_iso2` while the submitted text stays in `received_payload`.

Verified current behaviour:

| Channel | Country | Market |
| --- | --- | --- |
| `shopify_rs` | RS | `RS` |
| `shopify_eu` | BA, ME, MK, HR | `BALKAN_COD` |
| `custom_lp` | RS | `RS` |
| `custom_lp` | HR | `BALKAN_COD` |
| `global_store` | any | requires trusted scope |
| any public | DE | `market_not_found` |

---

## OMS boundary

**No provider is called.** The proof is structural rather than a promise:

- `omsRoute: false` in the requirements, so intake does not even *require* a route.
- The resolution snapshot records provider, account, fulfilment type, priority and integration status — and **strips `credentialsReference`**. A submission has no reason to know where an OMS secret is kept, and the pointer existing in exactly one table is what keeps §26 easy to hold. A test greps the stored snapshot for `credentialsreference`, `secret:`, `env:` and `vault:`.
- No provider SDK, webhook or client was added. `processOrderSubmission` and its import graph contain no `fetch`.
- A test asserts no tracking number appears in any response, because no fulfilment occurred.

---

## HTTP status semantics

```text
HTTP accepted   !=   commercial order accepted
```

| Situation | Status |
| --- | --- |
| body not JSON, or a top-level array/scalar | `400 malformed_request` |
| body over 64 KiB | `413 payload_too_large` |
| no usable `source` / `sourceReference` | `400 submission_unidentifiable` |
| no or bad credential | `401` |
| authenticated but not permitted | `403` |
| schema refused, or customer-correctable failure — **submission stored** | `422` |
| held for a Noro configuration problem — **submission stored** | `202` |
| accepted | `201` |
| replay of an identity already recorded | `200` |
| same identity, different order | `409` |
| rate limited | `429` + `Retry-After` |
| nothing could be stored | `503` |
| Noro's own code passed an untrusted context | `500`, no explanation |

`202 Accepted` is the workhorse and says exactly what is true of a `needs_operator` submission: Noro has it, Noro has not finished with it, and the caller need do nothing. `201` is reserved for `order_accepted`, and `orderAccepted` in the body repeats it so a client that ignores status codes still cannot misread it.

A replay is `200` whatever it replays, because the request created nothing.

### Response body

```json
{
  "submissionId": "…",
  "state": "needs_operator",
  "reference": "lp-2026-0001",
  "orderAccepted": false,
  "replay": false,
  "failure": {"code": "price_list_unavailable", "origin": "configuration"}
}
```

Never present: stack traces, exception messages, SQL, driver errors, credential identity, trusted scope, the content fingerprint, OMS provider or route, credentials pointers, the resolver's operator-facing `detail` string, or any echo of submitted customer data. Tests assert each of these absences.

For a schema refusal, `issues` carries paths, codes and offending **key names** — so a landing page that has been sending `unit_price` for a year finds out which field was refused — and never the values.

---

## Transaction model

| Step | Boundary |
| --- | --- |
| claim (insert + idempotency + initial state) | one statement, atomic |
| record resolution | one conditional `UPDATE … WHERE state = 'submission_received'` |

No multi-statement transaction, and that is the design rather than an omission. A single statement is already atomic; wrapping a `SELECT`-then-`INSERT` in `READ COMMITTED` would not have made it safe. The conditional update means two concurrent resolvers cannot produce two answers — the loser gets zero rows, re-reads, and returns what the winner decided.

**No provider call is inside either boundary.** There are no provider calls in this phase at all.

---

## Rate limiting

Seam built, store not provisioned.

| Ingress | Key |
| --- | --- |
| `server_integration` | `credential:<key id>` |
| `shopify_webhook` | `shop:<domain>` |
| `internal_service` | `internal:<channel>` |
| `first_party_server`, `public_browser` | `ip:<address>` |

Counting an integration by IP would throttle a partner's whole platform behind one egress address; counting browser traffic by credential would count everything as one caller.

Production uses `unlimitedIntakeRateLimiter`, **named for what it is**. A durable limiter needs shared state (Postgres, Upstash, Vercel KV) and none is provisioned. `inMemoryFixedWindowRateLimiter` exists for tests and is documented as not production-safe: each instance counts its own traffic, so the effective limit is the configured limit times the instance count, and it resets on every cold start.

---

## Auditability

Everything below is answerable from the row, without reading a log:

| Question | Column |
| --- | --- |
| When did Noro receive this? | `received_at` |
| From which trusted channel? | `trusted_channel`, `ingress_type`, `credential_identity` |
| What did the source call it? | `source`, `source_reference`, `received_payload` |
| What country was supplied? | `received_payload -> customer ->> country` |
| What country was normalised? | `country_iso2` |
| Which market was considered? | `market_code`, `market_id`, `market_country_id`, and `commercial_resolution_snapshot -> diagnostics -> marketScope` |
| Why accepted / rejected / held? | `state`, `failure_code`, `failure_origin`, and the snapshot's `marketSource` |
| Was it a retry? | `content_hash` plus `received_at` versus `resolved_at` |

---

## Outbox: deliberately not built

The intake write is the natural place for an outbox, and it is **not** added here.

[05-integrations-and-events.md](05-integrations-and-events.md) and [03-data-model.md](03-data-model.md) already plan `event_outbox` and `webhook_events` for a later phase, with a drain endpoint at `/api/internal/outbox/drain`. Building a generic outbox now would mean choosing its shape — event envelope, ordering, retry and drain semantics — with no consumer to choose it against, and the first real consumer would then be reconciling with a table designed in the dark.

The transaction seam is identified instead: an outbox row belongs in the same write as `recordResolution`, so `OrderAccepted`, `SubmissionNeedsOperator` and `SubmissionReceived` commit atomically with the state they describe. Nothing about the current design blocks that; it is one more statement in an already-conditional `UPDATE`.

No consumer is connected. Klaviyo, Meta, n8n and every OMS remain outside the request path.

---

## What did not change

- The browser checkout still posts to `crm.noro.rs`.
- Shopify production webhooks are untouched. No shop is registered.
- Google Sheet flows are untouched.
- TOPOMS, Trackify and EcomSoft are not connected.
- `EU` is not activated; it is `planned` and unreachable from every channel through this boundary.
- DNS, proxy routing and `testing.noro.rs` are unchanged. `src/proxy.ts` is not modified.
- No CRM order was migrated. No legacy path was removed.
- No canonical `orders` table exists.
