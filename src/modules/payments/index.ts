/**
 * Payments — public entry point.
 *
 * The card-payment vocabulary, the state machine, the request schema and the frozen
 * browser contract. Everything exported here is pure TypeScript: no database, no adapter,
 * no `node:crypto`, so a checkout component may import it for the status words and the
 * response shapes without dragging a server module into the bundle.
 *
 * The services are reached by their own paths, exactly as `modules/commerce` keeps its
 * intake boundary out of its barrel:
 *
 * | Module | What it owns |
 * | --- | --- |
 * | `@/modules/payments/server` | production wiring; carries `import 'server-only'` |
 * | `@/modules/payments/checkout-service` | `createCardCheckout` |
 * | `@/modules/payments/return-service` | `handleSuccessReturn`, `handleCancelReturn` |
 * | `@/modules/payments/status-service` | `publicPaymentStatus`, `confirmAttempt` |
 * | `@/modules/payments/reconciliation` | `reconcileDuePayments` |
 * | `@/modules/payments/postgres-repository` | the Postgres adapter, driven by PGlite in tests |
 * | `@/modules/payments/handoff` | the paid-order handoff port and its blocked CRM implementation |
 * | `@/modules/payments/subscriptions` | the subscription boundary; `/next_sub_payment` is not implemented |
 *
 * See docs/integrations/corvuspay/FRONTEND_CONTRACT.md for what the browser consumes.
 */

export type {MerchantAccount, MerchantAccountResolution} from './merchant-accounts';
export {corvusLanguageForLocale, MERCHANT_ACCOUNTS, merchantAccountFor, resolveMerchantAccount} from './merchant-accounts';
export type {CardCheckoutRequest} from './request';
export {
	cardCheckoutRequestSchema,
	paymentAttemptIdSchema,
	paymentCartItemSchema,
	paymentCustomerSchema,
	subscriptionConsentSchema,
} from './request';
export {
	assertTransition,
	canTransition,
	IllegalPaymentTransitionError,
	isTerminalPaymentStatus,
	legalTransitionsFrom,
	STATUS_QUERY_OUTCOMES,
} from './state-machine';
export type {
	CartLine,
	CheckoutErrorCode,
	CheckoutFormContract,
	CustomerSnapshot,
	MerchantAccountKey,
	PaymentAttemptRecord,
	PaymentCheckoutDetail,
	PaymentCheckoutRecord,
	PaymentCheckoutStatus,
	PaymentEventRecord,
	PaymentEventSource,
	PaymentHandoffStatus,
	PaymentMessageCode,
	PaymentStatus,
	PaymentSubscriptionRecord,
	PaymentSubscriptionStatus,
	PaymentType,
	PublicPaymentStatus,
} from './types';
export {
	CAPTURED_PAYMENT_STATUSES,
	CHECKOUT_ERROR_CODES,
	isOpenPaymentStatus,
	isPaymentStatus,
	OPEN_PAYMENT_STATUSES,
	PAYMENT_CHECKOUT_STATUSES,
	PAYMENT_EVENT_SOURCES,
	PAYMENT_HANDOFF_STATUSES,
	PAYMENT_MESSAGE_CODES,
	PAYMENT_STATUSES,
	PAYMENT_SUBSCRIPTION_STATUSES,
	PAYMENT_TYPES,
} from './types';
