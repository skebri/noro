import type {
	CartLine,
	CustomerSnapshot,
	MerchantAccountKey,
	PaymentAttemptRecord,
	PaymentCheckoutDetail,
	PaymentCheckoutRecord,
	PaymentEventRecord,
	PaymentEventSource,
	PaymentHandoffStatus,
	PaymentStatus,
	PaymentSubscriptionRecord,
	PaymentType,
} from './types';

/**
 * The persistence boundary for card payments.
 *
 * Every write that changes a payment's state goes through `transition`, which is a
 * *conditional* update: it names the state it expects to find, and returns `null` when
 * the row is not in it. That is what makes two instances processing the same return, or
 * a return and a reconciliation pass racing, safe — exactly one of them moves the row and
 * the other learns it lost. There is no `update(attempt)` that writes whatever the caller
 * holds.
 *
 * `claimDue` is the reconciliation lease: it selects due attempts with `FOR UPDATE SKIP
 * LOCKED`, stamps a lease on them and returns them, so several instances can reconcile
 * concurrently without visiting the same attempt twice.
 */

export type CheckoutDraft = {
	readonly idempotencyKey: string;
	readonly contentHash: string;
	readonly merchantAccountKey: MerchantAccountKey;
	readonly legalEntityKey: string;
	readonly marketCode: string;
	readonly domain: string;
	readonly countryIso2: string;
	readonly currency: string;
	readonly currencyExponent: number;
	readonly amountMinor: number;
	readonly paymentType: PaymentType;
	readonly pricingSnapshot: unknown;
	readonly cartLines: readonly CartLine[];
	readonly customer: CustomerSnapshot;
	/** The caller's clock, so `created_at` and the event log agree with every later timestamp. */
	readonly at: Date;
};

export type CheckoutClaim = {
	readonly created: boolean;
	readonly checkout: PaymentCheckoutRecord;
};

export type AttemptDraft = {
	readonly checkoutId: string;
	readonly environment: 'test' | 'production';
	readonly merchantAccountKey: MerchantAccountKey;
	readonly marketCode: string;
	readonly domain: string;
	readonly corvusOrderNumber: string;
	readonly amountMinor: number;
	readonly currency: string;
	readonly currencyExponent: number;
	readonly paymentType: PaymentType;
	readonly requireComplete: boolean;
	readonly at: Date;
};

/** Columns a transition may set alongside the status. Absent means "leave as is". */
export type AttemptPatch = {
	readonly approvalCode?: string | null;
	readonly providerReference?: string | null;
	readonly providerStatus?: string | null;
	readonly responseCode?: number | null;
	readonly responseMessage?: string | null;
	readonly cardType?: string | null;
	readonly maskedCard?: string | null;
	readonly transactionType?: string | null;
	/** Merged into the existing metadata. Codes and statuses only. */
	readonly providerMetadata?: Readonly<Record<string, unknown>>;
	readonly returnReceivedAt?: Date | null;
	readonly failureReason?: string | null;
	readonly nextCheckAt?: Date | null;
	readonly lastCheckedAt?: Date | null;
	readonly incrementReconciliationAttempts?: boolean;
	/** Clears the reconciliation lease, whatever it was. */
	readonly releaseLease?: boolean;
};

export type TransitionRequest = {
	readonly attemptId: string;
	readonly from: PaymentStatus;
	readonly to: PaymentStatus;
	readonly source: PaymentEventSource;
	readonly detail?: Readonly<Record<string, unknown>>;
	readonly patch?: AttemptPatch;
	readonly at: Date;
};

export type EventDraft = {
	readonly attemptId: string;
	readonly fromStatus: PaymentStatus | null;
	readonly toStatus: PaymentStatus;
	readonly source: PaymentEventSource;
	readonly detail?: Readonly<Record<string, unknown>>;
	readonly at: Date;
};

export type ClaimDueRequest = {
	readonly now: Date;
	readonly limit: number;
	readonly leaseSeconds: number;
	readonly owner: string;
	readonly statuses: readonly PaymentStatus[];
};

export type SubscriptionDraft = {
	readonly checkoutId: string;
	readonly initialAttemptId: string;
	readonly merchantAccountKey: MerchantAccountKey;
	readonly marketCode: string;
	readonly currency: string;
	readonly currencyExponent: number;
	readonly amountMinor: number;
	readonly consentAt: Date;
	readonly consentVersion: string;
};

export interface PaymentRepository {
	/** Idempotent on `idempotencyKey`: the second caller gets the first caller's row and `created: false`. */
	createCheckout(draft: CheckoutDraft): Promise<CheckoutClaim>;
	findCheckout(id: string): Promise<PaymentCheckoutRecord | null>;
	/** The checkout with its snapshots. For the handoff and the operator screen only. */
	findCheckoutDetail(id: string): Promise<PaymentCheckoutDetail | null>;
	markCheckoutPaid(id: string, paidAt: Date): Promise<PaymentCheckoutRecord | null>;
	recordHandoff(id: string, outcome: {status: PaymentHandoffStatus; reason: string | null; orderId: string | null}): Promise<PaymentCheckoutRecord | null>;

	createAttempt(draft: AttemptDraft): Promise<PaymentAttemptRecord>;
	findAttempt(id: string): Promise<PaymentAttemptRecord | null>;
	findAttemptByOrderNumber(corvusOrderNumber: string): Promise<PaymentAttemptRecord | null>;
	/** Newest first. */
	attemptsForCheckout(checkoutId: string): Promise<PaymentAttemptRecord[]>;
	/** The issued form for an attempt, or null when none was persisted. Not on the record on purpose. */
	formOf(attemptId: string): Promise<{fields: Readonly<Record<string, string>>; expiresAt: Date | null} | null>;
	storeForm(attemptId: string, form: {fields: Readonly<Record<string, string>>; expiresAt: Date | null}): Promise<void>;

	/** Conditional state change plus its event, atomically. `null` when the row was not in `from`. */
	transition(request: TransitionRequest): Promise<PaymentAttemptRecord | null>;
	/** A non-transition event: a replayed return, a refused signature, a reconciliation pass that found nothing new. */
	recordEvent(event: EventDraft): Promise<void>;
	markCancelSignalled(attemptId: string, at: Date): Promise<void>;
	eventsFor(attemptId: string): Promise<PaymentEventRecord[]>;

	/** Leases due attempts for one reconciliation worker. */
	claimDue(request: ClaimDueRequest): Promise<PaymentAttemptRecord[]>;
	/** Schedules the next check and drops the lease without changing state. */
	reschedule(attemptId: string, next: {nextCheckAt: Date | null; lastCheckedAt: Date; incrementAttempts: boolean; failureReason?: string | null}): Promise<void>;
	/** Puts parked attempts (`failure_reason = reason`, no next check) back on the schedule. Returns how many. */
	requeueParked(input: {reason: string; statuses: readonly PaymentStatus[]; at: Date}): Promise<number>;

	createSubscription(draft: SubscriptionDraft): Promise<PaymentSubscriptionRecord>;
	findSubscriptionByCheckout(checkoutId: string): Promise<PaymentSubscriptionRecord | null>;
	/** Stores the (already encrypted) charging credential without changing the agreement's status. */
	storeSubscriptionCredential(id: string, input: {accountIdCiphertext: string; subscriptionExpDate: string | null; at: Date}): Promise<void>;
	/** Activates a `pending_initial` agreement once its first payment is confirmed. Requires a stored credential. */
	activateSubscription(id: string, input: {nextChargeAt: Date; activatedAt: Date}): Promise<PaymentSubscriptionRecord | null>;
}
