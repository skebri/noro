---
name: "source-command-gate"
description: "Run the full pre-deploy gate in order and report a pass/fail table with the real numbers."
---

# source-command-gate

Use this skill when the user asks to run the migrated source command `gate`.

## Command Template

# /gate — pre-deploy gate

Run every command below **in this order**, on the current working tree. Do not
skip a step because an earlier one passed last week. Do not open `.env*` or
certificate files. Quote the real command output (error counts, test counts,
build summary). If a step fails, stop and report; do not “fix” by deleting tests
or raising the lint cap.

## Commands (exact)

```bash
npm run typecheck
npm run lint
npm run test:run
npm run build
npm run test:e2e
```

`test:e2e` starts `tests/e2e/support/crm-stub.mjs` itself (see
`playwright.config.ts`). If Chromium is missing, run
`npm run test:e2e:install` once, then retry e2e.

## Report

A markdown table with one row per step:

| Step | Command | Result | Evidence |
| --- | --- | --- | --- |
| Types | `npm run typecheck` | PASS/FAIL | quoted error count |
| Lint | `npm run lint` | PASS/FAIL | errors, warnings, cap 137 |
| Unit/integration | `npm run test:run` | PASS/FAIL | files / tests |
| Production build | `npm run build` | PASS/FAIL | quoted build summary |
| E2E vs stub CRM | `npm run test:e2e` | PASS/FAIL | Playwright counts |

Rules: typecheck must be 0 errors; lint 0 errors and warnings ≤ 137 (never
raise the cap in `package.json`); every Vitest and Playwright test must pass.
A live-CRM or provider probe that this environment cannot reach is
`BLOCKED — EXTERNAL`, not a silent skip and not a fake pass.

Source of truth: `AGENTS.md` and `docs/deployment-checklist.md` §2.
