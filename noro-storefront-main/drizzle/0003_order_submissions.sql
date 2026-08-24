CREATE TYPE "public"."intake_channel" AS ENUM('shopify_rs', 'shopify_eu', 'custom_lp', 'global_store', 'admin', 'migration', 'system');--> statement-breakpoint
CREATE TYPE "public"."order_source" AS ENUM('shopify_rs', 'shopify_eu', 'landing_page', 'shop', 'sheet_import', 'crm_manual');--> statement-breakpoint
CREATE TYPE "public"."order_submission_ingress" AS ENUM('first_party_server', 'server_integration', 'shopify_webhook', 'internal_service', 'public_browser');--> statement-breakpoint
CREATE TYPE "public"."order_submission_state" AS ENUM('submission_received', 'order_accepted', 'needs_operator', 'submission_rejected');--> statement-breakpoint
CREATE TYPE "public"."submission_failure_origin" AS ENUM('customer_input', 'configuration');--> statement-breakpoint
CREATE TABLE "order_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "order_source" NOT NULL,
	"source_reference" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"content_hash" text NOT NULL,
	"ingress_type" "order_submission_ingress" NOT NULL,
	"trusted_channel" "intake_channel" NOT NULL,
	"credential_identity" text,
	"trusted_domain" text,
	"trusted_market_scope" text[],
	"reported_domain_origin" text,
	"payload_version" text NOT NULL,
	"received_payload" jsonb NOT NULL,
	"normalized_submission" jsonb,
	"state" "order_submission_state" DEFAULT 'submission_received' NOT NULL,
	"failure_code" text,
	"failure_origin" "submission_failure_origin",
	"commercial_commitment" boolean DEFAULT false NOT NULL,
	"country_iso2" char(2),
	"market_id" uuid,
	"market_country_id" uuid,
	"market_code" text,
	"currency" char(3),
	"payment_method" "payment_method",
	"commercial_resolution_snapshot" jsonb,
	"canonical_order_id" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_submissions_source_reference_unique" UNIQUE("source","source_reference"),
	CONSTRAINT "order_submissions_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "order_submissions_idempotency_key_derived" CHECK ("order_submissions"."idempotency_key" = "order_submissions"."source"::text || ':' || "order_submissions"."source_reference"),
	CONSTRAINT "order_submissions_source_reference_not_blank" CHECK (length(btrim("order_submissions"."source_reference")) > 0),
	CONSTRAINT "order_submissions_content_hash_is_sha256" CHECK ("order_submissions"."content_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "order_submissions_payload_version_shape" CHECK ("order_submissions"."payload_version" ~ '^v[0-9]{1,3}$'),
	CONSTRAINT "order_submissions_commitment_only_when_accepted" CHECK ("order_submissions"."commercial_commitment" = ("order_submissions"."state" = 'order_accepted')),
	CONSTRAINT "order_submissions_failure_code_matches_state" CHECK (("order_submissions"."failure_code" is not null) = ("order_submissions"."state" in ('needs_operator', 'submission_rejected'))),
	CONSTRAINT "order_submissions_failure_origin_pairs_with_code" CHECK (("order_submissions"."failure_code" is null) = ("order_submissions"."failure_origin" is null)),
	CONSTRAINT "order_submissions_failure_code_is_slug" CHECK ("order_submissions"."failure_code" ~ '^[a-z][a-z0-9_]{2,60}$'),
	CONSTRAINT "order_submissions_resolved_at_matches_state" CHECK (("order_submissions"."resolved_at" is null) = ("order_submissions"."state" = 'submission_received')),
	CONSTRAINT "order_submissions_normalized_present_unless_unparsable" CHECK ("order_submissions"."normalized_submission" is not null or coalesce("order_submissions"."failure_code", '') = 'invalid_submission_schema')
);
--> statement-breakpoint
CREATE INDEX "order_submissions_state_received_at_idx" ON "order_submissions" USING btree ("state","received_at");