@AGENTS.md

# Noro storefront

Next.js 16.3.1 storefront (`noro-storefront`) for Noro. Customers buy through this
app; catalogue, prices, customers, OMS and admin live in the separate CRM at
`crm.noro.rs`. That CRM is the **only** runtime dependency on the purchase path.
Postgres, Sentry and n8n are not on it. The CRM/admin application is a different
repository and is out of scope here — do not implement admin features in this
tree.

The Next.js 16 framework notice lives in `AGENTS.md` (rewritten by `next dev`).
Do not delete that file.

## Commands

Node **24.19.0** (`.nvmrc`; there is no `engines` field). Package manager:
**npm** (`package-lock.json`).

| Script | What it runs |
| --- | --- |
| `npm run typecheck` | `next typegen && tsc --noEmit` |
| `npm run lint` | `eslint . --max-warnings 137` |
| `npm run test` | Vitest watch |
| `npm run test:run` | Vitest once (PGlite in-process; no Docker) |
| `npm run test:e2e` | Playwright against the stub CRM |
| `npm run test:e2e:install` | Playwright Chromium |
| `npm run build` | `next build` |
| `npm run db:migrate` | drizzle-kit migrate |
| `npm run db:seed` | `scripts/seed-markets.ts` |
| `npm run dev` / `start` | port **3005** |

Also present: `lint:fix`, `db:generate`, `db:studio`.

The lint `--max-warnings 137` cap is a **ratchet**. Lower it when debt is
removed. **Never raise it.**

## Architecture rules that must not be broken

1. **The browser never receives a CRM URL or credential.** All CRM traffic is
   server-side through `src/server/integrations/crm`. `CRM_API_URL` is read
   only from `src/server/env.ts` and `src/server/integrations/crm/client.ts`.
   `NEXT_PUBLIC_CRM_API_URL` must never come back —
   `tests/crm-compatibility-boundary.test.ts` fails if any source file reads it
   or if `components` / `lib` / `pages` mention `/public/storefront/`.
2. **Storefront API contract.** Bodies on `/api/v1/shop/*` are zod `.strict()`
   in `src/app/api/v1/shop/_shared.ts`, carry no money fields (`unit_price`,
   `price`, `total`, …), and writes require `Idempotency-Key` (8–128 chars;
   `idempotencyKeyOf`). Totals are server-authoritative: the CRM prices every
   line. Failure mapping in `_shared.ts` `crmFailure`: `not_found` → 404,
   `bad_request` → 400, transient → 503 + `Retry-After`, `invalid_response` →
   502.
3. **Pages / App Router split is deliberate** (README “Routing during the
   migration”). Do not “migrate” a route by accident.
   - **Pages Router** (`src/pages/`): everything customers buy from — `/`,
     `/collections/shop`, PDPs, `/checkouts`, thank-you, landing `/[slug]`,
     blogs.
   - **App Router** (`src/app/`): CMS/legal `/pages/[handle]`, `robots.txt`,
     `sitemap.xml`, `/api/v1/shop/*`, dark `/api/v1/commerce/orders`, and
     CorvusPay under `/api/v1/payments/*` plus
     `/api/internal/payments/reconcile`.
   Market is a request header from `src/proxy.ts`, not a URL segment — a root
   `[market]` segment conflicts with `src/pages/[slug].tsx` and 500s the app.
4. **Postgres and `/api/v1/commerce/orders` are dark by design** and not on the
   live order path (`docs/architecture/12-order-intake-boundary.md`,
   `16-system-status.md`). Do not route checkout there.
5. **Tracking ids come from the CRM per market** (`shop.resolve` → `tracking`),
   not from env (except optional public Klaviyo / Google Ads ids). Browser
   `Purchase` is deduplicated with the CRM CAPI event by `event_id` = internal
   order id.

## Payments / CorvusPay

Hosted card checkout. Two stores, identified only by env **names** — never
write a store id, key or hash into the repo:

- **EU / EUR** (`CORVUSPAY_EU_*`): Croatian entity, `noro.eu`. Enabled in
  `src/modules/payments/merchant-accounts.ts`.
- **RS / RSD** (`CORVUSPAY_RS_*`): disabled in that same file until Corvus
  confirms merchant structure. The env flag alone does not enable it.

Keys, HMAC inputs and the management-API SHA-1 hash live only in env, read
through `src/server/env.ts` → `src/server/integrations/corvus/config.ts`.
No `NEXT_PUBLIC_CORVUSPAY_*` / `NEXT_PUBLIC_PAYMENTS_*` (boundary test).
No key, hash input, card data or provider sample credential may be written
into the repo, a log, a test fixture or a document (except the existing
signature-vector tests). A redirect is not proof of payment — verify status
server-side. `/next_sub_payment` is not implemented.

Anything that touches the signature or hash must be verified against the
provider documentation already cited in
`src/server/integrations/corvus/signature.ts` and `legacy-hash.ts`
(manual v5.3.29) and `docs/integrations/corvuspay/FRONTEND_CONTRACT.md`.
Do not guess. Do not open `corvus_docs/` or certificate files.

## Secrets policy

Never open `.env`, `.env.local` or any real env file. Never paste a secret
into chat, a commit, a test or a doc. If a secret is needed, ask the human
to set it in the environment. Certificates and `.p12` / `.pem` / `.pfx` /
`.key` files and provider archives are off-limits. Names only live in
`.env.example` and `docs/deployment-checklist.md`.

## Definition of done

Pre-deploy gate (`docs/deployment-checklist.md` §2) — all green on the
commit being deployed:

```
npm run typecheck   # 0 errors
npm run lint        # 0 errors; warning cap is a ratchet
npm run test:run
npm run build
npm run test:e2e    # Playwright against tests/e2e/support/crm-stub.mjs
```

No “should work”: a claim is backed by a command that was actually run and
its output quoted. Do not fake a live-CRM or provider result.

## Working agreement

- Small, reviewable diffs. No drive-by refactors.
- No new dependency without asking.
- Do not delete or rewrite tests to make them pass.
- When blocked by an external system (live CRM, CorvusPay, a flag in the
  CRM repo), label it `BLOCKED — EXTERNAL` and say what is needed.

## Where to look

| Path | Why |
| --- | --- |
| `docs/architecture/README.md` | Doc index |
| `docs/architecture/15-storefront-api-and-tracking.md` | As-built storefront API |
| `docs/architecture/16-system-status.md` | System status |
| `docs/architecture/14-crm-current-state.md` | CRM as read from its source |
| `docs/architecture/12-order-intake-boundary.md` | Dark intake |
| `docs/deployment-checklist.md` | Env names, gate, post-deploy |
| `docs/integrations/corvuspay/FRONTEND_CONTRACT.md` | Card checkout contract |
| `src/server/integrations/crm/` | CRM adapter |
| `src/app/api/v1/shop/` | Storefront API |
| `src/modules/payments/` + `src/server/integrations/corvus/` | Cards |
| `tests/crm-compatibility-boundary.test.ts` | Architectural greps |
| `tests/e2e/support/crm-stub.mjs` | Stub CRM |
| `drizzle/` | Committed SQL migrations |
