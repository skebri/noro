import {sql} from 'drizzle-orm';
import {
	bigserial,
	boolean,
	char,
	check,
	date,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid,
} from 'drizzle-orm/pg-core';

/**
 * Card-payment persistence — the payment boundary, kept apart from orders.
 *
 * ```text
 * payment_checkouts      what the customer asked to buy, priced by the server, before any
 *      │                 order exists anywhere (the "intent"); one row per idempotency key
 *      │ 1
 *      ▼
 * payment_attempts       one row per redirect to CorvusPay; carries the provider order
 *      │                 number, the amount actually presented, and the payment state
 *      │ 1
 *      ▼
 * payment_events         append-only transition log, the audit trail
 *
 * payment_subscriptions  the recurring agreement created by a successful initial payment
 * ```
 *
 * ## Why an intent and not a pending order
 *
 * The order of record is the CRM's `noro_orders.orders`, and that system can only create a
 * **confirmed cash-on-delivery** order — `payment_option = 'COD'`, `cod_amount = total`,
 * `status = 'new'` — which its dispatcher ships without looking at payment. Creating an order
 * there before the card is charged would ship it; creating one after the charge through the
 * same endpoint would ask the courier to collect the money a second time. So nothing is
 * created in the CRM at checkout. The intent holds the canonically priced cart and the
 * customer snapshot; a *paid* intent is handed to the order of record by a separate,
 * idempotent step whose CRM contract does not yet exist (see `handoff_status`).
 *
 * ## Money
 *
 * Integer minor units with the currency and exponent beside them, exactly as
 * `modules/pricing` holds them. The amount on the attempt is the amount Corvus was asked to
 * charge; `/status` echoes minor units back and the two are compared before anything is
 * called paid.
 *
 * ## What is never stored
 *
 * No PAN, no CVV, no expiry, no secret key, no signature secret, no raw Corvus response.
 * `provider_metadata` holds a reduced record (codes, statuses, masked PAN as Corvus already
 * masks it). `account_id` for subscriptions is stored encrypted — it is the credential that
 * charges a card without the cardholder present.
 */

export const paymentStatus = pgEnum('payment_status', [
	'created',
	'pending_redirect',
	'pending_confirmation',
	'authorized',
	'paid',
	'declined',
	'cancelled',
	'expired',
	'refund_pending',
	'partially_refunded',
	'refunded',
	'failed',
]);

export const paymentType = pgEnum('payment_type', ['one_time', 'subscription']);

export const paymentCheckoutStatus = pgEnum('payment_checkout_status', ['open', 'paid', 'closed']);

/**
 * Whether the paid intent has reached the order of record.
 *
 * `blocked` is the honest state today: the CRM has no way to accept a prepaid order, so the
 * handoff records why it could not run instead of running the wrong thing.
 */
export const paymentHandoffStatus = pgEnum('payment_handoff_status', ['not_started', 'blocked', 'pending', 'done', 'failed']);

export const paymentEventSource = pgEnum('payment_event_source', [
	'checkout',
	'success_return',
	'cancel_return',
	'status_query',
	'reconciliation',
	'management_api',
	'system',
]);

export const paymentSubscriptionStatus = pgEnum('payment_subscription_status', [
	'pending_initial',
	'active',
	'past_due',
	'paused',
	'cancelled',
	'expired',
]);

export const paymentCheckouts = pgTable(
	'payment_checkouts',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** The browser-minted key for one checkout attempt, reused on retry. */
		idempotencyKey: text('idempotency_key').notNull(),
		/** SHA-256 of the canonical request, so a reused key with different content is a conflict, not a replay. */
		contentHash: text('content_hash').notNull(),
		provider: text('provider').notNull().default('corvuspay'),
		merchantAccountKey: text('merchant_account_key').notNull(),
		legalEntityKey: text('legal_entity_key').notNull(),
		marketCode: text('market_code').notNull(),
		domain: text('domain').notNull(),
		countryIso2: char('country_iso2', {length: 2}).notNull(),
		currency: char('currency', {length: 3}).notNull(),
		currencyExponent: integer('currency_exponent').notNull().default(2),
		amountMinor: integer('amount_minor').notNull(),
		paymentType: paymentType('payment_type').notNull().default('one_time'),
		/** `capturePricingSnapshot(result)` — the priced cart, authority and version. Never a browser figure. */
		pricingSnapshot: jsonb('pricing_snapshot').notNull(),
		/** Identity and quantity per line, as submitted. */
		cartLines: jsonb('cart_lines').notNull(),
		/** Name, contact and address. Personal data: never logged, read only by the handoff. */
		customerSnapshot: jsonb('customer_snapshot').notNull(),
		status: paymentCheckoutStatus('status').notNull().default('open'),
		handoffStatus: paymentHandoffStatus('handoff_status').notNull().default('not_started'),
		handoffReason: text('handoff_reason'),
		/** The order of record's identifier once the handoff has created it. */
		orderId: text('order_id'),
		paidAt: timestamp('paid_at', {withTimezone: true}),
		createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [
		uniqueIndex('payment_checkouts_idempotency_key_unique').on(table.idempotencyKey),
		check('payment_checkouts_amount_positive', sql`${table.amountMinor} > 0`),
		check('payment_checkouts_provider', sql`${table.provider} = 'corvuspay'`),
		check('payment_checkouts_account_key', sql`${table.merchantAccountKey} in ('eu', 'rs')`),
		check('payment_checkouts_content_hash_is_sha256', sql`${table.contentHash} ~ '^[a-f0-9]{64}$'`),
		// A paid checkout carries the moment it was paid. The reverse is not enforced: a
		// checkout closed after being paid keeps the timestamp as evidence.
		check('payment_checkouts_paid_has_paid_at', sql`${table.status} <> 'paid' or ${table.paidAt} is not null`),
		index('payment_checkouts_handoff_idx').on(table.handoffStatus, table.updatedAt),
	],
);

export const paymentAttempts = pgTable(
	'payment_attempts',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		checkoutId: uuid('checkout_id')
			.notNull()
			.references(() => paymentCheckouts.id, {onDelete: 'restrict'}),
		provider: text('provider').notNull().default('corvuspay'),
		environment: text('environment').notNull(),
		merchantAccountKey: text('merchant_account_key').notNull(),
		marketCode: text('market_code').notNull(),
		domain: text('domain').notNull(),
		/** The `order_number` sent to Corvus: ≤ 36 letters/digits, unique per attempt, never reused. */
		corvusOrderNumber: text('corvus_order_number').notNull(),
		amountMinor: integer('amount_minor').notNull(),
		currency: char('currency', {length: 3}).notNull(),
		currencyExponent: integer('currency_exponent').notNull().default(2),
		paymentType: paymentType('payment_type').notNull().default('one_time'),
		/** `require_complete` as sent: true = preauthorization, false = sale. */
		requireComplete: boolean('require_complete').notNull().default(false),
		status: paymentStatus('status').notNull().default('created'),
		/** The public, signed hosted-form fields exactly as issued, so a replayed checkout returns the same form. */
		formFields: jsonb('form_fields'),
		/** `best_before` as sent, if any. */
		formExpiresAt: timestamp('form_expires_at', {withTimezone: true}),
		approvalCode: text('approval_code'),
		/** Retrieval reference number from `/status`. */
		providerReference: text('provider_reference'),
		/** Provider status word from `/status`, lowercase. */
		providerStatus: text('provider_status'),
		responseCode: integer('response_code'),
		responseMessage: text('response_message'),
		cardType: text('card_type'),
		/** Masked PAN as Corvus already masks it (e.g. `305693xxxx5904`). Never a full PAN. */
		maskedCard: text('masked_card'),
		transactionType: text('transaction_type'),
		/** Reduced provider data: codes and statuses only. No secrets, no card data, no personal data. */
		providerMetadata: jsonb('provider_metadata').notNull().default({}),
		returnReceivedAt: timestamp('return_received_at', {withTimezone: true}),
		cancelSignalledAt: timestamp('cancel_signalled_at', {withTimezone: true}),
		reconciliationAttempts: integer('reconciliation_attempts').notNull().default(0),
		lastCheckedAt: timestamp('last_checked_at', {withTimezone: true}),
		nextCheckAt: timestamp('next_check_at', {withTimezone: true}),
		leaseUntil: timestamp('lease_until', {withTimezone: true}),
		leaseOwner: text('lease_owner'),
		failureReason: text('failure_reason'),
		authorizedAt: timestamp('authorized_at', {withTimezone: true}),
		paidAt: timestamp('paid_at', {withTimezone: true}),
		declinedAt: timestamp('declined_at', {withTimezone: true}),
		cancelledAt: timestamp('cancelled_at', {withTimezone: true}),
		refundedAt: timestamp('refunded_at', {withTimezone: true}),
		createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [
		uniqueIndex('payment_attempts_corvus_order_number_unique').on(table.corvusOrderNumber),
		check('payment_attempts_order_number_format', sql`${table.corvusOrderNumber} ~ '^[A-Za-z0-9]{1,36}$'`),
		check('payment_attempts_amount_positive', sql`${table.amountMinor} > 0`),
		check('payment_attempts_provider', sql`${table.provider} = 'corvuspay'`),
		check('payment_attempts_environment', sql`${table.environment} in ('test', 'production')`),
		check('payment_attempts_reconciliation_attempts_non_negative', sql`${table.reconciliationAttempts} >= 0`),
		// Paid means confirmed: a captured state always carries the moment of capture. The
		// reverse is deliberately not enforced — an attempt that later fails or is refunded
		// keeps `paid_at`, because "money was taken at this moment" stays true.
		check(
			'payment_attempts_captured_has_paid_at',
			sql`${table.status} not in ('paid', 'refund_pending', 'partially_refunded', 'refunded') or ${table.paidAt} is not null`,
		),
		// Nothing reaches `paid` without a provider answer on record: the approval code from
		// `/status` (or the signed return that preceded it) is the evidence.
		check('payment_attempts_paid_has_provider_evidence', sql`${table.status} <> 'paid' or ${table.providerStatus} is not null`),
		index('payment_attempts_checkout_idx').on(table.checkoutId),
		index('payment_attempts_due_idx').on(table.status, table.nextCheckAt),
	],
);

export const paymentEvents = pgTable(
	'payment_events',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		/** Insertion order. Timestamps come from the caller's clock and can tie; this cannot. */
		sequence: bigserial('sequence', {mode: 'number'}).notNull(),
		attemptId: uuid('attempt_id')
			.notNull()
			.references(() => paymentAttempts.id, {onDelete: 'cascade'}),
		fromStatus: paymentStatus('from_status'),
		toStatus: paymentStatus('to_status').notNull(),
		source: paymentEventSource('source').notNull(),
		/** Sanitised detail: codes, statuses, reasons. Never a signature secret, PAN or personal data. */
		detail: jsonb('detail').notNull().default({}),
		createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [uniqueIndex('payment_events_sequence_unique').on(table.sequence), index('payment_events_attempt_idx').on(table.attemptId, table.sequence)],
);

export const paymentSubscriptions = pgTable(
	'payment_subscriptions',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		checkoutId: uuid('checkout_id')
			.notNull()
			.references(() => paymentCheckouts.id, {onDelete: 'restrict'}),
		initialAttemptId: uuid('initial_attempt_id').references(() => paymentAttempts.id, {onDelete: 'restrict'}),
		merchantAccountKey: text('merchant_account_key').notNull(),
		marketCode: text('market_code').notNull(),
		currency: char('currency', {length: 3}).notNull(),
		currencyExponent: integer('currency_exponent').notNull().default(2),
		/** The recurring amount snapshot; a change is a new snapshot with customer notice. */
		amountMinor: integer('amount_minor').notNull(),
		interval: text('interval').notNull().default('monthly'),
		status: paymentSubscriptionStatus('status').notNull().default('pending_initial'),
		/** Corvus `account_id`, encrypted at rest with PAYMENTS_ENCRYPTION_KEY. Never stored in clear. */
		accountIdCiphertext: text('account_id_ciphertext'),
		/** `subscription_exp_date` from the success return (`DDMMYYYY`), normalised to a date. */
		subscriptionExpDate: date('subscription_exp_date'),
		consentAt: timestamp('consent_at', {withTimezone: true}).notNull(),
		consentVersion: text('consent_version').notNull(),
		nextChargeAt: timestamp('next_charge_at', {withTimezone: true}),
		lastChargedAt: timestamp('last_charged_at', {withTimezone: true}),
		failureCount: integer('failure_count').notNull().default(0),
		lastResponseCode: integer('last_response_code'),
		cancelledAt: timestamp('cancelled_at', {withTimezone: true}),
		createdAt: timestamp('created_at', {withTimezone: true}).notNull().defaultNow(),
		updatedAt: timestamp('updated_at', {withTimezone: true}).notNull().defaultNow(),
	},
	table => [
		check('payment_subscriptions_amount_positive', sql`${table.amountMinor} > 0`),
		check('payment_subscriptions_interval', sql`${table.interval} in ('monthly')`),
		check('payment_subscriptions_failure_count_non_negative', sql`${table.failureCount} >= 0`),
		// An active subscription must hold the credential that charges it.
		check('payment_subscriptions_active_has_account', sql`${table.status} <> 'active' or ${table.accountIdCiphertext} is not null`),
		index('payment_subscriptions_due_idx').on(table.status, table.nextChargeAt),
	],
);
