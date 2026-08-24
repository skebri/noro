CREATE TYPE "public"."availability_policy" AS ENUM('accept_without_stock', 'require_stock');--> statement-breakpoint
CREATE TYPE "public"."market_commercial_status" AS ENUM('live', 'pilot', 'planned', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."payment_method" AS ENUM('cod', 'card');--> statement-breakpoint
CREATE TYPE "public"."fulfilment_type" AS ENUM('cod_delivery', 'prepaid_delivery');--> statement-breakpoint
CREATE TYPE "public"."oms_integration_status" AS ENUM('automated', 'manual', 'planned');--> statement-breakpoint
CREATE TABLE "market_countries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_id" uuid NOT NULL,
	"country_id" uuid NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"currency" char(3) NOT NULL,
	"currency_exponent" integer DEFAULT 2 NOT NULL,
	"locale_id" uuid,
	"vat_rate_bp" integer,
	"price_list_ref" text,
	"availability_policy" "availability_policy" DEFAULT 'accept_without_stock' NOT NULL,
	"commercial_status" "market_commercial_status" DEFAULT 'planned' NOT NULL,
	"configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "market_countries_market_id_country_id_unique" UNIQUE("market_id","country_id"),
	CONSTRAINT "market_countries_vat_rate_bp_non_negative" CHECK ("market_countries"."vat_rate_bp" is null or "market_countries"."vat_rate_bp" >= 0)
);
--> statement-breakpoint
CREATE TABLE "market_country_payment_methods" (
	"market_country_id" uuid NOT NULL,
	"payment_method" "payment_method" NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "market_country_payment_methods_market_country_id_payment_method_pk" PRIMARY KEY("market_country_id","payment_method")
);
--> statement-breakpoint
CREATE TABLE "oms_routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"market_country_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"provider_account" text NOT NULL,
	"fulfilment_type" "fulfilment_type" NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"is_enabled" boolean DEFAULT true NOT NULL,
	"integration_status" "oms_integration_status" DEFAULT 'planned' NOT NULL,
	"credentials_reference" text NOT NULL,
	"capabilities" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "oms_routes_account_per_market_country" UNIQUE("market_country_id","provider","provider_account"),
	CONSTRAINT "oms_routes_priority_non_negative" CHECK ("oms_routes"."priority" >= 0),
	CONSTRAINT "oms_routes_provider_is_slug" CHECK ("oms_routes"."provider" ~ '^[a-z0-9_]{2,60}$' and "oms_routes"."provider_account" ~ '^[a-z0-9_]{2,60}$'),
	CONSTRAINT "oms_routes_credentials_reference_is_a_pointer" CHECK ("oms_routes"."credentials_reference" ~ '^(env|secret|vault|n8n):[A-Za-z0-9_][A-Za-z0-9_./-]{0,190}$')
);
--> statement-breakpoint
DROP INDEX "countries_one_default_per_market";--> statement-breakpoint
ALTER TABLE "markets" ALTER COLUMN "currency" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "markets" ALTER COLUMN "primary_origin" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "countries" ADD COLUMN "iso3" char(3);--> statement-breakpoint
ALTER TABLE "countries" ADD COLUMN "official_name" text;--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "default_payment_method" "payment_method";--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "default_price_list_ref" text;--> statement-breakpoint
ALTER TABLE "markets" ADD COLUMN "commercial_status" "market_commercial_status" DEFAULT 'planned' NOT NULL;--> statement-breakpoint
ALTER TABLE "market_countries" ADD CONSTRAINT "market_countries_market_id_markets_id_fk" FOREIGN KEY ("market_id") REFERENCES "public"."markets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_countries" ADD CONSTRAINT "market_countries_country_id_countries_id_fk" FOREIGN KEY ("country_id") REFERENCES "public"."countries"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_countries" ADD CONSTRAINT "market_countries_locale_id_locales_id_fk" FOREIGN KEY ("locale_id") REFERENCES "public"."locales"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "market_country_payment_methods" ADD CONSTRAINT "market_country_payment_methods_market_country_id_market_countries_id_fk" FOREIGN KEY ("market_country_id") REFERENCES "public"."market_countries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "oms_routes" ADD CONSTRAINT "oms_routes_market_country_id_market_countries_id_fk" FOREIGN KEY ("market_country_id") REFERENCES "public"."market_countries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "market_countries_one_default_per_market" ON "market_countries" USING btree ("market_id") WHERE "market_countries"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "market_country_payment_methods_one_default" ON "market_country_payment_methods" USING btree ("market_country_id") WHERE "market_country_payment_methods"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "oms_routes_one_route_per_priority" ON "oms_routes" USING btree ("market_country_id","priority") WHERE "oms_routes"."is_enabled";--> statement-breakpoint
ALTER TABLE "countries" ADD CONSTRAINT "countries_iso3_unique" UNIQUE("iso3");--> statement-breakpoint

--
-- ─────────────────────────────────────────────────────────────────────────────────
-- Data migration. Everything above is structure; everything below moves the rows.
--
-- This is the expand half of an expand/contract pair. `countries` keeps `market_id`,
-- `vat_rate_bp` and `is_default` until `0002_countries_geography_only` drops them, so
-- this migration can read them and nothing is deleted before it has been copied.
--
-- Column-by-column, old to new:
--
--   countries.market_id    → market_countries.market_id
--   countries.is_default   → market_countries.is_default
--   countries.is_active    → market_countries.is_enabled   (commercial availability)
--                          → countries.is_active stays     (geographic recognition)
--   countries.vat_rate_bp  → market_countries.vat_rate_bp
--   markets.currency       → market_countries.currency
--   markets.is_active      → markets.commercial_status
--
-- Two columns are deliberately left unset rather than guessed:
--
--   markets.default_payment_method — the old schema had no payment column, so there is
--   nothing to derive it from. `scripts/seed-markets.ts` fills it from the registry.
--
--   market_country_payment_methods — same reason. Memberships have no payment methods
--   between this migration and the next seed run, which is correct: an empty set is
--   visibly incomplete, whereas a guessed 'cod' would look configured and would be
--   wrong for the card market.
-- ─────────────────────────────────────────────────────────────────────────────────
--

-- Commercial status from the only commercial signal the old schema carried. The registry
-- is the authority and the seed corrects this immediately afterwards — in particular the
-- Western-Europe market is `planned`, not `live`. Deriving rather than defaulting keeps
-- this migration a faithful copy of what was there.
UPDATE "markets"
SET "commercial_status" = (CASE WHEN "is_active" THEN 'live' ELSE 'suspended' END)::"market_commercial_status";--> statement-breakpoint

-- ISO-3166-1 alpha-3 for every country the previous seed could have written. Standards
-- data, not a business decision. An `iso2` outside this list keeps a null `iso3` and is
-- filled by the next seed run rather than being invented here.
UPDATE "countries" SET "iso3" = source."iso3"
FROM (VALUES
	('RS', 'SRB'), ('BA', 'BIH'), ('ME', 'MNE'), ('MK', 'MKD'), ('HR', 'HRV'), ('SI', 'SVN'),
	('DE', 'DEU'), ('AT', 'AUT'), ('NL', 'NLD'), ('BE', 'BEL'), ('FR', 'FRA'), ('IT', 'ITA'),
	('ES', 'ESP'), ('IE', 'IRL')
) AS source("iso2", "iso3")
WHERE "countries"."iso2" = source."iso2"::char(2) AND "countries"."iso3" IS NULL;--> statement-breakpoint

-- The split itself: one membership per existing country, carrying the market it used to
-- belong to. `markets.currency` is read unguarded on purpose — it was NOT NULL until a
-- few statements ago, so a null here means something else went wrong and failing is
-- better than inserting a placeholder currency into an order-pricing column.
INSERT INTO "market_countries" (
	"market_id", "country_id", "is_enabled", "is_default",
	"currency", "currency_exponent", "vat_rate_bp",
	"availability_policy", "commercial_status"
)
SELECT
	c."market_id",
	c."id",
	c."is_active",
	c."is_default",
	m."currency",
	m."currency_exponent",
	c."vat_rate_bp",
	'accept_without_stock'::"availability_policy",
	m."commercial_status"
FROM "countries" c
JOIN "markets" m ON m."id" = c."market_id"
ON CONFLICT ("market_id", "country_id") DO NOTHING;--> statement-breakpoint

-- `countries.is_active` changes meaning, so it is reset rather than carried forward.
--
-- On a market-bound row it meant "this market sells here", and that meaning has just been
-- copied into `market_countries.is_enabled` — Ireland deactivated before the split stays
-- deactivated after it. What is left is a geographic question: does Noro recognise the
-- place at all. Leaving `false` behind would answer "no" to a country a market references,
-- which no future market could then use and which nobody intended to say.
--
-- Nothing becomes newly sellable: commercial availability is now entirely
-- `market_countries.is_enabled`.
UPDATE "countries" SET "is_active" = true WHERE "is_active" = false;--> statement-breakpoint

-- The gate on the contract migration. `0002` drops the source columns, and it is only
-- safe to do that if every country became a membership. A mismatch aborts the migration
-- with the counts rather than silently losing a market assignment.
DO $$
DECLARE
	country_count integer;
	membership_count integer;
BEGIN
	SELECT count(*) INTO country_count FROM "countries";
	SELECT count(*) INTO membership_count FROM "market_countries";

	IF country_count <> membership_count THEN
		RAISE EXCEPTION
			'market_countries backfill is incomplete: % countries produced % memberships. Resolve before 0002 drops countries.market_id.',
			country_count, membership_count;
	END IF;
END $$;