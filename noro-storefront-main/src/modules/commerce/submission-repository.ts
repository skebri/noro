import type {PaymentMethod} from '@/modules/markets';

import type {IntakeChannel} from './channels';
import type {SubmissionState} from './intake';
import type {OrderSource} from './order';
import type {ResolutionFailureOrigin} from './resolution';
import type {IngressType, OrderSubmissionRecord, SubmissionFailureCode} from './submissions';
import {submissionFailureOriginOf} from './submissions';

/**
 * The durable-submission boundary.
 *
 * Three operations, and the shape of them is the idempotency design rather than an
 * implementation detail:
 *
 * ```text
 * claim()               write-or-find, atomically. Never select-then-insert.
 * recordResolution()    complete a claimed submission, once.
 * findByIdempotencyKey() read an existing identity.
 * ```
 *
 * ## Why `claim` and not `create`
 *
 * A `create` that throws on a duplicate makes every caller write the same recovery, and the
 * obvious recovery — check first, then insert — is precisely the race this table exists to
 * close. Two simultaneous submissions of one order both find nothing and both insert, and
 * the customer gets two parcels. So the operation is "claim this identity, and tell me
 * whether I am the one who created it", which the database can answer in a single statement
 * and no caller can get wrong.
 *
 * ## Why resolution is a separate write
 *
 * Receipt must survive a failure to resolve. If the insert and the disposition were one
 * transaction, a crash, a bug or a database error during resolution would roll the receipt
 * back too — and §17's whole point is that Noro's own incomplete configuration must never be
 * what loses a customer's order. Two writes mean the worst case is a row sitting in
 * `submission_received`: honest, recoverable, and completed by the next retry rather than
 * lost.
 */

export type OrderSubmissionDraft = {
	readonly source: OrderSource;
	readonly sourceReference: string;
	readonly idempotencyKey: string;
	readonly contentHash: string;

	readonly ingressType: IngressType;
	readonly trustedChannel: IntakeChannel;
	readonly credentialIdentity: string | null;
	readonly trustedDomain: string | null;
	readonly trustedMarketScope: readonly string[] | null;
	readonly reportedDomainOrigin: string | null;

	readonly payloadVersion: string;
	readonly receivedPayload: unknown;
	/** Null only where validation refused the body and there was nothing valid to normalise. */
	readonly normalizedSubmission: unknown;

	/**
	 * A failure known before resolution could run.
	 *
	 * Only `invalid_submission_schema` uses it today. Such a submission is written straight
	 * into its terminal state: there is nothing to resolve, so passing through
	 * `submission_received` would record a moment that never existed.
	 */
	readonly initialFailure: SubmissionFailureCode | null;
};

export type SubmissionClaim = {
	/** True when this call is the one that created the row. False for every subsequent attempt. */
	readonly created: boolean;
	readonly record: OrderSubmissionRecord;
};

/** What resolution decided, in the shape the row records it. */
export type SubmissionResolutionUpdate = {
	readonly id: string;
	readonly state: SubmissionState;
	readonly failureCode: SubmissionFailureCode | null;
	readonly commercialCommitment: boolean;

	readonly countryIso2: string | null;
	readonly marketId: string | null;
	readonly marketCountryId: string | null;
	readonly marketCode: string | null;
	readonly currency: string | null;
	readonly paymentMethod: PaymentMethod | null;
	/** Diagnostics and resolved configuration. Never a credentials pointer, never PII. */
	readonly commercialResolutionSnapshot: unknown;
};

export interface OrderSubmissionRepository {
	/**
	 * Records this submission, or returns the one already recorded under its identity.
	 *
	 * Atomic. A conforming implementation must not be able to produce two rows for one
	 * `(source, sourceReference)` under concurrency.
	 */
	claim(draft: OrderSubmissionDraft): Promise<SubmissionClaim>;

	/**
	 * Completes a submission that is still `submission_received`.
	 *
	 * Returns null when it is not — another attempt resolved it first. Null is a normal
	 * outcome under a concurrent retry, not an error: the caller re-reads and returns
	 * whatever the winner recorded, so both callers answer the same thing.
	 */
	recordResolution(update: SubmissionResolutionUpdate): Promise<OrderSubmissionRecord | null>;

	findByIdempotencyKey(idempotencyKey: string): Promise<OrderSubmissionRecord | null>;
}

/** The state a draft lands in. Derived, so no caller can record an inconsistent pair. */
export function initialStateFor(draft: OrderSubmissionDraft): SubmissionState {
	if (draft.initialFailure === null) return 'submission_received';
	return submissionFailureOriginOf(draft.initialFailure) === 'configuration'
		? 'needs_operator'
		: 'submission_rejected';
}

export function initialFailureOriginFor(draft: OrderSubmissionDraft): ResolutionFailureOrigin | null {
	return draft.initialFailure === null ? null : submissionFailureOriginOf(draft.initialFailure);
}

/**
 * An in-memory repository, for tests of everything above the database.
 *
 * Enforces the same uniqueness and the same one-way transition, because a fake that is more
 * permissive than Postgres produces a suite that passes and a production that does not. It
 * is not, and cannot be, evidence that the *database* enforces them — `tests/order-submissions.test.ts`
 * runs the same invariants against real Postgres for that.
 */
export function inMemoryOrderSubmissionRepository(options: {now?: () => Date} = {}): OrderSubmissionRepository {
	const now = options.now ?? (() => new Date());
	const byIdempotencyKey = new Map<string, OrderSubmissionRecord>();
	let sequence = 0;

	return {
		claim(draft) {
			const existing = byIdempotencyKey.get(draft.idempotencyKey);
			if (existing !== undefined) return Promise.resolve({created: false, record: existing});

			const state = initialStateFor(draft);
			sequence += 1;
			const record: OrderSubmissionRecord = {
				id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
				source: draft.source,
				sourceReference: draft.sourceReference,
				idempotencyKey: draft.idempotencyKey,
				contentHash: draft.contentHash,
				ingressType: draft.ingressType,
				trustedChannel: draft.trustedChannel,
				credentialIdentity: draft.credentialIdentity,
				trustedDomain: draft.trustedDomain,
				trustedMarketScope: draft.trustedMarketScope,
				reportedDomainOrigin: draft.reportedDomainOrigin,
				payloadVersion: draft.payloadVersion,
				state,
				failureCode: draft.initialFailure,
				failureOrigin: initialFailureOriginFor(draft),
				commercialCommitment: false,
				countryIso2: null,
				marketId: null,
				marketCountryId: null,
				marketCode: null,
				currency: null,
				paymentMethod: null,
				canonicalOrderId: null,
				receivedAt: now(),
				resolvedAt: state === 'submission_received' ? null : now(),
			};

			byIdempotencyKey.set(draft.idempotencyKey, record);
			return Promise.resolve({created: true, record});
		},

		recordResolution(update) {
			for (const [key, record] of byIdempotencyKey) {
				if (record.id !== update.id) continue;
				// One-way, exactly as the conditional UPDATE in Postgres is.
				if (record.state !== 'submission_received') return Promise.resolve(null);

				const resolved: OrderSubmissionRecord = {
					...record,
					state: update.state,
					failureCode: update.failureCode,
					failureOrigin: update.failureCode === null ? null : submissionFailureOriginOf(update.failureCode),
					commercialCommitment: update.commercialCommitment,
					countryIso2: update.countryIso2,
					marketId: update.marketId,
					marketCountryId: update.marketCountryId,
					marketCode: update.marketCode,
					currency: update.currency,
					paymentMethod: update.paymentMethod,
					resolvedAt: now(),
				};
				byIdempotencyKey.set(key, resolved);
				return Promise.resolve(resolved);
			}
			return Promise.resolve(null);
		},

		findByIdempotencyKey(idempotencyKey) {
			return Promise.resolve(byIdempotencyKey.get(idempotencyKey) ?? null);
		},
	};
}
