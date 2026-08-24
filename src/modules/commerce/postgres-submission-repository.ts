import type {SQL} from 'drizzle-orm';
import {sql} from 'drizzle-orm';

import type {PaymentMethod} from '@/modules/markets';

import type {IntakeChannel} from './channels';
import type {SubmissionState} from './intake';
import type {OrderSource} from './order';
import type {ResolutionFailureOrigin} from './resolution';
import type {
	OrderSubmissionDraft,
	OrderSubmissionRepository,
	SubmissionClaim,
	SubmissionResolutionUpdate,
} from './submission-repository';
import {initialFailureOriginFor, initialStateFor} from './submission-repository';
import type {IngressType, OrderSubmissionRecord, SubmissionFailureCode} from './submissions';
import {submissionFailureOriginOf} from './submissions';

/**
 * The Postgres implementation of the durable-submission boundary.
 *
 * ## `claim` is one statement
 *
 * ```sql
 * with attempted as (
 *   insert into order_submissions (…) values (…)
 *   on conflict (source, source_reference) do nothing
 *   returning …, true as created
 * )
 * select … from attempted
 * union all
 * select …, false from order_submissions
 * where idempotency_key = $1 and not exists (select 1 from attempted)
 * ```
 *
 * One statement, so one snapshot, so no window between "is it there" and "put it there".
 * The alternative — `SELECT`, then `INSERT` if absent — is the race two simultaneous
 * submissions of the same order actually take, and it ends in two rows and, eventually, two
 * parcels.
 *
 * The `union all` arm is what makes the loser's answer correct rather than merely
 * unharmful. `ON CONFLICT DO NOTHING` blocks while a conflicting insert is still
 * uncommitted and returns no row once it commits, so by the time the second arm runs, the
 * winner's row is visible to it. The loser therefore reads the winner's identity instead of
 * an empty result it would have to poll for.
 *
 * No explicit transaction wraps it, and that is not an omission: a single statement is
 * already atomic, and wrapping a `SELECT`-then-`INSERT` in `READ COMMITTED` would not have
 * made it safe anyway. The same applies to `recordResolution`, which is one conditional
 * `UPDATE`.
 *
 * ## No provider is reachable from here
 *
 * This file imports Drizzle's `sql` tag and nothing else. No `fetch`, no credential
 * resolution, no OMS client — see docs/architecture/12-order-intake-boundary.md §N.
 */

/**
 * The minimum this repository needs from a database handle.
 *
 * Structural, matching `./postgres-repository.ts`: production runs node-postgres and the
 * tests run PGlite, and one implementation covering both is what makes the tested code the
 * code that ships.
 */
export type SubmissionDatabase = {
	execute(query: SQL): Promise<unknown>;
};

type SubmissionRow = {
	id: string;
	source: OrderSource;
	source_reference: string;
	idempotency_key: string;
	content_hash: string;
	ingress_type: IngressType;
	trusted_channel: IntakeChannel;
	credential_identity: string | null;
	trusted_domain: string | null;
	trusted_market_scope: string[] | null;
	reported_domain_origin: string | null;
	payload_version: string;
	state: SubmissionState;
	failure_code: string | null;
	failure_origin: ResolutionFailureOrigin | null;
	commercial_commitment: boolean;
	country_iso2: string | null;
	market_id: string | null;
	market_country_id: string | null;
	market_code: string | null;
	currency: string | null;
	payment_method: PaymentMethod | null;
	canonical_order_id: string | null;
	received_at: Date | string;
	resolved_at: Date | string | null;
	created?: boolean;
};

/**
 * The columns a record is built from.
 *
 * Deliberately not `select *`: the payload columns hold the customer's name, address and
 * phone, and the cheapest way to guarantee they never reach a log or a response is for
 * application code never to hold them. An operator screen that needs them will ask for them
 * explicitly, and that call will be the one place PII leaves this table.
 */
const RECORD_COLUMNS = sql`
	id, source, source_reference, idempotency_key, content_hash,
	ingress_type, trusted_channel, credential_identity, trusted_domain, trusted_market_scope,
	reported_domain_origin, payload_version,
	state, failure_code, failure_origin, commercial_commitment,
	country_iso2, market_id, market_country_id, market_code, currency, payment_method,
	canonical_order_id, received_at, resolved_at
`;

function rowsOf(result: unknown): SubmissionRow[] {
	if (Array.isArray(result)) return result as SubmissionRow[];
	if (typeof result === 'object' && result !== null && 'rows' in result) {
		return (result as {rows: SubmissionRow[]}).rows;
	}
	return [];
}

function asDate(value: Date | string): Date {
	return value instanceof Date ? value : new Date(value);
}

function toRecord(row: SubmissionRow): OrderSubmissionRecord {
	return {
		id: row.id,
		source: row.source,
		sourceReference: row.source_reference,
		idempotencyKey: row.idempotency_key,
		contentHash: row.content_hash,
		ingressType: row.ingress_type,
		trustedChannel: row.trusted_channel,
		credentialIdentity: row.credential_identity,
		trustedDomain: row.trusted_domain,
		trustedMarketScope: row.trusted_market_scope,
		reportedDomainOrigin: row.reported_domain_origin,
		payloadVersion: row.payload_version,
		state: row.state,
		failureCode: row.failure_code as SubmissionFailureCode | null,
		failureOrigin: row.failure_origin,
		commercialCommitment: row.commercial_commitment,
		// `char(2)`/`char(3)` are blank-padded; a padded country code reaching a comparison
		// is the kind of bug that reads as "the market disappeared".
		countryIso2: row.country_iso2 === null ? null : row.country_iso2.trim(),
		marketId: row.market_id,
		marketCountryId: row.market_country_id,
		marketCode: row.market_code,
		currency: row.currency === null ? null : row.currency.trim(),
		paymentMethod: row.payment_method,
		canonicalOrderId: row.canonical_order_id,
		receivedAt: asDate(row.received_at),
		resolvedAt: row.resolved_at === null ? null : asDate(row.resolved_at),
	};
}

/**
 * A `text[]` literal, or null.
 *
 * Built rather than passed as a driver parameter because node-postgres and PGlite do not
 * agree on how a JavaScript array binds to `text[]`, and a repository that behaves
 * differently under test than in production is worse than one that is explicit. The
 * alphabet check is what makes building it safe: market codes are a closed set of
 * identifiers, so anything outside `[A-Za-z0-9_]` is a bug rather than a value to escape.
 */
function marketScopeLiteral(scope: readonly string[] | null | undefined): string | null {
	if (scope === null || scope === undefined) return null;

	for (const code of scope) {
		if (!/^[A-Za-z0-9_]{1,40}$/.test(code)) {
			throw new Error('A trusted market scope entry is not an identifier. Refusing to build an array literal.');
		}
	}

	return `{${scope.join(',')}}`;
}

/** JSON for a `jsonb` column, or null. */
function jsonOrNull(value: unknown): string | null {
	if (value === null || value === undefined) return null;
	return JSON.stringify(value);
}

export function postgresOrderSubmissionRepository(db: SubmissionDatabase): OrderSubmissionRepository {
	async function findByIdempotencyKey(idempotencyKey: string): Promise<OrderSubmissionRecord | null> {
		const rows = rowsOf(
			await db.execute(sql`select ${RECORD_COLUMNS} from order_submissions where idempotency_key = ${idempotencyKey}`),
		);
		const row = rows[0];
		return row === undefined ? null : toRecord(row);
	}

	return {
		async claim(draft: OrderSubmissionDraft): Promise<SubmissionClaim> {
			const state = initialStateFor(draft);
			const failureOrigin = initialFailureOriginFor(draft);
			const isTerminal = state !== 'submission_received';

			const rows = rowsOf(
				await db.execute(sql`
					with attempted as (
						insert into order_submissions (
							source, source_reference, idempotency_key, content_hash,
							ingress_type, trusted_channel, credential_identity, trusted_domain, trusted_market_scope,
							reported_domain_origin, payload_version, received_payload, normalized_submission,
							state, failure_code, failure_origin, commercial_commitment, resolved_at
						) values (
							${draft.source}, ${draft.sourceReference}, ${draft.idempotencyKey}, ${draft.contentHash},
							${draft.ingressType}, ${draft.trustedChannel}, ${draft.credentialIdentity},
							${draft.trustedDomain}, ${marketScopeLiteral(draft.trustedMarketScope)}::text[],
							${draft.reportedDomainOrigin}, ${draft.payloadVersion},
							${jsonOrNull(draft.receivedPayload)}::jsonb, ${jsonOrNull(draft.normalizedSubmission)}::jsonb,
							${state}::order_submission_state, ${draft.initialFailure},
							${failureOrigin}::submission_failure_origin,
							false, ${isTerminal ? sql`now()` : sql`null`}
						)
						on conflict (source, source_reference) do nothing
						returning ${RECORD_COLUMNS}, true as created
					)
					select ${RECORD_COLUMNS}, created from attempted
					union all
					select ${RECORD_COLUMNS}, false as created
					from order_submissions
					where idempotency_key = ${draft.idempotencyKey}
					  and not exists (select 1 from attempted)
				`),
			);

			const row = rows[0];
			if (row === undefined) {
				// Unreachable by construction: either the insert produced a row or the conflicting
				// one is visible. A throw here means the invariant broke, and silently returning
				// nothing would turn that into a lost order.
				throw new Error('Claiming an order submission produced no row. The idempotency invariant is broken.');
			}

			return {created: row.created === true, record: toRecord(row)};
		},

		async recordResolution(update: SubmissionResolutionUpdate): Promise<OrderSubmissionRecord | null> {
			const rows = rowsOf(
				await db.execute(sql`
					update order_submissions set
						state = ${update.state}::order_submission_state,
						failure_code = ${update.failureCode},
						-- Derived from the code rather than taken from the caller, so the stored pair
						-- cannot disagree. The database checks that both are present or both absent.
						failure_origin = ${
							update.failureCode === null ? null : submissionFailureOriginOf(update.failureCode)
						}::submission_failure_origin,
						commercial_commitment = ${update.commercialCommitment},
						country_iso2 = ${update.countryIso2},
						market_id = ${update.marketId}::uuid,
						market_country_id = ${update.marketCountryId}::uuid,
						market_code = ${update.marketCode},
						currency = ${update.currency},
						payment_method = ${update.paymentMethod}::payment_method,
						commercial_resolution_snapshot = ${jsonOrNull(update.commercialResolutionSnapshot)}::jsonb,
						resolved_at = now(),
						updated_at = now()
					where id = ${update.id}::uuid
					  and state = 'submission_received'
					returning ${RECORD_COLUMNS}
				`),
			);

			const row = rows[0];
			return row === undefined ? null : toRecord(row);
		},

		findByIdempotencyKey,
	};
}
