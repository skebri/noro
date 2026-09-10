import type {PaymentDependencies} from './dependencies';
import {confirmAttempt} from './status-service';
import type {PaymentAttemptRecord, PaymentStatus} from './types';

/**
 * Reconciliation: settling attempts the browser never settled.
 *
 * Two kinds of attempt need it. One whose customer came back with a verified success
 * return but whose `/status` confirmation could not run or did not succeed
 * (`pending_confirmation`); and one whose customer never came back at all
 * (`pending_redirect` past its form expiry) — they paid and closed the tab, or they
 * walked away, and only the provider knows which.
 *
 * ## Safe to run anywhere, any number of times
 *
 * Each pass **claims** a batch with a database lease (`FOR UPDATE SKIP LOCKED`), so two
 * workers — two cron invocations overlapping, two instances behind a load balancer — never
 * hold the same attempt. Each attempt is then moved with a conditional update, so even a
 * worker holding a stale lease cannot overwrite a state someone else reached. Nothing here
 * creates an order: the paid checkout is offered to the handoff exactly once by
 * `onPaymentCaptured`, guarded by the checkout's own conditional update.
 *
 * ## Bounded
 *
 * `CORVUSPAY_RECONCILE_MAX_ATTEMPTS` checks at `CORVUSPAY_RECONCILE_INTERVAL_SECONDS`, then
 * the attempt is parked with `failure_reason = reconciliation_exhausted` and
 * `next_check_at = null` for a person. It is *not* marked `failed`: the money may well
 * have been captured, and a state that says so falsely is worse than one that says
 * "unknown, look". Corvus publishes no rate limit for `/status`, so no limit is hardcoded
 * beyond the batch size and the interval, both of which are configuration.
 *
 * ## The pending window
 *
 * A `pending_redirect` attempt older than `CORVUSPAY_PENDING_TIMEOUT_SECONDS` with no
 * evidence of payment becomes `expired`. When the provider can be asked, it is asked
 * first, and an approval found there wins. When it cannot — no certificate — the attempt
 * expires on time regardless, and the state machine's `expired → paid` move exists for
 * the day the certificate arrives and the portal shows the money did too.
 */

export const RECONCILABLE_STATUSES: readonly PaymentStatus[] = ['pending_redirect', 'pending_confirmation'];

export type ReconciliationOptions = {
	/** Attempts per pass. Bounds the wall-clock time of one invocation. */
	readonly batchSize?: number;
	/** How long a claimed attempt stays invisible to other workers. */
	readonly leaseSeconds?: number;
	/** Identifies this worker in the lease, for diagnosis. */
	readonly owner?: string;
};

export type ReconciliationReport = {
	readonly claimed: number;
	readonly settled: number;
	readonly expired: number;
	readonly rescheduled: number;
	readonly parked: number;
	readonly unavailable: number;
	readonly attempts: readonly {id: string; before: PaymentStatus; after: PaymentStatus; action: string}[];
};

const DEFAULT_BATCH = 25;
const DEFAULT_LEASE_SECONDS = 120;
export const RECONCILIATION_EXHAUSTED = 'reconciliation_exhausted';

function pastPendingWindow(attempt: PaymentAttemptRecord, now: Date, pendingTimeoutSeconds: number): boolean {
	return now.getTime() - attempt.createdAt.getTime() >= pendingTimeoutSeconds * 1000;
}

export async function reconcileDuePayments(deps: PaymentDependencies, options: ReconciliationOptions = {}): Promise<ReconciliationReport> {
	const now = deps.now();
	const owner = options.owner ?? `reconcile-${now.getTime().toString(36)}`;
	const log = deps.logger.child({scope: 'payments', worker: 'reconcile', owner});
	const {reconcile} = deps.config;

	const claimed = await deps.repository.claimDue({
		now,
		limit: options.batchSize ?? DEFAULT_BATCH,
		leaseSeconds: options.leaseSeconds ?? DEFAULT_LEASE_SECONDS,
		owner,
		statuses: RECONCILABLE_STATUSES,
	});

	const report = {claimed: claimed.length, settled: 0, expired: 0, rescheduled: 0, parked: 0, unavailable: 0};
	const attempts: {id: string; before: PaymentStatus; after: PaymentStatus; action: string}[] = [];

	for (const attempt of claimed) {
		const before = attempt.status;
		const checkedAt = deps.now();
		const nextInterval = new Date(checkedAt.getTime() + reconcile.intervalSeconds * 1000);

		const confirmation = await confirmAttempt(attempt, 'reconciliation', deps);

		if (confirmation.kind === 'settled') {
			report.settled += 1;
			attempts.push({id: attempt.id, before, after: confirmation.attempt.status, action: 'settled_from_status'});
			continue;
		}
		if (confirmation.kind === 'noop') {
			// Already moved by someone else, or not confirmable: drop the lease, stop polling.
			await deps.repository.reschedule(attempt.id, {nextCheckAt: null, lastCheckedAt: checkedAt, incrementAttempts: false});
			attempts.push({id: attempt.id, before, after: confirmation.attempt.status, action: confirmation.reason});
			continue;
		}
		if (confirmation.kind === 'unavailable') report.unavailable += 1;

		// The provider gave no settling answer. Two questions decide what happens next.
		if (attempt.status === 'pending_redirect' && pastPendingWindow(attempt, checkedAt, reconcile.pendingTimeoutSeconds)) {
			const expired = await deps.repository.transition({
				attemptId: attempt.id,
				from: 'pending_redirect',
				to: 'expired',
				source: 'reconciliation',
				detail: {reason: 'pending_window_elapsed', providerAsked: confirmation.kind !== 'unavailable', lastReason: confirmation.reason},
				patch: {failureReason: null, nextCheckAt: null, lastCheckedAt: checkedAt, incrementReconciliationAttempts: true, releaseLease: true},
				at: checkedAt,
			});
			report.expired += 1;
			attempts.push({id: attempt.id, before, after: expired?.status ?? before, action: 'expired'});
			continue;
		}

		if (attempt.status === 'pending_redirect') {
			// Not bounded by the retry budget: a form nobody returned from is simply waited
			// out. Asked-and-unknown is looked at again next interval; cannot-ask waits for
			// the window to close, which is one check rather than a hundred.
			const windowEnd = new Date(attempt.createdAt.getTime() + reconcile.pendingTimeoutSeconds * 1000);
			const nextCheckAt = confirmation.kind === 'unavailable' ? windowEnd : new Date(Math.min(nextInterval.getTime(), windowEnd.getTime()));
			await deps.repository.reschedule(attempt.id, {nextCheckAt, lastCheckedAt: checkedAt, incrementAttempts: confirmation.kind !== 'unavailable'});
			report.rescheduled += 1;
			attempts.push({id: attempt.id, before, after: before, action: `rescheduled_${confirmation.reason}`});
			continue;
		}

		// `pending_confirmation`: the customer came back with a verified return, so the
		// provider is expected to have an answer. Asked-and-failed spends the retry budget;
		// cannot-ask spends the pending window instead, because no call was made and a
		// budget of unmade calls would park every attempt an hour after the certificate went
		// missing. Either bound ends in the same place: parked, for a person.
		const asked = confirmation.kind !== 'unavailable';
		const checksSoFar = attempt.reconciliationAttempts + (asked ? 1 : 0);
		const budgetSpent = asked && checksSoFar >= reconcile.maxAttempts;
		const windowSpent = !asked && pastPendingWindow(attempt, checkedAt, reconcile.pendingTimeoutSeconds);
		if (budgetSpent || windowSpent) {
			await deps.repository.reschedule(attempt.id, {
				nextCheckAt: null,
				lastCheckedAt: checkedAt,
				incrementAttempts: asked,
				failureReason: RECONCILIATION_EXHAUSTED,
			});
			await deps.repository.recordEvent({
				attemptId: attempt.id,
				fromStatus: attempt.status,
				toStatus: attempt.status,
				source: 'reconciliation',
				detail: {outcome: 'parked', reason: RECONCILIATION_EXHAUSTED, checks: checksSoFar, lastReason: confirmation.reason, bound: budgetSpent ? 'max_attempts' : 'pending_window'},
				at: deps.now(),
			});
			log.warn('payment attempt parked for manual review', {paymentAttemptId: attempt.id, status: attempt.status, checks: checksSoFar, bound: budgetSpent ? 'max_attempts' : 'pending_window'});
			report.parked += 1;
			attempts.push({id: attempt.id, before, after: before, action: 'parked'});
			continue;
		}

		await deps.repository.reschedule(attempt.id, {nextCheckAt: nextInterval, lastCheckedAt: checkedAt, incrementAttempts: asked});
		report.rescheduled += 1;
		attempts.push({id: attempt.id, before, after: before, action: `rescheduled_${confirmation.reason}`});
	}

	log.info('reconciliation pass complete', {...report});
	return {...report, attempts};
}

/**
 * Puts parked attempts back on the schedule — the operator action for the day the
 * certificate arrives, or after a provider outage. Their retry budget starts over.
 */
export async function requeueParkedPayments(deps: PaymentDependencies): Promise<number> {
	const count = await deps.repository.requeueParked({reason: RECONCILIATION_EXHAUSTED, statuses: RECONCILABLE_STATUSES, at: deps.now()});
	deps.logger.child({scope: 'payments', worker: 'reconcile'}).info('parked payment attempts requeued', {count});
	return count;
}
