# Noro Storefront

Storefront for Noro, migrating from a Serbia-only Shopify replacement into a
multi-market global commerce application.

The architecture this repository is migrating toward is documented in
[docs/architecture/](docs/architecture/README.md). Read
[docs/architecture/README.md](docs/architecture/README.md) before making
structural changes — several decisions (server-authoritative pricing, one
canonical route tree, market resolution via `proxy.ts`) are deliberate and
easy to undo by accident.

## Requirements

| Tool | Version |
| --- | --- |
| Node.js | 24.19.0 (see [`.nvmrc`](.nvmrc)); Next.js 16 requires ≥ 20.9 |
| npm | 11+ |
| PostgreSQL | 16+ — only to *run* the app; the tests need nothing installed |

Next.js 16.3 with React 19.2. Builds and the dev server both run on Turbopack,
which is the default bundler in Next.js 16 — there is no webpack config.

## Getting started

```bash
npm install
cp .env.example .env
npm run dev          # http://localhost:3005
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Development server on port 3005 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build on port 3005 |
| `npm run typecheck` | `tsc --noEmit` — blocking in CI |
| `npm run lint` | ESLint — blocking in CI, warnings capped (see below) |
| `npm run lint:fix` | ESLint with autofix |
| `npm run test` | Vitest in watch mode |
| `npm run test:run` | Vitest once — blocking in CI |
| `npm run test:e2e` | Playwright route and redirect suite — blocking in CI |
| `npm run test:e2e:install` | Download the Chromium build Playwright needs |
| `npm run db:generate` | Generate a migration from the schema into `drizzle/` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Seed markets, countries, locales and domains |
| `npm run db:studio` | Drizzle Studio against the current database |

`npm run lint` runs with `--max-warnings 137`, the current warning count.
Existing debt stays visible as warnings instead of being switched off, but a
change that adds a warning fails CI. Lower the cap when you remove debt; never
raise it.

`npm run test:e2e` builds the application and runs it against a stub CRM
(`tests/e2e/support/crm-stub.mjs`, a faithful simulation of the CRM's public
storefront API: exact-quantity tiers, market coupons, `{ok:false}`-with-200,
idempotent order creation), then drives the storefront in Chromium: every legacy
URL still resolves, every `/shop/**` path still 301s, a missing page is a real
404, the browser never calls the CRM, and the full purchase journey — ad click →
product page → pack offer → cart → checkout → order → thank-you — creates exactly
one order at the quoted price with its attribution and fires every pixel once
with the order id (`tests/e2e/purchase-flow.spec.ts`). It needs a browser once —
`npm run test:e2e:install`. The stub also doubles as a local CRM for `npm run dev`:
`node tests/e2e/support/crm-stub.mjs --port 3001`.

Type errors are no longer suppressed. `next.config.ts` deliberately carries
neither `typescript.ignoreBuildErrors` nor an `eslint` key — Next.js 16 removed
`next lint` and that config key entirely, so both gates live in
[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) where they block a
merge rather than being skipped during a build.

## Environment variables

All variables are validated at startup by `src/server/env.ts`. A missing or
malformed required variable fails fast rather than surfacing as a confusing
runtime error. Which of them a production deployment needs, the pre-deploy gate
and the post-deploy verification (`GET /api/v1/shop/health?probe=1`) are in
[`docs/deployment-checklist.md`](docs/deployment-checklist.md).

| Variable | Scope | Purpose |
| --- | --- | --- |
| `CRM_API_URL` | Server only | CRM public API base. The **only** CRM URL: every browser call goes through `/api/v1/shop/*` |
| `DATABASE_URL` | Server only | Postgres, **pooled** endpoint (commerce intake boundary and seed; the storefront runs without it) |
| `DATABASE_URL_UNPOOLED` | Server only | Direct endpoint, for migrations and the seed |
| `INTERNAL_API_SECRET` | Server only | Internal channel on `/api/v1/commerce/orders`; the channel is closed when unset |
| `NEXT_PUBLIC_KLAVIYO_COMPANY_ID` | Browser-exposed | Klaviyo public site id for onsite tracking; the CRM's `tracking.klaviyo_company_id` wins when set |
| `NEXT_PUBLIC_GOOGLE_ADS_ID`, `NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL` | Browser-exposed | Optional Google Ads purchase conversion |
| `SENTRY_DSN` | Server only | Error reporting; inert when unset |
| `LOG_LEVEL` | Server only | `debug`/`info`/`warn`/`error` |

Meta, TikTok, GA4 and GTM ids are not environment variables: the CRM returns
them per market (`GET /public/storefront/shop/resolve` → `tracking`) and per
landing page, and the storefront loads whatever the CRM configures.

Anything prefixed `NEXT_PUBLIC_` is embedded in the JavaScript bundle and is
readable by anyone. Never put a credential behind that prefix.

Two variables are read straight from `process.env` rather than through
`src/server/env.ts`: `LOG_LEVEL` and `SENTRY_DSN`. Both are needed by code that
runs in `src/proxy.ts` or before validation has happened, and `src/server/env.ts`
imports `server-only`, which throws in those contexts. Everything else goes
through validation.

## Database

Postgres is the system of record. Schema lives in `src/server/db/schema/`,
migrations are **generated and committed** to `drizzle/`, and nothing uses
`drizzle-kit push` — a committed SQL file is reviewable and replayable, while
`push` diffs against whatever the database currently happens to look like.

```bash
npm run db:generate -- --name=what_changed   # after editing the schema
npm run db:migrate                           # apply
npm run db:seed                              # markets, countries, locales, domains
```

The application connects through the pooled endpoint and caches its connection
pool on `globalThis`, because a serverless invocation that opens a direct
connection per request exhausts Postgres connection limits before it exhausts
anything else. Migrations and the seed use the unpooled endpoint instead: DDL and
long transactions through a transaction-pooling proxy fail in ways that take a
long time to diagnose.

`npm run db:seed` reads `src/modules/markets/registry.ts`, which is also what
`src/proxy.ts` reads on every request. One source, seeded into the tables, because
two hand-maintained copies of the domain-to-market mapping would drift and the
failure mode is one market serving another market's currency.

Database tests need no Postgres installed and no Docker: `tests/support/database.ts`
runs Postgres in-process through PGlite, applying the committed migrations rather
than pushing the schema, so the SQL under test is the SQL that will run in
production.

## Repository layout

```text
src/
├── proxy.ts        Network boundary: canonical host, market resolution, rewrite
├── instrumentation.ts  Sentry registration and onRequestError
├── app/            App Router: (storefront)/pages/[handle], robots.ts, sitemap.ts,
│   └── api/v1/     shop/* — the storefront API the browser calls (CRM behind it);
│                   commerce/orders — the versioned order-intake boundary (dark)
├── pages/          Pages Router. Still serves the whole storefront
├── modules/        Domain modules, imported through their public entry point
│   └── markets/    Market, country and locale kernel
├── server/         Server-only infrastructure
│   ├── db/         Drizzle schema and the pooled client
│   ├── env.ts      Validated configuration
│   ├── logging.ts  Structured logging with PII redaction
│   ├── security.ts Constant-time comparison, HMAC, idempotency keys
│   └── observability.ts  Reporting for handled failures
├── components/
│   ├── noro/       Canonical storefront: homepage, PDP, CMS pages, cart
│   ├── modules/    Landing-page funnel served at /[slug]
│   ├── elements/   Shared UI primitives
│   └── shop/       Legacy /shop/[shop] scaffold, now 301'd away
├── lib/            crmPublic (storefront API client), cart + offers (pack pricing),
│                   attribution, shopTrack + klaviyo (events), content fallbacks
└── styles/         Global SCSS and design tokens

drizzle/            Committed SQL migrations
scripts/            Command-line entry points (the seed)
tests/              Cross-module tests and the PGlite harness
docs/architecture/  Target architecture and migration plan
_source/            Captured reference material — never imported, not deployed
```

### Routing during the migration

Both routers run at once, and each serves its own public URLs — there is no
rewrite. A route lives in `src/app/(storefront)/…` once migrated and in
`src/pages/…` until then; the route group adds no URL segment, so
`noro.rs/pages/o-nama` is served by `app/(storefront)/pages/[handle]` at exactly
that address. An unmigrated route cannot be broken by a change to a migrated one
because nothing sits in front of either.

`src/proxy.ts` resolves market, country and locale from the request once and
forwards them as `x-noro-*` request headers, which
[`@/modules/markets/request`](src/modules/markets/request.ts) reads back inside a
Server Component. It does not rewrite and does not decide routing.

The market was originally meant to be a URL segment — `/{market}/…` internally,
via `next/root-params` — but the Pages Router's landing-page funnel at
`src/pages/[slug].tsx` already occupies the root dynamic segment, and Next.js
allows only one name per dynamic path position. With both present every route in
the application returns 500. The header carries the same value the proxy already
resolved; see the note in `src/modules/markets/request.ts`.

The legacy `/shop/[shop]/**` tree, which duplicated the storefront under a shop
slug, now 301s onto the canonical routes; market comes from the domain, so the
slug had nothing left to express.

## Deployment notes

The application lives at the repository root, so the Vercel project's
**Root Directory** should stay empty (repository root).

[`.vercelignore`](.vercelignore) keeps `_source/` (35.6 MB of reference
captures) and `docs/` out of the deployed bundle.

### Data flow

```text
browser ──/api/v1/shop/*──▶ Next.js route handlers ──▶ src/server/integrations/crm ──▶ CRM (crm.noro.rs)
                              zod request schemas        timeout · retry · breaker · zod    prices · orders
                              no prices accepted         request-id correlation             customers · OMS
```

The browser holds no CRM URL and no credential. `src/lib/crmPublic.ts` is the
only place the browser's fetches live; each route in `src/app/api/v1/shop`
forwards to exactly one CRM endpoint and answers in the CRM's own shape. Orders
carry a required `Idempotency-Key` minted per checkout attempt and reused on
retry; the CRM prices every line from its own catalogue and sends Klaviyo
`Placed Order` and Meta CAPI `Purchase` (`event_id` = order id) after it creates
the order. The browser fires the matching pixel events with the same id
(`src/lib/shopTrack.ts`), buffered until each pixel has loaded.

## Conventions

- **Money is never calculated in the browser.** Amounts are computed
  server-side and rendered as given. Client code sends product/variant
  identifiers and quantities, never prices — the storefront API refuses a body
  that carries one. The cart displays the exact amount the product page quoted
  for a pack (`quoted`), never a rounded unit price × quantity, and its stepper
  moves only between quantities that have an offer (`src/lib/offers.ts`).
- **Remote HTML is sanitized before rendering.** Use
  `sanitizeCmsHtml()` from `src/lib/sanitize.ts` for anything reaching
  `dangerouslySetInnerHTML`.
- **Secrets stay server-side.** Server-only modules import `server-only` so a
  client component importing one fails the build instead of leaking at runtime.
- **Dependencies point inward, and ESLint enforces it.** `src/server/**`
  (adapters, database, logging) may not import domain modules or components;
  `src/modules/**` may not import components; `src/components/**` and
  `src/lib/**` may not import `src/server/**`, and must reach a module through
  its public entry point rather than its internals.
- **Nothing personal reaches a log.** Log through `src/server/logging.ts`, which
  redacts recursively against a deny-list of keys and also catches emails, phone
  numbers and card numbers embedded in free text. There is deliberately no way to
  opt out for one call.
- **Secrets are compared in constant time.** Use `verifySecret` or `verifyHmac`
  from `src/server/security.ts`; `computed === received` leaks the secret a byte
  at a time through response timing.
- Indentation is tabs, matching the existing source.
