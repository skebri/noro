# Deployment checklist — NORO RS storefront

Operational companion to [`architecture/16-system-status.md`](architecture/16-system-status.md).
Everything here is a variable *name* or a URL path; no value is recorded in this repository.

The storefront is one Next.js 16 application. Its only runtime dependency on the customer
journey is the NORO CRM (`crm.noro.rs`), reached exclusively from the server through
`/api/v1/shop/*` → `src/server/integrations/crm`. Postgres, Sentry and n8n are not on the
purchase path.

## 1. Environment variables

Validation lives in `src/server/env.ts`: a missing or malformed required variable fails the
first request with a precise message instead of falling back to a wrong endpoint.
`NEXT_PUBLIC_*` values are inlined into the browser bundle at **build** time — set them before
the build, and never put a credential behind that prefix.

### Server — required for RS production

| Variable | What it is | Notes |
| --- | --- | --- |
| `CRM_API_URL` | CRM public API base, no trailing slash | The **only** CRM URL in the system. Production points at the production CRM; every preview/staging deployment must point at a non-production CRM. There is no `NEXT_PUBLIC_` counterpart — the browser never receives it, and the CI boundary test fails if any source file reads one. |

### Server — optional

| Variable | What it is | When to set it |
| --- | --- | --- |
| `LOG_LEVEL` | `debug` / `info` / `warn` / `error` | Defaults to `info` in production. |
| `SENTRY_DSN` | Server-side error reporting | Recommended for production; the SDK is inert when unset. |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Build-time only: source-map upload | Without them the build succeeds and production stack traces stay minified. |
| `DATABASE_URL` | Postgres, **pooled** endpoint | Only consumed by the commerce intake boundary (`/api/v1/commerce/orders`) and `npm run db:seed`. The storefront, cart, checkout and thank-you pages run without it. |
| `DATABASE_URL_UNPOOLED` | Postgres, direct endpoint | `npm run db:migrate` / `db:seed` only. |
| `INTERNAL_API_SECRET` | Shared secret (≥ 32 chars) for the internal channel of `/api/v1/commerce/orders` | The internal channel is closed while it is unset. Not used by the customer journey. |

### Server — reserved (declared and validated, no code path consumes them yet)

| Variable | Reserved for |
| --- | --- |
| `KLAVIYO_PRIVATE_KEY` | Outbox/event phase. Today the CRM sends `Placed Order` with its own key. Never expose it to the browser. |
| `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` | Phase 8 automations. Existing n8n workflows are fed by the CRM. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | **EU market** card payments (Phase 6). RS launches cash-on-delivery; Stripe does not onboard RS merchants. |

### Server — CorvusPay card payments (EU test configuration; not on the RS purchase path)

The card-payment boundary (`/api/v1/payments/*`, `src/modules/payments`,
`src/server/integrations/corvus`) is configured entirely from these variables and reads them
only through `src/server/env.ts` → `src/server/integrations/corvus/config.ts`. It needs
`DATABASE_URL` (the `payment_*` tables, migration `0004_corvus_payments`) and
`INTERNAL_API_SECRET` (the reconciliation endpoint). Every variable is server-only; **none may
gain a `NEXT_PUBLIC_` twin** — the CI boundary test fails if one appears.

| Variable | What it is | Notes |
| --- | --- | --- |
| `CORVUSPAY_ENV` | `test` (default) or `production` | `production` refuses the test hosts and requires both URLs below to be set explicitly. |
| `CORVUSPAY_API_VERSION` | Hosted-form / API version | Defaults to `1.6`. |
| `CORVUSPAY_CHECKOUT_URL` | Hosted checkout URL | Defaults to the documented test host in `test`. Production host: **not stated in the manual**, issued with the production store. |
| `CORVUSPAY_API_BASE_URL` | Management API base, no trailing slash | Defaults to the documented test host in `test`. |
| `CORVUSPAY_RETURN_BASE_URL` | Origin this deployment receives `success_url` / `cancel_url` on | **Required** whenever an account is enabled. `https`, no trailing slash; `http` only for `localhost`. Per-request return URLs are built from it and override the portal values. |
| `CORVUSPAY_RESULT_PATH` | Same-origin path the return routes redirect the browser to | Defaults to `/checkouts/payment-result`; receives `?attempt=<id>` only. |
| `CORVUSPAY_EU_ENABLED`, `CORVUSPAY_EU_STORE_ID`, `CORVUSPAY_EU_SECRET_KEY` | The EU / EUR store (Croatian entity) | All three must be present for the account to exist; a flag without credentials is refused, never rerouted. The existing test point of sale is this account for development. |
| `CORVUSPAY_RS_ENABLED`, `CORVUSPAY_RS_STORE_ID`, `CORVUSPAY_RS_SECRET_KEY` | The RS / RSD store | **Not issued.** Additionally disabled in code (`src/modules/payments/merchant-accounts.ts`) until CorvusPay confirms the merchant structure; the flag alone enables nothing. |
| `CORVUSPAY_CLIENT_CERT_PEM`, `CORVUSPAY_CLIENT_KEY_PEM`, `CORVUSPAY_CLIENT_KEY_PASSPHRASE` | Client certificate for the management API (`/status`, `/complete`, `/refund`, …) | **Not issued** — CSR to CorvusPay support from the official business address. Until set, `/status` confirmation is blocked and verified returns wait in `pending_confirmation` for reconciliation. |
| `CORVUSPAY_REQUIRE_COMPLETE` | `true` = preauthorization, `false` = sale (default) | Preauthorizations must be completed with `/complete` inside the acquirer's window. |
| `CORVUSPAY_BEST_BEFORE_SECONDS` | Hosted-form lifetime | Default and maximum `900` (manual). |
| `CORVUSPAY_SUBSCRIPTIONS_ENABLED` | Allows `payment_type: subscription` checkouts | Initial payment only; `/next_sub_payment` is not implemented pending CorvusPay's hash confirmation. Requires `PAYMENTS_ENCRYPTION_KEY`. |
| `CORVUSPAY_RECONCILE_MAX_ATTEMPTS`, `CORVUSPAY_RECONCILE_INTERVAL_SECONDS`, `CORVUSPAY_PENDING_TIMEOUT_SECONDS` | Reconciliation bounds | Defaults `12`, `300`, `86400`. CorvusPay publishes no rate limit; these are Noro's. |
| `PAYMENTS_ENCRYPTION_KEY` | 32-byte key (base64 or hex) encrypting the subscription `account_id` at rest | Independent of every other secret. `openssl rand -base64 32`. |

Scheduler: `POST` or `GET /api/internal/payments/reconcile` with `INTERNAL_API_SECRET`
(`Authorization: Bearer …` or `x-internal-secret`) every `CORVUSPAY_RECONCILE_INTERVAL_SECONDS`;
`?requeue=1` re-schedules attempts parked as `reconciliation_exhausted` (the operator action
once the certificate arrives). Safe to run concurrently.

### Browser (`NEXT_PUBLIC_*`, public by design)

| Variable | RS production | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_KLAVIYO_COMPANY_ID` | **Required** for Klaviyo onsite tracking (`Viewed Product`, `Added to Cart`, `Started Checkout`, profile identify) | Public site/company id — the same value the Shopify site embedded. If the CRM later returns `tracking.klaviyo_company_id`, that value wins. Without either, the shop works and Klaviyo onsite events are simply not sent. |
| `NEXT_PUBLIC_GOOGLE_ADS_ID`, `NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL` | Optional | Set **both** or neither. Adds a Google Ads conversion on `Purchase` with the order id as `transaction_id`. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Reserved (EU) | Not consumed yet. |

### Must not exist

| Variable | Why |
| --- | --- |
| `NEXT_PUBLIC_CRM_API_URL` | Removed. Delete it from every hosting environment if it is still defined there; nothing reads it, and its presence in a project's settings invites someone to use it. |
| `NEXT_PUBLIC_CORVUSPAY_*`, `NEXT_PUBLIC_PAYMENTS_*` | The store secret key signs every form and verifies every return; the client certificate authenticates the management API. Neither has any business in a browser bundle, and the boundary test refuses any source file naming such a variable. |

### Not environment variables

Meta Pixel, TikTok Pixel, GA4 and GTM ids are returned by the CRM per market
(`shop.resolve` → `tracking`) and per landing page. Operators change them in the CRM, not in a
deploy. Meta Conversions API `Purchase` is sent by the CRM with `event_id` = internal order id,
which the browser `Purchase` reuses for deduplication.

`VERCEL_ENV` and `VERCEL_GIT_COMMIT_SHA` are supplied by the platform and only tag Sentry
releases.

## 2. Pre-deploy gate (must be green on the commit being deployed)

```bash
npm run typecheck   # 0 errors
npm run lint        # 0 errors; the warning cap in package.json is a ratchet — never raise it
npm run test:run    # Vitest, all passing (Postgres runs in-process through PGlite)
npm run build       # production build
npm run test:e2e    # Playwright against the stub CRM (tests/e2e/support/crm-stub.mjs)
```

The e2e job builds its own production bundle pointed at the stub; the artefact you deploy is
the one built by the platform with the production `CRM_API_URL`.

## 3. Platform settings (Vercel or any Node 24 host)

1. Root directory: repository root. Node 24 per `.nvmrc`.
2. Domains: `noro.rs` (+ `www.noro.rs`). Canonicals, robots and the sitemap are built from the
   RS market's `primaryOrigin`, not from the request host, so a preview deployment never
   advertises itself as canonical.
3. Set the variables from §1 **per environment**. Production ≠ preview, and preview must not
   point at the production CRM.
4. Region next to the CRM / an EU database (`fra1` or `arn1`).

## 4. Post-deploy verification

Run these against the deployed origin, in this order.

1. **Configuration presence** — `GET /api/v1/shop/health`
   Expect `200` with `config.crmApiUrl: true` and `crm.circuits.read` / `write` = `closed`.
   The endpoint is public and reports presence booleans and circuit state only; it never
   echoes a URL, a key or an id.
2. **CRM connectivity** — `GET /api/v1/shop/health?probe=1`
   Performs one real `shop.resolve` read against `crm.noro.rs` from the deployment's network.
   Expect `200` with `crm.probe.ok: true`, `market: "RS"`, `currency: "RSD"`, a `latencyMs`
   in the low hundreds at most, and `tracking.fb_pixel` / `tiktok_pixel` / `ga4_id` `true`
   for whatever the CRM has configured. A `503` with `probe.kind` of `unavailable`
   (unreachable / timeout), `unauthorized` (CRM refused) or `invalid_response` (contract
   drift) means the storefront cannot sell — stop and fix the CRM connection before routing
   traffic. Do not point a monitor at `?probe=1` more often than every few minutes.
3. **Discoverability** — `/robots.txt` allows the storefront and disallows `/api/`, `/checkouts`,
   `/thank-you`, `/ui-lab`, `/shop/`; `/sitemap.xml` lists every product page and no checkout;
   a product page returns `200` with canonical + Product JSON-LD; an unknown handle returns a
   real `404`.
4. **One real order** — place a test order through `/collections/shop` → cart → `/checkouts`
   and confirm in the CRM admin that exactly one order exists at the quoted total, with the
   attribution block (first/last touch, `_fbp`/`_fbc` when present, `landing_page_url`,
   `user_agent`, `request_id`). Then mark it as a test in the CRM.
5. **Tracking** — in Meta Events Manager confirm one browser `Purchase` and one server
   `Purchase` with the same `event_id` (deduplicated); in Klaviyo confirm the profile received
   `Viewed Product` / `Added to Cart` / `Started Checkout` and the CRM's `Placed Order`.
6. Repeat step 1 as the uptime check (without `probe=1`).

## 5. External blockers (CRM repository — not fixed here)

Tracked as **BLOCKED — EXTERNAL CONFIGURATION** in `architecture/16-system-status.md` §11.
None of them is implemented or duplicated in the storefront.

- `STOREFRONT_PUBLIC_IDEMPOTENCY` is off by default in the CRM. The storefront always sends
  `Idempotency-Key` and its client guards stop double clicks, but only the CRM can make a
  *retry* safe: while the flag is off, an order attempt that the CRM completed but answered
  too slowly (the adapter's write timeout is 12 s) or with a 5xx is retried with the same
  key — by the adapter, then by the customer — and the CRM would create it again. **Turn the
  flag on before routing paid traffic**, and prove it on staging: POST the same order body
  twice with the same `Idempotency-Key` to the staging storefront and confirm the CRM holds
  one order.
- CRM JWT fallback key and the seeded admin credential.
- Admin users/roles, orders admin, customers, products/pricing, OMS routing and the per-market
  tracking configuration all live in the CRM and are administered there.

## 6. Rollback

Redeploy the previous build. No database migration runs on the customer path, so a rollback
has no data step. If the CRM contract changes underneath a deployment, the adapter surfaces
it as `invalid_response` (HTTP 502 from `/api/v1/shop/*`, reported to Sentry) rather than as
a wrong price.
