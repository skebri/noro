# Order Intake Lifecycle — Receipt Is Not Acceptance

[← Commercial resolution](10-commercial-resolution.md) · [Commerce lifecycles](04-commerce-lifecycles.md) · [Data model](03-data-model.md)

**Status:** Semantics only. Types and one pure function exist; there is no persistence, no endpoint and no state machine.
**Date:** 2026-08-15
**Code:** `src/modules/commerce/intake.ts`

---

## The distinction

```text
submission_received  !=  order_accepted
```

Receipt is a fact about **storage**. Acceptance is a claim about **commerce**. Noro can be certain of the first the moment a row is written; it can only be certain of the second after commercial resolution has produced a market, a currency, a payment method and a route.

They have to be separate states because a customer can do everything right and Noro still be unable to accept the order. Every reason is internal:

| Reason | Resolution failure |
| --- | --- |
| No price list is configured for the membership | `price_list_unavailable` |
| The VAT treatment has never been verified | `tax_configuration_unverified` |
| The membership offers no payment method | `payment_method_unavailable` |
| No market this entry point may sell covers the country | `market_not_found`, `market_country_not_found` |
| The entry point has no commercial configuration at all | `market_scope_not_established` |
| No courier route exists for the membership | `oms_route_not_found` |

A system with one state has to choose between two lies in that situation. Tell the customer it failed, and Noro loses a sale it wants and can fulfil by hand — which is what most of the Balkan operation is. Tell them it succeeded, and Noro records an acceptance nothing downstream can honour. The second is the worse of the two precisely because it is invisible: the order looks accepted in every report, and no courier ever collects it.

---

## The states

| State | Noro holds the data | Commercial commitment | Who acts next |
| --- | --- | --- | --- |
| `submission_received` | yes | **no** | nobody yet — resolution has not run |
| `order_accepted` | yes | **yes** | fulfilment |
| `needs_operator` | yes | **no** | Noro |
| `submission_rejected` | yes | **no** | the customer |

`submission_received` is the first state of every submission and is reached *before* commercial resolution. It is an honest thing to tell a customer — "we have your details" — and it commits Noro to nothing about price, tax, payment or delivery.

`order_accepted` is the only state that may be reported to a customer as an accepted order, and the only one from which fulfilment may be attempted. `isCommercialAcceptance` is the single predicate, and a test asserts it is true for exactly one state.

`submission_rejected` means "cannot proceed as submitted", not "thrown away". An operator can still phone the customer, which is how an ambiguous address gets resolved today.

**No state discards the submission.** That is deliberate for `needs_operator` above all: the customer's data is perfectly good and the only thing missing is a decision at Noro, so discarding it converts a Noro problem into a lost customer.

---

## Error ownership

The resolver already sorts failures by who has to act, and that axis carries straight through:

```text
ResolutionFailureOrigin          SubmissionState        Who acts    What the customer is told
─────────────────────────        ─────────────────      ────────    ─────────────────────────
customer_input           ──────► submission_rejected    customer    something needs correcting
configuration            ──────► needs_operator         Noro        received; Noro is completing it
resolved                 ──────► order_accepted         nobody      accepted
```

`submissionDispositionFor` is the whole mapping — one function over the resolution outcome, total over the failure taxonomy. A failure code added to the resolver cannot arrive here without a lifecycle answer, because every code is already classified `customer_input` or `configuration` and those are the two branches. A test iterates the entire taxonomy and asserts the routing, rather than the handful of cases that were convenient to construct.

`commercialCommitment` is true in exactly one branch. That is the guarantee this function exists to make mechanical rather than remembered.

---

## What this deliberately is not

- **Not a state machine.** No transition table, no guards, no terminal-state rules. Building transitions before the boundary that produces the states would be inventing behaviour nothing has asked for.
- **Not persistence.** No `orders` table, no `submissions` table, no migration. The next phase decides the storage shape, and it will decide it knowing that a submission has to be durable *before* acceptance is known — which is the one constraint this vocabulary imposes.
- **Not an exception queue.** `needs_operator` names the destination; the queue, its UI and its notification path are not built.
- **Not a customer-facing contract.** What a browser is shown for each state is a product decision the intake phase makes. The only rule fixed here is that `order_accepted` is the sole state that may be presented as an accepted order.

---

## What the next phase inherits

The **Versioned Unified Order Intake Boundary** needs four things that now exist:

1. A trusted channel vocabulary, with ceilings rather than market identities — `channels.ts`.
2. Server-produced market scope it can establish per deployment and pass in, which no payload can forge — `trustedMarketScope`.
3. A resolver that returns a typed failure naming its owner, not an exception — `resolveCommercialContext`.
4. A lifecycle in which persisting a submission and accepting an order are separate acts — this document.

What it has to build is the part that cannot be built without a decision: real channel authentication, durable submissions, and idempotency against `idempotencyKeyFor(source, sourceReference)`.

---

## What the next phase built

All three. See [12-order-intake-boundary.md](12-order-intake-boundary.md): `AuthenticatedIntakeContext` makes channel trust unforgeable, `order_submissions` makes receipt durable before resolution runs, and `UNIQUE (source, source_reference)` makes one business submission one row under concurrency.

Two things about this document's vocabulary survived contact with persistence, and are worth recording:

- **`submission_received` is a state a row can be left in**, not only a conceptual first moment. Receipt and disposition are two writes, deliberately, so that a crash between them loses nothing — and a retry completes the submission rather than duplicating it.
- **`commercialCommitment` is now a database fact.** `CHECK (commercial_commitment = (state = 'order_accepted'))` says the same thing `submissionDispositionFor` does, in the one place no code path can route around.
