import {sql} from 'drizzle-orm';
import {
	boolean,
	char,
	check,
	index,
	jsonb,
	pgEnum,
	pgTable,
	text,
	timestamp,
	unique,
	uuid,
} from 'drizzle-orm/pg-core';

import {paymentMethod} from './markets.ts';

/**
 * The durable inbox for attempted orders.
 *
 * **This is not the canonical `orders` table, and it is named so that it cannot be
 * mistaken for one.** Its single responsibility is to prove that Noro received a
 * customer's attempted order and to preserve enough of it to recover the sale by hand.
 * Whether that attempt became an order is a separate claim, carried by `state`.
 *
 * ```text
 * order_submissions   what a customer sent, and what Noro decided about it
 *        │            append-oriented; one row per business submission
 *        │
 *        └── canonical_order_id ──►  the order of record, wherever that ends up living
 *                                    nullable, unconstrained, and deliberately so
 * ```
 *
 * ## Why it is separate from the order of record
 *
 * The order of record is currently the CRM's `noro_orders`, in a database this repository
 * has no access to and whose schema and ownership are unverified — see Contradiction 3 in
 * docs/architecture/09-integration-audit.md. Creating a second canonical `orders` table
 * here would produce two systems that each believe they hold the truth about a shipment,
 * which is the failure this migration exists to remove rather than to duplicate.
 *
 * So `canonical_order_id` is `text`, nullable, and carries **no foreign key**. A foreign
 * key needs a target, and the target is an open question. Writing the seam down without
 * inventing the constraint is the honest form of "we know where this points, we do not yet
 * know what it points at".
 *
 * ## Why the market columns carry no foreign key either
 *
 * `market_id`, `market_country_id` and `market_code` record what was true at the moment of
 * receipt. A foreign key would give configuration two ways to damage an audit record: a
 * cascade would delete a customer's submission because a market was retired, and
 * `on delete set null` would silently rewrite history. Neither is acceptable for the row
 * that proves Noro was told about an order. `market_code` is stored alongside the ids for
 * the same reason — the answer stays readable after the configuration it came from is gone.
 *
 * ## What the constraints guarantee
 *
 * Four invariants are database facts rather than conventions, because each one is a
 * failure that is silent in production:
 *
 * - **`UNIQUE (source, source_reference)`** — one business submission is one row, under
 *   concurrency, without a `SELECT`-then-`INSERT` race. This is what makes a duplicate
 *   OMS dispatch unreachable from intake later.
 * - **`commercial_commitment` only for `order_accepted`** — the §15 invariant. A retained
 *   submission blocked by Noro's own configuration is not an accepted sale, and no code
 *   path can record one.
 * - **`idempotency_key` is derived, not asserted** — the column must equal
 *   `source || ':' || source_reference`, which is `idempotencyKeyFor` written as a check.
 *   A caller cannot store a key that disagrees with the identity it claims to be.
 * - **failure code, failure origin and `resolved_at` agree with `state`** — so a row
 *   cannot claim to be resolved with no reason, or rejected with no owner.
 *
 * ## PII
 *
 * `received_payload` and `normalized_submission` contain the customer's name, phone,
 * optional email, street address, city and postal code. They are held because an order
 * that Noro cannot yet accept must still be recoverable by an operator who phones the
 * customer, which is how most of the Balkan operation already works. Nothing in this table
 * is written to logs: see `intakeDiagnostics` in src/modules/commerce/intake-service.ts,
 * which is the only thing intake logs and which carries identifiers and codes only.
 * Retention is documented in docs/architecture/12-order-intake-boundary.md; no deletion
 * schedule is implemented here because no requirement defines one.
 */

/**
 * The payload shape a submission arrived in.
 *
 * Kept in step with `ORDER_SOURCES` in src/modules/commerce/order.ts, which
 * `orderSubmission` already validates against. Duplicated rather than imported because
 * `src/server/**` may not import `@/modules/**` — dependencies point inward — and a test
 * asserts the two lists are identical so the duplication cannot drift.
 */
export const orderSource = pgEnum('order_source', [
	'shopify_rs',
	'shopify_eu',
	'landing_page',
	'shop',
	'sheet_import',
	'crm_manual',
]);

/**
 * The trusted channel a submission entered through.
 *
 * Established by an ingress adapter from the credential or endpoint the request arrived
 * on, never read from the body. Kept in step with `INTAKE_CHANNELS`.
 */
export const intakeChannel = pgEnum('intake_channel', [
	'shopify_rs',
	'shopify_eu',
	'custom_lp',
	'global_store',
	'admin',
	'migration',
	'system',
]);

/**
 * How the request reached the intake service.
 *
 * Distinct from the channel: `custom_lp` can arrive as a signed server integration or,
 * were the compatibility path ever enabled, straight from a browser. Those have different
 * trust properties and an auditor needs to know which one happened.
 *
 * `public_browser` exists as a value and has no adapter. It is recorded here so that
 * enabling that path later is a configuration decision with a visible audit trail rather
 * than a silent widening of what `custom_lp` means.
 */
export const orderSubmissionIngress = pgEnum('order_submission_ingress', [
	'first_party_server',
	'server_integration',
	'shopify_webhook',
	'internal_service',
	'public_browser',
]);

/** Kept in step with `SUBMISSION_STATES` in src/modules/commerce/intake.ts. */
export const orderSubmissionState = pgEnum('order_submission_state', [
	'submission_received',
	'order_accepted',
	'needs_operator',
	'submission_rejected',
]);

/** Kept in step with `ResolutionFailureOrigin`. Who has to act: the customer, or Noro. */
export const submissionFailureOrigin = pgEnum('submission_failure_origin', ['customer_input', 'configuration']);

export const orderSubmissions = pgTable(
	'order_submissions',
	{
		id: uuid('id').primaryKey().defaultRandom(),

		// ── Identity ──────────────────────────────────────────────────────────────
		source: orderSource('source').notNull(),
		/**
		 * The source's own stable reference for this business submission.
		 *
		 * The *submission*, not the HTTP attempt: a retry of the same customer order
		 * carries the same reference, which is the only property that makes idempotency
		 * work at all. A client-generated per-request UUID changes on reload and therefore
		 * cannot prevent the duplicate that actually happens.
		 */
		sourceReference: text('source_reference').notNull(),
		/** `source:source_reference`. Derived, and the check below enforces that. */
		idempotencyKey: text('idempotency_key').notNull(),
		/**
		 * SHA-256 of the canonical semantic form of the submission.
		 *
		 * What makes a replay distinguishable from a reused reference carrying a different
		 * order. Covers what ships and what it costs; excludes marketing attribution and
		 * anything that varies per attempt. See `submissionContentHash`.
		 */
		contentHash: text('content_hash').notNull(),

		// ── Trusted ingress context, produced server-side ─────────────────────────
		ingressType: orderSubmissionIngress('ingress_type').notNull(),
		trustedChannel: intakeChannel('trusted_channel').notNull(),
		/** The credential's key identifier. Never a secret, and never the secret's value. */
		credentialIdentity: text('credential_identity'),
		/** The host the server established, where one was established. */
		trustedDomain: text('trusted_domain'),
		/** Server-owned market scope. Null where none was established, which is not an error. */
		trustedMarketScope: text('trusted_market_scope').array(),
		/**
		 * The hostname the payload claimed. **Attribution only.**
		 *
		 * Kept apart from `trusted_domain` on purpose: one is a string a client wrote and
		 * the other is something the server established. Storing them in one column is how
		 * a claimed origin becomes commercial authority by accident.
		 */
		reportedDomainOrigin: text('reported_domain_origin'),

		// ── Payload ───────────────────────────────────────────────────────────────
		payloadVersion: text('payload_version').notNull(),
		/**
		 * The submission as received, after JSON parsing and before anything else.
		 *
		 * Forensic. Kept because the interesting cases are the ones where normalisation is
		 * what went wrong: a legacy landing page sending a field it believes has effect, a
		 * country alias that changes meaning, an operator who needs to see what the
		 * customer actually typed.
		 */
		receivedPayload: jsonb('received_payload').notNull(),
		/**
		 * The validated submission, or null when validation refused it.
		 *
		 * Never a source of commercial authority — a price in the received payload is
		 * refused by `.strict()` and never reaches here, and nothing downstream reads money
		 * from either column.
		 */
		normalizedSubmission: jsonb('normalized_submission'),

		// ── Lifecycle ─────────────────────────────────────────────────────────────
		state: orderSubmissionState('state').notNull().default('submission_received'),
		/** Slug from the resolution or intake failure taxonomy. Null while received or accepted. */
		failureCode: text('failure_code'),
		failureOrigin: submissionFailureOrigin('failure_origin'),
		/** Whether Noro may describe this to the customer as an accepted order. */
		commercialCommitment: boolean('commercial_commitment').notNull().default(false),

		// ── What resolution decided ───────────────────────────────────────────────
		/** The normalised country. Null where the submitted text did not normalise. */
		countryIso2: char('country_iso2', {length: 2}),
		marketId: uuid('market_id'),
		marketCountryId: uuid('market_country_id'),
		/** Readable market identity, retained after the configuration row is gone. */
		marketCode: text('market_code'),
		currency: char('currency', {length: 3}),
		paymentMethod: paymentMethod('payment_method'),
		/**
		 * The resolution, as a record of what was decided.
		 *
		 * Carries no credentials pointer: a submission has no need to know where an OMS
		 * secret is kept, and §26's rule is easier to hold if the pointer only ever exists
		 * in one table.
		 */
		commercialResolutionSnapshot: jsonb('commercial_resolution_snapshot'),

		/** The order of record, once one exists and once its home is known. See the note above. */
		canonicalOrderId: text('canonical_order_id'),

		receivedAt: timestamp('received_at', {withTimezone: true}).notNull().defaultNow(),
		/** When the lifecycle left `submission_received`. Null until then. */
		resolvedAt: timestamp('resolved_at', {withTimezone: true}),
		updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [
		// One business submission is one row. The invariant a duplicate delivery is made of.
		unique('order_submissions_source_reference_unique').on(table.source, table.sourceReference),
		// The derived key is unique too. Redundant with the pair above by construction, and
		// worth the index: it is the key every lookup is by.
		unique('order_submissions_idempotency_key_unique').on(table.idempotencyKey),

		// `idempotencyKeyFor`, as a database fact. A caller cannot record a key that
		// disagrees with the identity it claims.
		check(
			'order_submissions_idempotency_key_derived',
			sql`${table.idempotencyKey} = ${table.source}::text || ':' || ${table.sourceReference}`,
		),
		check('order_submissions_source_reference_not_blank', sql`length(btrim(${table.sourceReference})) > 0`),
		check('order_submissions_content_hash_is_sha256', sql`${table.contentHash} ~ '^[a-f0-9]{64}$'`),
		check('order_submissions_payload_version_shape', sql`${table.payloadVersion} ~ '^v[0-9]{1,3}$'`),

		// §15, enforced rather than remembered: only an accepted order is a commercial
		// commitment. A `needs_operator` row is a Noro problem, not a sale.
		check(
			'order_submissions_commitment_only_when_accepted',
			sql`${table.commercialCommitment} = (${table.state} = 'order_accepted')`,
		),
		// A failed state has a reason; a received or accepted one has none to give.
		check(
			'order_submissions_failure_code_matches_state',
			sql`(${table.failureCode} is not null) = (${table.state} in ('needs_operator', 'submission_rejected'))`,
		),
		check(
			'order_submissions_failure_origin_pairs_with_code',
			sql`(${table.failureCode} is null) = (${table.failureOrigin} is null)`,
		),
		check('order_submissions_failure_code_is_slug', sql`${table.failureCode} ~ '^[a-z][a-z0-9_]{2,60}$'`),
		// Received means resolution has not run. Anything else means it has.
		check(
			'order_submissions_resolved_at_matches_state',
			sql`(${table.resolvedAt} is null) = (${table.state} = 'submission_received')`,
		),
		// Only a schema refusal may lack a normalised form; there was nothing valid to store.
		// `coalesce` rather than a bare comparison: a check constraint passes when it
		// evaluates to NULL, so `failure_code = '…'` against a null code would let any row
		// through — the exact hole this constraint exists to close.
		check(
			'order_submissions_normalized_present_unless_unparsable',
			sql`${table.normalizedSubmission} is not null or coalesce(${table.failureCode}, '') = 'invalid_submission_schema'`,
		),

		// The operator queue reads this table by state, newest first.
		index('order_submissions_state_received_at_idx').on(table.state, table.receivedAt),
	],
);
