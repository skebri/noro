/**
 * Pricing.
 *
 * Money, the pricing contract, and the authority port behind which a price is produced.
 *
 * **No adapter is exported, because none exists yet.** Pricing authority still sits in the
 * CRM — see docs/architecture/09-integration-audit.md and the phase report — and the field
 * semantics of its `price-cart` response are not established well enough to map safely. The
 * contract lands first so that the adapter, when it is written, has something to satisfy.
 *
 * Everything here is client-safe. `formatAmount` is used in the checkout and on every
 * product page, so this entry point must never reach `node:crypto`, the database, or
 * `src/server`. Anything that needs those belongs in a `./server` entry point, following
 * `modules/catalog`.
 */

export type {PricingAuthority, PricingOutcome} from './authority';
export {priced, pricingFailed} from './authority';
export type {PricingFailure, PricingFailureCode, PricingFailureOrigin} from './errors';
export {
	isPricingConfigurationFailure,
	isPricingFailureRetryable,
	PRICING_FAILURE_CODES,
	pricingFailure,
	pricingFailureOriginOf,
} from './errors';
export type {FormatOptions, Money} from './money';
export {
	add,
	allocate,
	applyBasisPoints,
	compare,
	CurrencyMismatchError,
	DEFAULT_EXPONENT,
	equals,
	format,
	formatAmount,
	fromMajor,
	isNegative,
	isZero,
	money,
	multiply,
	subtract,
	sum,
	taxIncludedIn,
	toMajor,
	zero,
} from './money';
export type {PricingProblem, PricingProblemCode, PricingSnapshot} from './snapshot';
export {
	canonicalPricingForm,
	capturePricingSnapshot,
	checkPricingResult,
	PRICING_PROBLEM_CODES,
} from './snapshot';
export type {QuantityTier, TierProblem, TierProblemCode} from './tiers';
export {selectQuantityTier, TIER_PROBLEM_CODES, validateQuantityTiers} from './tiers';
export type {
	PriceAdjustment,
	PriceAdjustmentKind,
	PricingContext,
	PricingLine,
	PricingRequest,
	PricingResult,
	PricingSelection,
	PricingSelectionLine,
} from './types';
export {PRICE_ADJUSTMENT_KINDS, pricingSelection, pricingSelectionLine} from './types';
