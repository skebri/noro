---
name: "source-command-payments"
description: "CorvusPay checklist — signature/hash, per-store config, currency, secrets stay in env, verify against provider docs."
---

# source-command-payments

Use this skill when the user asks to run the migrated source command `payments`.

## Command Template

# /payments — CorvusPay checklist

Use this before changing anything under `src/modules/payments/`,
`src/server/integrations/corvus/`, `src/app/api/v1/payments/`, or
`src/app/api/internal/payments/`. Do not open `.env*`, `corvus_docs/`, or
any `.pem` / `.p12` / `.pfx` / `.key` file. Do not invent a hash formula.

## Checklist

1. **Signature (hosted form + success return)** —
   `src/server/integrations/corvus/signature.ts`. HMAC-SHA256 over every
   transmitted parameter except `signature`, sorted by name, concatenated
   `nameValue` with no separator (manual v5.3.29 §3.2.2). Verify against
   that comment and the existing vector tests — do not guess a field list.
2. **Management-API hash** — `legacy-hash.ts`. Plain SHA-1, three formulas
   only (`/complete|cancel|refund`, amount-change, `/status`).
   `/next_sub_payment` without a new amount is **not implemented**; do not
   add it. The boundary test forbids a request path of `/next_sub_payment`.
3. **Per-store configuration** — `src/modules/payments/merchant-accounts.ts`
   maps market → account. EU/EUR is enabled; RS/RSD is disabled in code.
   Credentials come from `CORVUSPAY_EU_*` / `CORVUSPAY_RS_*` via
   `src/server/env.ts` → `src/server/integrations/corvus/config.ts`.
   A flag without credentials refuses that market; never fall back to the
   other store. Currency on the attempt must match the account currency.
4. **No secret leaves env.** No store id, secret key, hash input, card
   number, or certificate material in source, logs, fixtures or docs.
   `tests/crm-compatibility-boundary.test.ts` already forbids
   `NEXT_PUBLIC_CORVUSPAY_*`, `process.env.CORVUSPAY_*` outside `env.ts`,
   and the manual’s published sample keys outside `*.test.ts`.
5. **Frontend contract** — `docs/integrations/corvuspay/FRONTEND_CONTRACT.md`:
   no amount in the browser request; signed form is opaque; a redirect
   proves nothing; one idempotency key per checkout; the attempt id is the
   only client handle.
6. **Tests to run** (only files that exist):

```bash
npm run test:run -- src/server/integrations/corvus tests/crm-compatibility-boundary.test.ts tests/payments.test.ts src/modules/payments
```

## Report

Pass/fail per item, `path:line`, and whether any formula was taken from
the cited manual sections rather than inferred. Provider confirmation
still outstanding (RS merchant structure, `/next_sub_payment` hash,
production hosts, client certificate) = `BLOCKED — EXTERNAL`.
