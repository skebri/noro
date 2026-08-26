CREATE TYPE "public"."payment_checkout_status" AS ENUM('open', 'paid', 'closed');--> statement-breakpoint
CREATE TYPE "public"."payment_event_source" AS ENUM('checkout', 'success_return', 'cancel_return', 'status_query', 'reconciliation', 'management_api', 'system');--> statement-breakpoint
CREATE TYPE "public"."payment_handoff_status" AS ENUM('not_started', 'blocked', 'pending', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('created', 'pending_redirect', 'pending_confirmation', 'authorized', 'paid', 'declined', 'cancelled', 'expired', 'refund_pending', 'partially_refunded', 'refunded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."payment_subscription_status" AS ENUM('pending_initial', 'active', 'past_due', 'paused', 'cancelled', 'expired');--> statement-breakpoint
CREATE TYPE "public"."payment_type" AS ENUM('one_time', 'subscription');--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"checkout_id" uuid NOT NULL,
	"provider" text DEFAULT 'corvuspay' NOT NULL,
	"environment" text NOT NULL,
	"merchant_account_key" text NOT NULL,
	"market_code" text NOT NULL,
	"domain" text NOT NULL,
	"corvus_order_number" text NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" char(3) NOT NULL,
	"currency_exponent" integer DEFAULT 2 NOT NULL,
	"payment_type" "payment_type" DEFAULT 'one_time' NOT NULL,
	"require_complete" boolean DEFAULT false NOT NULL,
	"status" "payment_status" DEFAULT 'created' NOT NULL,
	"form_fields" jsonb,
	"form_expires_at" timestamp with time zone,
	"approval_code" text,
	"provider_reference" text,
	"provider_status" text,
	"response_code" integer,
	"response_message" text,
	"card_type" text,
	"masked_card" text,
	"transaction_type" text,
	"provider_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"return_received_at" timestamp with time zone,
	"cancel_signalled_at" timestamp with time zone,
	"reconciliation_attempts" integer DEFAULT 0 NOT NULL,
	"last_checked_at" timestamp with time zone,
	"next_check_at" timestamp with time zone,
	"lease_until" timestamp with time zone,
	"lease_owner" text,
	"failure_reason" text,
	"authorized_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_order_number_format" CHECK ("payment_attempts"."corvus_order_number" ~ '^[A-Za-z0-9]{1,36}$'),
	CONSTRAINT "payment_attempts_amount_positive" CHECK ("payment_attempts"."amount_minor" > 0),
	CONSTRAINT "payment_attempts_provider" CHECK ("payment_attempts"."provider" = 'corvuspay'),
	CONSTRAINT "payment_attempts_environment" CHECK ("payment_attempts"."environment" in ('test', 'production')),
	CONSTRAINT "payment_attempts_reconciliation_attempts_non_negative" CHECK ("payment_attempts"."reconciliation_attempts" >= 0),
	CONSTRAINT "payment_attempts_captured_has_paid_at" CHECK ("payment_attempts"."status" not in ('paid', 'refund_pending', 'partially_refunded', 'refunded') or "payment_attempts"."paid_at" is not null),
	CONSTRAINT "payment_attempts_paid_has_provider_evidence" CHECK ("payment_attempts"."status" <> 'paid' or "payment_attempts"."provider_status" is not null)
);
--> statement-breakpoint
CREATE TABLE "payment_checkouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idempotency_key" text NOT NULL,
	"content_hash" text NOT NULL,
	"provider" text DEFAULT 'corvuspay' NOT NULL,
	"merchant_account_key" text NOT NULL,
	"legal_entity_key" text NOT NULL,
	"market_code" text NOT NULL,
	"domain" text NOT NULL,
	"country_iso2" char(2) NOT NULL,
	"currency" char(3) NOT NULL,
	"currency_exponent" integer DEFAULT 2 NOT NULL,
	"amount_minor" integer NOT NULL,
	"payment_type" "payment_type" DEFAULT 'one_time' NOT NULL,
	"pricing_snapshot" jsonb NOT NULL,
	"cart_lines" jsonb NOT NULL,
	"customer_snapshot" jsonb NOT NULL,
	"status" "payment_checkout_status" DEFAULT 'open' NOT NULL,
	"handoff_status" "payment_handoff_status" DEFAULT 'not_started' NOT NULL,
	"handoff_reason" text,
	"order_id" text,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_checkouts_amount_positive" CHECK ("payment_checkouts"."amount_minor" > 0),
	CONSTRAINT "payment_checkouts_provider" CHECK ("payment_checkouts"."provider" = 'corvuspay'),
	CONSTRAINT "payment_checkouts_account_key" CHECK ("payment_checkouts"."merchant_account_key" in ('eu', 'rs')),
	CONSTRAINT "payment_checkouts_content_hash_is_sha256" CHECK ("payment_checkouts"."content_hash" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "payment_checkouts_paid_has_paid_at" CHECK ("payment_checkouts"."status" <> 'paid' or "payment_checkouts"."paid_at" is not null)
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sequence" bigserial NOT NULL,
	"attempt_id" uuid NOT NULL,
	"from_status" "payment_status",
	"to_status" "payment_status" NOT NULL,
	"source" "payment_event_source" NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"checkout_id" uuid NOT NULL,
	"initial_attempt_id" uuid,
	"merchant_account_key" text NOT NULL,
	"market_code" text NOT NULL,
	"currency" char(3) NOT NULL,
	"currency_exponent" integer DEFAULT 2 NOT NULL,
	"amount_minor" integer NOT NULL,
	"interval" text DEFAULT 'monthly' NOT NULL,
	"status" "payment_subscription_status" DEFAULT 'pending_initial' NOT NULL,
	"account_id_ciphertext" text,
	"subscription_exp_date" date,
	"consent_at" timestamp with time zone NOT NULL,
	"consent_version" text NOT NULL,
	"next_charge_at" timestamp with time zone,
	"last_charged_at" timestamp with time zone,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"last_response_code" integer,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_subscriptions_amount_positive" CHECK ("payment_subscriptions"."amount_minor" > 0),
	CONSTRAINT "payment_subscriptions_interval" CHECK ("payment_subscriptions"."interval" in ('monthly')),
	CONSTRAINT "payment_subscriptions_failure_count_non_negative" CHECK ("payment_subscriptions"."failure_count" >= 0),
	CONSTRAINT "payment_subscriptions_active_has_account" CHECK ("payment_subscriptions"."status" <> 'active' or "payment_subscriptions"."account_id_ciphertext" is not null)
);
--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_checkout_id_payment_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."payment_checkouts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_subscriptions" ADD CONSTRAINT "payment_subscriptions_checkout_id_payment_checkouts_id_fk" FOREIGN KEY ("checkout_id") REFERENCES "public"."payment_checkouts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_subscriptions" ADD CONSTRAINT "payment_subscriptions_initial_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("initial_attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_attempts_corvus_order_number_unique" ON "payment_attempts" USING btree ("corvus_order_number");--> statement-breakpoint
CREATE INDEX "payment_attempts_checkout_idx" ON "payment_attempts" USING btree ("checkout_id");--> statement-breakpoint
CREATE INDEX "payment_attempts_due_idx" ON "payment_attempts" USING btree ("status","next_check_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_checkouts_idempotency_key_unique" ON "payment_checkouts" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "payment_checkouts_handoff_idx" ON "payment_checkouts" USING btree ("handoff_status","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_sequence_unique" ON "payment_events" USING btree ("sequence");--> statement-breakpoint
CREATE INDEX "payment_events_attempt_idx" ON "payment_events" USING btree ("attempt_id","sequence");--> statement-breakpoint
CREATE INDEX "payment_subscriptions_due_idx" ON "payment_subscriptions" USING btree ("status","next_charge_at");