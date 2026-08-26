/**
 * The card-payment vocabulary.
 *
 * Pure TypeScript: no database, no adapter, no Node built-in. Everything here is safe for a
 * client component to import, which is what lets the checkout front end share the exact
 * status words and response shapes the server produces instead of copying them.
 *
 * ## The two records
 *
 * A **checkout** is what the customer asked to buy, priced by the server, held before any
 * order exists anywhere. An **attempt** is one redirect to the payment provider for that
 * checkout — one `order_number`, one amount, one state. A customer who cancels on the
 * hosted form and tries again gets a second attempt under the same checkout; the provider
 * refuses a reused `order_number`, so an attempt is never reused either.
 *
 * ## Money on the attempt is the only money a provider sees
 *
 * `amountMinor` on the attempt is what the provider was told to charge, in integer minor
 * units, copied from the pricing snapshot on the checkout. Nothing about an amount is ever
 * read from a browser or a redirect; `/status` echoes minor units back and they are
 * compared with this figure before the attempt is called paid.
 */

// ── Lifecycle ────────────────────────────────────────────────────────────────────

/**
 * Every state a payment attempt can be in.
 *
 * Ordered roughly by progression. The model is a graph, not a sequence — see
 * `./state-machine.ts` for the legal moves and the reasoning behind each.
 */
export const PAYMENT_STATUSES = [
	/** The attempt row exists; no form has been issued yet. */
	'created',
	/** A signed hosted-form has been issued to the browser. The customer may or may not go. */
	'pending_redirect',
	/** A signed success return arrived. The provider has not yet been asked what happened. */
	'pending_confirmation',
	/** `/status` confirmed a preauthorization. Money is reserved, not captured. */
	'authorized',
	/** `/status` confirmed a sale or a completed preauthorization. Money is captured. */
	'paid',
	/** The acquirer declined. Terminal. */
	'declined',
	/** Voided before capture, by the merchant or the provider. Terminal. */
	'cancelled',
	/** Nothing conclusive arrived inside the pending window. Reopened only by provider evidence. */
	'expired',
	/** A refund has been requested and not yet confirmed. */
	'refund_pending',
	/** Part of a captured amount was returned. */
	'partially_refunded',
	/** The whole captured amount was returned. Terminal. */
	'refunded',
	/** An unrecoverable inconsistency — an amount mismatch, an unusable response. Needs a person. */
	'failed',
] as const;

export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export function isPaymentStatus(value: unknown): value is PaymentStatus {
	return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

/**
 * Statuses under which the browser should keep asking.
 *
 * Everything else is an answer: the money was taken, reserved, refused, or the attempt
 * ended without it. `refund_pending` is not here because a customer at a checkout never
 * sees one — it is an operator state.
 */
export const OPEN_PAYMENT_STATUSES: readonly PaymentStatus[] = ['created', 'pending_redirect', 'pending_confirmation'];

export function isOpenPaymentStatus(status: PaymentStatus): boolean {
	return OPEN_PAYMENT_STATUSES.includes(status);
}

/** Statuses that mean money has been captured and not fully returned. */
export const CAPTURED_PAYMENT_STATUSES: readonly PaymentStatus[] = ['paid', 'refund_pending', 'partially_refunded'];

export const PAYMENT_TYPES = ['one_time', 'subscription'] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const PAYMENT_CHECKOUT_STATUSES = ['open', 'paid', 'closed'] as const;
export type PaymentCheckoutStatus = (typeof PAYMENT_CHECKOUT_STATUSES)[number];

export const PAYMENT_HANDOFF_STATUSES = ['not_started', 'blocked', 'pending', 'done', 'failed'] as const;
export type PaymentHandoffStatus = (typeof PAYMENT_HANDOFF_STATUSES)[number];

export const PAYMENT_EVENT_SOURCES = [
	'checkout',
	'success_return',
	'cancel_return',
	'status_query',
	'reconciliation',
	'management_api',
	'system',
] as const;
export type PaymentEventSource = (typeof PAYMENT_EVENT_SOURCES)[number];

export const PAYMENT_SUBSCRIPTION_STATUSES = ['pending_initial', 'active', 'past_due', 'paused', 'cancelled', 'expired'] as const;
export type PaymentSubscriptionStatus = (typeof PAYMENT_SUBSCRIPTION_STATUSES)[number];

/** The provider-side store an attempt is charged through. Named after the account, never the market. */
export type MerchantAccountKey = 'eu' | 'rs';

// ── Records ──────────────────────────────────────────────────────────────────────

/** One line of what the customer asked for: identity and quantity, never a price. */
export type CartLine = {
	readonly productRef: string;
	readonly variantRef: string | null;
	readonly quantity: number;
};

/**
 * What the handoff will need to create the order of record. Personal data: read by the
 * handoff and the operator screen, returned by no public endpoint, logged nowhere.
 */
export type CustomerSnapshot = {
	readonly firstName: string;
	readonly lastName: string;
	readonly email: string;
	readonly phone: string;
	readonly address: string;
	readonly city: string;
	readonly postalCode: string;
	readonly countryIso2: string;
};

export type PaymentCheckoutRecord = {
	readonly id: string;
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
	readonly status: PaymentCheckoutStatus;
	readonly handoffStatus: PaymentHandoffStatus;
	readonly handoffReason: string | null;
	readonly orderId: string | null;
	readonly paidAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
};

/** The checkout with the columns a handoff needs and a public endpoint must never return. */
export type PaymentCheckoutDetail = PaymentCheckoutRecord & {
	readonly pricingSnapshot: unknown;
	readonly cartLines: readonly CartLine[];
	readonly customer: CustomerSnapshot;
};

export type PaymentAttemptRecord = {
	readonly id: string;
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
	readonly status: PaymentStatus;
	readonly formExpiresAt: Date | null;
	readonly approvalCode: string | null;
	readonly providerReference: string | null;
	readonly providerStatus: string | null;
	readonly responseCode: number | null;
	readonly responseMessage: string | null;
	readonly cardType: string | null;
	readonly maskedCard: string | null;
	readonly transactionType: string | null;
	readonly providerMetadata: Readonly<Record<string, unknown>>;
	readonly returnReceivedAt: Date | null;
	readonly cancelSignalledAt: Date | null;
	readonly reconciliationAttempts: number;
	readonly lastCheckedAt: Date | null;
	readonly nextCheckAt: Date | null;
	readonly leaseUntil: Date | null;
	readonly leaseOwner: string | null;
	readonly failureReason: string | null;
	readonly authorizedAt: Date | null;
	readonly paidAt: Date | null;
	readonly declinedAt: Date | null;
	readonly cancelledAt: Date | null;
	readonly refundedAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
};

export type PaymentEventRecord = {
	readonly id: string;
	readonly attemptId: string;
	readonly fromStatus: PaymentStatus | null;
	readonly toStatus: PaymentStatus;
	readonly source: PaymentEventSource;
	readonly detail: Readonly<Record<string, unknown>>;
	readonly createdAt: Date;
};

export type PaymentSubscriptionRecord = {
	readonly id: string;
	readonly checkoutId: string;
	readonly initialAttemptId: string | null;
	readonly merchantAccountKey: MerchantAccountKey;
	readonly marketCode: string;
	readonly currency: string;
	readonly currencyExponent: number;
	readonly amountMinor: number;
	readonly interval: 'monthly';
	readonly status: PaymentSubscriptionStatus;
	/** Whether the charging credential is on file. The credential itself is never returned. */
	readonly hasAccountId: boolean;
	readonly subscriptionExpDate: string | null;
	readonly consentAt: Date;
	readonly consentVersion: string;
	readonly nextChargeAt: Date | null;
	readonly lastChargedAt: Date | null;
	readonly failureCount: number;
	readonly lastResponseCode: number | null;
	readonly cancelledAt: Date | null;
	readonly createdAt: Date;
	readonly updatedAt: Date;
};

// ── The frozen browser contract ─────────────────────────────────────────────────
//
// These shapes are what `docs/integrations/corvuspay/FRONTEND_CONTRACT.md` documents and
// what the checkout front end consumes. Changing them is a contract change.

/**
 * `POST /api/v1/payments/corvus/checkout` → 200.
 *
 * `form` is rendered as-is into a hidden `<form>` and submitted: every field is
 * server-signed, and the browser must neither add, remove nor alter one. There is no
 * amount for the browser to influence; the form's `amount` was written from the pricing
 * snapshot.
 */
export type CheckoutFormContract = {
	readonly paymentAttemptId: string;
	readonly status: 'pending_redirect';
	readonly form: {
		readonly action: string;
		readonly method: 'POST';
		readonly fields: Readonly<Record<string, string>>;
	};
};

/**
 * Why a status is what it is, for the front end to choose copy by. Stable identifiers,
 * never provider text — response messages from the acquirer are not customer-facing.
 */
export const PAYMENT_MESSAGE_CODES = [
	/** A form was issued; no return has arrived. */
	'awaiting_redirect',
	/** The customer came back with a signed success return; the provider is being asked. */
	'awaiting_confirmation',
	/** The provider could not be asked yet (no certificate, or a transient failure); reconciliation will. */
	'confirmation_delayed',
	'payment_confirmed',
	'payment_authorized',
	'payment_declined',
	'payment_cancelled',
	/** The customer left the hosted form. Not a payment state — the attempt is still open until reconciled. */
	'cancelled_by_customer',
	'payment_expired',
	'payment_refund_pending',
	'payment_partially_refunded',
	'payment_refunded',
	'payment_failed',
] as const;

export type PaymentMessageCode = (typeof PAYMENT_MESSAGE_CODES)[number];

/**
 * `GET /api/v1/payments/{paymentAttemptId}/status` → 200.
 *
 * Deliberately small. No amount, no currency, no customer field, no provider text, no
 * order number: an attempt id is opaque and unguessable, and this is still a public
 * endpoint. `terminal` is "stop polling"; `orderId` is the order of record once the paid
 * checkout has been handed to it, which today is never (see `./handoff.ts`).
 */
export type PublicPaymentStatus = {
	readonly paymentAttemptId: string;
	readonly status: PaymentStatus;
	readonly terminal: boolean;
	readonly orderId: string | null;
	readonly messageCode: PaymentMessageCode;
};

/** Every refusal the checkout endpoint can answer with, so the front end can map copy once. */
export const CHECKOUT_ERROR_CODES = [
	'idempotency_key_required',
	'idempotency_conflict',
	'invalid_request',
	'card_payments_unavailable',
	'country_not_served',
	'payment_provider_unconfigured',
	'subscriptions_unavailable',
	'subscription_consent_required',
	'pricing_failed',
	'pricing_invalid',
	'checkout_closed',
	'payments_unavailable',
	'internal_error',
] as const;

export type CheckoutErrorCode = (typeof CHECKOUT_ERROR_CODES)[number];
