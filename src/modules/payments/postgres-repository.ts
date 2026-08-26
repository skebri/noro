import type {SQL} from 'drizzle-orm';
import {sql} from 'drizzle-orm';

import type {
	AttemptDraft,
	AttemptPatch,
	CheckoutClaim,
	CheckoutDraft,
	ClaimDueRequest,
	EventDraft,
	PaymentRepository,
	SubscriptionDraft,
	TransitionRequest,
} from './repository';
import {assertTransition} from './state-machine';
import type {
	CartLine,
	CustomerSnapshot,
	MerchantAccountKey,
	PaymentAttemptRecord,
	PaymentCheckoutDetail,
	PaymentCheckoutRecord,
	PaymentCheckoutStatus,
	PaymentEventRecord,
	PaymentEventSource,
	PaymentHandoffStatus,
	PaymentStatus,
	PaymentSubscriptionRecord,
	PaymentSubscriptionStatus,
	PaymentType,
} from './types';

/**
 * The Postgres implementation of the payment boundary.
 *
 * Follows `modules/commerce/postgres-submission-repository.ts` exactly: raw SQL through
 * Drizzle's `sql` tag, a structural database type so node-postgres and PGlite share one
 * implementation, and every write that must be atomic written as **one statement**.
 *
 * ## `createCheckout` is one statement
 *
 * The same `insert … on conflict do nothing returning … union all select …` shape as
 * `claim` on order submissions, keyed on `idempotency_key`. Two simultaneous submissions
 * of the same checkout produce one row, and the loser reads the winner's identity rather
 * than an empty result.
 *
 * ## `transition` is one statement
 *
 * ```sql
 * with moved as (
 *   update payment_attempts set status = $to, … where id = $id and status = $from
 *   returning …
 * ), logged as (
 *   insert into payment_events (…) select id, $from, $to, … from moved
 * )
 * select … from moved
 * ```
 *
 * The `where status = $from` is the whole concurrency story. Two workers holding the same
 * attempt both try to move it; the first update matches, the second matches zero rows and
 * gets `null`. No explicit transaction, no advisory lock, no version column: the state is
 * the version. The event is inserted inside the same statement so the audit trail cannot
 * disagree with the state.
 *
 * ## `claimDue` is one statement
 *
 * `update … where id in (select … for update skip locked) returning …`. Several
 * reconciliation workers can run at once; each takes attempts no other worker holds, and a
 * worker that dies leaves a lease that expires on its own.
 *
 * ## What is never selected
 *
 * `form_fields` (it carries the cardholder's name and email, sent to the provider to
 * prefill the form) and `customer_snapshot` are read only by the two calls that need them,
 * `formOf` and `findCheckoutDetail`. Everything else works from `RECORD_COLUMNS`, so a
 * record can be logged — it is redacted anyway — without personal data being in it.
 */

export type PaymentDatabase = {
	execute(query: SQL): Promise<unknown>;
};

// ── Row shapes ───────────────────────────────────────────────────────────────────

type CheckoutRow = {
	id: string;
	idempotency_key: string;
	content_hash: string;
	merchant_account_key: MerchantAccountKey;
	legal_entity_key: string;
	market_code: string;
	domain: string;
	country_iso2: string;
	currency: string;
	currency_exponent: number;
	amount_minor: number;
	payment_type: PaymentType;
	status: PaymentCheckoutStatus;
	handoff_status: PaymentHandoffStatus;
	handoff_reason: string | null;
	order_id: string | null;
	paid_at: Date | string | null;
	created_at: Date | string;
	updated_at: Date | string;
	created?: boolean;
	pricing_snapshot?: unknown;
	cart_lines?: unknown;
	customer_snapshot?: unknown;
};

type AttemptRow = {
	id: string;
	checkout_id: string;
	environment: 'test' | 'production';
	merchant_account_key: MerchantAccountKey;
	market_code: string;
	domain: string;
	corvus_order_number: string;
	amount_minor: number;
	currency: string;
	currency_exponent: number;
	payment_type: PaymentType;
	require_complete: boolean;
	status: PaymentStatus;
	form_expires_at: Date | string | null;
	approval_code: string | null;
	provider_reference: string | null;
	provider_status: string | null;
	response_code: number | null;
	response_message: string | null;
	card_type: string | null;
	masked_card: string | null;
	transaction_type: string | null;
	provider_metadata: unknown;
	return_received_at: Date | string | null;
	cancel_signalled_at: Date | string | null;
	reconciliation_attempts: number;
	last_checked_at: Date | string | null;
	next_check_at: Date | string | null;
	lease_until: Date | string | null;
	lease_owner: string | null;
	failure_reason: string | null;
	authorized_at: Date | string | null;
	paid_at: Date | string | null;
	declined_at: Date | string | null;
	cancelled_at: Date | string | null;
	refunded_at: Date | string | null;
	created_at: Date | string;
	updated_at: Date | string;
};

type EventRow = {
	id: string;
	attempt_id: string;
	from_status: PaymentStatus | null;
	to_status: PaymentStatus;
	source: PaymentEventSource;
	detail: unknown;
	created_at: Date | string;
};

type SubscriptionRow = {
	id: string;
	checkout_id: string;
	initial_attempt_id: string | null;
	merchant_account_key: MerchantAccountKey;
	market_code: string;
	currency: string;
	currency_exponent: number;
	amount_minor: number;
	interval: 'monthly';
	status: PaymentSubscriptionStatus;
	has_account_id: boolean;
	subscription_exp_date: string | null;
	consent_at: Date | string;
	consent_version: string;
	next_charge_at: Date | string | null;
	last_charged_at: Date | string | null;
	failure_count: number;
	last_response_code: number | null;
	cancelled_at: Date | string | null;
	created_at: Date | string;
	updated_at: Date | string;
};

const CHECKOUT_COLUMNS = sql`
	id, idempotency_key, content_hash, merchant_account_key, legal_entity_key, market_code, domain,
	country_iso2, currency, currency_exponent, amount_minor, payment_type, status,
	handoff_status, handoff_reason, order_id, paid_at, created_at, updated_at
`;

const ATTEMPT_COLUMNS = sql`
	id, checkout_id, environment, merchant_account_key, market_code, domain, corvus_order_number,
	amount_minor, currency, currency_exponent, payment_type, require_complete, status, form_expires_at,
	approval_code, provider_reference, provider_status, response_code, response_message,
	card_type, masked_card, transaction_type, provider_metadata,
	return_received_at, cancel_signalled_at, reconciliation_attempts, last_checked_at, next_check_at,
	lease_until, lease_owner, failure_reason,
	authorized_at, paid_at, declined_at, cancelled_at, refunded_at, created_at, updated_at
`;

/** `account_id_ciphertext` is never selected as a value: only whether it exists. */
const SUBSCRIPTION_COLUMNS = sql`
	id, checkout_id, initial_attempt_id, merchant_account_key, market_code, currency, currency_exponent,
	amount_minor, interval, status, (account_id_ciphertext is not null) as has_account_id,
	to_char(subscription_exp_date, 'YYYY-MM-DD') as subscription_exp_date,
	consent_at, consent_version, next_charge_at, last_charged_at, failure_count, last_response_code,
	cancelled_at, created_at, updated_at
`;

// ── Conversions ──────────────────────────────────────────────────────────────────

function rowsOf<T>(result: unknown): T[] {
	if (Array.isArray(result)) return result as T[];
	if (typeof result === 'object' && result !== null && 'rows' in result) {
		return (result as {rows: T[]}).rows;
	}
	return [];
}

function asDate(value: Date | string): Date {
	return value instanceof Date ? value : new Date(value);
}

function asDateOrNull(value: Date | string | null | undefined): Date | null {
	return value === null || value === undefined ? null : asDate(value);
}

function asObject(value: unknown): Record<string, unknown> {
	if (typeof value === 'string') {
		try {
			return asObject(JSON.parse(value));
		} catch {
			return {};
		}
	}
	return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asJson(value: unknown): unknown {
	if (typeof value === 'string') {
		try {
			return JSON.parse(value);
		} catch {
			return value;
		}
	}
	return value;
}

/** ISO text for a `timestamptz` parameter, so both drivers bind it identically. */
function stamp(value: Date): string {
	return value.toISOString();
}

function stampOrNull(value: Date | null | undefined): string | null {
	return value === null || value === undefined ? null : stamp(value);
}

function json(value: unknown): string {
	return JSON.stringify(value ?? {});
}

function toCheckout(row: CheckoutRow): PaymentCheckoutRecord {
	return {
		id: row.id,
		idempotencyKey: row.idempotency_key,
		contentHash: row.content_hash,
		merchantAccountKey: row.merchant_account_key,
		legalEntityKey: row.legal_entity_key,
		marketCode: row.market_code,
		domain: row.domain,
		// `char(n)` is blank-padded.
		countryIso2: row.country_iso2.trim(),
		currency: row.currency.trim(),
		currencyExponent: row.currency_exponent,
		amountMinor: row.amount_minor,
		paymentType: row.payment_type,
		status: row.status,
		handoffStatus: row.handoff_status,
		handoffReason: row.handoff_reason,
		orderId: row.order_id,
		paidAt: asDateOrNull(row.paid_at),
		createdAt: asDate(row.created_at),
		updatedAt: asDate(row.updated_at),
	};
}

function toCheckoutDetail(row: CheckoutRow): PaymentCheckoutDetail {
	const customer = asObject(row.customer_snapshot);
	const text = (key: string) => (typeof customer[key] === 'string' ? (customer[key] as string) : '');
	const lines = asJson(row.cart_lines);
	return {
		...toCheckout(row),
		pricingSnapshot: asJson(row.pricing_snapshot),
		cartLines: Array.isArray(lines)
			? lines.map(line => {
					const record = asObject(line);
					return {
						productRef: typeof record.productRef === 'string' ? record.productRef : '',
						variantRef: typeof record.variantRef === 'string' ? record.variantRef : null,
						quantity: typeof record.quantity === 'number' ? record.quantity : 0,
					} satisfies CartLine;
				})
			: [],
		customer: {
			firstName: text('firstName'),
			lastName: text('lastName'),
			email: text('email'),
			phone: text('phone'),
			address: text('address'),
			city: text('city'),
			postalCode: text('postalCode'),
			countryIso2: text('countryIso2'),
		} satisfies CustomerSnapshot,
	};
}

function toAttempt(row: AttemptRow): PaymentAttemptRecord {
	return {
		id: row.id,
		checkoutId: row.checkout_id,
		environment: row.environment,
		merchantAccountKey: row.merchant_account_key,
		marketCode: row.market_code,
		domain: row.domain,
		corvusOrderNumber: row.corvus_order_number,
		amountMinor: row.amount_minor,
		currency: row.currency.trim(),
		currencyExponent: row.currency_exponent,
		paymentType: row.payment_type,
		requireComplete: row.require_complete,
		status: row.status,
		formExpiresAt: asDateOrNull(row.form_expires_at),
		approvalCode: row.approval_code,
		providerReference: row.provider_reference,
		providerStatus: row.provider_status,
		responseCode: row.response_code,
		responseMessage: row.response_message,
		cardType: row.card_type,
		maskedCard: row.masked_card,
		transactionType: row.transaction_type,
		providerMetadata: asObject(row.provider_metadata),
		returnReceivedAt: asDateOrNull(row.return_received_at),
		cancelSignalledAt: asDateOrNull(row.cancel_signalled_at),
		reconciliationAttempts: row.reconciliation_attempts,
		lastCheckedAt: asDateOrNull(row.last_checked_at),
		nextCheckAt: asDateOrNull(row.next_check_at),
		leaseUntil: asDateOrNull(row.lease_until),
		leaseOwner: row.lease_owner,
		failureReason: row.failure_reason,
		authorizedAt: asDateOrNull(row.authorized_at),
		paidAt: asDateOrNull(row.paid_at),
		declinedAt: asDateOrNull(row.declined_at),
		cancelledAt: asDateOrNull(row.cancelled_at),
		refundedAt: asDateOrNull(row.refunded_at),
		createdAt: asDate(row.created_at),
		updatedAt: asDate(row.updated_at),
	};
}

function toEvent(row: EventRow): PaymentEventRecord {
	return {
		id: row.id,
		attemptId: row.attempt_id,
		fromStatus: row.from_status,
		toStatus: row.to_status,
		source: row.source,
		detail: asObject(row.detail),
		createdAt: asDate(row.created_at),
	};
}

function toSubscription(row: SubscriptionRow): PaymentSubscriptionRecord {
	return {
		id: row.id,
		checkoutId: row.checkout_id,
		initialAttemptId: row.initial_attempt_id,
		merchantAccountKey: row.merchant_account_key,
		marketCode: row.market_code,
		currency: row.currency.trim(),
		currencyExponent: row.currency_exponent,
		amountMinor: row.amount_minor,
		interval: row.interval,
		status: row.status,
		hasAccountId: row.has_account_id === true,
		subscriptionExpDate: row.subscription_exp_date,
		consentAt: asDate(row.consent_at),
		consentVersion: row.consent_version,
		nextChargeAt: asDateOrNull(row.next_charge_at),
		lastChargedAt: asDateOrNull(row.last_charged_at),
		failureCount: row.failure_count,
		lastResponseCode: row.last_response_code,
		cancelledAt: asDateOrNull(row.cancelled_at),
		createdAt: asDate(row.created_at),
		updatedAt: asDate(row.updated_at),
	};
}

/** The `set` fragments a patch contributes. Absent keys contribute nothing. */
function patchAssignments(patch: AttemptPatch, at: Date): SQL[] {
	const sets: SQL[] = [];
	if (patch.approvalCode !== undefined) sets.push(sql`approval_code = ${patch.approvalCode}`);
	if (patch.providerReference !== undefined) sets.push(sql`provider_reference = ${patch.providerReference}`);
	if (patch.providerStatus !== undefined) sets.push(sql`provider_status = ${patch.providerStatus}`);
	if (patch.responseCode !== undefined) sets.push(sql`response_code = ${patch.responseCode}`);
	if (patch.responseMessage !== undefined) sets.push(sql`response_message = ${patch.responseMessage}`);
	if (patch.cardType !== undefined) sets.push(sql`card_type = ${patch.cardType}`);
	if (patch.maskedCard !== undefined) sets.push(sql`masked_card = ${patch.maskedCard}`);
	if (patch.transactionType !== undefined) sets.push(sql`transaction_type = ${patch.transactionType}`);
	if (patch.providerMetadata !== undefined) {
		sets.push(sql`provider_metadata = provider_metadata || ${json(patch.providerMetadata)}::jsonb`);
	}
	if (patch.returnReceivedAt !== undefined) sets.push(sql`return_received_at = ${stampOrNull(patch.returnReceivedAt)}::timestamptz`);
	if (patch.failureReason !== undefined) sets.push(sql`failure_reason = ${patch.failureReason}`);
	if (patch.nextCheckAt !== undefined) sets.push(sql`next_check_at = ${stampOrNull(patch.nextCheckAt)}::timestamptz`);
	if (patch.lastCheckedAt !== undefined) sets.push(sql`last_checked_at = ${stampOrNull(patch.lastCheckedAt)}::timestamptz`);
	if (patch.incrementReconciliationAttempts) sets.push(sql`reconciliation_attempts = reconciliation_attempts + 1`);
	if (patch.releaseLease) sets.push(sql`lease_until = null`, sql`lease_owner = null`);
	sets.push(sql`updated_at = ${stamp(at)}::timestamptz`);
	return sets;
}

/** The moment-of-state column a target status stamps, if any. Earlier stamps are kept. */
function statusStamp(to: PaymentStatus, at: Date): SQL | null {
	switch (to) {
		case 'authorized':
			return sql`authorized_at = coalesce(authorized_at, ${stamp(at)}::timestamptz)`;
		case 'paid':
			return sql`paid_at = coalesce(paid_at, ${stamp(at)}::timestamptz)`;
		case 'declined':
			return sql`declined_at = coalesce(declined_at, ${stamp(at)}::timestamptz)`;
		case 'cancelled':
			return sql`cancelled_at = coalesce(cancelled_at, ${stamp(at)}::timestamptz)`;
		case 'refunded':
		case 'partially_refunded':
			return sql`refunded_at = ${stamp(at)}::timestamptz`;
		default:
			return null;
	}
}

export function postgresPaymentRepository(db: PaymentDatabase): PaymentRepository {
	async function one<T>(statement: SQL): Promise<T | null> {
		const rows = rowsOf<T>(await db.execute(statement));
		return rows[0] ?? null;
	}

	async function findAttempt(id: string): Promise<PaymentAttemptRecord | null> {
		const row = await one<AttemptRow>(sql`select ${ATTEMPT_COLUMNS} from payment_attempts where id = ${id}::uuid`);
		return row === null ? null : toAttempt(row);
	}

	return {
		async createCheckout(draft: CheckoutDraft): Promise<CheckoutClaim> {
			const row = await one<CheckoutRow>(sql`
				with attempted as (
					insert into payment_checkouts (
						idempotency_key, content_hash, merchant_account_key, legal_entity_key, market_code, domain,
						country_iso2, currency, currency_exponent, amount_minor, payment_type,
						pricing_snapshot, cart_lines, customer_snapshot, created_at, updated_at
					) values (
						${draft.idempotencyKey}, ${draft.contentHash}, ${draft.merchantAccountKey}, ${draft.legalEntityKey},
						${draft.marketCode}, ${draft.domain}, ${draft.countryIso2}, ${draft.currency}, ${draft.currencyExponent},
						${draft.amountMinor}, ${draft.paymentType}::payment_type,
						${json(draft.pricingSnapshot)}::jsonb, ${json(draft.cartLines)}::jsonb, ${json(draft.customer)}::jsonb,
						${stamp(draft.at)}::timestamptz, ${stamp(draft.at)}::timestamptz
					)
					on conflict (idempotency_key) do nothing
					returning ${CHECKOUT_COLUMNS}, true as created
				)
				select ${CHECKOUT_COLUMNS}, created from attempted
				union all
				select ${CHECKOUT_COLUMNS}, false as created
				from payment_checkouts
				where idempotency_key = ${draft.idempotencyKey}
				  and not exists (select 1 from attempted)
			`);
			if (row === null) {
				throw new Error('Creating a payment checkout produced no row. The idempotency invariant is broken.');
			}
			return {created: row.created === true, checkout: toCheckout(row)};
		},

		async findCheckout(id) {
			const row = await one<CheckoutRow>(sql`select ${CHECKOUT_COLUMNS} from payment_checkouts where id = ${id}::uuid`);
			return row === null ? null : toCheckout(row);
		},

		async findCheckoutDetail(id) {
			const row = await one<CheckoutRow>(
				sql`select ${CHECKOUT_COLUMNS}, pricing_snapshot, cart_lines, customer_snapshot from payment_checkouts where id = ${id}::uuid`,
			);
			return row === null ? null : toCheckoutDetail(row);
		},

		async markCheckoutPaid(id, paidAt) {
			const row = await one<CheckoutRow>(sql`
				update payment_checkouts
				set status = 'paid'::payment_checkout_status, paid_at = coalesce(paid_at, ${stamp(paidAt)}::timestamptz), updated_at = ${stamp(paidAt)}::timestamptz
				where id = ${id}::uuid and status = 'open'::payment_checkout_status
				returning ${CHECKOUT_COLUMNS}
			`);
			return row === null ? null : toCheckout(row);
		},

		async recordHandoff(id, outcome) {
			const row = await one<CheckoutRow>(sql`
				update payment_checkouts
				set handoff_status = ${outcome.status}::payment_handoff_status,
				    handoff_reason = ${outcome.reason},
				    order_id = coalesce(${outcome.orderId}, order_id),
				    updated_at = now()
				where id = ${id}::uuid
				returning ${CHECKOUT_COLUMNS}
			`);
			return row === null ? null : toCheckout(row);
		},

		async createAttempt(draft: AttemptDraft) {
			const row = await one<AttemptRow>(sql`
				with inserted as (
					insert into payment_attempts (
						checkout_id, environment, merchant_account_key, market_code, domain, corvus_order_number,
						amount_minor, currency, currency_exponent, payment_type, require_complete, status, created_at, updated_at
					) values (
						${draft.checkoutId}::uuid, ${draft.environment}, ${draft.merchantAccountKey}, ${draft.marketCode}, ${draft.domain},
						${draft.corvusOrderNumber}, ${draft.amountMinor}, ${draft.currency}, ${draft.currencyExponent},
						${draft.paymentType}::payment_type, ${draft.requireComplete}, 'created'::payment_status,
						${stamp(draft.at)}::timestamptz, ${stamp(draft.at)}::timestamptz
					)
					returning ${ATTEMPT_COLUMNS}
				), logged as (
					insert into payment_events (attempt_id, from_status, to_status, source, detail, created_at)
					select id, null, 'created'::payment_status, 'checkout'::payment_event_source, '{}'::jsonb, ${stamp(draft.at)}::timestamptz from inserted
				)
				select ${ATTEMPT_COLUMNS} from inserted
			`);
			if (row === null) throw new Error('Creating a payment attempt produced no row.');
			return toAttempt(row);
		},

		findAttempt,

		async findAttemptByOrderNumber(corvusOrderNumber) {
			const row = await one<AttemptRow>(
				sql`select ${ATTEMPT_COLUMNS} from payment_attempts where corvus_order_number = ${corvusOrderNumber}`,
			);
			return row === null ? null : toAttempt(row);
		},

		async attemptsForCheckout(checkoutId) {
			const rows = rowsOf<AttemptRow>(
				await db.execute(
					sql`select ${ATTEMPT_COLUMNS} from payment_attempts where checkout_id = ${checkoutId}::uuid order by created_at desc, id desc`,
				),
			);
			return rows.map(toAttempt);
		},

		async formOf(attemptId) {
			const row = await one<{form_fields: unknown; form_expires_at: Date | string | null}>(
				sql`select form_fields, form_expires_at from payment_attempts where id = ${attemptId}::uuid`,
			);
			if (row === null || row.form_fields === null || row.form_fields === undefined) return null;
			const fields = asObject(row.form_fields);
			const out: Record<string, string> = {};
			for (const [name, value] of Object.entries(fields)) {
				if (typeof value === 'string') out[name] = value;
			}
			return {fields: Object.freeze(out), expiresAt: asDateOrNull(row.form_expires_at)};
		},

		async storeForm(attemptId, form) {
			await db.execute(sql`
				update payment_attempts
				set form_fields = ${json(form.fields)}::jsonb, form_expires_at = ${stampOrNull(form.expiresAt)}::timestamptz, updated_at = now()
				where id = ${attemptId}::uuid
			`);
		},

		async transition(request: TransitionRequest) {
			// Refused before any SQL runs: an illegal move is a programming error, not a race.
			assertTransition(request.from, request.to);
			const sets: SQL[] = [sql`status = ${request.to}::payment_status`, ...patchAssignments(request.patch ?? {}, request.at)];
			const moment = statusStamp(request.to, request.at);
			if (moment !== null) sets.push(moment);

			const row = await one<AttemptRow>(sql`
				with moved as (
					update payment_attempts
					set ${sql.join(sets, sql`, `)}
					where id = ${request.attemptId}::uuid
					  and status = ${request.from}::payment_status
					returning ${ATTEMPT_COLUMNS}
				), logged as (
					insert into payment_events (attempt_id, from_status, to_status, source, detail, created_at)
					select id, ${request.from}::payment_status, ${request.to}::payment_status,
					       ${request.source}::payment_event_source, ${json(request.detail ?? {})}::jsonb, ${stamp(request.at)}::timestamptz
					from moved
				)
				select ${ATTEMPT_COLUMNS} from moved
			`);
			return row === null ? null : toAttempt(row);
		},

		async recordEvent(event: EventDraft) {
			await db.execute(sql`
				insert into payment_events (attempt_id, from_status, to_status, source, detail, created_at)
				values (
					${event.attemptId}::uuid, ${event.fromStatus}::payment_status, ${event.toStatus}::payment_status,
					${event.source}::payment_event_source, ${json(event.detail ?? {})}::jsonb, ${stamp(event.at)}::timestamptz
				)
			`);
		},

		async markCancelSignalled(attemptId, at) {
			await db.execute(sql`
				update payment_attempts
				set cancel_signalled_at = coalesce(cancel_signalled_at, ${stamp(at)}::timestamptz), updated_at = ${stamp(at)}::timestamptz
				where id = ${attemptId}::uuid
			`);
		},

		async eventsFor(attemptId) {
			const rows = rowsOf<EventRow>(
				await db.execute(
					sql`select id, attempt_id, from_status, to_status, source, detail, created_at from payment_events where attempt_id = ${attemptId}::uuid order by sequence asc`,
				),
			);
			return rows.map(toEvent);
		},

		async claimDue(request: ClaimDueRequest) {
			if (request.statuses.length === 0 || request.limit <= 0) return [];
			const leaseUntil = new Date(request.now.getTime() + request.leaseSeconds * 1000);
			const statuses = sql.join(
				request.statuses.map(status => sql`${status}::payment_status`),
				sql`, `,
			);
			const rows = rowsOf<AttemptRow>(
				await db.execute(sql`
					update payment_attempts
					set lease_until = ${stamp(leaseUntil)}::timestamptz, lease_owner = ${request.owner}, updated_at = ${stamp(request.now)}::timestamptz
					where id in (
						select id from payment_attempts
						where status in (${statuses})
						  and next_check_at is not null
						  and next_check_at <= ${stamp(request.now)}::timestamptz
						  and (lease_until is null or lease_until < ${stamp(request.now)}::timestamptz)
						order by next_check_at asc
						limit ${request.limit}
						for update skip locked
					)
					returning ${ATTEMPT_COLUMNS}
				`),
			);
			return rows.map(toAttempt);
		},

		async reschedule(attemptId, next) {
			await db.execute(sql`
				update payment_attempts
				set next_check_at = ${stampOrNull(next.nextCheckAt)}::timestamptz,
				    last_checked_at = ${stamp(next.lastCheckedAt)}::timestamptz,
				    reconciliation_attempts = reconciliation_attempts + ${next.incrementAttempts ? 1 : 0},
				    failure_reason = ${next.failureReason === undefined ? sql`failure_reason` : next.failureReason},
				    lease_until = null,
				    lease_owner = null,
				    updated_at = ${stamp(next.lastCheckedAt)}::timestamptz
				where id = ${attemptId}::uuid
			`);
		},

		async requeueParked(input) {
			if (input.statuses.length === 0) return 0;
			const statuses = sql.join(
				input.statuses.map(status => sql`${status}::payment_status`),
				sql`, `,
			);
			const rows = rowsOf<{id: string}>(
				await db.execute(sql`
					update payment_attempts
					set next_check_at = ${stamp(input.at)}::timestamptz,
					    reconciliation_attempts = 0,
					    failure_reason = null,
					    lease_until = null,
					    lease_owner = null,
					    updated_at = ${stamp(input.at)}::timestamptz
					where status in (${statuses})
					  and next_check_at is null
					  and failure_reason = ${input.reason}
					returning id
				`),
			);
			return rows.length;
		},

		async createSubscription(draft: SubscriptionDraft) {
			const row = await one<SubscriptionRow>(sql`
				with inserted as (
					insert into payment_subscriptions (
						checkout_id, initial_attempt_id, merchant_account_key, market_code, currency, currency_exponent,
						amount_minor, consent_at, consent_version
					) values (
						${draft.checkoutId}::uuid, ${draft.initialAttemptId}::uuid, ${draft.merchantAccountKey}, ${draft.marketCode},
						${draft.currency}, ${draft.currencyExponent}, ${draft.amountMinor},
						${stamp(draft.consentAt)}::timestamptz, ${draft.consentVersion}
					)
					returning *
				)
				select ${SUBSCRIPTION_COLUMNS} from inserted
			`);
			if (row === null) throw new Error('Creating a payment subscription produced no row.');
			return toSubscription(row);
		},

		async findSubscriptionByCheckout(checkoutId) {
			const row = await one<SubscriptionRow>(
				sql`select ${SUBSCRIPTION_COLUMNS} from payment_subscriptions where checkout_id = ${checkoutId}::uuid order by created_at desc limit 1`,
			);
			return row === null ? null : toSubscription(row);
		},

		async storeSubscriptionCredential(id, input) {
			await db.execute(sql`
				update payment_subscriptions
				set account_id_ciphertext = ${input.accountIdCiphertext},
				    subscription_exp_date = coalesce(${input.subscriptionExpDate}::date, subscription_exp_date),
				    updated_at = ${stamp(input.at)}::timestamptz
				where id = ${id}::uuid
			`);
		},

		async activateSubscription(id, input) {
			const row = await one<SubscriptionRow>(sql`
				with moved as (
					update payment_subscriptions
					set status = 'active'::payment_subscription_status,
					    next_charge_at = ${stamp(input.nextChargeAt)}::timestamptz,
					    last_charged_at = ${stamp(input.activatedAt)}::timestamptz,
					    updated_at = ${stamp(input.activatedAt)}::timestamptz
					where id = ${id}::uuid
					  and status = 'pending_initial'::payment_subscription_status
					  and account_id_ciphertext is not null
					returning *
				)
				select ${SUBSCRIPTION_COLUMNS} from moved
			`);
			return row === null ? null : toSubscription(row);
		},
	};
}
