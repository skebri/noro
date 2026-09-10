---
name: "source-command-docs-sync"
description: "After a behavioral change, update the architecture doc and the deployment checklist in the same change set."
---

# source-command-docs-sync

Use this skill when the user asks to run the migrated source command `docs-sync`.

## Command Template

# /docs-sync — keep the written rules in the same diff

If the change alters runtime behaviour, the docs that operators and the
next agent will read must land in the **same change set**. Do not invent
new facts; only record what the code now does. Never write a secret,
store id value, hash input or card number.

## Which docs

| If you changed… | Update in the same diff |
| --- | --- |
| `/api/v1/shop/*`, cart, tracking, attribution | `docs/architecture/15-storefront-api-and-tracking.md` and the matching rows in `16-system-status.md` |
| Env names, required/optional/reserved, pre- or post-deploy steps | `docs/deployment-checklist.md` **and** `.env.example` (names and comments only) |
| Dark intake `/api/v1/commerce/orders` | `docs/architecture/12-order-intake-boundary.md` |
| CRM adapter behaviour or stub fidelity | `docs/architecture/14-crm-current-state.md` and `tests/e2e/support/crm-stub.mjs` comments if the stub changed |
| CorvusPay / payments routes or store mapping | `docs/integrations/corvuspay/FRONTEND_CONTRACT.md` and the CorvusPay section of `docs/deployment-checklist.md` |
| Public URLs or which router owns a route | README “Routing during the migration” and `docs/architecture/16-system-status.md` §2 |
| A remaining blocker | `docs/architecture/16-system-status.md` §11, labelled `BLOCKED — EXTERNAL` when it is |

`docs/architecture/README.md` is the index — add a row only when a **new**
doc is created. Older numbered docs (01–11, 13) are historical; do not
“fix” them to match today unless the user asked, and if you do, say they
were superseded by 15/16.

## Rules

- Same PR / same working-tree change as the code. Docs-only follow-ups
  drift.
- Variable **names** only. No values.
- Do not contradict `AGENTS.md`. If the code changed a non-negotiable,
  update `AGENTS.md` in this same set and say so.
- After editing, re-read the paragraphs you touched and check they still
  match the files they cite.
