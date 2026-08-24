/**
 * Commerce domain — public entry point.
 *
 * The canonical order contract and the canonical status model: the two pieces of the
 * integration architecture that are ours to define rather than a provider's to
 * dictate, and therefore the two that could be built before any OMS credentials or
 * provider documentation arrived.
 *
 * Deliberately absent, because they need evidence this repository does not contain:
 *
 * - **OMS adapters.** No TOPOMS, EcomSoft or Trackify capability is verified. `StatusMapper`
 *   is the seam they implement; the mapping tables stay empty until the vocabularies
 *   are confirmed.
 * - **Pricing and SKU resolution.** Still the CRM's, and the storefront deliberately
 *   sends no prices.
 *
 * `routing.ts` is the third piece, added once `countries` was split from
 * `market_countries` — routing is keyed on a market membership, so it could not be
 * modelled while a country belonged to exactly one market. It holds the vocabularies,
 * the credentials-reference rule and pure route selection; it holds no provider client,
 * because no provider contract has been verified.
 *
 * `resolution.ts` is the fourth: the function that turns a trusted intake context and a
 * free-text country into one authoritative `CommercialResolution`. It is the first thing
 * in this codebase to read the commerce tables at runtime, which is why it reads them
 * through the `CommercialConfigRepository` boundary rather than directly.
 *
 * `intake.ts` is the fifth, and the smallest: the lifecycle vocabulary that keeps
 * `submission_received` apart from `order_accepted`. Types and one pure function, for the
 * order-intake phase to build on.
 *
 * ## The intake boundary is reached by its own paths
 *
 * The order intake phase added six files, and **none of them is exported here**:
 *
 * | Module | What it owns |
 * | --- | --- |
 * | `@/modules/commerce/ingress` | `AuthenticatedIntakeContext` and the authentication adapters |
 * | `@/modules/commerce/submissions` | durable submission vocabulary and the semantic fingerprint |
 * | `@/modules/commerce/submission-repository` | the durable-submission boundary and its in-memory implementation |
 * | `@/modules/commerce/postgres-submission-repository` | the Postgres adapter |
 * | `@/modules/commerce/intake-service` | `processOrderSubmission` |
 * | `@/modules/commerce/intake-http` | transport mapping for the versioned endpoint |
 * | `@/modules/commerce/intake-server` | production wiring; carries `import 'server-only'` |
 *
 * Two reasons, both about keeping this barrel honest. The first is `node:crypto`, which the
 * fingerprint and every signature check need — re-exporting them would put a Node built-in
 * in the graph of any client component that imports an order contract, which is the same
 * boundary erosion that re-exporting `./postgres-repository` once caused. The second is that
 * nothing in a browser has any business holding an intake context: the type exists to be
 * unforgeable, and the fewer places it is reachable from, the easier that is to keep true.
 *
 * See docs/architecture/12-order-intake-boundary.md.
 *
 * ## This barrel is domain-safe
 *
 * Everything exported here is pure TypeScript with no database dependency: contracts,
 * vocabularies, pure functions, the repository *interface* and the in-memory
 * implementation. A client component that imports from `@/modules/commerce` pulls in no
 * driver and no query builder.
 *
 * The two server-side pieces are reached by their own paths, deliberately:
 *
 * - `@/modules/commerce/server` — `commercialConfigRepository()`, which opens the real
 *   database. Carries `import 'server-only'`.
 * - `@/modules/commerce/postgres-repository` — the adapter itself. Pure in the sense that
 *   it takes a handle rather than opening one, so tests drive it with PGlite, but it
 *   imports Drizzle's `sql` tag and therefore has no business in a browser bundle. It was
 *   re-exported from here until this phase; anything importing this barrel inherited
 *   `drizzle-orm` in its module graph, which is exactly the boundary erosion the split of
 *   `./server` was meant to prevent.
 *
 * See docs/architecture/09-integration-audit.md and
 * docs/architecture/10-commercial-resolution.md.
 */

export type {
	CanonicalOrder,
	CanonicalOrderLine,
	FulfilmentReadiness,
	OrderAdjustment,
	OrderAdjustmentKind,
	OrderAttributionSubmission,
	OrderCustomerSubmission,
	OrderLineSubmission,
	OrderMoney,
	OrderPricingProvenance,
	OrderProblem,
	OrderProblemCode,
	OrderRoute,
	OrderSource,
	OrderState,
	OrderSubmission,
	PaymentMethod,
	UnitAmountBasis,
} from './order';
export {
	checkOrderMoney,
	effectiveUnitAmount,
	FULFILMENT_READINESS,
	idempotencyKeyFor,
	ORDER_ADJUSTMENT_KINDS,
	ORDER_PROBLEM_CODES,
	ORDER_SOURCES,
	ORDER_STATES,
	orderAttributionSubmission,
	orderCustomerSubmission,
	orderLineSubmission,
	orderSubmission,
} from './order';
export type {
	ChannelConfiguration,
	ChannelTrust,
	CommercialDomainConfiguration,
	IntakeChannel,
	TrustedCommercialDomain,
} from './channels';
export {
	CHANNEL_CONFIGURATION,
	channelConfiguration,
	INTAKE_CHANNELS,
	intakeChannelForOrderSource,
	isIntakeChannel,
	matchTrustedCommercialDomain,
	TRUSTED_COMMERCIAL_DOMAINS,
} from './channels';
export type {SubmissionActionOwner, SubmissionDisposition, SubmissionState} from './intake';
export {isCommercialAcceptance, submissionDispositionFor, SUBMISSION_STATES} from './intake';
export type {
	CommercialConfigRepository,
	CountryCommercialSnapshot,
	MarketCountrySnapshot,
	PaymentMethodConfiguration,
} from './repository';
export {inMemoryCommercialConfigRepository} from './repository';
export type {
	CommercialContextInput,
	CommercialRequirements,
	CommercialResolutionOutcome,
	MarketResolutionSource,
	ResolutionDiagnostics,
	ResolutionFailure,
	ResolutionFailureCode,
	ResolutionFailureOrigin,
} from './resolution';
export {
	CommercialResolutionError,
	failureOriginOf,
	isConfigurationFailure,
	RESOLUTION_FAILURE_CODES,
	requireCommercialContext,
	resolveCommercialContext,
} from './resolution';
export type {
	CommercialResolution,
	CredentialsReference,
	CredentialsReferenceScheme,
	FulfilmentType,
	OMSIntegrationStatus,
	OMSProvider,
	OMSRouteCandidate,
	OMSRouteSeed,
} from './routing';
export {
	CREDENTIALS_REFERENCE_SCHEMES,
	FULFILMENT_TYPES,
	InvalidCredentialsReferenceError,
	isCredentialsReference,
	isDispatchable,
	OMS_INTEGRATION_STATUSES,
	OMS_PROVIDERS,
	OMS_ROUTE_SEED,
	requireCredentialsReference,
	selectOMSRoute,
} from './routing';
export type {
	ErrorClass,
	ErrorDisposition,
	SettlementStatus,
	ShipmentStatus,
	ShipmentStatusReading,
	StatusMapper,
} from './status';
export {
	createdReading,
	createStatusMapper,
	dispositionOf,
	ERROR_CLASSES,
	isRetryable,
	isRevenueLost,
	isTerminal,
	readStatus,
	SETTLEMENT_STATUSES,
	SHIPMENT_STATUSES,
	shouldPoll,
} from './status';
