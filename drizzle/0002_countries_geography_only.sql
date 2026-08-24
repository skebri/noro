--
-- The contract half of the split. `0001_market_countries_split` copied all three of these
-- columns into `market_countries` and refuses to complete unless every country produced a
-- membership, so nothing here loses information that was not already written elsewhere.
--
-- What leaves `countries` and where it now lives:
--
--   market_id   → market_countries.market_id     (a country may now join many markets)
--   vat_rate_bp → market_countries.vat_rate_bp   (the rate depends on the market)
--   is_default  → market_countries.is_default    (a default belongs to a market's set)
--
-- After this migration `countries` is geography and nothing else, and `iso2` uniqueness
-- means one geographic country is one row — the invariant that makes Croatia's two market
-- memberships representable without two Croatias.
--
ALTER TABLE "countries" DROP CONSTRAINT "countries_market_id_markets_id_fk";
--> statement-breakpoint
ALTER TABLE "countries" DROP COLUMN "market_id";--> statement-breakpoint
ALTER TABLE "countries" DROP COLUMN "vat_rate_bp";--> statement-breakpoint
ALTER TABLE "countries" DROP COLUMN "is_default";