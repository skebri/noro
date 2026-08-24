import {describe, expect, it} from 'vitest';

import type {CommercialResolution} from '@/modules/commerce';

import {isPricingConfigurationFailure, isPricingFailureRetryable, pricingFailure} from './errors';
import {money} from './money';
import {canonicalPricingForm, capturePricingSnapshot, checkPricingResult} from './snapshot';
import type {PriceAdjustment, PricingContext, PricingLine, PricingResult, PricingSelection} from './types';
import {pricingSelection, pricingSelectionLine} from './types';

/**
 * The pricing contract.
 *
 * Fixtures are the live Serbian numbers, because the rounding cases that matter are real
 * ones. Three packs of Noro Drops cost 4.790 RSD — 479.000 minor units — which does not
 * divide by three, and that single fact is what forces the line subtotal rather than the
 * unit price to be authoritative.
 */

const RS: PricingContext = {
	marketCode: 'RS',
	countryIso2: 'RS',
	marketCountryId: 'mc-rs',
	currency: 'RSD',
	currencyExponent: 2,
	vatRateBp: 2000,
	priceList: 'price_list:rs_retail',
};

/** Croatia inside the Balkan cash-on-delivery operation: euros, and VAT unverified. */
const BALKAN_HR: PricingContext = {
	marketCode: 'BALKAN_COD',
	countryIso2: 'HR',
	marketCountryId: 'mc-balkan-hr',
	currency: 'EUR',
	currencyExponent: 2,
	vatRateBp: null,
	priceList: 'price_list:balkan_cod',
};

const rsd = (amountMinor: number) => money(amountMinor, 'RSD');

function line(overrides: Partial<PricingLine> = {}): PricingLine {
	return {
		productRef: 'noro-drops',
		variantRef: null,
		quantity: 1,
		baseUnitAmount: rsd(199_000),
		effectiveUnitAmount: rsd(199_000),
		lineSubtotal: rsd(199_000),
		adjustments: [],
		...overrides,
	};
}

function result(overrides: Partial<PricingResult> = {}): PricingResult {
	const lines = overrides.lines ?? [line()];
	const subtotal = rsd(lines.reduce((total, entry) => total + entry.lineSubtotal.amountMinor, 0));

	return {
		currency: 'RSD',
		currencyExponent: 2,
		lines,
		subtotal,
		orderAdjustments: [],
		discountTotal: rsd(0),
		shippingAmount: rsd(28_000),
		taxAmount: null,
		orderTotal: rsd(subtotal.amountMinor + 28_000),
		authority: 'test',
		priceListRef: 'price_list:rs_retail',
		pricingVersion: null,
		appliedOffer: null,
		appliedCoupon: null,
		pricedAt: '2026-08-15T00:00:00.000Z',
		...overrides,
	};
}

// ── The trust boundary ───────────────────────────────────────────────────────────

describe('a client cannot assert a price', () => {
	it('refuses a line carrying a unit price', () => {
		const parsed = pricingSelectionLine.safeParse({productRef: 'noro-drops', quantity: 3, unitPrice: 1});
		expect(parsed.success).toBe(false);
		expect(parsed.error?.issues[0]?.code).toBe('unrecognized_keys');
	});

	it.each(['unitPrice', 'price', 'unit_price', 'amount', 'lineTotal', 'total', 'discount'])(
		'refuses a line carrying %s',
		field => {
			expect(pricingSelectionLine.safeParse({productRef: 'noro-drops', quantity: 1, [field]: 999}).success).toBe(
				false,
			);
		},
	);

	it.each(['total', 'subtotal', 'discountAmount', 'shippingAmount', 'currency', 'priceListRef'])(
		'refuses a selection carrying %s',
		field => {
			expect(pricingSelection.safeParse({lines: [{productRef: 'a', quantity: 1}], [field]: 1}).success).toBe(false);
		},
	);

	it('refuses rather than strips, so a source sending a price finds out', () => {
		// zod's default is to strip. Stripping is what let the shop checkout post `unit_price`
		// for a year while believing it applied.
		const parsed = pricingSelectionLine.safeParse({productRef: 'noro-drops', quantity: 1, unitPrice: 1});
		expect(parsed.success).toBe(false);
		expect((parsed.error?.issues[0] as {keys?: string[]} | undefined)?.keys).toEqual(['unitPrice']);
	});

	it('accepts the references a client may legitimately name', () => {
		const parsed = pricingSelection.safeParse({
			lines: [{productRef: 'noro-drops', variantRef: '42', quantity: 3}],
			selectedOffer: 'tier:3',
			couponCode: 'CLUB10',
			shippingMethodRef: 'post-express',
		});
		expect(parsed.success).toBe(true);
	});

	it('has no monetary field anywhere in the selection type', () => {
		// The compile-time half of the same guarantee. `Record<keyof …>` demands every key and
		// excess-property checking refuses any other, so adding a `total` to `PricingSelection`
		// stops compiling here rather than quietly becoming acceptable input.
		const fields: Record<keyof PricingSelection, true> = {
			lines: true,
			selectedOffer: true,
			couponCode: true,
			shippingMethodRef: true,
		};

		expect(Object.keys(fields).sort()).toEqual(['couponCode', 'lines', 'selectedOffer', 'shippingMethodRef']);
	});
});

describe('PricingContext', () => {
	it('is satisfied by a resolved commercial context', () => {
		// Compile-time only, and the reason pricing declares its own context type instead of
		// importing one: if `CommercialResolution` loses a field or changes a type, this stops
		// compiling rather than the two drifting apart.
		const asPricingContext = (resolution: CommercialResolution): PricingContext => resolution;

		expect(asPricingContext).toBeTypeOf('function');
	});
});

// ── Invariants ───────────────────────────────────────────────────────────────────

describe('checkPricingResult', () => {
	it('accepts a coherent price', () => {
		expect(checkPricingResult(result(), RS)).toEqual([]);
	});

	it('accepts the three-pack whose unit price does not divide evenly', () => {
		// 479.000 ÷ 3 is 159.666.67. The line subtotal is authoritative and the effective unit
		// amount is display only, so this has to pass. `CanonicalOrderLine` now reconciles the
		// same way; the assignability tests in `modules/commerce/order.test.ts` keep the two
		// shapes translatable.
		const threePack = line({
			quantity: 3,
			baseUnitAmount: rsd(199_000),
			effectiveUnitAmount: rsd(159_667),
			lineSubtotal: rsd(479_000),
			adjustments: [{kind: 'quantity_tier', ref: 'tier:3', label: '3 PAKOVANJA', amount: rsd(-118_000)}],
		});

		expect(checkPricingResult(result({lines: [threePack]}), RS)).toEqual([]);
	});

	it('rejects a currency that is not the market’s', () => {
		// §11 in one test: the numbers are internally consistent and the customer is charged
		// in the wrong money.
		const problems = checkPricingResult(result(), {...RS, currency: 'MKD'});
		expect(problems.map(problem => problem.code)).toContain('context_currency_mismatch');
	});

	it('rejects a mixed-currency price', () => {
		const problems = checkPricingResult(result({shippingAmount: money(280, 'EUR')}), RS);
		expect(problems.some(problem => problem.code === 'currency_mismatch')).toBe(true);
	});

	it('rejects a mismatched currency exponent', () => {
		const problems = checkPricingResult(result(), {...RS, currencyExponent: 0});
		expect(problems.map(problem => problem.code)).toContain('currency_exponent_mismatch');
	});

	it('rejects a price from a different list than the membership resolves', () => {
		const problems = checkPricingResult(result({priceListRef: 'price_list:eu_card'}), RS);
		expect(problems.map(problem => problem.code)).toContain('price_list_mismatch');
	});

	it('rejects a line subtotal that is not its parts', () => {
		const problems = checkPricingResult(result({lines: [line({lineSubtotal: rsd(198_999)})]}), RS);
		expect(problems.map(problem => problem.code)).toContain('line_subtotal_mismatch');
	});

	it('rejects a subtotal that is not the sum of the lines', () => {
		const problems = checkPricingResult(result({subtotal: rsd(1), orderTotal: rsd(28_001)}), RS);
		expect(problems.map(problem => problem.code)).toContain('subtotal_mismatch');
	});

	it('rejects a positive discount', () => {
		const coupon: PriceAdjustment = {kind: 'coupon', ref: 'CLUB10', label: null, amount: rsd(25_000)};
		const problems = checkPricingResult(
			result({orderAdjustments: [coupon], discountTotal: rsd(25_000), orderTotal: rsd(252_000)}),
			RS,
		);
		expect(problems.map(problem => problem.code)).toContain('discount_not_negative');
	});

	it('rejects a discount total that is not the sum of its adjustments', () => {
		const coupon: PriceAdjustment = {kind: 'coupon', ref: 'CLUB10', label: null, amount: rsd(-25_000)};
		const problems = checkPricingResult(
			result({orderAdjustments: [coupon], discountTotal: rsd(-50_000), orderTotal: rsd(177_000)}),
			RS,
		);
		expect(problems.map(problem => problem.code)).toContain('discount_total_mismatch');
	});

	it('accepts a coupon that reconciles', () => {
		const coupon: PriceAdjustment = {kind: 'coupon', ref: 'CLUB10', label: '250 RSD', amount: rsd(-25_000)};
		expect(
			checkPricingResult(
				result({
					orderAdjustments: [coupon],
					discountTotal: rsd(-25_000),
					orderTotal: rsd(199_000 - 25_000 + 28_000),
					appliedCoupon: 'CLUB10',
				}),
				RS,
			),
		).toEqual([]);
	});

	it('rejects a total that is not subtotal plus discount plus shipping', () => {
		const problems = checkPricingResult(result({orderTotal: rsd(999)}), RS);
		expect(problems.map(problem => problem.code)).toContain('order_total_mismatch');
	});

	it('rejects a negative total', () => {
		const problems = checkPricingResult(
			result({
				orderAdjustments: [{kind: 'coupon', ref: 'X', label: null, amount: rsd(-500_000)}],
				discountTotal: rsd(-500_000),
				orderTotal: rsd(199_000 - 500_000 + 28_000),
			}),
			RS,
		);
		expect(problems.map(problem => problem.code)).toContain('negative_order_total');
	});

	it('rejects an empty price', () => {
		const problems = checkPricingResult(
			result({lines: [], subtotal: rsd(0), orderTotal: rsd(28_000)}),
			RS,
		);
		expect(problems.map(problem => problem.code)).toContain('empty_pricing');
	});

	it('reports every problem rather than the first', () => {
		const problems = checkPricingResult(result({currency: 'EUR', orderTotal: money(1, 'EUR')}), RS);
		expect(problems.length).toBeGreaterThan(1);
	});

	describe('tax', () => {
		it('accepts a null tax figure where the treatment is unverified', () => {
			// Every BALKAN_COD membership is here today. Null must not be an error.
			const eur = (amountMinor: number) => money(amountMinor, 'EUR');
			const priced = result({
				currency: 'EUR',
				lines: [line({baseUnitAmount: eur(1990), effectiveUnitAmount: eur(1990), lineSubtotal: eur(1990)})],
				subtotal: eur(1990),
				discountTotal: eur(0),
				shippingAmount: eur(0),
				taxAmount: null,
				orderTotal: eur(1990),
				priceListRef: 'price_list:balkan_cod',
			});

			expect(checkPricingResult(priced, BALKAN_HR)).toEqual([]);
		});

		it('refuses to state tax when the rate is unverified', () => {
			const eur = (amountMinor: number) => money(amountMinor, 'EUR');
			const priced = result({
				currency: 'EUR',
				lines: [line({baseUnitAmount: eur(1990), effectiveUnitAmount: eur(1990), lineSubtotal: eur(1990)})],
				subtotal: eur(1990),
				discountTotal: eur(0),
				shippingAmount: eur(0),
				taxAmount: eur(332),
				orderTotal: eur(1990),
				priceListRef: 'price_list:balkan_cod',
			});

			expect(checkPricingResult(priced, BALKAN_HR).map(problem => problem.code)).toContain(
				'tax_stated_without_verified_rate',
			);
		});

		it('treats tax as contained in the total, not added to it', () => {
			// 20 % of a tax-inclusive 227.000 is 37.833, and the total does not change. A
			// result claiming more tax than total has added it instead of extracting it.
			const problems = checkPricingResult(result({taxAmount: rsd(300_000)}), RS);
			expect(problems.map(problem => problem.code)).toContain('tax_exceeds_total');
		});

		it('accepts tax extracted from a tax-inclusive total', () => {
			expect(checkPricingResult(result({taxAmount: rsd(37_833)}), RS)).toEqual([]);
		});
	});
});

// ── Snapshot ─────────────────────────────────────────────────────────────────────

describe('capturePricingSnapshot', () => {
	it('produces the same canonical form for the same price', () => {
		expect(capturePricingSnapshot(result()).canonicalForm).toBe(capturePricingSnapshot(result()).canonicalForm);
	});

	it('produces the same canonical form regardless of how the object was built', () => {
		const assembled: PricingResult = {...result()};
		expect(canonicalPricingForm(assembled)).toBe(canonicalPricingForm(result()));
	});

	it('changes its canonical form when any amount changes', () => {
		expect(canonicalPricingForm(result({shippingAmount: rsd(0), orderTotal: rsd(199_000)}))).not.toBe(
			canonicalPricingForm(result()),
		);
	});

	it('distinguishes the same number in a different currency', () => {
		// The failure a bare-number model cannot see: 1990 EUR and 1990 RSD are not one price.
		const asEur = canonicalPricingForm(
			result({
				currency: 'EUR',
				lines: [line({baseUnitAmount: money(199_000, 'EUR'), effectiveUnitAmount: money(199_000, 'EUR'), lineSubtotal: money(199_000, 'EUR')})],
				subtotal: money(199_000, 'EUR'),
				discountTotal: money(0, 'EUR'),
				shippingAmount: money(28_000, 'EUR'),
				orderTotal: money(227_000, 'EUR'),
			}),
		);
		expect(asEur).not.toBe(canonicalPricingForm(result()));
	});

	it('does not change when the price list it came from is edited afterwards', () => {
		// §22. The configuration object and the snapshot must not share structure, or a price
		// change next quarter rewrites an order from this one.
		const livePrice = {amountMinor: 199_000, currency: 'RSD'};
		const snapshot = capturePricingSnapshot(
			result({lines: [line({baseUnitAmount: livePrice, effectiveUnitAmount: livePrice, lineSubtotal: livePrice})]}),
		);
		const before = snapshot.canonicalForm;

		livePrice.amountMinor = 249_000;

		expect(snapshot.pricing.lines[0]!.baseUnitAmount.amountMinor).toBe(199_000);
		expect(canonicalPricingForm(snapshot.pricing)).toBe(before);
	});

	it('does not change when an adjustment list is appended to afterwards', () => {
		const liveAdjustments: PriceAdjustment[] = [];
		const snapshot = capturePricingSnapshot(result({orderAdjustments: liveAdjustments}));

		liveAdjustments.push({kind: 'coupon', ref: 'LATER', label: null, amount: rsd(-1)});

		expect(snapshot.pricing.orderAdjustments).toHaveLength(0);
	});

	it('is frozen all the way down', () => {
		const snapshot = capturePricingSnapshot(result());
		expect(Object.isFrozen(snapshot)).toBe(true);
		expect(Object.isFrozen(snapshot.pricing)).toBe(true);
		expect(Object.isFrozen(snapshot.pricing.lines)).toBe(true);
		expect(Object.isFrozen(snapshot.pricing.lines[0])).toBe(true);
		expect(Object.isFrozen(snapshot.pricing.lines[0]!.baseUnitAmount)).toBe(true);
		expect(Object.isFrozen(snapshot.pricing.subtotal)).toBe(true);
	});

	it('keeps a price that still satisfies its invariants', () => {
		const snapshot = capturePricingSnapshot(result());
		expect(checkPricingResult(snapshot.pricing, RS)).toEqual([]);
	});

	it('carries what the price is traceable to', () => {
		const snapshot = capturePricingSnapshot(
			result({authority: 'crm.price-cart', priceListRef: 'price_list:rs_retail', appliedOffer: 'tier:3', appliedCoupon: 'CLUB10'}),
		);

		expect(snapshot.pricing.authority).toBe('crm.price-cart');
		expect(snapshot.pricing.priceListRef).toBe('price_list:rs_retail');
		expect(snapshot.pricing.appliedOffer).toBe('tier:3');
		expect(snapshot.pricing.appliedCoupon).toBe('CLUB10');
		expect(snapshot.pricing.pricedAt).toBe('2026-08-15T00:00:00.000Z');
	});
});

// ── Failure taxonomy ─────────────────────────────────────────────────────────────

describe('pricing failures', () => {
	it('classifies who has to act', () => {
		expect(pricingFailure('price_list_not_resolved', 'x').origin).toBe('configuration');
		expect(pricingFailure('coupon_expired', 'x').origin).toBe('customer_input');
		expect(pricingFailure('authority_unavailable', 'x').origin).toBe('authority');
	});

	it('treats only an authority failure as worth retrying', () => {
		expect(isPricingFailureRetryable('authority_unavailable')).toBe(true);
		expect(isPricingFailureRetryable('authority_response_invalid')).toBe(true);
		expect(isPricingFailureRetryable('price_not_configured')).toBe(false);
		expect(isPricingFailureRetryable('coupon_not_found')).toBe(false);
	});

	it('separates a Noro decision from bad customer input', () => {
		expect(isPricingConfigurationFailure('price_list_currency_mismatch')).toBe(true);
		expect(isPricingConfigurationFailure('quantity_not_offered')).toBe(false);
	});

	it('carries no amount', () => {
		// A failure that suggested a price would be the client-side fallback in another shape.
		expect(Object.keys(pricingFailure('price_not_configured', 'no price'))).toEqual(['code', 'origin', 'detail']);
	});
});
