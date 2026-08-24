# Integration Architecture Discovery — Audit and Capability Matrix

**Status:** Audit, plus the three provider-agnostic pieces it unblocked (F, G, country normalization — see [Delivered](#delivered--the-three-provider-agnostic-pieces)), plus the schema correction those pieces were blocked on (see [Delivered · the geography/commerce split](#delivered--the-geographycommerce-split)). Deliverables E, K, Q, R and S deliberately **not** produced — see [Finding 0](#finding-0--the-systems-in-scope-are-not-in-this-workspace). H is now partially delivered: the routing *model* exists, the adapters behind it do not.
**Date:** 2026-08-15
**Scope requested:** [`sistemi-integracija-brief.md`](#source-documents) (owner brief, 2026-08-11) — 9 commerce sources, 5 OMS providers, CRM, Postgres, Sheets, n8n, Klaviyo, Meta/TikTok/Google.
**Scope actually auditable:** `noro-storefront-main` — the Next.js storefront for `noro.rs` / `noro.eu`.

Evidence labels used throughout, per the brief's taxonomy:

| Label | Meaning |
| --- | --- |
| **CODE** | Verified in code in this workspace, with file and line |
| **LOCALDOC** | Verified in local documentation in this workspace |
| **PROVIDERDOC** | Verified in provider documentation |
| **INFERRED** | Reasoned from evidence, not directly observed |
| **UNKNOWN** | Requires credentials, provider docs, or owner confirmation |

**PROVIDERDOC appears zero times in this document.** No provider documentation for TOPOMS, EcomSoft or Trackify is present in this workspace, and none was fetched — the brief's instruction was "Do NOT assume API documentation capabilities without evidence," and guessing from vendor marketing pages would violate that.

---

## Finding 0 · The systems in scope are not in this workspace

This is the finding that determines everything else, so it comes first.

The workspace contains exactly one codebase: `noro-storefront-main`, a Next.js 14 storefront for `noro.rs` and `noro.eu`. Every operational system named in the brief is absent from it. This was verified by exhaustive case-insensitive search across all source, config, SQL, docs and captured HTML, excluding only `node_modules`, `.next` and `test-results`.

| Brief term | Occurrences in workspace | Notes |
| --- | --- | --- |
| `TOPOMS` | **1, unrelated** | `topomsQuantity?: number` — a dead optional field in a price tier, never read anywhere. `src/lib/constants.ts:15,25` |
| `EcomSoft` | **0** | |
| `Trackify` | **0** | |
| `oms_routes` | **0** | Not in SQL, not in Drizzle schema, not in docs |
| `noro_orders` | **0** | |
| `storefront.db` | **0** | |
| `crm.db` / `notion.db` / `affiliate.db` | **0** | |
| `ORDER_INTEGRATION.md` | **0** | |
| `order-statuses.md` / `returns.md` / `magacin-spec.md` / `brain.md` / `memory.md` | **0** | No file with any of these names exists |
| `X-Shop-Domain` | **0** | The header the brief attributes to `ORDER_INTEGRATION.md` |
| Google Sheets API (`sheets.googleapis`, `googleapis.com/auth`, `spreadsheet`, `service account`) | **0** | No Sheets integration of any kind |
| `n8n` | **2 env var names only** | `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` declared in `src/server/env.ts:54-55`, referenced by zero code paths |
| `drops.noro.rs`, `tape.noro.rs`, `sleep.noro.rs`, `try.noro.rs`, `bih.noro.rs`, `mk.noro.rs`, `mne.noro.rs` | **0 each** | None of the 7 custom domains is known to the storefront |

Git provides no recovery path: the repository **has no commits at all** (`fatal: your current branch 'master' does not have any commits yet`), no remotes, and no stashes. Every file is untracked. Nothing was deleted — it was never here.

I also checked for a second checkout elsewhere on disk. `C:\Users\brise\Downloads\noro-storefront-main` is a nested duplicate of the same archive and contains **fewer** documents than the workspace copy (only `_source/MAP.md`). There is no sibling CRM or OMS repository in the workspace's parent directory.

### What this means

The brief describes an integration landscape whose implementation lives almost entirely in the **CRM codebase** (`crm.noro.rs`), which is not in this workspace. Specifically, these belong to the CRM and are invisible from here:

- The working TOPOMS integration — the reference implementation the brief asks me to document in detail
- `storefront.db` and its `oms_routes` table — the country → OMS routing layer
- `noro_orders` in PostgreSQL, plus `crm.db`, `notion.db`, `affiliate.db`
- All Google Sheets automation, for all 9 sources
- Order pricing, stock handling, coupon resolution and persistence — the storefront sends `tier_index` or `{handle, variant_id, qty}` and the CRM computes everything (`src/server/integrations/crm/endpoints.ts:146-170`)
- Whatever n8n workflows exist

**Deliverables E (OMS adapter spec), G (canonical status model), H (routing model), K (settlement model), Q (Sheets migration), R (CRM strategy) and S (n8n matrix) cannot be produced as *verified* artifacts without CRM repository access.** Producing them now would mean inventing a TOPOMS integration and then asking you to migrate toward a fiction — the exact failure mode §19 of the brief warns against, since TOPOMS is supposed to be the reference implementation and I cannot see it.

What I can and do deliver below: the complete verified inventory of *this* repository's integration surface (**A**), the capability matrix with honest labels (**B**), the real current data flow as far as it is observable (**C**, partial by necessity), a set of contradictions between the brief and the code that need owner resolution before any design is valid, and the precise provider-by-provider unblock list (**X**).

---

## A · Current integration inventory

Everything the storefront actually integrates with, and where it lives.

### A.1 The only live integration: Noro CRM

**Status: CODE.** One external system, called two different ways.

| Path | Where | Auth | Validation | Retry | Used for |
| --- | --- | --- | --- | --- | --- |
| **Browser → CRM** (production order path) | `src/lib/crmPublic.ts` | **None** | None | **None** | Order submit, price-cart, abandoned cart, upsell, contact |
| **Server → CRM** (reads only) | `src/server/integrations/crm/` | **None** | Zod at boundary | 3 attempts, jittered backoff, circuit breaker | Catalog, content, landing-page resolve |

The robust adapter exists and is not on the order path. Orders are submitted by the browser with a raw `fetch`, unauthenticated, with no timeout, no retry and no circuit breaker:

```107:119:src/lib/crmPublic.ts
export async function submitOrder(payload: unknown, idempotencyKey?: string): Promise<any> {
	const headers: Record<string, string> = {'Content-Type': 'application/json'};
	if (idempotencyKey) headers[IDEMPOTENCY_HEADER] = idempotencyKey;

	const response = await fetch(`${CRM_PUBLIC_BASE}/public/storefront/orders`, {
		method: 'POST',
		headers,
		body: JSON.stringify(payload),
	});

	const data = await response.json().catch(() => ({}));
	if (!response.ok || !data.ok) throw new Error(data.error || 'Order failed');
	return data;
}
```

**There is no server boundary at all.** No `src/app/api/`, no `src/pages/api/`, no route handlers, no `"use server"` actions anywhere in `src/`. This matters for the brief's §5 (`POST /commerce/orders`): the single LP contract it asks for has nowhere to live yet. It must be built, not adapted.

**14 CRM endpoints** are consumed, all under `/public/storefront/`, enumerated in `src/server/integrations/crm/endpoints.ts`. None of them concerns shipment, tracking, status, returns, COD settlement or OMS routing. The CRM's fulfilment surface — if it has one — is not called from here.

### A.2 Order intake, as it exists today

Two different payload shapes reach the same endpoint. **Status: CODE.**

| | Shop checkout | Landing-page form |
| --- | --- | --- |
| File | `src/pages/checkouts/index.tsx:84-90` | `src/components/modules/Form/index.tsx:142-162` |
| Identifies product by | `items[]` of `{handle, variant_id, qty}` | `tier_index` (an integer) |
| Market | Hardcoded `'RS'` | `meta.market_code` from CRM LP config |
| Prices sent | **No** — CRM computes | **No** — CRM computes |
| Idempotency key | **Yes** (`Idempotency-Key` header, UUID) | **No** — gap |
| Attribution sent | `getAttribution()` — UTM, fbclid, ttclid, gclid, referrer | `utm`, `campaign_id`, `adset_id`, `ad_id` |
| Client validation | HTML5 `required` only | Zod, length-only (`src/components/modules/Form/schema.ts`) |
| On CRM failure | `setErr(message)` | `alert(...)` |

**On failure the order is lost.** There is no local persistence, no queue, no outbox, no retry. The customer sees an error and is expected to resubmit. This directly violates the brief's §11 ("No integration failure may silently lose an order") — and it is the current production behaviour, not a hypothetical.

The LP form's missing idempotency key compounds a documented incident: `docs/architecture/01-audit-and-debt.md` P0-7 records that an unguarded `fbq` call after `submitOrder` threw a `TypeError`, leaving the submit button spinning on an order that had actually succeeded — inviting a resubmit that created a second real order with a second real delivery.

### A.3 Persistence

**Status: CODE.** PostgreSQL via Drizzle, `pg` driver, `DATABASE_URL`. One migration exists: `drizzle/0000_markets_geography.sql`.

Five tables, all geography: `markets`, `countries`, `locales`, `market_locales`, `domains`. Two enums: `vat_mode`, `tax_rate_source`.

**No `orders`, `order_lines`, `shipments`, `products`, `carts`, `event_outbox`, `webhook_events`, `oms_routes`, or inventory tables exist.** They are specified in `docs/architecture/03-data-model.md` as target state (**LOCALDOC**), and none is migrated.

Critically: **no application module imports the database.** It is used only by `scripts/seed-markets.ts` and tests. Runtime commerce data lives entirely in the CRM.

### A.4 Marketing and attribution

**Status: CODE** for the new app; **CODE (captured HTML)** for the legacy Shopify site.

The new custom app loads Meta, TikTok and GA4 pixels with IDs supplied by the CRM at runtime (`src/pages/_app.tsx:33-61` for LPs, `src/components/shop/ShopTracking.tsx:13-46` for the shop). GTM loads on the shop path only, not the LP path.

**There is no server-side conversion tracking anywhere in the repository** — no Meta CAPI, no TikTok Events API, no GA4 Measurement Protocol. Klaviyo is absent entirely apart from an unused `KLAVIYO_PRIVATE_KEY` env declaration.

This creates a regression risk that the brief does not anticipate. The captured `_source/rendered/*.html` snapshots show the **live Shopify site runs a substantially richer stack**, including two server-side conversion paths:

| Live on Shopify today | ID / config | Present in new app? |
| --- | --- | --- |
| Meta pixel (Shopify Facebook channel) | `1059166695630157` | Only if CRM supplies the same ID |
| **Meta CAPI via Shopify Trekkie** | `"facebookCapiEnabled": true` | **No — would be lost** |
| TikTok pixel (Parkour app) | `CRGTRUJC77UA3KSH9EN0` | Only if CRM supplies it |
| **TikTok Events API via Parkour** | `"conversionApiStatus": "yes"` | **No — would be lost** |
| GA4 | `G-6P8TRR25Q3` | Yes, if CRM supplies it |
| **Google Ads conversions** | `AW-18107100781`, `GT-P8R639HK` | **No — app loads only one `ga4_id`** |
| **Klaviyo** onsite + web pixel | `YwdWhM` | **No** |
| Parkour attribution (`_fbc`/`_fbp`/`_ttp`, cart attributes) | — | Partially, via `localStorage['noro_attrib']` |

`event_id` deduplication is **half-built**: the shop's Purchase passes the order ID as `eventID`/`event_id` to both pixels (`src/lib/shopTrack.ts:33-34`, `src/pages/checkouts/thank-you.tsx:24-27`), but no server event is ever sent with that ID, so there is nothing to deduplicate against. The LP's Purchase sends no event ID at all (`src/components/modules/Form/index.tsx:171-175`).

`DOMAIN_ORIGIN` — which the brief makes central to attribution through the order lifecycle — has **zero occurrences** in the workspace, in either the new app or the legacy captures.

No consent mechanism exists in either the new app or the legacy snapshots. Tags load unconditionally.

### A.5 Declared but unimplemented

`src/server/env.ts` declares credentials for integrations that have no code: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `KLAVIYO_PRIVATE_KEY`, `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET`, `INTERNAL_API_SECRET`. **Status: CODE** that these names exist; **CODE** that nothing reads them.

### A.6 Local documentation inventory

**Status: LOCALDOC.** `docs/architecture/01-08` is a coherent, high-quality target architecture written 2026-08-14 that already specifies much of what the brief asks for: transactional outbox with `FOR UPDATE SKIP LOCKED`, `webhook_events` dedup table, adapter-per-integration with Zod at the boundary, Klaviyo via outbox, dual-path pixel/CAPI dedup on a shared `event_id`, and a four-stage CRM migration.

It is design, not code. Its treatment of couriers is one row in a table (`05-integrations-and-events.md:45`) and one deferred decision (`08-decisions-and-provisioning.md:168`, "Courier adapters per EU country | Needs the confirmed country list first"). **It contains no TOPOMS, EcomSoft or Trackify knowledge whatsoever.** The OMS layer is the gap in the existing plan, which is consistent with the brief's premise — but the material to fill it is not here.

---

## B · Integration capability matrix

Requested columns retained. `N/A` means the concept does not apply. **UNKNOWN** means it requires credentials, provider docs or owner confirmation — it is not a soft "probably yes."

Every OMS row is UNKNOWN across the board. That is the honest state of evidence in this workspace, and it is the single most important output of this audit.

| System | Create | Update | Cancel | Status | Tracking | Return | COD | Settlement | Webhook | Polling | File import | API | Current implementation |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Noro CRM** | ✅ `POST /public/storefront/orders` **CODE** | ❌ no update endpoint consumed | ❌ none consumed | ⚠️ `GET orders/{id}` returns a summary; no status field consumed **CODE** | ❌ none consumed | ❌ none | ⚠️ `total` is the COD collect amount; no dedicated field **CODE** | ❌ none | ❌ none | ❌ none | N/A | ✅ REST, 14 endpoints, **unauthenticated** **CODE** | **Live.** Browser → CRM direct, no server hop |
| **Shopify RS** (`noro.rs`) | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **None in this repo.** Zero Shopify API calls. `_source/` HTML captures only; `cdn.shopify.com` allowed for images |
| **Shopify EU** (`noro.eu`) | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **None.** See also [Contradiction 1](#contradiction-1--the-eu-market-in-code-is-not-the-eu-market-in-the-brief) |
| **Custom LPs** (drops/tape/sleep/try/bih/mk/mne) | ⚠️ LP form → CRM, **no idempotency key** **CODE** | N/A | N/A | N/A | N/A | N/A | ⚠️ implicit in `total` | N/A | N/A | N/A | N/A | ⚠️ browser `fetch`, unauthenticated **CODE** | **Partial.** The form component exists; **none of the 7 domains is in the domain registry** |
| **Google Sheets** | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | N/A | UNKNOWN | UNKNOWN | UNKNOWN | **None.** Zero Sheets code. 9 sheets exist per brief (**LOCALDOC**), none inspected |
| **PostgreSQL** | ✅ geography only **CODE** | ✅ | N/A | ❌ no order tables | ❌ | ❌ | ❌ | ❌ | N/A | N/A | N/A | N/A (direct SQL) | **Schema only.** 5 geography tables; no app module imports `db` |
| **TOPOMS** | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **Works reliably in production (LOCALDOC).** Implementation not in this workspace. Only trace: dead `topomsQuantity` field |
| **EcomSoft** (BA) | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **Manual re-typing from a sheet (LOCALDOC).** Zero code |
| **Trackify CG** (ME) | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **Manual (LOCALDOC).** Zero code |
| **Trackify MK** | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **Manual (LOCALDOC).** Zero code |
| **Trackify HR** | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **Manual (LOCALDOC).** Zero code |
| **n8n** | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | UNKNOWN | **None.** Two env var names, zero code paths |
| **Klaviyo** | ❌ | ❌ | N/A | N/A | N/A | N/A | N/A | N/A | ❌ | N/A | N/A | ❌ | **Absent from new app.** Live on Shopify: pixel `YwdWhM` **CODE (captured HTML)** |
| **Meta** | ✅ browser pixel **CODE** | N/A | N/A | N/A | N/A | N/A | N/A | N/A | ❌ | N/A | N/A | ❌ **no CAPI** | Browser only. Pixel ID from CRM at runtime. Live Shopify has CAPI on |
| **TikTok** | ✅ browser pixel **CODE** | N/A | N/A | N/A | N/A | N/A | N/A | N/A | ❌ | N/A | N/A | ❌ **no Events API** | Browser only. Live Shopify has Events API on |
| **Google / GTM** | ⚠️ GA4 both paths; **GTM shop path only** **CODE** | N/A | N/A | N/A | N/A | N/A | N/A | N/A | ❌ | N/A | N/A | ❌ no Measurement Protocol | Browser only. **Google Ads conversions not implemented** |

### Reading the OMS block

Twelve columns × five providers = 60 capability cells, all UNKNOWN. None of these can be resolved by reading more of this repository — I have already read all of it. They resolve only through CRM source access, provider documentation, or owner confirmation. The unblock list is [section X](#x--provider-by-provider-unknowns).

The brief's §4 example ("TOPOMS → webhook, EcomSoft → polling, Trackify MK → webhook, Trackify CG → batch") is explicitly labelled architectural illustration, and I am treating it as such: **it is not evidence and I have not designed against it.** Which mechanism each provider supports is question 1 of the unblock list.

---

## C · Current data flow (partial — storefront only)

What is verifiable from this workspace. The dashed boundary is where evidence stops.

```mermaid
graph TD
    subgraph known ["VERIFIED IN CODE — noro-storefront-main"]
        LP["Landing page route /:slug<br/>sends tier_index · NO idempotency key"]
        Shop["Shop /checkouts<br/>sends items array · has idempotency key"]
        LP --> Post["POST /public/storefront/orders<br/>browser fetch, unauthenticated"]
        Shop --> Post
        Pixels["Browser pixels: Meta, TikTok, GA4<br/>IDs supplied by CRM at runtime"]
        Shop -.-> Pixels
        LP -.-> Pixels
        PG[("Postgres<br/>5 geography tables<br/>no app module reads it")]
    end

    Post ==> CRM{{"crm.noro.rs<br/>pricing · coupons · stock · persistence"}}

    subgraph unknown ["NOT IN THIS WORKSPACE — evidence stops here"]
        CRM --> Sheets["Google Sheets<br/>9 sheets, formats differ"]
        Sheets --> Manual["Human re-types<br/>BA · ME · MK · HR"]
        Sheets --> TOP["TOPOMS · RS<br/>automated, works"]
        Manual --> Ecom["EcomSoft · BA"]
        Manual --> TCG["Trackify CG · ME"]
        Manual --> TMK["Trackify MK"]
        Manual --> THR["Trackify HR"]
        Routes[("storefront.db<br/>oms_routes<br/>API keys empty")]
        Orders[("PostgreSQL noro_orders")]
    end

    TOP -.->|"status trapped in panel"| X1["No writeback"]
    Ecom -.-> X1
    TCG -.-> X1
    TMK -.-> X1
    THR -.-> X1

    style unknown stroke-dasharray: 5 5
    style X1 fill:#fdd,stroke:#c00
```

Two facts from this diagram deserve emphasis. First, **the storefront never touches an OMS**; the CRM is the entire fulfilment boundary as far as this repo is concerned. Second, **the status writeback gap the brief identifies as P0 is real and total** — nothing in this workspace reads a courier status, and no table exists to store one.

The target flow the brief specifies in §3 (`Commerce Source → Order Intake → Canonical Order → Validation → Country Router → OMS Adapter → …`) requires an order-intake server boundary, a canonical order table, and a routing table. **All three are absent.** So the target architecture is largely greenfield rather than a refactor — which is good news for design freedom and bad news for effort estimates.

---

## Contradictions requiring owner resolution

These are conflicts between the brief and the code. Each one invalidates part of any design built on top of it, so they should be resolved before I design further.

### Contradiction 1 · RESOLVED — both market shapes are real and must coexist

**Owner decision, 2026-08-15: both.** The Balkan COD operation and the Western-Europe card operation are both real, and the architecture must carry them simultaneously rather than choosing.

This resolves the contradiction and immediately surfaces a schema blocker — see [Finding 1](#finding-1--a-country-cannot-belong-to-two-markets) below. The original conflict is retained here because the seed data still reflects only one half of the answer.

The brief says `noro.eu` serves **Montenegro, Bosnia, Croatia, Macedonia** — Balkan, COD, four local currencies.

The code says the EU market is:

```48:63:src/modules/markets/registry.ts
const EU: MarketDefinition = {
	code: 'EU',
	name: 'European Union',
	primaryOrigin: 'https://noro.eu',
	currency: 'EUR',
	currencyExponent: 2,
	taxMode: 'inclusive_destination_rate',
	// Wave one, chosen for courier reach from Serbia and for states where EUR is
	// the local currency. Germany is first and therefore the display default.
	//
	// This list is A6, the one decision flagged as needing business confirmation.
	// A revision costs seed data, not schema: `countries` is a table.
	countries: ['DE', 'AT', 'SI', 'HR', 'NL', 'BE', 'FR', 'IT', 'ES', 'IE'],
	locales: ['en'],
	paymentMethods: ['card'],
};
```

Ten Western European countries, EUR only, **card payments only**. The sole overlap with the brief is Croatia. `BA`, `ME` and `MK` are not offered by any market in code, and `BAM`/`MKD` exist only as display labels in a formatter (`src/lib/utils/money.ts:5-12`), never as market currencies.

These are two different businesses: a Western-Europe card-payment expansion versus a Balkan COD operation. The seed data, the VAT model (`inclusive_destination_rate` vs single-rate), the payment methods and the courier set all differ. The code comment itself flags this list as needing business confirmation, and the owner has now confirmed **both** are in scope.

### Finding 1 · A country cannot belong to two markets

**RESOLVED — migrated 2026-08-15.** The corrected schema is described in [Delivered · the geography/commerce split](#delivered--the-geographycommerce-split). What follows is the finding as recorded, kept because it explains why the tables look the way they now do.

Direct consequence of the "both" decision, and it is a schema change rather than a seed change.

```3:16:drizzle/0000_markets_geography.sql
CREATE TABLE "countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"iso2" char(2) NOT NULL,
	"name" text NOT NULL,
	"vat_rate_bp" integer NOT NULL,
	"phone_prefix" text NOT NULL,
	"postal_pattern" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "countries_iso2_unique" UNIQUE("iso2")
);
```

`market_id` is `NOT NULL` and `iso2` is globally `UNIQUE`. Together they mean **each country belongs to exactly one market**. With both operations live, that fails immediately:

| Country | Balkan COD operation | Western-Europe card operation | Conflict |
| --- | --- | --- | --- |
| **HR** Croatia | Trackify HR, EUR, COD | EU market, EUR, card | **Yes — in both** |
| **SI** Slovenia | Trackify per brief §2, activation unconfirmed | EU market, EUR, card | **Yes, if SI is activated** |
| BA, ME, MK | COD, BAM/EUR/MKD | not offered | No |
| DE, AT, NL, BE, FR, IT, ES, IE | not offered | card | No |

Croatia is the immediate blocker: the same ISO code needs two different payment methods, two different courier routes, and potentially two different tax treatments. One row cannot express that.

**The conceptual error is that `countries` currently conflates two things.** A country is a *geographic fact* — its ISO code, phone prefix and postal pattern do not depend on which market sells into it. Market membership, VAT treatment, payment methods and courier routing are *commercial configuration*, and those legitimately differ per market for the same country.

The fix is to split them, which also gives the routing model in brief §6 its natural home:

```text
countries            iso2 (PK/unique) · name · phone_prefix · postal_pattern
                     — geographic facts, one row per country, no market_id

market_countries     market_id · country_iso2 (composite PK)
                     · vat_rate_bp · is_default · is_active
                     — commercial config, one row per market/country pair

oms_routes           country_iso2 · market_id · provider · provider_account
                     · enabled · priority · capabilities
                     · credentials_reference · configuration
                     — routing, referencing secret storage rather than holding keys
```

This is a forward migration on a table that currently holds seed data only and is read by nothing at runtime, so the cost is low **now** and rises as soon as orders reference it. It should land before any routing work.

Note that `countries_one_default_per_market` (a partial unique index on `market_id`) already anticipates the per-market shape; it simply sits on the wrong table.

### Contradiction 2 · Seven of nine commerce sources are unknown to the storefront

**RESOLVED as a decision, not a merge. Owner decision, §7 and §8: the seven custom domains are independent commerce entry channels.** They are not assumed to be routes of this Next.js application, and none of them was rewritten. What they must share is the *contract*, not the deployment: every one of them submits into the same `OrderSubmission`, and the server does market resolution, country normalisation, pricing and OMS routing afterwards.

The schema change in this step is what makes that possible for a market with no hostname here. `BALKAN_COD` is a row in `markets` with `primary_origin` null and no locales, because its landing pages are deployed elsewhere and own their own canonical URLs and copy. It has memberships, currencies, payment configuration and courier routes without owning a single hostname in `registry.domains`. If those pages later move into this application, they gain a domain row and a `MarketCode`; nothing about the order contract, the pricing domain, the routing, the attribution model or the status model changes.

The original finding is retained below because the domain registry is still the proxy's only host map.

The domain registry knows five hosts plus two local and one suffix pattern:

```95:105:src/modules/markets/registry.ts
const domains: readonly DomainDefinition[] = [
	{host: 'noro.rs', market: 'RS', allowedMarkets: ['RS']},
	{host: 'www.noro.rs', market: 'RS', allowedMarkets: ['RS'], canonicalHost: 'noro.rs'},
	// Always-on landing-page preview. Excluded from indexing so preview copy does
	// not compete with production for the same keywords.
	{host: 'testing.noro.rs', market: 'RS', allowedMarkets: ['RS'], noindex: true},
	{host: 'noro.eu', market: 'EU', allowedMarkets: ['EU']},
	{host: 'www.noro.eu', market: 'EU', allowedMarkets: ['EU'], canonicalHost: 'noro.eu'},
	{host: 'localhost', market: 'RS', allowedMarkets: ['RS', 'EU'], noindex: true},
	{host: '127.0.0.1', market: 'RS', allowedMarkets: ['RS', 'EU'], noindex: true},
];
```

`try`, `bih`, `mk`, `mne`, `drops`, `tape` and `sleep` are absent. Two readings are possible and they lead to different architectures:

- **They are separate deployments** built by Luka, each with its own repo, its own pixels and its own sheet. Then the LP contract in brief §5 is a genuinely external public API and needs authentication, rate limiting and versioning from day one.
- **They are meant to be served by this app** via the `/[slug]` landing-page route. Then they need registry entries, and the `noindex` on `testing.noro.rs` becomes significant.

The registry comment says adding a market is a deploy while adding a country is an insert. If seven domains are pending, that trade-off should be revisited now rather than after seven deploys.

### Contradiction 3 · `testing.noro.rs` has two conflicting identities

**UNRESOLVED. The technical use is documented below and no runtime routing was changed.**

**Business definition, per §9 of the owner decisions: `testing.noro.rs` is the CRM**, with the capabilities listed there — overview and analytics, online by country, wholesale, finance, inventory, affiliate, partner portal, commercial operations. That is the architectural source of truth and it is treated as such.

The code says something else about the same hostname, and rather than choosing silently, here is every place it appears, what it does, and how it should be classified.

| # | File | What it says | Classification |
| --- | --- | --- | --- |
| 1 | `src/modules/markets/registry.ts:297` | `{host: 'testing.noro.rs', market: 'RS', allowedMarkets: ['RS'], noindex: true}` — a domain-registry entry mapping the host to market RS and excluding it from indexing | **Production, and live today.** `resolveMarket` matches it on every request to that host |
| 2 | `src/pages/[slug].tsx:11` | Comment: "Always-on preview route: `testing.noro.rs/<slug>`. Every LP/shop is reachable" | **Development / preview.** Describes intent; the route itself matches any single path segment on any host |
| 3 | `src/proxy.test.ts:93` | Asserts the host receives `x-robots-tag: noindex, nofollow` | Test of #1 |
| 4 | `next.config.ts:122` | Comment explaining why HSTS carries no `includeSubDomains`: "this apex has siblings — `crm.noro.rs` and `testing.noro.rs` — whose TLS posture is not this application's to commit" | **Evidence of a conflict.** It names the two as *different* siblings, so this file's author believed the CRM was `crm.noro.rs` |
| 5 | `src/lib/env.public.ts:17`, `src/lib/crmPublic.ts:9`, `src/lib/crmPublic.ts:15`, `.env.example:10,19` | The CRM API base URL is `https://crm.noro.rs/api` | **Production.** This is the host the browser actually posts orders to |

Reading of the evidence: **the storefront's `testing.noro.rs` entry is a preview-host convention, and the CRM it talks to is `crm.noro.rs`.** Those are two claims about two different hosts and they do not in fact contradict the business definition unless the CRM is served from `testing.noro.rs` as well — which is possible and cannot be confirmed from here, because nothing in this repository resolves DNS or names a deployment.

Two readings remain open, and they differ in consequence:

- **`testing.noro.rs` is the CRM and `crm.noro.rs` is its API.** Then registry entry #1 maps a *CRM* hostname onto the storefront's market RS, and any request that reaches this application on that host is served storefront content. Harmless if nothing routes there, wrong if the CRM and this app share the host.
- **`testing.noro.rs` is a storefront preview host and the CRM is elsewhere.** Then the business definition names the wrong hostname, and #1 is correct as written.

Per §9, **no runtime routing was changed.** Registry entry #1 is untouched, including its `noindex`, and the change would be one line whichever way this resolves. What is needed to resolve it is a deployment answer, not a code answer: which service terminates `testing.noro.rs`, and does this Next.js application receive any request on that host.

### Contradiction 4 · `oms_routes` is not where a router could read it

The brief asks whether `storefront.db → oms_routes` is already the intended country → OMS routing layer, and reports its API keys are empty. I can confirm only the negative: **`oms_routes` does not exist in this workspace's Postgres schema or any migration.** `storefront.db` is a CRM-side database, invisible from here.

This has a design consequence worth flagging early. The brief's §6 also says "Do not store raw secrets in ordinary storefront configuration tables" — and an `oms_routes` table with an empty API-key column is precisely that pattern, half-built. Whatever the routing table becomes, credentials should be a **reference** to secret storage, not a column. The existing architecture docs already put credentials in `server/env` with `import 'server-only'` (`05-integrations-and-events.md:30`), which is the right boundary to extend.

### Contradiction 5 · There is no country to route on

The brief's §6 correctly insists on canonical ISO codes rather than trusting free text like `Serbia`/`Srbija`/`RS`/`SRB`. The code has **no country normalization function at all**. Country resolution is an exact uppercase match against a market's offered list, falling back to the first entry:

```204:214:src/modules/markets/resolve.ts
	// Country: explicit choice, else the market default. Never geo.
	const cookieCountry = input.cookies?.country?.toUpperCase();
	let country: CountryCode;
	let countrySource: ResolvedMarket['countrySource'];
	if (cookieCountry && isOffered(cookieCountry, definition.countries)) {
		country = canonicalize(cookieCountry, definition.countries);
		countrySource = 'cookie';
	} else {
		country = definition.countries[0]!;
		countrySource = 'market_default';
	}
```

Worse for routing purposes: **neither order payload contains a country field.** The shop checkout hardcodes market `RS` and disables the country selector; the LP form sends `city` and `zip` but no country, relying on `meta.market_code` from CRM config. A `COUNTRY`-driven router has no input from the storefront today. The brief's §7 concern — that a wrong country sends an order to the wrong courier — currently cannot even be evaluated, because the field does not travel.

### Contradiction 6 · Replacing Shopify pages silently downgrades attribution

Not stated in the brief, but it changes the migration risk. The live Shopify site runs **two server-side conversion paths** (Meta CAPI via Trekkie, TikTok Events API via the Parkour app) plus Google Ads conversion tags and Klaviyo. The new custom app has none of these. Any cutover from Shopify to custom pages loses server-side attribution and Klaviyo, which will look like a drop in ad-platform-reported conversions on a fixed ad spend. This belongs in the migration sequence as a parity gate, in the same spirit as brief §19.

---

## X · Provider-by-provider unknowns

The unblock list. Ordered by how much downstream design each item releases.

### X.1 Repository and system access — blocks the most

| # | Need | Unblocks |
| --- | --- | --- |
| 1 | **CRM source repository** (`crm.noro.rs`) | The TOPOMS reference implementation, `oms_routes`, order pricing/stock rules, `noro_orders` schema, the entire fulfilment boundary. This is the single highest-value item — most of deliverables E, G, H, K, R depend on it |
| 2 | **`storefront.db`** (or its schema dump) | Actual `oms_routes` columns; whether it is read by anything; `markets`/`products`/`lp_pages`/`domains`/`coupons` as the CRM models them |
| 3 | **`noro_orders` schema** in PostgreSQL | Canonical order contract (F) — what fields already exist and are populated, so the canonical model extends rather than replaces |
| 4 | **The 5 local docs** named in the brief: `ORDER_INTEGRATION.md`, `order-statuses.md`, `returns.md`, `magacin-spec.md`, `brain.md`, `memory.md` | Existing status vocabulary (G), returns behaviour, warehouse model, and the `X-Shop-Domain` webhook contract |
| 5 | **Luka's LP repositories** (7 domains) | Whether the LP contract is internal or a public API; what each LP submits today; per-domain pixel inventory (U) |
| 6 | **n8n workflow export** | S — what business logic already lives there, and what would be silently lost by moving it |

### X.2 Per-provider capability questions

For **each** of TOPOMS, EcomSoft, Trackify CG, Trackify MK, Trackify HR, all currently UNKNOWN. The brief's §1 asks 18 questions per system; these are the ones that change the architecture rather than the implementation:

1. **Is there a REST API, or is it CSV/SFTP/panel-only?** Determines whether automated create is possible at all, and therefore whether brief §18's "primary: API" is even available.
2. **Status mechanism: webhook, polling, batch export, or none?** This is the P0 question. It decides whether §4 Option A, B, C or D applies per provider, and drives the entire sync design.
3. **Auth method and rotation** — API key, OAuth, basic, IP allowlist? Shapes the credentials model (V).
4. **Rate limits and order volume per market.** The brief's own §8 question 5 flags that volume must be extracted from panel exports to size sync frequency. Without both numbers, polling intervals are guesses.
5. **Idempotency** — can the same order be submitted twice safely? Is there a client-reference field? Without this, retries risk duplicate shipments, and §12 cannot be satisfied.
6. **Cancel and update after creation** — supported, or panel-only?
7. **Tracking number** — returned synchronously on create, or assigned later and only retrievable by polling?
8. **Returns** — exposed via API, or reconciled from settlement reports only?
9. **COD settlement fields** — does the API expose COD collected, COD paid, courier fee, remittance batch, remittance date, settlement reference? The brief's §9 distinction (BA/MK/ME/HR net-of-fees vs RS invoiced separately) needs these to automate. **LOCALDOC** confirms the business rule; only the API can confirm feasibility.
10. **Error codes** — enumerated list, so validation failures can be classified `retryable` vs `requires_operator` per §11.
11. **Sandbox/test environment** — without one, parity testing per §19 happens against production shipments.

### X.3 Owner confirmations

| # | Question | Why it blocks |
| --- | --- | --- |
| 1 | **Resolve Contradiction 1**: is `noro.eu` Balkan-COD or Western-Europe-card, or both? | Routing model, COD/currency model, courier set, VAT model |
| 2 | Are SI, BG, AL, KS **active today**? | Brief §2 flags earlier Trackify docs for these; code offers SI in the EU market and has display labels for BG/AL. Activation ≠ code support, and the brief explicitly asks to separate them |
| 3 | **Is the same product the same SKU across all sites?** | Brief §8 q8 marks this unverified and I can confirm why it matters: the storefront identifies products by `handle`, LPs carry a CRM `sku` passthrough that nothing consumes, and there is **no canonical SKU mapping table anywhere**. If codes differ, numbers cannot be joined later — and OMS product codes are a third namespace |
| 4 | Which market first? | Brief proposes HR and BIH by volume |
| 5 | Alert destination and on-call owner | W — brief §17 says do not pick a final destination unless established |
| 6 | Variant A or B (sheet-centric vs CRM-centric) | Brief §6/§8 q1. My recommendation is below |
| 7 | Which product is on `try` / `bih` / `mk` / `mne` / `sleep`? | Marked ⚠️ open in the brief |

### X.4 Where I can make progress without any of the above

Three pieces of design are genuinely independent of provider capabilities, because they are ours rather than theirs:

- **Canonical order contract (F)** and **canonical status model (G)** — the normalized side is ours to define; only the raw-provider mapping needs provider evidence. The brief's §4 requirement to preserve `oms_status_raw` alongside `oms_status_normalized` is exactly what makes this safe to design first.
- **Country normalization** (Contradiction 5) — pure ISO-3166 work, needed by everything, blocked by nothing.
- **Idempotency and exception-queue models (L, M)** — the LP form's missing idempotency key is a live defect with a known fix, independent of any OMS.

The sheet inventory (Q) is also unblocked in principle, but needs the 9 sheets — a credentials question rather than a code one.

---

## Recommendation on Variant A vs B

The brief asks for a decision between sheet-centric (A) and CRM-centric (B). The code makes one of these clearly cheaper than the brief implies.

**Variant B, with one amendment: the router must not live in the CRM.**

The reasoning is that the storefront already treats the CRM as authoritative for pricing, coupons, stock and persistence, and the existing architecture plan (`docs/architecture/05-integrations-and-events.md`) already commits Postgres to becoming the system of record with the CRM fed by an outbox. Variant A would add a sheet-shaped hop to a system that has already been designed past sheets, and it would leave the status-writeback problem — the brief's own P0 — unsolved, since sheets have nowhere to write back to.

The amendment matters because of Finding 0: the CRM is currently a black box to this repository, and putting the OMS router inside it would keep the highest-risk logic in the least visible place. Brief §16 makes the same point about n8n, and it applies equally to the CRM. The router, the canonical order and the exception queue belong in the codebase with tests and migrations; the CRM keeps its operational UI role.

I would not commit to this until Contradiction 1 is resolved, because a Western-Europe card business and a Balkan COD business imply different routers.

---

## Delivered · The three provider-agnostic pieces

Built after the two-market decision, because none of them depends on a provider capability. Full suite green at 404 tests across 17 files, `tsc --noEmit` clean, ESLint 0 errors and no new warnings.

### F · Canonical order contract — `src/modules/commerce/order.ts`

Two shapes rather than one, because the trust boundary runs between them.

`OrderSubmission` is untrusted input, parsed with zod, and is the single contract every current and future source posts to — brief §5. Every nested object is `.strict()`, which matters more than it looks: zod's default is to *strip* unknown keys, so a price on a line item would have been silently discarded rather than refused, and a landing page would have kept sending prices believing they applied. `country` stays raw text here on purpose; normalising it is a separate step so an unrecognised value becomes an operator exception rather than a parse failure that loses the order.

`CanonicalOrder` is what the server produces: ISO country, `Money` amounts, resolved route. Its `OrderMoney` carries every figure as an independent `Money` with its own currency — satisfying brief §8's rule that currency is never inferred. `codAmount` is deliberately not derived from `orderTotal`: upsells, partial prepayments and card orders all break the equality, and the courier must be told the amount to collect rather than one we assumed.

Two design points worth flagging for review:

- **Idempotency is derived from the source's own reference**, not client-generated. `idempotencyKeyFor(source, sourceReference)` produces `shopify_rs:5544332211`. A client UUID changes on reload and therefore cannot prevent the duplicate that actually happens — P0-7 in `01-audit-and-debt.md` documents a real incident where a spinning submit button on a succeeded order produced a second real delivery. The source prefix keeps Shopify order `1001` and spreadsheet row `1001` distinct.
- **`domainOrigin` is required.** It has zero occurrences in the codebase today and is the only field naming which of the nine sites sent an order, so it is required rather than optional — an optional field here would never get populated.

`checkOrderMoney()` returns every violated invariant rather than throwing on the first, because an operator fixing an order wants the whole list. It catches mixed currencies, totals that do not equal their parts, lines that do not reconcile against their own base and adjustments, positive discounts (the direction that overcharges), COD on a card order, and a COD order that tells the courier to collect nothing.

#### Corrected · the canonical line could not hold a Noro pack price

The first version of this contract required `lineTotal === unitPrice × quantity`, exactly. That rule cannot represent what Noro sells. Three packs of Drops cost 4.790 RSD, three of MouthTape 4.990, three of EarPlugs 5.290, and none of 479.000, 499.000 or 529.000 minor units divides by three. Satisfying the old rule meant rounding a unit price to fit — and 159.667 × 3 is 479.001, a dinar the customer was never quoted, on the best-selling offer in the catalogue. The defect was provider-independent and was corrected before any pricing authority was connected, which was the cheapest moment: no canonical order table exists, so nothing had to be migrated.

| | Old | New |
| --- | --- | --- |
| Line | `lineTotal === unitPrice × quantity` | `lineSubtotal === baseAmount + Σ adjustments`, and `baseAmount === baseUnitAmount × orderedQuantity` where a unit price is known |
| Subtotal | unchecked against the lines | `subtotal === Σ lineSubtotal` |
| Discount | `discountAmount ≤ 0` | also `discountAmount === Σ orderAdjustments` |
| Total | `subtotal + discountAmount + shippingAmount` | the same, plus tax where tax is stated as excluded |
| Quantity | one `quantity` | `orderedQuantity` and `fulfilmentQuantity` |
| Tax | not represented | `taxAmount`, `taxRateBp`, `taxIncluded`, each null where unverified |

`baseUnitAmount` is nullable because an authority that quotes a pack total and nothing else is telling the truth, and dividing to invent a unit price is the mistake the whole change exists to prevent. A per-unit figure is still available as `effectiveUnitAmount(line, basis)` — a function, never a stored field, and never a term in any sum.

Two quantities rather than one is what makes the 3+1 offer representable. `PRICE_CONFIG['4490'].quantity` is 4 against a tier the customer reads as "buy three": three paid, four shipped. Modelling it as a discounted quantity of four loses the offer, and modelling it as a quantity of three loses a pack from the parcel. `OrderAdjustment` keeps a quantity tier, a bundle and a promotion as distinct kinds for the same reason — a bundle such as `noro-sleep-bundle` is its own product with its own SKU, not a discount on its components. Line adjustments and order adjustments stay separate so a coupon and a tier cannot be counted twice, and a `shipping_discount` on a product line is refused outright.

`OrderPricingProvenance` is a structural subset of `PricingResult`'s auditability fields, so a `PricingSnapshot` translates onto an order without a mapping table — which is what lets a historical total be read without asking a price list, a promotion or a tax configuration what they say now.

### G · Canonical status model — `src/modules/commerce/status.ts`

Solves the P0 the owner brief identifies: statuses stay trapped in courier panels and never come back.

Two guarantees carry the design. **Raw is never discarded** — `normalized` is what the domain reasons about, `raw` is what the provider said, so a mapping mistake is recoverable by re-normalising history and a dispute with a courier can be settled in their own words. **An unrecognised status is never guessed** — it maps to `unknown`, which is non-terminal, carries the `unmapped_status` error class, and raises an operator exception. Falling back to something plausible like `in_transit` would invent facts about parcels and only surface weeks later when settlement failed to reconcile.

`SHIPMENT_STATUSES` separates `refused` from `returned`, which is not a nicety: in a COD business refusal is the dominant failure mode and the dominant cost, and collapsing the two makes refusal rate — the number this business most needs — uncomputable. Terminality is modelled explicitly so `shouldPoll()` can stop polling settled shipments; with four providers likely on polling and rate limits nobody has confirmed, that is the difference between a sustainable sync and a spent quota.

`ERROR_CLASSES` gives every error exactly one disposition, `retryable` or `requires_operator`, per brief §11. Authentication failures and invalid postal codes are explicitly not retryable, because retrying them only burns quota and delays the human who has to fix them.

**No provider mappings are included, deliberately.** `StatusMapper` is the seam, `createStatusMapper()` builds one from a table, and every table is empty until the vocabularies are confirmed. An empty mapper returns `unknown` for everything, which surfaces the gap as a queue of operator exceptions — the correct behaviour for an unfinished integration, and far better than a plausible-looking guess.

`SETTLEMENT_STATUSES` is a separate axis from shipment status, because delivery and money are different timelines and the gap between them is exactly where visibility is lost today. Brief §9's asymmetry — couriers in BA, MK, ME and HR deduct costs before remitting, Serbia invoices separately — needs `collected`, `remitted` and `reconciled` to be distinguishable.

### Country normalization — `src/modules/markets/country.ts`

Recognises generously, guesses never. Handles alpha-2, alpha-3, endonyms, English names, Cyrillic, and the informal codes the business actually uses (`MNE` and `CG` for Montenegro, `BIH` for Bosnia, `KS` for Kosovo mapped to `XK`), across separators and diacritics. Unrecognised input returns `null` and becomes an `unknown_country` exception.

Two refusals are deliberate. **No fuzzy matching** — `MA` is Morocco and `MK` is North Macedonia, one keystroke apart, and edit distance would route Skopje to Casablanca. **No countries outside the operating region** — recognising `US` would normalise cleanly and then fail at a courier that does not serve it, where the error lands in someone else's log.

`Republika Srpska` is deliberately left unresolved: its everyday abbreviation `RS` collides with Serbia's alpha-2, the collision is unresolvable, so it reaches an operator instead of the wrong courier.

One implementation note, because it was a real bug caught by the tests rather than by review. The alias table originally required keys to be pre-folded by hand, and `kosovë` was duly entered unfolded — so it matched nothing and Kosovo silently normalised to `null`. Keys are now folded at module load by the same function that folds the input, which makes the mistake impossible rather than documented, and the loader throws on any two spellings that collide after folding.

---

## Delivered · The geography/commerce split

Resolves [Finding 1](#finding-1--a-country-cannot-belong-to-two-markets). Two migrations, `0001_market_countries_split` and `0002_countries_geography_only`, applied in that order as an expand/contract pair. Full suite green at 478 tests across 21 files, `tsc --noEmit` clean, ESLint 0 errors and 148 warnings — the existing ratchet, unmoved.

### The shape

`countries` is geography and nothing else. `market_countries` is a country's participation in a market and owns currency, VAT, payment configuration, availability and the default flag. `oms_routes` hangs off the participation. The tables and their constraints are in [03-data-model.md](03-data-model.md#geography-and-commercial-configuration).

Croatia is the case that forced it and the regression test throughout: **one** row in `countries`, **two** rows in `market_countries` — euro and cash at the door through Trackify HR in `BALKAN_COD`, euro and card at 25 % VAT in the European market — and adding a third market changes nothing about the country record. `tests/market-countries.test.ts` asserts exactly that, including a byte-for-byte comparison of the Croatia row before and after a third market, membership and courier are created.

### Three judgements worth reviewing

**`markets.currency` and `primary_origin` became nullable.** `BALKAN_COD` spans the convertible mark, the denar and the euro, and nominating one of the three as the market default would put an arbitrary value in a column that formatting code is entitled to trust. It has no hostname here either. Both nulls are answers rather than gaps, and `market_countries.currency` is `NOT NULL` so an order always has a currency to be priced in.

**`market_countries.vat_rate_bp` is nullable, and null means *unknown*.** Croatia is 2500 in the European market and null in `BALKAN_COD`, because whether and at what rate Noro charges tax on a cash-on-delivery export into Bosnia, Montenegro, North Macedonia or Croatia is a question this repository has no evidence for. A stored `0` would assert that no tax applies. A consumer that finds null must raise; that is what makes the gap visible instead of silently free.

**`BALKAN_COD` has no default country.** The partial unique index permits at most one and therefore permits none. No prior seed expressed an intent to preserve and there is no volume evidence here to infer one from, so per §4 the question stays open rather than being answered by whichever country happens to be listed first. The same reasoning turned the resolver's implicit "first country in the list" rule into an explicit `defaultCountry`, which for RS and EU resolves to the same answer it always did.

### What the migration does with existing rows

`tests/migration-market-countries.test.ts` stands a database up at `0000`, fills it with what the old seed would have written — including an inactive country and both markets — and runs the split over it. Each old column is copied before anything is dropped: `market_id`, `vat_rate_bp` and `is_default` into the membership, `markets.currency` into the membership's currency, `markets.is_active` into `commercial_status`. `0001` ends in a guard that raises unless every country produced a membership, so `0002` cannot drop the source columns on an incomplete copy.

Two things the migration deliberately leaves unset rather than guessing: `markets.default_payment_method` and the whole `market_country_payment_methods` table. The old schema had no payment column, so there is nothing to derive them from. An empty set is visibly incomplete; a guessed `cod` would look configured and would be wrong for the card market. The seed fills both from the registry immediately afterwards.

One column changes meaning and is therefore reset rather than carried forward. `countries.is_active` on a market-bound row meant "this market sells here"; that meaning moves to `market_countries.is_enabled`, and what is left is the geographic question of whether Noro recognises the place. A country that a market references is recognised, so it is set true. Nothing becomes newly sellable — commercial availability is now entirely `is_enabled`.

### Credentials

`oms_routes.credentials_reference` names *where* a credential lives — `env:`, `secret:`, `vault:` or `n8n:` — and a check constraint refuses anything without a scheme, so a pasted API key is rejected by the database rather than stored in a table that reports join against. The same pattern is validated in `src/modules/commerce/routing.ts` so the failure names the field instead of surfacing as a constraint violation, and `InvalidCredentialsReferenceError` never interpolates the offending value, because this message reaches logs. A test asserts that `oms_routes` has no column named `api_key`, `api_token`, `secret`, `password`, `token` or `private_key`.

`capabilities` is `{}` on every seeded route. Sixty capability cells across five providers are UNKNOWN in [section B](#b--integration-capability-matrix) and no provider documentation exists in this repository, so an empty object is the honest representation.

### One bug this found

`npm run db:seed` runs through plain `node`, whose type stripping only erases annotations and rejects any syntax that emits code. A `constructor(readonly scope: string)` in the new routing module typechecked, passed all 477 tests, and would have failed on the deploy step that seeds market configuration — because every test runs through esbuild, which accepts parameter properties. `tests/seed-script-runtime.test.ts` now spawns the real `node` on the seed script and asserts it fails only for want of a connection string, which is the assertion that the whole import graph loaded.

---

## What I propose next

1. ~~Split `countries` from `market_countries`~~ — **done**, see [Delivered · the geography/commerce split](#delivered--the-geographycommerce-split).
2. **Build the order-intake boundary** — `POST /commerce/orders` and the commercial resolver behind it. Everything it needs on our side now exists: a strict submission contract, country normalisation, the membership table it resolves against, and `CommercialResolution` naming exactly what it must produce. It needs no provider capability, and it is the only remaining piece between a landing page and a canonical order. It also closes the live defect in [A.2](#a2-order-intake-as-it-exists-today): the LP form has no idempotency key, and an order lost on a failed submit is lost for good.
3. **You resolve the `testing.noro.rs` deployment question** — which service terminates that hostname, and whether this application receives any request on it. See [Contradiction 3](#contradiction-3--testingnorors-has-two-conflicting-identities) for the five places it appears and what each implies. One line of registry either way, but the wrong line sends order traffic to the wrong place.
4. **You add the CRM repository** (X.1 item 1) — I document the working TOPOMS integration in detail, as brief §1 asks, and it becomes the real reference implementation rather than an assumed one.
5. **You forward provider API docs and credentials** (X.2) — I fill in the capability matrix and the `StatusMapper` tables, and only then does the OMS adapter specification (E) become an engineering document rather than speculation.

Deliverables E, H, K, Q, R and S remain unwritten. Producing an OMS adapter specification, a settlement model or an n8n responsibility matrix from this workspace would mean inventing the providers' capabilities, and the brief is explicit that unverified capability claims are worse than acknowledged gaps.

---

## Source documents

- Owner brief: `sistemi-integracija-brief.md`, 2026-08-11 — the source of every **LOCALDOC** claim about TOPOMS working, the four manual markets, the 9 sheets, and the COD settlement asymmetry
- Existing architecture: `docs/architecture/01-08` — target state, no OMS content
- Code: `noro-storefront-main`, no commits, verified 2026-08-15
