---
name: "source-command-verify"
description: "Verify a specific change with typecheck, the narrowest tests, and a AGENTS.md diff review."
---

# source-command-verify

Use this skill when the user asks to run the migrated source command `verify`.

## Command Template

# /verify — change-scoped verification

Verify the current diff only. Do not run the full e2e suite unless the change
touches a purchase, routing or CRM-boundary path. Do not open `.env*` or
certificate files.

## 1. See the change

```bash
git status
git diff
```

If the user named files, restrict the review to those.

## 2. Typecheck

```bash
npm run typecheck
```

Must be 0 errors. Quote the output.

## 3. Narrowest tests

Pick the colocated `*.test.ts` / `*.test.tsx` and the matching file under
`tests/` for the touched area. Run only those:

```bash
npm run test:run -- <file> [<file>...]
```

Examples:

- CRM / shop API → `src/app/api/v1/shop/_shared.test.ts` and
  `tests/crm-compatibility-boundary.test.ts`
- Cart / offers / tracking → the colocated file under `src/lib/`
- Intake / markets → `tests/order-submissions.test.ts`,
  `tests/commercial-resolution.test.ts`
- CorvusPay → `src/server/integrations/corvus/*.test.ts`,
  `src/modules/payments/*.test.ts`, `tests/payments.test.ts`

If no test file is relevant, say so and run `tests/crm-compatibility-boundary.test.ts`
when the change is anywhere under `src/`.

## 4. Diff review against `AGENTS.md`

For each changed file, check the non-negotiables in `AGENTS.md`:

- No CRM URL or credential in client-reachable code
- No money fields accepted from the browser
- Writes still send `Idempotency-Key`
- Router split not accidentally “migrated”
- No secret, hash input or card data introduced
- Tests not deleted or rewritten to pass

Report findings as `path:line` plus a concrete failure scenario. Quote the
typecheck and test output. No “should work”.
