import type {Money} from './money';
import type {PriceAdjustment, PricingContext, PricingLine, PricingResult} from './types';

/**
 * Pricing snapshots and the invariants they must satisfy.
 *
 * Two jobs, in the order they have to happen: check that a result is internally coherent,
 * then freeze it so it stays that way.
 *
 * ## Why freezing is not paranoia
 *
 * §22 requires that a later change to a price list, a VAT rate, a promotion or a shipping
 * fee never rewrite a historical order. In a language where objects are references, a
 * "stored" result that shares structure with the configuration that produced it is not
 * stored at all — it is a view of whatever that configuration currently says. An adapter
 * that returns `{...list.price}` and a caller that keeps it have, between them, built an
 * order total that changes when someone edits a price next quarter.
 *
 * `capturePricingSnapshot` therefore does two things that look redundant and are not: it
 * deep-*clones*, which severs the reference, and it deep-*freezes*, which turns a later
 * mutation into a visible failure rather than a silent one.
 *
 * ## Why a canonical form rather than a hash
 *
 * §23 asks for deterministic auditability and warns against overengineering. A canonical
 * serialisation gives byte equality for equal prices, which is all a shadow comparison
 * (§26) needs, and it stays readable in a log. Hashing it would need `node:crypto`, and
 * this module is imported by client components — `formatAmount` is used in the checkout and
 * on every product page — so a server-only dependency here would either break the browser
 * bundle or force a second entry point for no gain.
 *
 * Key order is written out explicitly rather than produced by sorting, the same choice
 * `canonicalSubmission` makes in `modules/commerce/submissions.ts`: a generic sorter would
 * silently absorb any field added later, including one that should not affect equality.
 */

// ── Invariants ───────────────────────────────────────────────────────────────────

export const PRICING_PROBLEM_CODES = [
	'currency_mismatch',
	'context_currency_mismatch',
	'currency_exponent_mismatch',
	'empty_pricing',
	'line_subtotal_mismatch',
	'subtotal_mismatch',
	'discount_total_mismatch',
	'discount_not_negative',
	'order_total_mismatch',
	'negative_order_total',
	'tax_exceeds_total',
	'tax_stated_without_verified_rate',
	'price_list_mismatch',
] as const;

export type PricingProblemCode = (typeof PRICING_PROBLEM_CODES)[number];

export type PricingProblem = {
	readonly code: PricingProblemCode;
	/** A path, so an operator screen can point at the value rather than describe it. */
	readonly field: string;
	readonly detail: string;
};

function everyAmount(result: PricingResult): [string, Money][] {
	const amounts: [string, Money][] = [
		['subtotal', result.subtotal],
		['discountTotal', result.discountTotal],
		['shippingAmount', result.shippingAmount],
		['orderTotal', result.orderTotal],
	];

	if (result.taxAmount !== null) amounts.push(['taxAmount', result.taxAmount]);

	result.orderAdjustments.forEach((adjustment, index) => {
		amounts.push([`orderAdjustments[${index}].amount`, adjustment.amount]);
	});

	result.lines.forEach((line, index) => {
		amounts.push([`lines[${index}].baseUnitAmount`, line.baseUnitAmount]);
		amounts.push([`lines[${index}].effectiveUnitAmount`, line.effectiveUnitAmount]);
		amounts.push([`lines[${index}].lineSubtotal`, line.lineSubtotal]);
		line.adjustments.forEach((adjustment, adjustmentIndex) => {
			amounts.push([`lines[${index}].adjustments[${adjustmentIndex}].amount`, adjustment.amount]);
		});
	});

	return amounts;
}

function sumMinor(adjustments: readonly PriceAdjustment[]): number {
	return adjustments.reduce((total, adjustment) => total + adjustment.amount.amountMinor, 0);
}

/**
 * Checks a pricing result against its commercial context.
 *
 * Returns problems rather than throwing, for the same reason `checkOrderMoney` does.
 *
 * The context argument is not optional, and that is the §11 requirement made structural:
 * validating a result's arithmetic without validating its *currency* against the market
 * membership is how a EUR price list gets applied to a Macedonian order, where every
 * internal sum is consistent and the customer is charged sixty times too little.
 */
export function checkPricingResult(result: PricingResult, context: PricingContext): PricingProblem[] {
	const problems: PricingProblem[] = [];
	const expected = result.currency.toUpperCase();

	if (expected !== context.currency.toUpperCase()) {
		problems.push({
			code: 'context_currency_mismatch',
			field: 'currency',
			detail: `priced in ${expected}; ${context.marketCode}/${context.countryIso2} sells in ${context.currency.toUpperCase()}`,
		});
	}

	if (result.currencyExponent !== context.currencyExponent) {
		// A minor-unit amount read at the wrong exponent is wrong by a factor of ten or a
		// hundred, and every arithmetic check below still passes.
		problems.push({
			code: 'currency_exponent_mismatch',
			field: 'currencyExponent',
			detail: `result uses exponent ${result.currencyExponent}; the membership uses ${context.currencyExponent}`,
		});
	}

	if (context.priceList !== null && result.priceListRef !== null && result.priceListRef !== context.priceList) {
		problems.push({
			code: 'price_list_mismatch',
			field: 'priceListRef',
			detail: `priced from ${result.priceListRef}; the membership resolves ${context.priceList}`,
		});
	}

	for (const [field, amount] of everyAmount(result)) {
		if (amount.currency !== expected) {
			problems.push({
				code: 'currency_mismatch',
				field,
				detail: `${amount.currency} on a ${expected} price`,
			});
		}
	}

	if (result.lines.length === 0) {
		problems.push({code: 'empty_pricing', field: 'lines', detail: 'A price must cover at least one line'});
	}

	result.lines.forEach((line, index) => {
		const expectedSubtotal = line.baseUnitAmount.amountMinor * line.quantity + sumMinor(line.adjustments);
		if (line.lineSubtotal.amountMinor !== expectedSubtotal) {
			problems.push({
				code: 'line_subtotal_mismatch',
				field: `lines[${index}].lineSubtotal`,
				detail:
					`${line.lineSubtotal.amountMinor} is not ${line.baseUnitAmount.amountMinor} × ${line.quantity} ` +
					`plus adjustments (${expectedSubtotal})`,
			});
		}

		line.adjustments.forEach((adjustment, adjustmentIndex) => {
			if (adjustment.amount.amountMinor > 0) {
				problems.push({
					code: 'discount_not_negative',
					field: `lines[${index}].adjustments[${adjustmentIndex}].amount`,
					detail: `adjustments are zero or negative; received ${adjustment.amount.amountMinor}`,
				});
			}
		});
	});

	const expectedSubtotal = result.lines.reduce((total, line) => total + line.lineSubtotal.amountMinor, 0);
	if (result.subtotal.amountMinor !== expectedSubtotal) {
		problems.push({
			code: 'subtotal_mismatch',
			field: 'subtotal',
			detail: `${result.subtotal.amountMinor} is not the sum of the line subtotals (${expectedSubtotal})`,
		});
	}

	const expectedDiscount = sumMinor(result.orderAdjustments);
	if (result.discountTotal.amountMinor !== expectedDiscount) {
		problems.push({
			code: 'discount_total_mismatch',
			field: 'discountTotal',
			detail: `${result.discountTotal.amountMinor} is not the sum of the order adjustments (${expectedDiscount})`,
		});
	}

	if (result.discountTotal.amountMinor > 0) {
		problems.push({
			code: 'discount_not_negative',
			field: 'discountTotal',
			detail: `discounts are zero or negative; received ${result.discountTotal.amountMinor}`,
		});
	}

	const expectedTotal =
		result.subtotal.amountMinor + result.discountTotal.amountMinor + result.shippingAmount.amountMinor;
	if (result.orderTotal.amountMinor !== expectedTotal) {
		problems.push({
			code: 'order_total_mismatch',
			field: 'orderTotal',
			detail: `${result.orderTotal.amountMinor} is not subtotal + discount + shipping (${expectedTotal})`,
		});
	}

	if (result.orderTotal.amountMinor < 0) {
		problems.push({code: 'negative_order_total', field: 'orderTotal', detail: 'An order total cannot be negative'});
	}

	if (result.taxAmount !== null) {
		if (context.vatRateBp === null) {
			// The resolver leaves `vatRateBp` null to mean *unverified*. Stating a tax figure
			// anyway would launder a guess into a number an accountant later relies on.
			problems.push({
				code: 'tax_stated_without_verified_rate',
				field: 'taxAmount',
				detail: `${context.marketCode}/${context.countryIso2} has no confirmed VAT rate, so no tax figure can be stated`,
			});
		}

		// Prices are tax-inclusive, so tax is contained in the total rather than added to it.
		if (result.taxAmount.amountMinor > result.orderTotal.amountMinor) {
			problems.push({
				code: 'tax_exceeds_total',
				field: 'taxAmount',
				detail: `${result.taxAmount.amountMinor} exceeds the tax-inclusive total ${result.orderTotal.amountMinor}`,
			});
		}
	}

	return problems;
}

// ── Snapshot ─────────────────────────────────────────────────────────────────────

/**
 * A price as applied, detached from whatever produced it.
 *
 * `pricing` is deep-frozen and structurally independent of the caller's objects.
 * `canonicalForm` is the deterministic serialisation two prices are compared by — the
 * comparison a cutover parity check is built on.
 */
export type PricingSnapshot = {
	readonly pricing: PricingResult;
	readonly canonicalForm: string;
};

function canonicalMoney(amount: Money): [number, string] {
	// A tuple rather than an object: shorter in a log, and it cannot pick up a field.
	return [amount.amountMinor, amount.currency.toUpperCase()];
}

function canonicalAdjustment(adjustment: PriceAdjustment): unknown[] {
	return [adjustment.kind, adjustment.ref ?? null, adjustment.label ?? null, canonicalMoney(adjustment.amount)];
}

function canonicalLine(line: PricingLine): unknown[] {
	return [
		line.productRef,
		line.variantRef ?? null,
		line.quantity,
		canonicalMoney(line.baseUnitAmount),
		canonicalMoney(line.effectiveUnitAmount),
		canonicalMoney(line.lineSubtotal),
		line.adjustments.map(canonicalAdjustment),
	];
}

/**
 * The deterministic form of a price.
 *
 * Positional throughout, with the order fixed here, so two results that mean the same thing
 * serialise identically regardless of how their objects were built — and so adding a field
 * to `PricingResult` cannot change an existing comparison without someone editing this
 * function.
 *
 * Lines keep their order. Line order is a property of the priced cart, not an accident of
 * assembly the way submission line order is, so sorting them would erase information a
 * parity check wants.
 */
export function canonicalPricingForm(result: PricingResult): string {
	return JSON.stringify([
		result.currency.toUpperCase(),
		result.currencyExponent,
		result.lines.map(canonicalLine),
		canonicalMoney(result.subtotal),
		result.orderAdjustments.map(canonicalAdjustment),
		canonicalMoney(result.discountTotal),
		canonicalMoney(result.shippingAmount),
		result.taxAmount === null ? null : canonicalMoney(result.taxAmount),
		canonicalMoney(result.orderTotal),
		result.authority,
		result.priceListRef,
		result.pricingVersion,
		result.appliedOffer,
		result.appliedCoupon,
		result.pricedAt,
	]);
}

function deepFreeze<T>(value: T): T {
	if (value === null || typeof value !== 'object') return value;
	for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
	return Object.freeze(value);
}

/**
 * Captures a price as applied: cloned, frozen, and paired with its canonical form.
 *
 * The clone is what makes the guarantee real. Every array and every `Money` is rebuilt, so
 * the snapshot shares no object with the price list, the coupon or the market configuration
 * that produced it, and a later edit to any of them cannot reach an order that has already
 * been priced.
 *
 * Deliberately not persisted here. The canonical order table does not exist yet, and the
 * point of this shape is that it can be written next to one when it does.
 */
export function capturePricingSnapshot(result: PricingResult): PricingSnapshot {
	const copyMoney = (amount: Money): Money => ({amountMinor: amount.amountMinor, currency: amount.currency});
	const copyAdjustment = (adjustment: PriceAdjustment): PriceAdjustment => ({
		kind: adjustment.kind,
		ref: adjustment.ref,
		label: adjustment.label,
		amount: copyMoney(adjustment.amount),
	});

	const pricing: PricingResult = {
		currency: result.currency,
		currencyExponent: result.currencyExponent,
		lines: result.lines.map(line => ({
			productRef: line.productRef,
			variantRef: line.variantRef,
			quantity: line.quantity,
			baseUnitAmount: copyMoney(line.baseUnitAmount),
			effectiveUnitAmount: copyMoney(line.effectiveUnitAmount),
			lineSubtotal: copyMoney(line.lineSubtotal),
			adjustments: line.adjustments.map(copyAdjustment),
		})),
		subtotal: copyMoney(result.subtotal),
		orderAdjustments: result.orderAdjustments.map(copyAdjustment),
		discountTotal: copyMoney(result.discountTotal),
		shippingAmount: copyMoney(result.shippingAmount),
		taxAmount: result.taxAmount === null ? null : copyMoney(result.taxAmount),
		orderTotal: copyMoney(result.orderTotal),
		authority: result.authority,
		priceListRef: result.priceListRef,
		pricingVersion: result.pricingVersion,
		appliedOffer: result.appliedOffer,
		appliedCoupon: result.appliedCoupon,
		pricedAt: result.pricedAt,
	};

	return Object.freeze({pricing: deepFreeze(pricing), canonicalForm: canonicalPricingForm(pricing)});
}
