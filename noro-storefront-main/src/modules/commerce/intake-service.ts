import type {ZodIssue} from 'zod';

import type {IntakeChannel} from './channels';
import type {AuthenticatedIntakeContext} from './ingress';
import {isServerIssuedIntakeContext} from './ingress';
import type {SubmissionState} from './intake';
import {submissionDispositionFor} from './intake';
import type {OrderSource, OrderSubmission} from './order';
import {idempotencyKeyFor, orderSubmission} from './order';
import type {CommercialConfigRepository} from './repository';
import type {
	CommercialRequirements,
	CommercialResolutionOutcome,
	ResolutionFailureOrigin,
} from './resolution';
import {resolveCommercialContext} from './resolution';
import type {OrderSubmissionDraft, OrderSubmissionRepository} from './submission-repository';
import type {IngressType, OrderSubmissionRecord, SubmissionFailureCode} from './submissions';
import {
	extractSubmissionIdentity,
	rejectedBodyContentHash,
	SUBMISSION_PAYLOAD_VERSION,
	submissionContentHash,
	submissionFailureOriginOf,
} from './submissions';

/**
 * The shared order intake service.
 *
 * One function, beneath every transport. HTTP, a Shopify webhook, an internal call, an
 * admin action and a migration all reach commerce through it, so the rules about what
 * happens to a customer's order are written once instead of once per ingress.
 *
 * ```text
 * AuthenticatedIntakeContext + unvalidated body
 *          │
 *          ├─ 1. is the context server-issued?        no ──► untrusted_context   (a bug, not a request)
 *          ├─ 2. is there a submission identity?      no ──► unidentifiable      (nothing to be idempotent about)
 *          ├─ 3. strict validation
 *          ├─ 4. semantic fingerprint
 *          ├─ 5. claim the identity  ── atomic ──►    durable row exists from here on
 *          │        ├─ already claimed, same content  ──► replay
 *          │        └─ already claimed, different     ──► idempotency_conflict
 *          ├─ 6. commercial resolution
 *          ├─ 7. disposition
 *          └─ 8. record it
 *                     ▼
 *       order_accepted │ needs_operator │ submission_rejected
 *                     ▼
 *                    STOP
 * ```
 *
 * ## Where it stops
 *
 * At the disposition. Nothing here dispatches, creates a shipment, resolves a credential or
 * calls a provider — there is no `fetch` in this file's import graph at all. An
 * `order_accepted` submission is an order Noro has taken responsibility for and has not yet
 * done anything about, which is the correct end state while pricing authority and canonical
 * order ownership are unresolved.
 *
 * ## The order of operations is the safety property
 *
 * Claim before resolve. The customer's data is durable before Noro asks itself any question
 * it might not be able to answer, so an incomplete price list, an unverified VAT position or
 * a database error during resolution cannot be what loses the order. That is §17 expressed
 * as control flow rather than as a rule somebody has to remember.
 */

// ── What intake asks resolution for ──────────────────────────────────────────────

/**
 * The requirements intake places on commercial resolution. **An explicit decision, not a
 * default.**
 *
 * | Requirement | Value | Why |
 * | --- | --- | --- |
 * | `pricing` | **true** | An order Noro accepts is an order Noro can price. Without a price list there is no total and nothing to tell a courier to collect, so accepting one would record precisely the invisible false acceptance the lifecycle exists to prevent. |
 * | `tax` | **true** | A null VAT rate means nobody has established Noro's fiscal position, not that the sale is tax-free. Accepting a sale whose tax treatment is unknown is a decision no code should make silently. |
 * | `omsRoute` | **false** | Intake terminates before fulfilment. Whether a courier is configured is a fulfilment-readiness question, and the standing business rule is that fulfilment readiness never blocks revenue — the same reason stock does not. |
 *
 * **Consequence today, stated plainly:** every live membership has a null price list, so
 * every submission that reaches resolution is held as `needs_operator` with
 * `price_list_unavailable`. That is the honest current state of Noro's configuration, and it
 * is why this endpoint is dark. It is not a bug in intake and must not be "fixed" by
 * inventing a price.
 *
 * `explicitMarket` and `allowNonLiveMarkets` are deliberately never passed. Intake derives a
 * market from the trusted context and the destination country; it does not let any caller
 * dictate one, and it cannot reach a market that is not open for business — so `EU` is
 * unreachable through this boundary even from an `admin` context.
 */
export const INTAKE_COMMERCIAL_REQUIREMENTS: CommercialRequirements = Object.freeze({
	pricing: true,
	tax: true,
	omsRoute: false,
});

// ── Diagnostics ──────────────────────────────────────────────────────────────────

export const SUBMISSION_METRICS = {
	submission_received: 'submission_received_count',
	order_accepted: 'order_accepted_count',
	needs_operator: 'needs_operator_count',
	submission_rejected: 'submission_rejected_count',
} as const satisfies Record<SubmissionState, string>;

/**
 * What intake reports about one submission.
 *
 * **Contains no customer data, by construction rather than by redaction.** Every field is an
 * identifier Noro minted, a code from a closed vocabulary, or a boolean. Two absences are
 * deliberate and worth naming:
 *
 * - **`sourceReference` is not here.** It is a business identifier, and it is also a string a
 *   third party chose. A landing page that used a phone number as its reference would put
 *   one in every log line. `submissionId` is Noro's own identifier and correlates just as
 *   well.
 * - **Nothing from the payload is here.** Not the country text, not the address, not a
 *   truncated version of either. `countryIso2` is the *normalised* code, which is a
 *   two-letter value from a closed set.
 *
 * `src/server/logging.ts` would redact most of this anyway. Relying on that would be relying
 * on a deny-list to catch a field nobody thought about.
 */
export type IntakeDiagnostics = {
	readonly event: 'order_submission';
	readonly metric: (typeof SUBMISSION_METRICS)[SubmissionState];
	readonly submissionId: string;
	readonly source: OrderSource;
	readonly channel: IntakeChannel;
	readonly ingressType: IngressType;
	/** A key id or shop domain. Public by design; never a secret. */
	readonly credentialIdentity: string | null;
	readonly trustedDomain: string | null;
	readonly state: SubmissionState;
	readonly failureCode: SubmissionFailureCode | null;
	readonly failureOrigin: ResolutionFailureOrigin | null;
	readonly commercialCommitment: boolean;
	readonly countryIso2: string | null;
	readonly marketCode: string | null;
	/** Which trusted signal chose the market scope. The answer to "why this market". */
	readonly marketSource: string | null;
	readonly paymentMethod: string | null;
	/** True when this identity had already been recorded. */
	readonly replay: boolean;
	readonly durationMs: number;
};

export type IntakeDiagnosticsSink = (diagnostics: IntakeDiagnostics) => void;

// ── Input and output ─────────────────────────────────────────────────────────────

export type OrderIntakeDependencies = {
	readonly submissions: OrderSubmissionRepository;
	readonly commercialConfig: CommercialConfigRepository;
	readonly diagnostics?: IntakeDiagnosticsSink;
	/** Reports an infrastructure failure. Receives no submission content. */
	readonly onPersistenceError?: (stage: 'claim' | 'resolve', error: unknown) => void;
	readonly clock?: () => number;
};

export type OrderIntakeRequest = {
	/** Produced by an ingress adapter. A body-derived object is refused at runtime. */
	readonly context: AuthenticatedIntakeContext;
	/** The body after JSON parsing and before anything else. */
	readonly body: unknown;
};

/**
 * A validation problem, in a form safe to return to a caller.
 *
 * Path, code and — for the case that matters most — the offending key names. Never a
 * submitted **value**: a message quoting what was rejected would put an address or a phone
 * number into an HTTP response and into whatever the caller logs.
 *
 * `unrecognized_keys` carries its keys because that is the failure a legacy landing page
 * most needs to see. A page that has been sending `unit_price` for a year has to be told
 * which field was refused, or the `.strict()` contract communicates nothing.
 */
export type SubmissionIssue = {
	readonly path: string;
	readonly code: string;
	readonly keys?: readonly string[];
};

export type OrderIntakeResult =
	| {
			/** The context was not produced by an ingress adapter. A programming error. */
			readonly outcome: 'untrusted_context';
	  }
	| {
			/** No `source`/`sourceReference` pair, so no identity and nothing to store idempotently. */
			readonly outcome: 'unidentifiable';
	  }
	| {
			readonly outcome: 'recorded';
			readonly record: OrderSubmissionRecord;
			/** True when this identity had already been recorded before this request. */
			readonly replay: boolean;
			readonly issues: readonly SubmissionIssue[];
	  }
	| {
			/** The identity exists and this body means something different. */
			readonly outcome: 'idempotency_conflict';
			readonly record: OrderSubmissionRecord;
	  }
	| {
			/** Nothing was stored. The caller must retry; this is the one case data would be lost. */
			readonly outcome: 'persistence_unavailable';
	  };

// ── Helpers ──────────────────────────────────────────────────────────────────────

function toIssues(issues: readonly ZodIssue[]): SubmissionIssue[] {
	return issues.slice(0, 50).map(issue => {
		const path = issue.path.length === 0 ? '(root)' : issue.path.join('.');
		return issue.code === 'unrecognized_keys'
			? {path, code: issue.code, keys: issue.keys}
			: {path, code: issue.code};
	});
}

/**
 * The reported origin out of a body that may not be valid.
 *
 * Read defensively and used for attribution only. It is never trusted scope — that comes
 * from the context — and it is bounded so a refused body cannot write an unbounded string.
 */
function readReportedDomainOrigin(body: unknown): string | null {
	if (typeof body !== 'object' || body === null) return null;
	const attribution = (body as {attribution?: unknown}).attribution;
	if (typeof attribution !== 'object' || attribution === null) return null;
	const origin = (attribution as {domainOrigin?: unknown}).domainOrigin;
	if (typeof origin !== 'string') return null;
	const trimmed = origin.trim();
	return trimmed === '' ? null : trimmed.slice(0, 253);
}

/**
 * What resolution decided, in a form that is safe to keep forever.
 *
 * Carries the diagnostics — which the resolver already guarantees are free of personal data
 * and secrets — plus the resolved configuration. Deliberately **not** the OMS route's
 * `credentialsReference`: a submission has no reason to know where an OMS secret is kept,
 * and the pointer existing in exactly one table is what makes §26 easy to keep true.
 */
function resolutionSnapshot(outcome: CommercialResolutionOutcome): unknown {
	const base = {requires: INTAKE_COMMERCIAL_REQUIREMENTS, diagnostics: outcome.diagnostics};

	if (outcome.outcome === 'failed') {
		return {...base, resolved: null, failure: outcome.failure};
	}

	const {resolution} = outcome;
	return {
		...base,
		failure: null,
		resolved: {
			marketCode: resolution.marketCode,
			countryIso2: resolution.countryIso2,
			currency: resolution.currency,
			currencyExponent: resolution.currencyExponent,
			paymentMethod: resolution.paymentMethod,
			offeredPaymentMethods: resolution.offeredPaymentMethods,
			// Null stays null. Neither is ever converted, defaulted or inferred.
			vatRateBp: resolution.vatRateBp,
			priceList: resolution.priceList,
			availabilityPolicy: resolution.availabilityPolicy,
			commercialStatus: resolution.commercialStatus,
			omsRoute:
				resolution.omsRoute === null
					? null
					: {
							provider: resolution.omsRoute.provider,
							providerAccount: resolution.omsRoute.providerAccount,
							fulfilmentType: resolution.omsRoute.fulfilmentType,
							priority: resolution.omsRoute.priority,
							integrationStatus: resolution.omsRoute.integrationStatus,
						},
		},
	};
}

// ── The service ──────────────────────────────────────────────────────────────────

/**
 * Receives one order submission, stores it, and decides what Noro may claim about it.
 *
 * Returns an outcome rather than throwing. A country Noro does not serve, a price list
 * nobody has configured and a landing page sending a forbidden field are all ordinary
 * business events that belong on a record, and an exception thrown through intake loses both
 * the record and the reason.
 */
export async function processOrderSubmission(
	deps: OrderIntakeDependencies,
	request: OrderIntakeRequest,
): Promise<OrderIntakeResult> {
	const clock = deps.clock ?? (() => Date.now());
	const startedAt = clock();

	// 1. The context must have come from an ingress adapter. A cast gets past the compiler;
	//    it does not get past this. Everything below trusts `context.channel` completely, so
	//    this line is what that trust rests on.
	if (!isServerIssuedIntakeContext(request.context)) {
		return {outcome: 'untrusted_context'};
	}
	const context = request.context;

	// 2. Identity before validation. With one, a refused submission is still storable and
	//    still idempotent; without one there is nothing to store it under.
	const identity = extractSubmissionIdentity(request.body);
	if (identity === null) {
		return {outcome: 'unidentifiable'};
	}

	const idempotencyKey = idempotencyKeyFor(identity.source, identity.sourceReference);
	const reportedDomainOrigin = readReportedDomainOrigin(request.body);

	// 3. Strict validation. `.strict()` refuses a forbidden commerce field rather than
	//    stripping it, so a source sending a price finds out.
	const parsed = orderSubmission.safeParse(request.body);

	const draft: OrderSubmissionDraft = {
		source: identity.source,
		sourceReference: identity.sourceReference,
		idempotencyKey,
		// 4. A valid submission is fingerprinted by meaning; a refused one by its bytes,
		//    because it has no canonical meaning to fingerprint.
		contentHash: parsed.success ? submissionContentHash(parsed.data) : rejectedBodyContentHash(request.body),
		ingressType: context.ingressType,
		trustedChannel: context.channel,
		credentialIdentity: context.credentialIdentity,
		trustedDomain: context.trustedDomain,
		trustedMarketScope: context.trustedMarketScope,
		reportedDomainOrigin,
		payloadVersion: SUBMISSION_PAYLOAD_VERSION,
		receivedPayload: request.body,
		normalizedSubmission: parsed.success ? parsed.data : null,
		initialFailure: parsed.success ? null : 'invalid_submission_schema',
	};

	const issues = parsed.success ? [] : toIssues(parsed.error.issues);

	// 5. Claim. From here the submission is durable whatever else happens.
	let claim;
	try {
		claim = await deps.submissions.claim(draft);
	} catch (error) {
		deps.onPersistenceError?.('claim', error);
		return {outcome: 'persistence_unavailable'};
	}

	const replay = !claim.created;

	if (replay && claim.record.contentHash !== draft.contentHash) {
		// Same identity, different order. Neither answer is safe to guess: overwriting
		// discards what was already recorded and may already have been acted on, and
		// accepting silently would leave two different orders sharing one identity.
		return {outcome: 'idempotency_conflict', record: claim.record};
	}

	// A replay of something already decided returns what was decided. Resolution is not
	// re-run: the answer is a property of the submission, and re-running it would let a
	// configuration change silently rewrite a recorded acceptance.
	if (replay && claim.record.state !== 'submission_received') {
		report(deps, context, claim.record, null, true, clock() - startedAt);
		return {outcome: 'recorded', record: claim.record, replay: true, issues};
	}

	// A refused body has nothing to resolve; its terminal state was recorded by the claim.
	if (!parsed.success) {
		report(deps, context, claim.record, null, replay, clock() - startedAt);
		return {outcome: 'recorded', record: claim.record, replay, issues};
	}

	// Reaching here on a replay means an earlier attempt was interrupted between the two
	// writes. Completing it now is what makes that failure mode self-healing rather than a
	// row nobody ever looks at.
	const submission: OrderSubmission = parsed.data;

	let outcome: CommercialResolutionOutcome;
	let resolved: OrderSubmissionRecord | null;
	try {
		// 6. Commercial resolution. The trusted half comes from the context and the untrusted
		//    half from the submission — and the untrusted half can only narrow the answer.
		outcome = await resolveCommercialContext(deps.commercialConfig, {
			channel: context.channel,
			trustedMarketScope: context.trustedMarketScope,
			countryInput: submission.customer.country,
			reportedDomainOrigin: submission.attribution.domainOrigin,
			marketHint: submission.marketHint,
			requires: INTAKE_COMMERCIAL_REQUIREMENTS,
		});

		// 7. Disposition. `commercialCommitment` is true in exactly one branch of that
		//    function, and the database checks the same thing again.
		const disposition = submissionDispositionFor(outcome);
		const success = outcome.outcome === 'resolved' ? outcome.resolution : null;

		// 8. Record it. Conditional on the row still being unresolved, so a concurrent retry
		//    cannot produce two answers.
		resolved = await deps.submissions.recordResolution({
			id: claim.record.id,
			state: disposition.state,
			failureCode: disposition.failureCode,
			commercialCommitment: disposition.commercialCommitment,
			countryIso2: outcome.diagnostics.countryIso2,
			marketId: success?.marketId ?? null,
			marketCountryId: success?.marketCountryId ?? null,
			marketCode: outcome.diagnostics.marketCode,
			currency: success?.currency ?? null,
			paymentMethod: success?.paymentMethod ?? null,
			commercialResolutionSnapshot: resolutionSnapshot(outcome),
		});
	} catch (error) {
		// The receipt survives. Returning it as `submission_received` is honest — Noro has the
		// order and has decided nothing — and the next retry completes it.
		deps.onPersistenceError?.('resolve', error);
		report(deps, context, claim.record, null, replay, clock() - startedAt);
		return {outcome: 'recorded', record: claim.record, replay, issues};
	}

	if (resolved === null) {
		// Another attempt resolved it first. Read what it decided so both callers answer the
		// same thing rather than one of them inventing a second opinion.
		const winner = await deps.submissions.findByIdempotencyKey(idempotencyKey);
		const record = winner ?? claim.record;
		report(deps, context, record, null, true, clock() - startedAt);
		return {outcome: 'recorded', record, replay: true, issues};
	}

	report(deps, context, resolved, outcome, replay, clock() - startedAt);
	return {outcome: 'recorded', record: resolved, replay, issues};
}

function report(
	deps: OrderIntakeDependencies,
	context: AuthenticatedIntakeContext,
	record: OrderSubmissionRecord,
	outcome: CommercialResolutionOutcome | null,
	replay: boolean,
	durationMs: number,
): void {
	deps.diagnostics?.({
		event: 'order_submission',
		metric: SUBMISSION_METRICS[record.state],
		submissionId: record.id,
		source: record.source,
		channel: context.channel,
		ingressType: context.ingressType,
		credentialIdentity: context.credentialIdentity,
		trustedDomain: context.trustedDomain,
		state: record.state,
		failureCode: record.failureCode,
		failureOrigin: record.failureCode === null ? null : submissionFailureOriginOf(record.failureCode),
		commercialCommitment: record.commercialCommitment,
		countryIso2: record.countryIso2,
		marketCode: record.marketCode,
		marketSource: outcome?.diagnostics.marketSource ?? null,
		paymentMethod: record.paymentMethod,
		replay,
		durationMs,
	});
}
