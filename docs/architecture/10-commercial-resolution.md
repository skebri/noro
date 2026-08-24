# The Commercial Resolution Algorithm

[← Integration audit](09-integration-audit.md) · [Data model](03-data-model.md) · [Decisions](08-decisions-and-provisioning.md)

**Status:** Implemented and **dark**. `resolveCommercialContext` is complete and tested; nothing calls it in production yet. The public order-intake endpoint is the next phase.
**Date:** 2026-08-15 (channel/domain/market correction)
**Code:** `src/modules/commerce/resolution.ts`, `channels.ts`, `intake.ts`, `repository.ts`, `postgres-repository.ts`, `server.ts`

---

## What this answers

One question, deterministically, on the server:

> For this trusted Noro intake context and this customer country, which commercial configuration applies?

Out comes a `CommercialResolution`: market, membership, currency, payment method, VAT rate, price-list reference, availability policy and OMS route. Nothing in it may be asserted by whoever submitted the order.

```text
trusted channel  +  trusted market scope  +  free-text country  +  untrusted payload hints
        │
        ▼  normalise country            modules/markets/country.ts
        ▼  load one snapshot            CommercialConfigRepository
        ▼  narrow market scope          channel ceiling → trusted scope → trusted domain → explicit
        ▼  select the one membership    enabled → live → exactly one
        ▼  resolve payment              market_country_payment_methods
        ▼  resolve price-list seam      membership → market → null
        ▼  check tax is answerable      null means unverified
        ▼  select OMS route             metadata only, no dispatch
        ▼
CommercialResolution
```

---

## Channel ≠ domain ≠ market

Three concepts. Collapsing any two of them produces a wrong order, and the first implementation of this resolver collapsed two of them twice.

| Concept | Question it answers | Examples |
| --- | --- | --- |
| **Channel** | *How* did the order enter Noro? | `shopify_rs`, `shopify_eu`, `custom_lp`, `global_store`, `admin`, `migration`, `system` |
| **Domain** | *Where* did the customer see it? | `noro.rs`, `noro.eu`, `drops.noro.rs`, `bih.noro.rs`, `tape.noro.rs` |
| **Market** | *Which commercial configuration* applies to the money? | `RS`, `BALKAN_COD`, `EU` |

### The defect this corrects

The previous configuration read:

```text
shopify_eu   → markets: ['EU']
global_store → markets: ['EU']
```

Both were wrong, for different reasons.

**`shopify_eu` was wrong about the present.** The channel is named after `noro.eu`, the hostname Noro's second Shopify store was set up on. What that store sells today is Bosnia and Herzegovina, Montenegro, North Macedonia and Croatia, on cash on delivery, fulfilled through EcomSoft and three Trackify accounts — market `BALKAN_COD`. Allowlisting it for `EU` took the channel's *name* as evidence of a commercial market and aimed live Balkan orders at a card market that has never taken an order. Because `EU` is `planned`, every one of those orders failed `market_not_live`: the store's entire live volume was modelled as unsellable, and a Croatian order that should resolve euros, cash at the door and Trackify HR resolved nothing at all.

**`global_store` was wrong about the future.** The unified Next.js storefront is one channel that must eventually sell Serbia, the Balkan operation and Western Europe. Defining it as `EU` made a *deployment* decision look like a property of the code, so serving `noro.rs` from it would have required either a fourth channel or a rewrite of this table.

### The correction

A channel now contributes a **market ceiling** — the widest set of markets it could ever reach — and never a market identity. Everything else narrows it:

```text
channel ceiling
      ↓  ∩ trusted market scope        (server-produced, from the intake boundary)
      ↓  ∩ trusted commercial domain   (matched against server-owned configuration)
      ↓  ∩ explicit market             (internal callers only)
      ↓  ∩ the country's memberships
      ↓  enabled → live → exactly one
market_country
```

Each layer may only narrow the one above it. That single rule is what makes the channel's name inert: no payload, hostname or hint can add a market to a ceiling, so `shopify_eu` reaches `BALKAN_COD` and nothing else however the request is crafted.

---

## Why country cannot select a market

This is the whole reason the function exists, and Croatia is the reason.

| | `BALKAN_COD` + HR | `EU` + HR |
| --- | --- | --- |
| Currency | EUR | EUR |
| Payment | cash on delivery | card |
| VAT | **null — unverified** | 2500 bp |
| Courier | `trackify` / `trackify_hr` | none configured |
| Status | `live` | `planned` |

One geographic Croatia, two memberships, and they disagree about tax, payment and courier. `HR → first membership` resolves one of them **by row order**. Get it wrong in the live direction and a parcel goes to a courier that will not collect the cash; get it wrong in the other and an unlaunched market starts taking orders.

So the key is the pair `(channel, country)`. `custom_lp` may reach `RS` and `BALKAN_COD`; Croatia is a member of exactly one of those; the answer is unambiguous with **no per-landing-page configuration at all**. When a channel genuinely can reach two live markets for one country, resolution returns `ambiguous_market_resolution` rather than picking.

---

## Trusted inputs

| Input | Trust | How it is established | What it can do |
| --- | --- | --- | --- |
| `channel` | **Trusted by contract** | Must come from the credential or endpoint the request arrived on. Never from a payload field. | Sets the market ceiling, and whether the caller may state a market or reach a non-live one. |
| `CHANNEL_CONFIGURATION` | **Trusted** | Server-side constant in `channels.ts`. | The ceiling itself. Nothing can widen it at runtime. |
| `trustedMarketScope` | **Trusted by contract** | Server-produced by the intake boundary from the authenticated channel credential and the deployment the request arrived at. Not a field of `orderSubmission`. | Narrows the ceiling. Satisfies `requiresTrustedMarketScope`. |
| `TRUSTED_COMMERCIAL_DOMAINS` | **Trusted** | Server-side constant in `channels.ts`, separate from the storefront routing registry. | Maps a hostname to the markets it may sell. |
| `explicitMarket` | **Trusted conditionally** | Honoured only for a channel with `mayStateMarketExplicitly`, and only within the scope already permitted. | Dictates the market. |
| `allowNonLiveMarkets` | **Trusted conditionally** | Requires the channel capability **and** the caller opt-in. | Permits `planned` / `suspended`. |
| Matched domain | **Trusted after matching** | `matchTrustedCommercialDomain` compares the reported origin against `TRUSTED_COMMERCIAL_DOMAINS`. | Narrows the scope, where it overlaps. |

The channel is the load-bearing one. If a public submission could name its own channel it could name `admin`, and every other guarantee here would be decoration. Establishing it is the next phase's job; this function's job is to honour what comes with it.

`trustedMarketScope` is the second half of that contract and carries the same obligation. It exists so that one public channel can serve several markets without the channel *being* a market, and it is only meaningful because a payload cannot produce it: `orderSubmission` is `.strict()`, so a submission carrying `trustedMarketScope` — or `allowedMarkets`, or `market` — is refused at the boundary rather than having the key stripped. A test asserts each of those.

## Untrusted inputs

| Input | Trust | Effect |
| --- | --- | --- |
| `countryInput` | **Untrusted** | Normalised through the existing normaliser. Unrecognised or undecidable is a typed failure. |
| `reportedDomainOrigin` | **Untrusted** | Contributes *only* by matching server-owned commercial configuration. A match that does not overlap the permitted scope is ignored. It can narrow; it can never widen. |
| `requestedPaymentMethod` | **Untrusted** | Must be in the membership's configured set. Anything else fails; nothing is substituted. |
| `marketHint` | **Untrusted, never load-bearing** | Recorded in diagnostics and compared with the resolved market. Does not participate in selection. |

### `domainOrigin = "noro.eu"` is a string, not proof

A submitted origin is `reportedDomainOrigin: string`; it becomes a `TrustedCommercialDomain` only by matching server-owned configuration. Both halves matter:

- **Matching** is what makes it trusted at all. Every landing-page hostname is deliberately absent, so each matches nothing and resolution proceeds from the channel ceiling. Nothing degrades, because the reported origin was never load-bearing — and an eighth landing page needs no configuration to work.
- **Overlap with the permitted scope** is what stops a match being an escalation. A `shopify_rs` submission reporting `noro.eu` produces `domainOriginTrusted: true, domainOriginHonoured: false`: the hostname is real, its commercial markets are not this channel's to sell, and the Serbian order resolves `RS` exactly as it would have without the claim.

### Why the commercial domain table is not `registry.domains`

`marketRegistry.domains` answers a *rendering* question — which storefront, locale and canonical host to serve an incoming document request — and `src/proxy.ts` reads it on every page load. There, `{host: 'noro.eu', market: 'EU'}` means "serve the European storefront's pages".

Resolution used to read that table as commercial authority, which is how a reported origin of `noro.eu` came to imply card payments and destination-rate VAT. The two questions have different answers for the same hostname, so they now have different tables. **The routing registry is untouched:** no proxy behaviour, canonical URL, `noindex` header, DNS assumption or `MarketCode` changed.

`TRUSTED_COMMERCIAL_DOMAINS` holds only hostnames whose *commercial* meaning is verified:

| Host | Commercial markets | Why |
| --- | --- | --- |
| `noro.rs`, `www.noro.rs` | `RS` | Serbia. Live, automated through TOPOMS. |
| `noro.eu`, `www.noro.eu` | `BALKAN_COD` | What the store on that hostname actually sells: BA, ME, MK, HR on cash on delivery. |

Deliberately absent, each for a reason:

- **The seven landing-page hostnames.** Entry origins, not commerce engines. `custom_lp` plus a country already resolves them unambiguously, so an entry would decide nothing — and would make the eighth page a code change.
- **`testing.noro.rs`.** Its business identity is unresolved: the owner decisions call it the CRM, the routing registry has it as an `RS`/`noindex` storefront host, and the CRM's browser API points at `crm.noro.rs`. Granting it a commercial market would pick a side of an open question that only a deployment answer can settle. Its routing entry is untouched — see [Contradiction 3](09-integration-audit.md#contradiction-3--testingnorors-has-two-conflicting-identities).
- **`localhost`, `127.0.0.1`, `*.vercel.app`.** Development and preview hosts have no commercial identity, and a preview deployment must not be able to sell. There is also no suffix rule at all now: "anything ending in `.noro.rs`" would hand commercial scope to every subdomain anyone ever points at this application.
- **Any host granting `EU`.** No verified Western-European commercial configuration exists. When one does it is a row here *plus* an activation decision on the market — two separate acts, neither of which happens by naming a hostname.

---

## Channels

Seven, and deliberately coarse. A landing page is not a channel — `drops`, `tape`, `sleep`, `try`, `bih`, `mk` and `mne` are all `custom_lp`, and the eighth works on the day it deploys.

| Channel | Trust | Market ceiling | Needs trusted scope | May state market | May reach non-live |
| --- | --- | --- | --- | --- | --- |
| `shopify_rs` | public | `RS` | no | no | no |
| `shopify_eu` | public | `BALKAN_COD` | no | no | no |
| `custom_lp` | public | `RS`, `BALKAN_COD` | no | no | no |
| `global_store` | public | `RS`, `BALKAN_COD`, `EU` | **yes** | no | no |
| `admin` | internal | all | no | yes | **yes** |
| `migration` | internal | all | no | yes | **yes** |
| `system` | internal | all | no | yes | no |

**`shopify_eu` is `BALKAN_COD`.** That is what the store on `noro.eu` sells: BA, ME, MK and HR, on cash on delivery, through EcomSoft and three Trackify accounts. The channel keeps its name — it is what the Shopify store is called and what `ORDER_SOURCES` already carries under test, and renaming an identifier several integrations spell out is not the way to stop a name being load-bearing. The ceiling is what stops it.

**`global_store` is not a market.** Its ceiling names all three because the storefront must eventually sell all three, and `requiresTrustedMarketScope` makes the ceiling useless alone: without a matched commercial domain or a `trustedMarketScope` from the intake boundary, resolution fails `market_scope_not_established`. Given Serbian context it is a Serbian storefront; given Balkan context, the same channel and the same Croatian country row resolve the Balkan operation.

`EU` sits inside that ceiling and remains unreachable through it for **two independent reasons**: no commercial domain grants `EU` scope, and `EU` is `planned` while `global_store` may not resolve a market that is not open for business. Being representable and being active are different things, and this row is where the difference is written down.

`custom_lp` carries both live markets and needs no scope, because `channel + country` is already unambiguous there: Croatia is a live member of exactly one of the two. `system` is internal and still may not reach a non-live market — a scheduled job that quietly starts resolving into planned configuration is how a market gets activated by nobody in particular.

### Why not reuse `ORDER_SOURCES`

`ORDER_SOURCES` answers "what shape is this payload" and has no notion of trust. `admin` and `migration` are not payload shapes; they are operational contexts that may legitimately look at a planned market. Collapsing the two vocabularies would mean either that `crm_manual` can activate Western Europe or that an administrator cannot inspect it.

`intakeChannelForOrderSource` bridges them as an exhaustive `Record<OrderSource, IntakeChannel>`, so a tenth order source is a compile error until someone decides its trust level — rather than defaulting into whichever channel was most permissive.

---

## Resolution precedence

Ordered so the earliest failure is the most specific one.

1. **Channel.** Unknown channel, or a capability the channel does not grant → `invalid_channel_context`. A public channel passing `explicitMarket` fails here rather than having it silently dropped: a caller that passes it believes it works.
2. **Country.** `classifyCountryInput` → `ambiguous_country` / `unknown_country`.
3. **Snapshot.** One repository call. Country absent → `market_not_found`.
4. **Market scope.** The channel's ceiling, narrowed. `trustedMarketScope` is intersected first and binds everything below it; an empty intersection is `market_scope_not_established`. Then, highest precedence first:
   1. `explicitMarket`, if permitted and within the permitted scope → that one market (*dictated*). It outranks a matched domain, because an operator re-resolving a historical order knows more than its attribution string.
   2. A matched commercial domain that overlaps the permitted scope → the overlap (*dictated*).
   3. A `trustedMarketScope` with no domain match → the intersected scope (*dictated*).
   4. Otherwise the ceiling (*searched*).

   A channel with `requiresTrustedMarketScope` that reached case 4 fails `market_scope_not_established`: it may sell into more than one market and nothing said which.
5. **Memberships in scope.** None → `market_country_not_found` when the scope was dictated, `market_not_found` when it was searched. The distinction is real: one says "the markets this request is scoped to do not sell there", the other says "nothing this channel can reach sells there".
6. **Enabled.** All disabled → `market_country_disabled`.
7. **Live.** Both `markets.commercial_status` and `market_countries.commercial_status` must be `live` or `pilot`, unless non-live was explicitly permitted. None eligible → `market_not_live`.
8. **Exactly one.** Two or more → `ambiguous_market_resolution`.

`pilot` is resolvable and `planned` is not: a pilot market is taking real orders in a limited way, and refusing it would break the pilot. A planned market has never taken one.

### Croatia, step by step

One geographic Croatia. Three channels reach her today and all three resolve the same membership.

```text
channel = custom_lp        → ceiling {RS, BALKAN_COD}
country = "Hrvatska"       → HR
snapshot                   → HR: [BALKAN_COD (live), EU (planned)]
scope                      → {RS, BALKAN_COD}          (searched)
in scope                   → [BALKAN_COD]              EU is not in the ceiling
enabled → live → one       → BALKAN_COD ✓              EUR, cod, trackify_hr
```

```text
channel = shopify_eu       → ceiling {BALKAN_COD}      ← the correction
country = "HR"             → HR
scope                      → {BALKAN_COD}              (searched)
enabled → live → one       → BALKAN_COD ✓              EUR, cod, trackify_hr
```

```text
channel = global_store     → ceiling {RS, BALKAN_COD, EU}, needs trusted scope
trustedMarketScope         → ['BALKAN_COD']            server-produced
scope                      → {BALKAN_COD}              (dictated)
enabled → live → one       → BALKAN_COD ✓              EUR, cod, trackify_hr

…and with no trusted scope at all → market_scope_not_established
…and with trustedMarketScope ['EU'] → market_not_live   representable, not active
```

`EU` is excluded at step 5 by the ceiling and would be excluded again at step 7 by its status. Two independent reasons, which is why no combination of `marketHint: 'EU'`, `reportedDomainOrigin: 'noro.eu'` and `requestedPaymentMethod: 'card'` reaches it.

The last line above is the future capability the schema split was for: a Western-European Croatia is expressible as a scope plus an activation decision, against the same single `countries` row. Nothing about Croatia changes when that happens.

An administrator asking for the same country **without** naming a market gets `ambiguous_market_resolution`, because `admin` can reach both and both are then eligible. That is correct: two valid answers is exactly when a resolver must not guess.

---

## Country resolution

Delegates to `modules/markets/country.ts`. No second normaliser exists, and a test asserts that every input `classifyCountryInput` resolves produces the identical code from `normalizeCountry`, over the whole alias table.

Preserved: `RS`/`SRB`/`Serbia`/`Srbija`/`Србија` → `RS`; `BA`/`BIH` → `BA`; `ME`/`MNE`/`CG` → `ME`; `MK`/`MKD` → `MK`; `HR`/`HRV`/`Croatia`/`Hrvatska` → `HR`; `KS` → `XK`. No fuzzy matching — `MA` is Morocco and `MK` is North Macedonia, one keystroke apart, and edit distance would route Skopje to Casablanca.

**`Republika Srpska` is `ambiguous_country`, not `RS`.** It is an entity *of* Bosnia and Herzegovina whose everyday abbreviation collides with Serbia's ISO code, so the value may mean a parcel to Banja Luka (`BA`, EcomSoft) or a mis-transcribed Serbian address (`RS`, TOPOMS). This phase added the classification, not the mapping: `normalizeCountry('Republika Srpska')` still returns `null` exactly as before. What changed is the message an operator sees — `unknown_country` reads as a typo to correct, `ambiguous_country` says the value is legible and undecidable and someone must ask the customer.

A module-load guard throws if an input is ever listed as both ambiguous and resolvable, so the two tables cannot come to disagree.

---

## Payment resolution

Read from `market_country_payment_methods`. Never guessed.

| Configuration | Request | Result |
| --- | --- | --- |
| one method | none | that method |
| several, one nominated default | none | the default |
| several, no default | none | `payment_method_unavailable` |
| any | a method that is offered | that method |
| any | a method that is not offered | `payment_method_not_offered` |
| **none** | any | `payment_method_unavailable` |

**No fallback to cash on delivery**, however true it is that every Noro order today is cash on delivery. A membership with no configured method has no way for the customer to pay, and inventing one charges the wrong way. Likewise several methods with no nominated default is a refusal, not a first-in-the-list pick: that would be guessing which money to collect.

`payment_method_not_offered` is separated from `payment_method_unavailable` because they have nothing in common operationally — one is a client asking for something this membership does not sell, the other is a membership nobody finished configuring.

---

## Price-list resolution

`membership.price_list_ref` → `markets.default_price_list_ref` → `null`.

All three are null across every seeded membership today, because pricing is still the CRM's. So resolution **succeeds with `priceList: null`** by default: that is the honest current state and making it an error would fail every order.

A caller that is about to compute money passes `requires: {pricing: true}`, and then a missing reference is `price_list_unavailable`. No price list is invented, no landing-page price is hard-coded, and nothing is taken from the browser — the ESLint rule guarding P0-1 remains the backstop for that last one.

## VAT

`vat_rate_bp` is basis points, or **null meaning unverified**.

Null is never coerced to `0`. Zero asserts that no tax applies; null admits nobody has established what does. Every `BALKAN_COD` membership is null, because whether Noro charges tax on a cash-on-delivery export into Bosnia, Montenegro, North Macedonia or Croatia is a question this repository has no evidence for.

The resolution carries the null. `requires: {tax: true}` turns it into `tax_configuration_unverified`. Fiscal treatment is not guessed.

## Availability

`availability_policy` is returned and nothing else happens. The resolver has no inventory dependency to consult, so an out-of-stock product cannot make a market ineligible — stock is fulfilment readiness, never grounds for refusing revenue. Every seeded membership is `accept_without_stock`.

---

## OMS route resolution

`selectOMSRoute` picks the enabled route with the lowest priority. What comes back is **metadata**: provider, provider account, fulfilment type, priority, integration status, credentials *reference*, capabilities, configuration.

- **No shipment is created.** Nothing is dispatched, no credential is resolved, no provider is contacted. Both test suites stub `fetch` and assert it was never called.
- **`credentialsReference` is a pointer**, never a secret — `secret:oms/trackify/hr`. The database check constraint refuses anything without a scheme prefix, and nothing here dereferences it.
- **`capabilities` is `{}`** for every route, because no provider contract has been verified.
- **Route exists ≠ route can be auto-dispatched.** `integration_status` keeps them apart: TOPOMS is `automated`, and Bosnia, Montenegro, North Macedonia and Croatia are `manual` — a person re-typing spreadsheet rows. A manual route is valid, correct commercial routing that resolution must return; `isDispatchable` is what says code may act on it. Resolution succeeding for a manual route is precisely what puts the order in front of the person who works it.
- **No route is not an error by default.** `omsRoute: null` is the expected state for the card market. `requires: {omsRoute: true}` makes it `oms_route_not_found`, and such an order is held rather than handed to a courier configured for a neighbouring country.

| Membership | Provider account | Integration | Dispatchable |
| --- | --- | --- | --- |
| `RS` + RS | `topoms_rs` | automated | yes |
| `BALKAN_COD` + BA | `ecomsoft_ba` | manual | no |
| `BALKAN_COD` + ME | `trackify_cg` | manual | no |
| `BALKAN_COD` + MK | `trackify_mk` | manual | no |
| `BALKAN_COD` + HR | `trackify_hr` | manual | no |
| `EU` + anything | — | — | — |

---

## Failure taxonomy

Every failure names whose problem it is. §14 asks that configuration failures not be collapsed into generic validation errors, and this axis is what keeps them apart: it decides which queue a failed resolution lands in.

| Code | Origin | Meaning |
| --- | --- | --- |
| `unknown_country` | customer_input | The text matched no alias. Read the address again. |
| `ambiguous_country` | customer_input | Legible and undecidable. Ask the customer. |
| `payment_method_not_offered` | customer_input | Requested a method this membership does not offer. |
| `invalid_channel_context` | configuration | Unknown channel, or a capability it does not grant. |
| `market_scope_not_established` | configuration | The channel needs server-owned commercial context and none was supplied. |
| `market_not_found` | configuration | Nothing this channel reaches sells into that country. |
| `market_country_not_found` | configuration | The scoped markets have no membership there. |
| `market_country_disabled` | configuration | The membership is switched off deliberately. |
| `market_not_live` | configuration | `planned` or `suspended`. Configured, not open. |
| `ambiguous_market_resolution` | configuration | Two live candidates. State the market. |
| `payment_method_unavailable` | configuration | No method configured, or several with no default. |
| `price_list_unavailable` | configuration | Pricing required, no reference configured. |
| `tax_configuration_unverified` | configuration | Tax required, treatment is null. |
| `oms_route_not_found` | configuration | Courier required, no enabled route. |

`customer_input` failures are fixed by reading the submission again. Everything else needs a decision from someone at Noro, and no amount of re-reading the order will help.

`market_scope_not_established` is separated from `invalid_channel_context` because the remedies differ completely. The second says the caller did something it may not do; the first says the caller did everything right and Noro has not decided what that entry point sells. Only one of them is fixed by configuration.

This axis is what the submission lifecycle consumes — see [11-order-intake-lifecycle.md](11-order-intake-lifecycle.md). `configuration` failures retain the submission and go to an operator; `customer_input` failures ask the customer to correct their own data. Neither is ever reported as an accepted order.

This is deliberately a different axis from `ErrorDisposition` in `status.ts`, which asks whether a *provider* call can be retried. Nothing here is retryable: re-running the same resolution over the same configuration returns the same answer.

`detail` never interpolates untrusted input, because it reaches logs. The caller already holds the submission and can attach it as structured data.

---

## Repository boundary

```ts
interface CommercialConfigRepository {
  loadCountryCommercialConfig(countryIso2: string): Promise<CountryCommercialSnapshot | null>;
}
```

One method. §16 asks that resolution not combine configuration from different logical moments, and the cheapest guarantee is making it impossible to ask twice: the snapshot carries the country, all its memberships, their payment methods and their routes together.

The Postgres implementation is **one `SELECT`** — one statement is one MVCC snapshot, with no isolation level to configure and no transaction for a caller to forget. Three separate queries under the default READ COMMITTED would each see their own snapshot, so a seed run landing between them could pair a membership with another membership's payment methods: rare, silent, never reproduced. The child collections come back as `json_agg` arrays rather than joined rows, so the row count equals the membership count and no de-duplication happens in TypeScript.

It takes a database handle rather than opening one, typed structurally as `{execute(query: SQL)}`, so production runs node-postgres against Neon and the tests run PGlite through *the same implementation*. `modules/commerce/server.ts` is the only place the real client is reached, and it carries `import 'server-only'`.

`inMemoryCommercialConfigRepository` is deliberately dumb — it looks up a key and returns what it was given, with no ordering, filtering or defaulting. A helpful fake is how a test passes against the fake and fails against Postgres.

### The module boundary, tightened

`@/modules/commerce` is **domain-safe**: contracts, vocabularies, pure functions, the repository interface and the in-memory implementation. Nothing exported from it reaches a database or a query builder.

The Postgres adapter used to be re-exported from that barrel. It needs Drizzle's `sql` tag, so every module importing `@/modules/commerce` — including a client component wanting nothing but `ORDER_SOURCES` — inherited `drizzle-orm` in its module graph, and carried no `server-only` marker to make that visible. It now has its own path:

| Import | Contents |
| --- | --- |
| `@/modules/commerce` | Domain-safe. Order contract, channels, resolver, lifecycle, status, repository interface, in-memory repository. |
| `@/modules/commerce/server` | `commercialConfigRepository()`. Opens the real database; carries `import 'server-only'`. |
| `@/modules/commerce/postgres-repository` | The adapter. Takes a handle rather than opening one, so the tests drive it with PGlite — but it belongs to no browser bundle. |

---

## Observability

Every resolution returns `ResolutionDiagnostics`, on failure as well as success — a failed resolution is the case someone actually needs to debug.

```text
channel · resolutionResult · failureCode
countryIso2 · marketCode · marketCountryId · paymentMethod
omsProvider · omsProviderAccount
marketSource · marketScope · candidateMarketCodes
domainOriginTrusted · domainOriginHonoured · marketHintMismatch
```

Identifiers, codes and booleans only. **No personal data and no secrets** — not the customer, not the address, and not the raw country text, which is customer-entered and can carry an address fragment. The whole object is safe to log verbatim, and a test asserts that by serialising it and checking the submitted country text and every credentials-reference scheme are absent.

`marketSource`, `marketScope` and `candidateMarketCodes` exist because a misrouted parcel is diagnosed by knowing *why* a market was chosen, not just which one. `marketScope` answers the question the correction made askable: a ceiling of three markets narrowed to one by a configured hostname looks identical to a single-market channel in every other field.

The logging platform itself is not built here.

---

## What this phase deliberately does not do

- **No public endpoint.** `POST /commerce/orders` is the next phase. Keeping them apart lets commercial resolution be proved before internet-facing traffic depends on it.
- **No order creation.** No `orders`, no `order_items`, and no competing `noro_orders`. CRM ownership of the existing table is still unverified. The lifecycle in [11-order-intake-lifecycle.md](11-order-intake-lifecycle.md) is vocabulary, not storage.
- **No OMS connection.** No adapter, no credential, no request. Route metadata is unchanged: `RS`+RS → TOPOMS, `BALKAN_COD`+BA → EcomSoft, +ME → Trackify CG, +MK → Trackify MK, +HR → Trackify HR.
- **No provider status mappings.** Still empty, pending real vocabularies.
- **No production wiring.** `commercialConfigRepository()` exists and nothing calls it. Order flow, proxy routing, domains, DNS, `testing.noro.rs`, TOPOMS and the Google Sheet flows are all untouched.
- **No EU activation.** The market remains `planned`, no commercial domain grants it, and every public channel that could name it fails before or at the liveness check.
- **No pricing or tax change.** `priceList` is null across every membership and `BALKAN_COD` VAT stays null-meaning-unverified. No Shopify, landing-page, CRM or European price list was invented.
- **No channel rename.** `shopify_eu` keeps its name; only its meaning is now written down instead of inferred.
