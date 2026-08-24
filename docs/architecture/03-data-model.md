# F. PostgreSQL data model · L. Inventory strategy

[← Target architecture](02-target-architecture.md) · [Next: Commerce lifecycles →](04-commerce-lifecycles.md)

---

## F. Data model

### Conventions

These apply to every table and exist to prevent classes of bug the current codebase already demonstrates.

| Convention | Rule | Why |
| --- | --- | --- |
| **Money** | `amount_minor BIGINT` + `currency CHAR(3)`, always paired. Never `float`, `real` or bare `numeric` for money. | P0-6. Today `unitPrice` is a JS float in major units and totals accumulate rounding error. |
| Identifiers | `id UUID DEFAULT gen_random_uuid()` internally; separate human-facing `order_number`. | Sequential order IDs leak volume and are guessable. |
| Time | `TIMESTAMPTZ` only, `created_at` / `updated_at` on every table. | Multi-country from day one; a naive timestamp is a future bug. |
| Soft delete | `archived_at` on catalog and content entities; hard delete only for GDPR erasure. | Orders must keep referencing products that are no longer sold. |
| Enums | Postgres `ENUM` for closed state machines, `TEXT` + FK for extensible sets. | Order status must not accept an arbitrary string. |
| Snapshots | Orders and order items copy price, title, VAT rate and market config at creation. | An order is a historical record. Repricing a shipped order must be impossible. |

### Geography and commercial configuration

**Migrated.** `drizzle/0000`, `0001` and `0002`. Geography and commerce are separate tables, which they were not in the first draft of this section — see [Finding 1](09-integration-audit.md#finding-1--a-country-cannot-belong-to-two-markets).

```sql
countries      id, iso2 UNIQUE, iso3 UNIQUE, name, official_name,
               phone_prefix, postal_pattern, is_active
               -- geography only. No market, no currency, no VAT, no courier.

markets        id, code UNIQUE, name, currency CHAR(3) NULL, currency_exponent,
               vat_mode ('inclusive'|'exclusive'),
               tax_rate_source ('market'|'destination_country'),
               primary_origin NULL, default_payment_method NULL,
               default_price_list_ref NULL,
               commercial_status ('live'|'pilot'|'planned'|'suspended'), is_active

market_countries  id, market_id, country_id, is_enabled, is_default,
                  currency CHAR(3), currency_exponent, locale_id NULL,
                  vat_rate_bp NULL, price_list_ref NULL,
                  availability_policy ('accept_without_stock'|'require_stock'),
                  commercial_status, configuration JSONB
                  -- UNIQUE (market_id, country_id)
                  -- UNIQUE (market_id) WHERE is_default   -- at most one, possibly none

market_country_payment_methods  market_country_id, payment_method ('cod'|'card'),
                  is_default, display_order
                  -- PK (market_country_id, payment_method)
                  -- UNIQUE (market_country_id) WHERE is_default

locales        id, code UNIQUE ('sr-RS'), language CHAR(2), fallback_locale_id
market_locales market_id, locale_id, is_default            -- PK (market_id, locale_id)
domains        id, hostname UNIQUE, market_id, default_locale_id, is_primary,
               redirect_to_domain_id, is_indexable
```

`market_countries` is the join that makes Croatia representable: one geographic country, many commercial memberships, each with its own currency, VAT answer, payment set and courier. `countries.iso2` stays globally unique, which is now the guarantee that `HR_BALKAN` and `HR_EU` cannot be created.

`vat_rate_bp` is basis points (2000 = 20%), keeping VAT integral like money. It is **nullable on the membership** and means *unconfirmed* rather than *zero*: the Balkan cash-on-delivery export tax treatment is unverified, and a stored `0` would silently price it as tax-free. `postal_pattern` replaces the current `zipCode: z.string().min(4)` that applies one rule to every country.

Three columns are references rather than foreign keys — `default_price_list_ref`, `price_list_ref` and `locale_id`'s eventual companions — because `price_lists` below is designed and not yet migrated. They become foreign keys when it lands.

`markets.currency` and `markets.primary_origin` are nullable so that a multi-currency market with no hostname of its own can exist. Both are null for `BALKAN_COD`.

Deliberately **not** included: shipping configuration on the membership. Fulfilment routing is `oms_routes`; shipping zones and methods are the tables below, and a nullable `shipping_zone_ref` that nothing reads would be the same half-built pattern this section fixed.

### Catalog

```sql
products          id, handle, type ('simple'|'bundle'), title_key, is_active, archived_at
variants          id, product_id, sku UNIQUE, pack_size INT, title_key, weight_g, is_active
product_media     id, product_id, variant_id NULL, url, kind ('image'|'video'), alt_key, position
collections       id, handle UNIQUE, title_key, is_active
collection_items  collection_id, product_id, position
product_markets   product_id, market_id, is_available, available_from, available_until
                  -- PK (product_id, market_id)
country_availability product_id, country_id, is_available   -- exceptions only
bundle_components bundle_variant_id, component_variant_id, quantity INT
```

`product_markets` is the table that prevents `noro-drops-de`. One product, one handle, availability and price expressed per market — never a duplicated product record.

`bundle_components` makes bundle explosion a database fact rather than the display-only map it is today (`BUNDLE_COMPONENTS` in `src/lib/products.ts:469` lists component *names* as strings, so bundles cannot be costed, picked or stock-checked).

### Pricing

```sql
price_lists  id, code, currency CHAR(3), market_id
prices       id, price_list_id, variant_id, amount_minor BIGINT, compare_at_minor BIGINT NULL,
             valid_from, valid_until          -- UNIQUE (price_list_id, variant_id, valid_from)
price_tiers  id, price_list_id, variant_id NULL, product_id NULL,
             min_qty INT, unit_amount_minor BIGINT, label_key
```

A tier keyed on `min_qty` reproduces the current `PRICE_CONFIG` and `mergeServerPricing` behaviour, but as data with a market and a validity window instead of a hardcoded object literal. The "3+1" offer becomes `min_qty = 3, free_qty = 1` on a promotion rather than a tier whose price key happens to imply four units.

### Promotions and shipping

```sql
coupons          id, code, market_id NULL, kind ('fixed'|'percent'|'free_shipping'),
                 value_minor BIGINT NULL, value_bp INT NULL, min_subtotal_minor,
                 starts_at, ends_at, max_redemptions, redemption_count, per_customer_limit
promotions       id, code, market_id NULL, kind, rule JSONB, priority INT, stacking_policy,
                 starts_at, ends_at, is_active
coupon_redemptions id, coupon_id, order_id, customer_id, redeemed_at   -- UNIQUE (coupon_id, order_id)
shipping_zones   id, market_id, name
zone_countries   zone_id, country_id
shipping_methods id, zone_id, name_key, carrier, amount_minor,
                 free_over_minor NULL, min_days, max_days, is_active
payment_methods  id, market_id, kind ('cod'|'card'|'sepa'|'klarna'), provider,
                 is_active, surcharge_minor
```

`free_over_minor` per shipping method replaces the free-shipping threshold currently hardcoded in three places at three values (`3000` in `products.ts:481`, `3000` fallback in `NoroCartDrawer.tsx`, `5000` gift threshold).

`payment_methods` here is provider configuration — which acquirer, what surcharge — and is not the same table as the migrated `market_country_payment_methods`, which records *which methods a membership offers and in what order*. When this one lands it should be scoped by `market_country_id` rather than `market_id`, for the reason Croatia demonstrates: the same country takes cash in one market and cards in another.

### Cart

```sql
carts       id, token UNIQUE, market_id, country_id, locale_id, currency CHAR(3),
            customer_id NULL, coupon_id NULL, email NULL, phone NULL,
            shipping_method_id NULL, status ('active'|'converted'|'abandoned'|'expired'),
            subtotal_minor, discount_minor, shipping_minor, vat_minor, total_minor,
            priced_at, attribution_id NULL, created_at, updated_at, expires_at

cart_items  id, cart_id, variant_id, quantity INT CHECK (quantity > 0),
            unit_amount_minor, line_total_minor, applied_tier_id NULL,
            parent_item_id NULL,          -- bundle component lines
            created_at, updated_at
            -- UNIQUE (cart_id, variant_id, parent_item_id)
```

Amounts on `carts` and `cart_items` are **server-written only**. There is no code path from an HTTP request body to these columns. This is the schema-level expression of the P0-1 fix: cart mutations accept `variant_id` and `quantity`; every `*_minor` column is computed by `modules/pricing`.

`parent_item_id` gives bundles real component lines, enabling correct stock reservation and pick lists.

### Customers

```sql
customers          id, email CITEXT, phone, first_name, last_name, market_id,
                   accepts_marketing, created_at            -- UNIQUE (email, market_id)
customer_addresses id, customer_id, kind ('shipping'|'billing'), line1, line2,
                   city, postal_code, country_id, phone, is_default
customer_consents  id, customer_id NULL, anon_id NULL, purpose ('marketing'|'analytics'|'ads'|'functional'),
                   granted BOOL, source, policy_version, ip_hash, user_agent_hash,
                   granted_at, revoked_at
```

Consent is an append-only log, not a boolean on the customer. Proving *when* consent was given under which policy version is the entire point (see [U](06-platform.md)).

### Orders

```sql
CREATE TYPE order_status AS ENUM
  ('pending','confirmed','paid','fulfilling','shipped','delivered','cancelled','refunded');

orders       id, order_number UNIQUE, idempotency_key UNIQUE NOT NULL,
             cart_id, customer_id, market_id, country_id, locale_id, currency CHAR(3),
             status order_status NOT NULL DEFAULT 'pending',
             subtotal_minor, discount_minor, shipping_minor, vat_minor, total_minor,
             vat_mode, vat_rate_bp,
             shipping_address JSONB, billing_address JSONB,
             shipping_method_id, payment_method_id, coupon_id NULL,
             attribution JSONB, source ('shop'|'lp'|'upsell'),
             placed_at, created_at, updated_at,
             crm_order_id NULL, shopify_order_id NULL   -- external correlation

order_items  id, order_id, variant_id, parent_item_id NULL,
             sku, title, variant_title,                 -- snapshot
             quantity, unit_amount_minor, line_total_minor,
             discount_minor, vat_rate_bp, vat_minor

payments     id, order_id, provider, provider_intent_id, idempotency_key UNIQUE,
             kind ('cod'|'card'|'sepa'|'klarna'),
             status ('created'|'requires_action'|'authorized'|'captured'|'failed'|'refunded'|'voided'),
             amount_minor, currency, raw_payload JSONB, created_at, updated_at

shipments    id, order_id, carrier, tracking_number, tracking_url,
             status, shipped_at, delivered_at
refunds      id, order_id, payment_id, amount_minor, reason, status, created_at
order_events id, order_id, kind, payload JSONB, created_at    -- append-only audit
```

`idempotency_key UNIQUE NOT NULL` on both `orders` and `payments` is the P0-3 fix, enforced by the database rather than by a disabled button. A retried submit hits the unique constraint and returns the existing order.

The snapshot columns on `order_items` mean an order's total can be recomputed and audited years later even after prices, VAT rates and product titles have all changed.

### Fulfilment routing

**Migrated.** `drizzle/0001`.

```sql
oms_routes   id, market_country_id, provider, provider_account,
             fulfilment_type ('cod_delivery'|'prepaid_delivery'),
             priority, is_enabled,
             integration_status ('automated'|'manual'|'planned'),
             credentials_reference, capabilities JSONB, configuration JSONB
             -- UNIQUE (market_country_id, provider, provider_account)
             -- UNIQUE (market_country_id, priority) WHERE is_enabled
             -- CHECK credentials_reference ~ '^(env|secret|vault|n8n):…'
```

Keyed on the **membership**, not the country. Croatia routes to Trackify HR inside the Balkan operation and to something else inside a card market; a country-keyed table has to pick one and be wrong about the other.

`credentials_reference` names *where* a credential lives and the check constraint refuses anything without a scheme, so a pasted API key is rejected by the database. The brief describes an existing `oms_routes` with an empty API-key column — that shape is refused rather than reproduced.

`integration_status` records that TOPOMS is automated while Bosnia, Montenegro, North Macedonia and Croatia are worked by a person re-typing spreadsheet rows. Both are routes of record; only `automated` may be dispatched to by code. `capabilities` is `{}` for every seeded route because no provider documentation has been verified — see [section B](09-integration-audit.md#b--integration-capability-matrix).

The unique index on `(market_country_id, priority) WHERE is_enabled` exists because two routes tied on priority make "which courier gets this parcel" depend on row order, and there is no recovering a parcel handed to the wrong courier.

### Content

```sql
pages           id, handle, market_id NULL, locale_id, title, seo_title, seo_description,
                blocks JSONB, body_html NULL, status ('draft'|'published'), published_at
blog_posts      id, handle, market_id NULL, locale_id, title, excerpt, body_html NULL,
                blocks JSONB, author, hero_media, seo_title, seo_description,
                status, published_at
content_entries id, key, market_id NULL, locale_id, value JSONB, updated_at
translations    id, key, locale_id, value TEXT       -- UNIQUE (key, locale_id)
```

`content_entries` keyed by `(key, market_id, locale_id)` with market-null fallback replaces the `*Content.ts` files and the CRM content blobs. `translations` resolves the `title_key` / `name_key` references used across catalog tables, so the ~900–1,200 hardcoded Serbian strings become data.

Both `blocks JSONB` and `body_html` exist because migration is incremental: `body_html` carries sanitized legacy CRM HTML while structured blocks are authored over time.

### Platform: attribution and events

```sql
attribution_sessions id, anon_id, first_landing_url, referrer,
                     utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                     fbclid, ttclid, gclid, campaign_id, adset_id, ad_id,
                     market_id, first_seen_at, last_seen_at

commerce_events   id, kind, cart_id NULL, order_id NULL, customer_id NULL, anon_id NULL,
                  event_id UNIQUE,        -- shared with browser pixels for deduplication
                  payload JSONB, occurred_at

event_outbox      id BIGSERIAL, aggregate_type, aggregate_id, event_type,
                  payload JSONB, available_at TIMESTAMPTZ NOT NULL DEFAULT now(),
                  attempts INT DEFAULT 0, max_attempts INT DEFAULT 12,
                  locked_at, locked_by, processed_at, last_error,
                  dedupe_key UNIQUE
webhook_events    id, provider, provider_event_id, signature_verified BOOL,
                  payload JSONB, status ('received'|'processed'|'failed'),
                  received_at, processed_at
                  -- UNIQUE (provider, provider_event_id)
```

`commerce_events.event_id` is generated server-side and handed to the browser so a Meta Purchase pixel and the Meta CAPI call carry the same ID and deduplicate. The current code does this ad hoc with `event_id = internal order id`; making it a first-class column generalises it to every event type.

`webhook_events` with `UNIQUE (provider, provider_event_id)` makes every inbound webhook idempotent — PSPs retry aggressively and will deliver the same capture twice.

### Key relationships

```mermaid
erDiagram
    domains }o--|| markets : "defaults to"
    markets ||--{ market_countries : "sells through"
    countries ||--{ market_countries : "participates via"
    market_countries ||--{ market_country_payment_methods : "paid by"
    market_countries ||--{ oms_routes : "fulfilled by"
    markets ||--{ market_locales : supports
    markets ||--|| price_lists : "prices via"
    products ||--{ variants : has
    products }o--o{ markets : product_markets
    variants ||--{ prices : "priced in"
    variants ||--{ price_tiers : "tiered by"
    variants ||--{ bundle_components : "composed of"
    carts ||--{ cart_items : contains
    carts }o--|| markets : "bound to"
    carts ||--o| orders : converts
    orders ||--{ order_items : contains
    orders ||--{ payments : "paid by"
    orders ||--{ shipments : "shipped as"
    orders ||--{ order_events : audits
    customers ||--{ customer_addresses : has
    customers ||--{ customer_consents : records
    orders ||--{ event_outbox : emits
```

### ORM and access

**Recommendation: Drizzle ORM with the Neon serverless driver.** Rationale: SQL-first so the schema above is expressed directly rather than through a DSL; no separate query engine binary, which matters for serverless cold starts; migrations are plain SQL files that can be reviewed; and typed results without a generation step. Prisma remains a defensible alternative if a GUI-driven workflow is preferred, at the cost of a heavier runtime.

Access rules:

- All queries live in `server/db/repositories/`. `modules/` never sees SQL.
- Repositories return domain types, not table rows.
- Only the order-creation path uses an explicit transaction, and it stays short (see [J](04-commerce-lifecycles.md)).
- Use the pooled connection endpoint. A per-invocation direct connection will exhaust Postgres connection limits under load.

---

## L. Inventory strategy

Today there is no inventory at all: no stock field, no check at add-to-cart, no check at submit, and JSON-LD that unconditionally claims `InStock`.

```sql
inventory_items  id, variant_id UNIQUE, location_id,
                 on_hand INT NOT NULL DEFAULT 0,
                 reserved INT NOT NULL DEFAULT 0,
                 backorder_limit INT NOT NULL DEFAULT 0,
                 policy ('deny'|'continue'|'backorder') NOT NULL DEFAULT 'deny',
                 low_stock_threshold INT, updated_at
inventory_moves  id, variant_id, delta INT, reason ('order'|'cancel'|'refund'|'sync'|'manual'|'stocktake'),
                 order_id NULL, external_ref NULL, created_at
locations        id, code, name, country_id, is_default
```

`available = on_hand - reserved + backorder_limit`, derived rather than stored.

### Phased adoption

Inventory arrives in three steps because a wrong stock number is worse than no stock number.

1. **Advisory (Phase 5).** `inventory_items` is populated by sync from the CRM or Shopify and used only for display: low-stock badges, correct JSON-LD `availability`, out-of-stock buy-box states. Nothing blocks a purchase. This surfaces data-quality problems with no revenue risk.
2. **Enforced at checkout (Phase 7).** Availability is validated at two points — when the cart is priced, and again inside the order transaction. A `SELECT ... FOR UPDATE` on the affected `inventory_items` rows makes the check atomic. Bundles check every component through `bundle_components`.
3. **Reserved (post-launch, only if needed).** Reservation on checkout start with a TTL. This is only worth the complexity for genuinely scarce stock; for replenishable consumables, `policy = 'continue'` is usually the better business answer.

### Who owns the number

While the CRM or Shopify remains the operational stock system, they are the source and we hold a synced projection with a `synced_at` timestamp. Two guards make that safe:

- A stale projection (older than a configured window) degrades to *not blocking* the sale rather than blocking it. Losing a sale to a stale cache is worse than an occasional oversell on a replenishable product.
- `inventory_moves` is append-only, so our decrements are auditable and reconcilable against the external system rather than silently diverging.

When Postgres becomes the system of record for inventory, the sync direction reverses and the adapter starts pushing rather than pulling. No calling code changes, because `catalog.availability` is the only interface either way.

Continue to [04-commerce-lifecycles.md](04-commerce-lifecycles.md).
