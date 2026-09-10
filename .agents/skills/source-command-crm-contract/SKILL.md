---
name: "source-command-crm-contract"
description: "Audit a change against the CRM adapter contract — zod, no money fields, idempotency, error mapping, stub."
---

# source-command-crm-contract

Use this skill when the user asks to run the migrated source command `crm-contract`.

## Command Template

# /crm-contract — storefront ↔ CRM boundary

Check the current change (or the named files) against the live order path.
Do not call `crm.noro.rs`. Do not open `.env*`. The stub is the stand-in.

## Contract (enforced in code)

1. **Request bodies** — `src/app/api/v1/shop/_shared.ts`: every schema is
   `.strict()` and has no money field. A body with `unit_price`, `price`,
   `total` or (on the shop path) `market_code` must 422. Covered by
   `_shared.test.ts`.
2. **Writes** — `POST /api/v1/shop/orders` and upsell require
   `Idempotency-Key` (`idempotencyKeyOf`, 8–128 chars). Missing key → 400
   `idempotency_key_required`.
3. **Totals** — the CRM prices. The route must not add a price to the
   forwarded payload (`src/app/api/v1/shop/orders/route.ts`).
4. **Error mapping** — `crmFailure` in `_shared.ts` plus
   `src/server/integrations/crm/errors.ts`: `not_found` → 404,
   `bad_request` → 400, `unauthorized` → treat as configuration,
   `unavailable` → 503 + `Retry-After`, `invalid_response` → 502 + Sentry.
5. **Browser isolation** —
   `tests/crm-compatibility-boundary.test.ts` (no
   `NEXT_PUBLIC_CRM_API_URL`, no `/public/storefront/` in
   `components`/`lib`/`pages`, `CRM_API_URL` readers only `env.ts` +
   `client.ts`).
6. **Stub fidelity** — `tests/e2e/support/crm-stub.mjs` simulates the
   documented CRM (exact-quantity tiers, `{ok:false}` with 200, replayed
   `Idempotency-Key` returns the original order). Do not “improve” the stub
   past what `docs/architecture/14-crm-current-state.md` describes.

## Commands

```bash
npm run test:run -- src/app/api/v1/shop/_shared.test.ts tests/crm-compatibility-boundary.test.ts src/server/integrations/crm/client.test.ts
```

If the change is on the purchase journey, also run:

```bash
npm run test:e2e -- tests/e2e/purchase-flow.spec.ts
```

## Report

Pass/fail per rule above, with `path:line` and a concrete abuse case
(e.g. “client posts `total: 1` → must 422”). Live CRM unreachable =
`BLOCKED — EXTERNAL`, not a fake pass.
