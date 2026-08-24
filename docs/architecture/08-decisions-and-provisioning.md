# Phase 0.9–0.10 · Architecture contract and provisioning

This document closes the Phase 0 gate. Phase 1.6 creates the database schema and
seeds it, so the decisions below have to be fixed first — otherwise the seed
encodes assumptions nobody agreed to, exactly as `market_code: 'RS'` is currently
hardcoded in eight places.

It has two halves:

- **Part A — the contract.** Decisions, with rationale and consequences. These are
  settled unless someone objects, and Phase 1 is built on them.
- **Part B — provisioning.** Actions that require account access and a payment
  method, so they cannot be completed from the repository. Each item lists the
  exact settings to choose and the variable the value lands in.

## Part A · The contract

### A1 · ORM: Drizzle

| | |
| --- | --- |
| **Decision** | Drizzle ORM with `postgres.js` locally and the Neon serverless driver in production. |
| **Alternatives** | Prisma; raw `pg` with hand-written SQL; Kysely. |

Reasons, in order of weight:

1. **Serverless connection behaviour.** Every Vercel invocation is a fresh
   process. Prisma's query engine adds startup cost per cold start and its
   connection pooling assumes a long-lived process. Drizzle is a thin query
   builder over a driver, so pooling is delegated to the pooled Postgres endpoint
   where it belongs.
2. **Migrations are reviewable SQL.** `drizzle-kit` emits plain `.sql` files.
   Money columns, unique constraints and indexes are the details most likely to
   be wrong in a commerce schema, and they are easiest to get right when the
   migration is readable in a diff.
3. **No generated client in the build.** One less codegen step that can drift
   from the schema or fail in CI.
4. **Types come from the schema definition**, so `select` results are inferred
   without a separate generation pass.

Consequence: relational-style eager loading is more explicit than Prisma's
`include`. Accepted — commerce queries are mostly narrow reads by identifier.

### A2 · Payments: Stripe for cards, with a provider port

| | |
| --- | --- |
| **Decision** | `PaymentProvider` interface in `modules/payments`, with a Stripe adapter for EU card payments and a COD adapter. RS launches COD-only. |

The critical constraint, and the reason the abstraction is not speculative:
**Stripe does not onboard merchants in Serbia.** A Serbian entity cannot take
RSD card payments through Stripe. So:

| Market | Payment methods | Provider |
| --- | --- | --- |
| RS | Cash on delivery | COD adapter (no PSP) |
| EU | Card (3DS/SCA) and optionally COD where the courier supports it | Stripe |

RS card payments will need a local acquirer or a Serbian PSP. That is a second
adapter behind the same port, not a rewrite — which is precisely why the port
exists before either adapter is written.

Stripe specifics: Payment Intents (not Charges), `automatic_payment_methods`,
webhook-driven state transitions, and the payment record keyed by
`provider_payment_intent_id` with a unique constraint. The order state machine
never advances on a client-side callback; only a verified webhook moves money
state. See [04-commerce-lifecycles.md](04-commerce-lifecycles.md).

### A3 · VAT: destination-based, price-inclusive

| | |
| --- | --- |
| **Decision** | Displayed prices are always tax-inclusive. VAT is computed per destination country and stored broken out on the order. |

| Market | Mode | Rate source |
| --- | --- | --- |
| RS | Inclusive, single rate | Serbian VAT 20 % |
| EU | Inclusive, **destination country rate** under the OSS scheme | Per-country rate on the `countries` row |

A single EUR price shown inclusive across the EU means the **net** amount varies
by destination (a €30 order nets €25.21 into Germany at 19 %, €24.19 into Croatia
at 24 %). This is accepted deliberately: consumer-facing EU pricing must be
inclusive and stable per market, and a price that changes as the customer picks a
country reads as a bug. Margin variance by country is a pricing decision, not an
architectural one.

Consequences for the schema: `orders` stores `total_minor`, `tax_minor`,
`net_minor` and `tax_rate_bp` (basis points) **as applied at order time**, never
recomputed from a live rate. A rate change must not alter historical orders.

### A4 · Money representation

Integer minor units plus an explicit currency code, everywhere, with no
exceptions. `1890 RSD` is stored `189000` with `currency: 'RSD'` and
`exponent: 2`.

RSD has a published minor unit of 2 even though sub-dinar amounts are not used in
practice. Storing it as exponent-2 keeps a single arithmetic path for every
currency rather than special-casing one market. See
[03-data-model.md](03-data-model.md).

### A5 · Domain to market mapping

| Host | Market | Country default | Locale default | Notes |
| --- | --- | --- | --- | --- |
| `noro.rs` | `RS` | `RS` | `sr-RS` | Production, live today |
| `www.noro.rs` | `RS` | `RS` | `sr-RS` | 301 to apex |
| `noro.eu` | `EU` | *unset* — resolved per visitor | `en` | Not yet launched |
| `testing.noro.rs` | `RS` | `RS` | `sr-RS` | Always-on LP preview |
| `*.vercel.app` | `RS` | `RS` | `sr-RS` | Preview deployments |
| `localhost` | `RS` | `RS` | `sr-RS` | Development default |

Mapping lives in the `domains` table, not in code, so adding a market is an
insert. The fallback chain and its precedence rules are specified in
[02-target-architecture.md](02-target-architecture.md) and unit-tested in Phase 1.7.

For `noro.eu` the country cannot come from the domain, so it is resolved per
visitor: explicit selection (cookie) → `Accept-Language` / geo header → market
default. Country affects VAT and shipping, so it must be settled before pricing,
and the resolved value is written to the cart row rather than re-derived on each
request.

### A6 · EU launch countries — **needs business confirmation**

This is the one item below that is not settled, and the only one where a
different answer changes anything in Phase 1. It changes **seed rows, not
schema**: `countries` is a table, and adding or removing a country is an insert
or a soft delete. So Phase 1 proceeds on the proposal below and a revision costs
one migration of data.

Proposed first wave, chosen for courier reach from Serbia and for markets where
EUR is the local currency:

| Country | Code | VAT | Rationale |
| --- | --- | --- | --- |
| Germany | DE | 19 % | Largest EU market; significant Serbian diaspora |
| Austria | AT | 20 % | Strong diaspora; short courier route |
| Slovenia | SI | 22 % | Adjacent; EUR; short route |
| Croatia | HR | 25 % | Adjacent; EUR since 2023 |
| Netherlands | NL | 21 % | High DTC conversion; EUR |
| Belgium | BE | 21 % | EUR |
| France | FR | 20 % | Large EUR market |
| Italy | IT | 22 % | Large EUR market |
| Spain | ES | 21 % | Large EUR market |
| Ireland | IE | 23 % | English-language EUR market |

Deliberately excluded from wave one: non-EUR EU states (Poland, Czechia, Hungary,
Sweden, Denmark, Romania, Bulgaria), because each needs its own currency and
price list rather than only a VAT rate. The `markets` table supports them; they
are simply not wave one.

Two questions to confirm before Phase 1.6 seeds:

1. **Is OSS registration in place?** Distance selling above the €10,000 EU-wide
   threshold requires One Stop Shop registration. Below it, Serbian VAT rules
   apply and the destination-rate logic must be switched off per market. The
   schema handles both via a `tax_mode` column; the correct initial value depends
   on the registration status.
2. **Is the exporting entity Serbian or EU-based?** This determines whether EU
   orders are imports (customs, IOSS, duty) or intra-EU supplies. It affects
   shipping and the tax fields on the order, not the schema.

### A7 · Deferred deliberately

| Item | Why it is not decided now |
| --- | --- |
| Serbian card acquirer | RS is COD-only at launch; picking an acquirer before there is EU card volume to compare against wastes the negotiation |
| Courier adapters per EU country | Needs the confirmed country list first |
| Search provider | No catalog scale problem yet; Postgres full-text is sufficient |
| CDN for video | `public/` is 77 MB after deduplication; revisit when it grows |

## Part B · Provisioning runbook

None of this can be done from the repository — each item needs account access, and
most need a payment method. Everything in Phase 1 is built and tested against
**local Postgres**, so Phase 1 is not blocked by this section; only deployment is.

### B1 · Vercel

1. Create the project from this repository.
2. **Root Directory stays empty** — the application is at the repository root.
3. Node version: 24.x, matching [`.nvmrc`](../../.nvmrc).
4. Add the production domains `noro.rs` and, when ready, `noro.eu`.
5. Set `CRM_API_URL` (server-only; there is no public counterpart any more, the
   browser only ever calls `/api/v1/shop/*`) **per environment**. Production and
   preview must differ, and preview must not point at the production CRM. This was
   previously impossible: a hardcoded fallback sent every non-localhost browser to
   `crm.noro.rs`, so preview deployments wrote orders into production.
6. Region: `fra1` or `arn1`, to sit next to an EU database.

### B2 · Managed Postgres

Neon or Supabase, **created in an EU region** (`eu-central-1` / Frankfurt) for
GDPR data residency — the database holds customer names, addresses and phone
numbers.

Capture two connection strings:

| Variable | Endpoint | Used by |
| --- | --- | --- |
| `DATABASE_URL` | **Pooled** | Application runtime. A direct connection per serverless invocation exhausts the connection limit under load. |
| `DATABASE_URL_UNPOOLED` | Direct | `drizzle-kit` migrations, which need a session-level connection |

Enable point-in-time recovery. This becomes the system of record for orders.

### B3 · Stripe

Test mode initially. Confirm the entity can accept payments for the Part A6
countries. Needed:

| Variable | Where to find it |
| --- | --- |
| `STRIPE_SECRET_KEY` | Developers → API keys. Server-only, never `NEXT_PUBLIC_` |
| `STRIPE_WEBHOOK_SECRET` | Developers → Webhooks, after adding the endpoint |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Publishable key; safe in the bundle |

Webhook endpoint: `POST /api/webhooks/stripe`, subscribed to
`payment_intent.succeeded`, `payment_intent.payment_failed` and
`charge.refunded`. The signing secret is what makes the endpoint trustworthy;
without verification anyone can mark an order paid.

### B4 · Klaviyo, n8n, Sentry

| Variable | Scope | Notes |
| --- | --- | --- |
| `KLAVIYO_PRIVATE_KEY` | **Server only** | Server-side events only. A public key in the bundle allows anyone to write to your lists |
| `N8N_WEBHOOK_URL` | Server only | Outbox drain target |
| `N8N_WEBHOOK_SECRET` | Server only | Shared secret; the endpoint is otherwise open |
| `SENTRY_DSN` | Server | Error tracking |
| `NEXT_PUBLIC_SENTRY_DSN` | Browser | A DSN is not a secret, but it is abusable — enable rate limiting |
| `INTERNAL_API_SECRET` | Server only | Guards `/api/internal/*`, including the cron-triggered outbox drain. Generate with `openssl rand -hex 32` |

### B5 · Vercel Cron

The outbox is drained by a schedule, not a daemon — Vercel has no long-running
processes. Configure in `vercel.json` in Phase 2:

```json
{"crons": [{"path": "/api/internal/outbox/drain", "schedule": "*/2 * * * *"}]}
```

The route must verify `INTERNAL_API_SECRET`; a public drain endpoint lets anyone
trigger event processing.

## Sign-off state

| Item | State |
| --- | --- |
| A1 ORM — Drizzle | Settled |
| A2 PSP — Stripe for EU cards, COD for RS, behind a port | Settled |
| A3 VAT — destination-based, inclusive | Settled |
| A4 Money — integer minor units | Settled |
| A5 Domain → market mapping | Settled |
| A6 EU country list | **Proposed; needs business confirmation.** Seed data only — does not block Phase 1 |
| A6 OSS registration and exporting entity | **Open questions for the business** |
| B1–B5 provisioning | **Requires account access; cannot be done from the repository** |

Phase 1 proceeds against local Postgres. Nothing in it depends on B1–B5, and the
only decision that could still move is a set of seed rows.
