import {describe, expect, it} from 'vitest';

import type {PriceAdjustment, PricingLine, PricingResult} from '@/modules/pricing';
import {capturePricingSnapshot, money} from '@/modules/pricing';

import {
	type CanonicalOrder,
	type CanonicalOrderLine,
	checkOrderMoney,
	effectiveUnitAmount,
	idempotencyKeyFor,
	type OrderAdjustment,
	type OrderMoney,
	type OrderPricingProvenance,
	orderSubmission,
} from './order';

// ── Fixtures ─────────────────────────────────────────────────────────────────────

/**
 * Adds a key that must be rejected.
 *
 * The key is passed as a string rather than written as an object literal on purpose:
 * the `no-restricted-syntax` rule guarding P0-1 makes a literal `unit_price` property
 * an ESLint error anywhere under `src/`, including in a test asserting that it is
 * rejected. Building the object dynamically satisfies both the rule and the test.
 */
function withKey(base: object, key: string, value: unknown): Record<string, unknown> {
	return {...base, [key]: value};
}

function validSubmission(overrides: Record<string, unknown> = {}) {
	return {
		source: 'landing_page',
		sourceReference: 'lp-sub-4471',
		customer: {
			firstName: 'Milica',
			lastName: 'Jovanović',
			phone: '+381641234567',
			address: 'Kneza Miloša 12',
			city: 'Beograd',
			postalCode: '11000',
			country: 'Srbija',
		},
		attribution: {domainOrigin: 'drops.noro.rs'},
		...overrides,
	};
}

const rsd = (amountMinor: number) => money(amountMinor, 'RSD');
const eur = (amountMinor: number) => money(amountMinor, 'EUR');

/** Two packs of Noro Drops at the live single price of 1.990 RSD, with the pack discount. */
function line(overrides: Partial<CanonicalOrderLine> = {}): CanonicalOrderLine {
	return {
		canonicalSku: 'NORO-DROPS-1',
		channelSku: 'drops-1pak',
		channelProductId: null,
		channelVariantId: null,
		channelHandle: 'noro-drops',
		omsProductCode: null,
		description: 'Noro Drops',
		orderedQuantity: 2,
		fulfilmentQuantity: 2,
		baseUnitAmount: rsd(199_000),
		baseAmount: rsd(398_000),
		adjustments: [],
		lineSubtotal: rsd(398_000),
		offerRef: null,
		tierRef: null,
		...overrides,
	};
}

const coupon: OrderAdjustment = {kind: 'coupon', ref: 'CLUB500', label: '500 RSD', amount: rsd(-50_000)};

/** Subtotal 3980, coupon -500, shipping 280, total 3760, COD 3760 — RSD minor units. */
function codMoney(overrides: Partial<OrderMoney> = {}): OrderMoney {
	return {
		currency: 'RSD',
		currencyExponent: 2,
		subtotal: rsd(398_000),
		orderAdjustments: [coupon],
		discountAmount: rsd(-50_000),
		shippingAmount: rsd(28_000),
		taxAmount: null,
		taxRateBp: null,
		taxIncluded: null,
		orderTotal: rsd(376_000),
		codAmount: rsd(376_000),
		pricing: null,
		...overrides,
	};
}

function order(overrides: Partial<Pick<CanonicalOrder, 'money' | 'lines' | 'paymentMethod'>> = {}) {
	return {
		money: codMoney(),
		lines: [line()],
		paymentMethod: 'cod' as const,
		...overrides,
	};
}

/**
 * A COD order of exactly one line, with the order money derived from it.
 *
 * Lets a regression case state only the offer it is about — the pack, the price and the
 * quantity — rather than restating five reconciled totals around it.
 */
function orderOf(single: CanonicalOrderLine, shippingMinor = 0) {
	const total = single.lineSubtotal.amountMinor + shippingMinor;
	return {
		money: codMoney({
			subtotal: rsd(single.lineSubtotal.amountMinor),
			orderAdjustments: [],
			discountAmount: rsd(0),
			shippingAmount: rsd(shippingMinor),
			orderTotal: rsd(total),
			codAmount: rsd(total),
		}),
		lines: [single],
		paymentMethod: 'cod' as const,
	};
}

// ── Idempotency ──────────────────────────────────────────────────────────────────

describe('idempotencyKeyFor', () => {
	it('derives a stable key from the source reference', () => {
		// Stable across retries is the whole point: a client-generated UUID changes on
		// reload and cannot prevent the duplicate that actually happens.
		expect(idempotencyKeyFor('shopify_rs', '5544332211')).toBe('shopify_rs:5544332211');
		expect(idempotencyKeyFor('shopify_rs', '5544332211')).toBe(idempotencyKeyFor('shopify_rs', '5544332211'));
	});

	it('namespaces by source so identical references do not collide', () => {
		// Shopify order 1001 and spreadsheet row 1001 are different orders.
		expect(idempotencyKeyFor('shopify_rs', '1001')).not.toBe(idempotencyKeyFor('sheet_import', '1001'));
	});

	it('trims the reference, since sheet cells carry stray whitespace', () => {
		expect(idempotencyKeyFor('sheet_import', '  row-42  ')).toBe('sheet_import:row-42');
	});
});

// ── Submission parsing ───────────────────────────────────────────────────────────

describe('orderSubmission — accepts what the sources really send', () => {
	it('parses a landing-page submission with no items and no email', () => {
		// COD orders are routinely placed without an email, and tier-based landing
		// pages send no line items at all.
		const parsed = orderSubmission.parse(validSubmission({selectedOffer: '2'}));
		expect(parsed.items).toEqual([]);
		expect(parsed.customer.email).toBeUndefined();
		expect(parsed.selectedOffer).toBe('2');
	});

	it('leaves the country as raw text for the normaliser', () => {
		// Nine sources will not agree on a format. Normalisation is a separate step so
		// an unrecognised value becomes an operator exception rather than a parse error
		// that loses the order.
		expect(orderSubmission.parse(validSubmission()).customer.country).toBe('Srbija');
		const srb = orderSubmission.parse(
			validSubmission({customer: {...validSubmission().customer, country: 'SRB'}}),
		);
		expect(srb.customer.country).toBe('SRB');
	});

	it('trims whitespace on submitted strings', () => {
		const parsed = orderSubmission.parse(
			validSubmission({customer: {...validSubmission().customer, firstName: '  Milica  '}}),
		);
		expect(parsed.customer.firstName).toBe('Milica');
	});

	it('accepts a shop submission with channel identifiers', () => {
		const parsed = orderSubmission.parse(
			validSubmission({
				source: 'shop',
				items: [{handle: 'noro-drops', channelVariantId: '77123', quantity: 3}],
			}),
		);
		expect(parsed.items[0]).toMatchObject({handle: 'noro-drops', quantity: 3});
	});
});

describe('orderSubmission — rejects what must never reach the domain', () => {
	it('rejects an unexpected key, including a price', () => {
		// The reason for .strict(). P0-1 in the audit records the current checkout
		// posting a per-line price from the browser; this makes a repeat fail on the
		// first submission rather than after a month of silently discarded discounts.
		expect(() => orderSubmission.parse(withKey(validSubmission(), 'unit_price', 1))).toThrow();
		expect(() => orderSubmission.parse(withKey(validSubmission(), 'total', 1))).toThrow();
		expect(() => orderSubmission.parse(withKey(validSubmission(), 'codAmount', 1))).toThrow();
	});

	it('rejects a price inside a line item', () => {
		const item = withKey({handle: 'noro-drops', quantity: 1}, 'unit_price', 1);
		expect(() => orderSubmission.parse(validSubmission({items: [item]}))).toThrow();
	});

	it('requires a source reference, since without one there is no idempotency', () => {
		const {sourceReference: _omitted, ...withoutReference} = validSubmission();
		expect(() => orderSubmission.parse(withoutReference)).toThrow();
		expect(() => orderSubmission.parse(validSubmission({sourceReference: '   '}))).toThrow();
	});

	it('requires a country, because a default would route to the wrong courier', () => {
		const {country: _omitted, ...customer} = validSubmission().customer;
		expect(() => orderSubmission.parse(validSubmission({customer}))).toThrow();
	});

	it('requires domainOrigin, the only field naming which of the nine sites sent the order', () => {
		expect(() => orderSubmission.parse(validSubmission({attribution: {}}))).toThrow();
	});

	it('rejects an unknown source', () => {
		expect(() => orderSubmission.parse(validSubmission({source: 'carrier_pigeon'}))).toThrow();
	});

	it('rejects a zero or fractional quantity', () => {
		expect(() => orderSubmission.parse(validSubmission({items: [{handle: 'x', quantity: 0}]}))).toThrow();
		expect(() => orderSubmission.parse(validSubmission({items: [{handle: 'x', quantity: 1.5}]}))).toThrow();
		expect(() => orderSubmission.parse(validSubmission({items: [{handle: 'x', quantity: -1}]}))).toThrow();
	});
});

// ── Money invariants ─────────────────────────────────────────────────────────────

describe('checkOrderMoney — a correct order', () => {
	it('reports no problems', () => {
		expect(checkOrderMoney(order())).toEqual([]);
	});

	it('accepts a card order with no COD amount', () => {
		expect(
			checkOrderMoney(
				order({
					paymentMethod: 'card',
					money: codMoney({currency: 'EUR', ...eurAmounts(), codAmount: eur(0)}),
					lines: [eurLine()],
				}),
			),
		).toEqual([]);
	});
});

/** EUR equivalents of the RSD fixture, so the card case is internally consistent. */
function eurAmounts() {
	return {
		subtotal: eur(3_980),
		orderAdjustments: [{kind: 'coupon', ref: 'CLUB500', label: null, amount: eur(-500)} as OrderAdjustment],
		discountAmount: eur(-500),
		shippingAmount: eur(280),
		orderTotal: eur(3_760),
	};
}

function eurLine(overrides: Partial<CanonicalOrderLine> = {}): CanonicalOrderLine {
	return line({
		baseUnitAmount: eur(1_990),
		baseAmount: eur(3_980),
		lineSubtotal: eur(3_980),
		...overrides,
	});
}

// ── The offers Noro actually sells (§20) ─────────────────────────────────────────

/**
 * Every verified pack total, priced from the live single-unit price.
 *
 * These are the cases the old `lineTotal === unitPrice × quantity` rule could not hold:
 * none of 479.000, 499.000 or 529.000 minor units divides by three, so satisfying it
 * required rounding a unit price and charging a total the customer was never quoted.
 */
const NON_DIVISIBLE_PACKS = [
	{product: 'Drops', canonicalSku: 'NORO-DROPS-3', unitMinor: 199_000, packMinor: 479_000, tierRef: 'tier:drops:3'},
	{product: 'MouthTape', canonicalSku: 'NORO-MTAPE-3', unitMinor: 199_000, packMinor: 499_000, tierRef: 'tier:mtape:3'},
	{product: 'EarPlugs', canonicalSku: 'NORO-EARPLUGS-3', unitMinor: 219_000, packMinor: 529_000, tierRef: 'tier:earplugs:3'},
] as const;

describe('checkOrderMoney — the offers Noro actually sells', () => {
	it('accepts a single unit at the list price', () => {
		const single = line({
			canonicalSku: 'NORO-DROPS-1',
			orderedQuantity: 1,
			fulfilmentQuantity: 1,
			baseUnitAmount: rsd(199_000),
			baseAmount: rsd(199_000),
			lineSubtotal: rsd(199_000),
		});

		expect(checkOrderMoney(orderOf(single, 28_000))).toEqual([]);
	});

	it('accepts a pack total that does divide evenly', () => {
		// Two packs of Drops for 3.590 RSD. 359.000 ÷ 2 is exactly 179.500, so this case
		// worked under the old rule too — it is here to prove the new one did not trade
		// the divisible case away for the non-divisible one.
		const twoPack = line({
			canonicalSku: 'NORO-DROPS-2',
			adjustments: [{kind: 'quantity_tier', ref: 'tier:drops:2', label: '2 PAKOVANJA', amount: rsd(-39_000)}],
			lineSubtotal: rsd(359_000),
		});

		expect(checkOrderMoney(orderOf(twoPack))).toEqual([]);
		expect(effectiveUnitAmount(twoPack, 'ordered')).toEqual(rsd(179_500));
	});

	it.each(NON_DIVISIBLE_PACKS)(
		'accepts the $product three-pack at $packMinor, which does not divide by three',
		({canonicalSku, unitMinor, packMinor, tierRef}) => {
			const baseMinor = unitMinor * 3;
			const pack = line({
				canonicalSku,
				orderedQuantity: 3,
				fulfilmentQuantity: 3,
				baseUnitAmount: rsd(unitMinor),
				baseAmount: rsd(baseMinor),
				adjustments: [{kind: 'quantity_tier', ref: tierRef, label: '3 PAKOVANJA', amount: rsd(packMinor - baseMinor)}],
				lineSubtotal: rsd(packMinor),
				tierRef,
			});

			expect(checkOrderMoney(orderOf(pack))).toEqual([]);

			// The fact that forced the change: no integer unit price reproduces this total.
			expect(packMinor % 3).not.toBe(0);
			const perUnit = effectiveUnitAmount(pack, 'ordered');
			expect(perUnit.amountMinor * 3).not.toBe(packMinor);
		},
	);

	it('accepts a pack total from an authority that quotes no unit price', () => {
		// The CRM's `price-cart` may return a line amount and nothing else. Null says so;
		// dividing 479.000 by three to invent one is the mistake the null exists to avoid.
		const pack = line({
			canonicalSku: 'NORO-DROPS-3',
			orderedQuantity: 3,
			fulfilmentQuantity: 3,
			baseUnitAmount: null,
			baseAmount: rsd(479_000),
			adjustments: [],
			lineSubtotal: rsd(479_000),
			tierRef: 'tier:drops:3',
		});

		expect(checkOrderMoney(orderOf(pack))).toEqual([]);
	});

	it('represents 3+1 as three paid and four shipped', () => {
		// PRICE_CONFIG['4490'].quantity is 4 against a tier the customer reads as "buy
		// three". Quantity four at a discount loses the offer; quantity three loses a pack
		// from the parcel. Only two numbers keep the courier and the margin report correct.
		const promo = line({
			canonicalSku: 'NORO-TRAKICE-1',
			channelHandle: 'noro-trakice-za-disanje',
			description: 'Noro Trakice za Nos',
			orderedQuantity: 3,
			fulfilmentQuantity: 4,
			baseUnitAmount: rsd(189_000),
			baseAmount: rsd(567_000),
			adjustments: [{kind: 'promotion', ref: 'offer:3plus1', label: '3+1 PAKOVANJE', amount: rsd(-118_000)}],
			lineSubtotal: rsd(449_000),
			offerRef: 'offer:3plus1',
		});

		expect(checkOrderMoney(orderOf(promo))).toEqual([]);
		expect(promo.orderedQuantity).not.toBe(promo.fulfilmentQuantity);
		// The granted pack is free: it changes what ships, never what the line costs.
		expect(promo.lineSubtotal).toEqual(rsd(449_000));
	});

	it('represents a bundle as its own product rather than a discount on its parts', () => {
		// `noro-sleep-bundle` has its own handle, its own SKU and its own price of 2.690
		// RSD. Modelling it as two discounted component lines would invent a decomposition
		// nothing has verified, and the audit found several bundles carry no SKU at all.
		const bundle = line({
			canonicalSku: 'NORO-SLEEP-BUNDLE',
			channelSku: null,
			channelHandle: 'noro-sleep-bundle',
			description: 'Noro Sleep Bundle',
			orderedQuantity: 1,
			fulfilmentQuantity: 1,
			baseUnitAmount: rsd(269_000),
			baseAmount: rsd(269_000),
			lineSubtotal: rsd(269_000),
		});

		expect(checkOrderMoney(orderOf(bundle, 28_000))).toEqual([]);
		expect(bundle.adjustments).toEqual([]);
	});

	it('accepts several offers on one order', () => {
		const threePack = line({
			canonicalSku: 'NORO-DROPS-3',
			orderedQuantity: 3,
			fulfilmentQuantity: 3,
			baseUnitAmount: rsd(199_000),
			baseAmount: rsd(597_000),
			adjustments: [{kind: 'quantity_tier', ref: 'tier:drops:3', label: null, amount: rsd(-118_000)}],
			lineSubtotal: rsd(479_000),
			tierRef: 'tier:drops:3',
		});
		const bundle = line({
			canonicalSku: 'NORO-SLEEP-BUNDLE',
			orderedQuantity: 1,
			fulfilmentQuantity: 1,
			baseUnitAmount: rsd(269_000),
			baseAmount: rsd(269_000),
			lineSubtotal: rsd(269_000),
		});

		expect(
			checkOrderMoney({
				paymentMethod: 'cod',
				lines: [threePack, bundle],
				money: codMoney({
					subtotal: rsd(748_000),
					orderTotal: rsd(726_000),
					codAmount: rsd(726_000),
				}),
			}),
		).toEqual([]);
	});
});

// ── Line arithmetic ──────────────────────────────────────────────────────────────

describe('checkOrderMoney — line arithmetic', () => {
	it('catches a line subtotal that is not its base plus its adjustments', () => {
		const problems = checkOrderMoney(
			orderOf(line({adjustments: [{kind: 'quantity_tier', ref: 't', label: null, amount: rsd(-39_000)}]})),
		);
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'line_subtotal_mismatch', field: 'lines[0].lineSubtotal'}),
		);
	});

	it('catches a base amount that is not the unit price times the quantity', () => {
		const problems = checkOrderMoney(orderOf(line({baseAmount: rsd(400_000), lineSubtotal: rsd(400_000)})));
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'base_amount_mismatch', field: 'lines[0].baseAmount'}),
		);
	});

	it('catches a positive line adjustment, the direction that overcharges', () => {
		const problems = checkOrderMoney(
			orderOf(
				line({
					adjustments: [{kind: 'quantity_tier', ref: 't', label: null, amount: rsd(39_000)}],
					lineSubtotal: rsd(437_000),
				}),
			),
		);
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'discount_not_negative', field: 'lines[0].adjustments[0].amount'}),
		);
	});

	it('catches a line discounted below nothing', () => {
		const problems = checkOrderMoney(
			orderOf(
				line({
					adjustments: [{kind: 'promotion', ref: 'p', label: null, amount: rsd(-400_000)}],
					lineSubtotal: rsd(-2_000),
				}),
			),
		);
		expect(problems.map(problem => problem.code)).toContain('negative_line_subtotal');
	});

	it('accepts a line with no unit price and no adjustments to reconcile against', () => {
		expect(checkOrderMoney(orderOf(line({baseUnitAmount: null})))).toEqual([]);
	});
});

// ── Quantity semantics ───────────────────────────────────────────────────────────

describe('checkOrderMoney — quantity', () => {
	it('catches a fractional or zero quantity', () => {
		expect(checkOrderMoney(orderOf(line({orderedQuantity: 0}))).map(problem => problem.code)).toContain(
			'invalid_quantity',
		);
		expect(checkOrderMoney(orderOf(line({fulfilmentQuantity: 1.5}))).map(problem => problem.code)).toContain(
			'invalid_quantity',
		);
	});

	it('catches shipping fewer units than were paid for', () => {
		// A promotion grants more than was bought. Fewer is a picking error, and a priced
		// record that can express it is one an under-shipment can hide inside.
		const problems = checkOrderMoney(orderOf(line({orderedQuantity: 2, fulfilmentQuantity: 1})));
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'fulfilment_below_ordered', field: 'lines[0].fulfilmentQuantity'}),
		);
	});

	it('does not let the granted quantity touch the money', () => {
		// The only thing separating a free pack from a charged one.
		const paidForThree = line({
			orderedQuantity: 3,
			fulfilmentQuantity: 3,
			baseUnitAmount: rsd(189_000),
			baseAmount: rsd(567_000),
			adjustments: [{kind: 'promotion', ref: 'offer:3plus1', label: null, amount: rsd(-118_000)}],
			lineSubtotal: rsd(449_000),
		});

		expect(checkOrderMoney(orderOf({...paidForThree, fulfilmentQuantity: 4}))).toEqual(
			checkOrderMoney(orderOf(paidForThree)),
		);
	});
});

// ── Line-level versus order-level (§8) ───────────────────────────────────────────

describe('checkOrderMoney — line-level versus order-level', () => {
	it('catches a subtotal that is not the sum of the lines', () => {
		const problems = checkOrderMoney(order({money: codMoney({subtotal: rsd(999_000)})}));
		expect(problems).toContainEqual(expect.objectContaining({code: 'subtotal_mismatch', field: 'money.subtotal'}));
	});

	it('catches a discount that is not the sum of the order adjustments', () => {
		const problems = checkOrderMoney(order({money: codMoney({orderAdjustments: []})}));
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'discount_total_mismatch', field: 'money.discountAmount'}),
		);
	});

	it('refuses a shipping discount on a product line, which would count it twice', () => {
		const problems = checkOrderMoney(
			orderOf(
				line({
					adjustments: [{kind: 'shipping_discount', ref: 'free-shipping', label: null, amount: rsd(-28_000)}],
					lineSubtotal: rsd(370_000),
				}),
			),
		);
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'shipping_discount_on_line', field: 'lines[0].adjustments[0].kind'}),
		);
	});

	it('accepts a shipping discount at order level', () => {
		const free: OrderAdjustment = {kind: 'shipping_discount', ref: 'free-shipping', label: null, amount: rsd(-28_000)};
		expect(
			checkOrderMoney(
				order({
					money: codMoney({
						orderAdjustments: [coupon, free],
						discountAmount: rsd(-78_000),
						orderTotal: rsd(348_000),
						codAmount: rsd(348_000),
					}),
				}),
			),
		).toEqual([]);
	});

	it('keeps a quantity tier on the line and a coupon on the order', () => {
		// The shapes are the same; where they sit is what stops one being counted as both.
		const tiered = line({
			orderedQuantity: 3,
			fulfilmentQuantity: 3,
			baseAmount: rsd(597_000),
			adjustments: [{kind: 'quantity_tier', ref: 'tier:drops:3', label: null, amount: rsd(-118_000)}],
			lineSubtotal: rsd(479_000),
		});

		expect(
			checkOrderMoney({
				paymentMethod: 'cod',
				lines: [tiered],
				money: codMoney({subtotal: rsd(479_000), orderTotal: rsd(457_000), codAmount: rsd(457_000)}),
			}),
		).toEqual([]);
	});
});

// ── Tax (§12) ────────────────────────────────────────────────────────────────────

describe('checkOrderMoney — tax', () => {
	it('accepts a null tax figure where the treatment is unverified', () => {
		// Every BALKAN_COD membership is here today: vatRateBp is null on all four, and
		// null means unverified rather than zero.
		expect(checkOrderMoney(order())).toEqual([]);
		expect(order().money.taxAmount).toBeNull();
	});

	it('accepts Serbian VAT extracted from a tax-inclusive total', () => {
		// 20 % contained in 3.760 RSD is 626,67 — 62.667 minor units. Contained, not added:
		// adding it would overcharge every Serbian order by the VAT rate.
		expect(
			checkOrderMoney(order({money: codMoney({taxAmount: rsd(62_667), taxRateBp: 2000, taxIncluded: true})})),
		).toEqual([]);
	});

	it('refuses a tax figure with no rate behind it', () => {
		const problems = checkOrderMoney(order({money: codMoney({taxAmount: rsd(62_667), taxIncluded: true})}));
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'tax_stated_without_rate', field: 'money.taxAmount'}),
		);
	});

	it('refuses a tax figure that does not say whether it is inside the total', () => {
		const problems = checkOrderMoney(order({money: codMoney({taxAmount: rsd(62_667), taxRateBp: 2000})}));
		expect(problems.map(problem => problem.code)).toContain('tax_stated_without_rate');
	});

	it('refuses more tax than there is total to contain it', () => {
		const problems = checkOrderMoney(
			order({money: codMoney({taxAmount: rsd(400_000), taxRateBp: 2000, taxIncluded: true})}),
		);
		expect(problems.map(problem => problem.code)).toContain('tax_exceeds_total');
	});

	it('adds tax to the total only where it is stated as excluded', () => {
		// No current market is tax-exclusive, and this changes no VAT policy. It is here so
		// that if one is ever verified, the total is short by the VAT rather than silently
		// right-looking and wrong.
		const goods = line({baseUnitAmount: rsd(50_000), baseAmount: rsd(100_000), lineSubtotal: rsd(100_000)});
		const exclusive = {
			paymentMethod: 'cod' as const,
			lines: [goods],
			money: codMoney({
				subtotal: rsd(100_000),
				orderAdjustments: [],
				discountAmount: rsd(0),
				shippingAmount: rsd(0),
				taxAmount: rsd(20_000),
				taxRateBp: 2000,
				taxIncluded: false,
				orderTotal: rsd(120_000),
				codAmount: rsd(120_000),
			}),
		};

		expect(checkOrderMoney(exclusive)).toEqual([]);
		expect(checkOrderMoney({...exclusive, money: {...exclusive.money, taxIncluded: true}})).toContainEqual(
			expect.objectContaining({code: 'total_mismatch'}),
		);
	});
});

// ── Currency and totals ──────────────────────────────────────────────────────────

describe('checkOrderMoney — currency', () => {
	it('catches a mixed currency, which would bill a courier in the wrong money', () => {
		// With RSD, BAM, MKD and EUR all live, this is the mistake that silently sends
		// a Macedonian amount to a Bosnian courier.
		const problems = checkOrderMoney(order({money: codMoney({codAmount: eur(376_000)})}));
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'currency_mismatch', field: 'money.codAmount'}),
		);
	});

	it('catches a mixed currency on a line', () => {
		const problems = checkOrderMoney(
			order({
				lines: [
					line({
						baseUnitAmount: money(199_000, 'MKD'),
						baseAmount: money(398_000, 'MKD'),
						lineSubtotal: money(398_000, 'MKD'),
					}),
				],
			}),
		);
		expect(problems.filter(problem => problem.code === 'currency_mismatch')).toHaveLength(3);
		expect(problems[0]?.field).toBe('lines[0].baseAmount');
	});

	it('catches a mixed currency on an adjustment', () => {
		const problems = checkOrderMoney(
			order({money: codMoney({orderAdjustments: [{...coupon, amount: eur(-50_000)}]})}),
		);
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'currency_mismatch', field: 'money.orderAdjustments[0].amount'}),
		);
	});

	it('catches an exponent that is not a whole number of decimal places', () => {
		// A minor amount read at the wrong exponent is wrong by a factor of a hundred, and
		// every arithmetic check here still passes.
		const problems = checkOrderMoney(order({money: codMoney({currencyExponent: 1.5})}));
		expect(problems.map(problem => problem.code)).toContain('currency_exponent_invalid');
	});
});

describe('checkOrderMoney — totals', () => {
	it('catches a total that is not subtotal + discount + shipping', () => {
		const problems = checkOrderMoney(order({money: codMoney({orderTotal: rsd(999_000)})}));
		expect(problems).toContainEqual(expect.objectContaining({code: 'total_mismatch'}));
	});

	it('catches a positive discount, the direction that overcharges', () => {
		const problems = checkOrderMoney(
			order({money: codMoney({orderAdjustments: [{...coupon, amount: rsd(50_000)}], discountAmount: rsd(50_000)})}),
		);
		expect(problems).toContainEqual(
			expect.objectContaining({code: 'discount_not_negative', field: 'money.discountAmount'}),
		);
	});

	it('catches a negative total', () => {
		const problems = checkOrderMoney(
			order({
				money: codMoney({
					orderAdjustments: [{...coupon, amount: rsd(-500_000)}],
					discountAmount: rsd(-500_000),
					orderTotal: rsd(-74_000),
					codAmount: rsd(-74_000),
				}),
			}),
		);
		expect(problems).toContainEqual(expect.objectContaining({code: 'negative_total'}));
	});

	it('catches an order with no lines', () => {
		expect(checkOrderMoney(order({lines: []}))).toContainEqual(expect.objectContaining({code: 'empty_order'}));
	});
});

describe('checkOrderMoney — COD', () => {
	it('catches a COD amount on a card order', () => {
		const problems = checkOrderMoney(
			order({
				paymentMethod: 'card',
				money: codMoney({currency: 'EUR', ...eurAmounts(), codAmount: eur(3_760)}),
				lines: [eurLine()],
			}),
		);
		expect(problems).toContainEqual(expect.objectContaining({code: 'cod_on_card_order'}));
	});

	it('catches a COD order that tells the courier to collect nothing', () => {
		const problems = checkOrderMoney(order({money: codMoney({codAmount: rsd(0)})}));
		expect(problems).toContainEqual(expect.objectContaining({code: 'missing_cod_amount'}));
	});

	it('allows a COD amount that differs from the total', () => {
		// Upsells and partial prepayments break the equality, which is why codAmount is
		// represented independently rather than derived from orderTotal.
		expect(checkOrderMoney(order({money: codMoney({codAmount: rsd(300_000)})}))).toEqual([]);
	});
});

describe('checkOrderMoney — reports every problem at once', () => {
	it('collects violations rather than throwing on the first', () => {
		// An operator fixing an order wants the whole list, not whichever check ran first.
		const problems = checkOrderMoney(
			order({
				money: codMoney({
					orderAdjustments: [{...coupon, amount: rsd(50_000)}],
					discountAmount: rsd(50_000),
					orderTotal: rsd(1),
					codAmount: eur(0),
				}),
				lines: [],
			}),
		);
		const codes = problems.map(problem => problem.code);
		expect(codes).toContain('discount_not_negative');
		expect(codes).toContain('total_mismatch');
		expect(codes).toContain('currency_mismatch');
		expect(codes).toContain('empty_order');
		expect(codes).toContain('subtotal_mismatch');
	});

	it('names a field path an operator screen can point at', () => {
		const [problem] = checkOrderMoney(order({money: codMoney({codAmount: money(1, 'BAM')})}));
		expect(problem?.field).toBe('money.codAmount');
		expect(problem?.detail).toContain('BAM');
	});
});

// ── Effective unit amount (§4) ───────────────────────────────────────────────────

describe('effectiveUnitAmount', () => {
	it('does not multiply back to the line it came from, which is why it is derived', () => {
		const threePack = line({
			orderedQuantity: 3,
			fulfilmentQuantity: 3,
			baseAmount: rsd(597_000),
			adjustments: [{kind: 'quantity_tier', ref: 'tier:drops:3', label: null, amount: rsd(-118_000)}],
			lineSubtotal: rsd(479_000),
		});

		expect(effectiveUnitAmount(threePack, 'ordered')).toEqual(rsd(159_667));
		expect(159_667 * 3).toBe(479_001);
		expect(checkOrderMoney(orderOf(threePack))).toEqual([]);
	});

	it('gives 3+1 a different answer per basis, which is why the basis is required', () => {
		const promo = line({
			orderedQuantity: 3,
			fulfilmentQuantity: 4,
			baseUnitAmount: rsd(189_000),
			baseAmount: rsd(567_000),
			adjustments: [{kind: 'promotion', ref: 'offer:3plus1', label: null, amount: rsd(-118_000)}],
			lineSubtotal: rsd(449_000),
		});

		expect(effectiveUnitAmount(promo, 'ordered')).toEqual(rsd(149_667));
		expect(effectiveUnitAmount(promo, 'fulfilment')).toEqual(rsd(112_250));
	});

	it('refuses to divide by a quantity that is not one', () => {
		expect(() => effectiveUnitAmount(line({orderedQuantity: 0}), 'ordered')).toThrow(TypeError);
	});
});

// ── Compatibility with the pricing domain (§5, §15) ──────────────────────────────

describe('pricing results translate onto a canonical order', () => {
	const rsPricing = (overrides: Partial<PricingResult> = {}): PricingResult => {
		const lines: readonly PricingLine[] = overrides.lines ?? [
			{
				productRef: 'noro-drops',
				variantRef: null,
				quantity: 3,
				baseUnitAmount: rsd(199_000),
				effectiveUnitAmount: rsd(159_667),
				lineSubtotal: rsd(479_000),
				adjustments: [{kind: 'quantity_tier', ref: 'tier:drops:3', label: '3 PAKOVANJA', amount: rsd(-118_000)}],
			},
		];
		const subtotal = lines.reduce((total, entry) => total + entry.lineSubtotal.amountMinor, 0);

		return {
			currency: 'RSD',
			currencyExponent: 2,
			lines,
			subtotal: rsd(subtotal),
			orderAdjustments: [],
			discountTotal: rsd(0),
			shippingAmount: rsd(0),
			taxAmount: null,
			orderTotal: rsd(subtotal),
			authority: 'crm.price-cart',
			priceListRef: 'price_list:rs_retail',
			pricingVersion: null,
			appliedOffer: 'tier:drops:3',
			appliedCoupon: null,
			pricedAt: '2026-08-15T00:00:00.000Z',
			...overrides,
		};
	};

	/**
	 * The translation, written here rather than shipped.
	 *
	 * No pricing authority exists yet, so a production translator would be a function with
	 * no caller and no verified input. What this phase owes is proof that one *can* be
	 * written without losing anything, and that is what the test is.
	 */
	function asOrderLine(priced: PricingLine): CanonicalOrderLine {
		return {
			canonicalSku: `NORO:${priced.productRef}`,
			channelSku: null,
			channelProductId: null,
			channelVariantId: priced.variantRef,
			channelHandle: priced.productRef,
			omsProductCode: null,
			description: priced.productRef,
			orderedQuantity: priced.quantity,
			fulfilmentQuantity: priced.quantity,
			baseUnitAmount: priced.baseUnitAmount,
			baseAmount: money(priced.baseUnitAmount.amountMinor * priced.quantity, priced.baseUnitAmount.currency),
			// The assignability that makes this a translation rather than a mapping: a
			// `PriceAdjustment` is an `OrderAdjustment`, checked by the compiler.
			adjustments: priced.adjustments,
			lineSubtotal: priced.lineSubtotal,
			offerRef: null,
			tierRef: priced.adjustments.find(adjustment => adjustment.kind === 'quantity_tier')?.ref ?? null,
		};
	}

	function asOrderMoney(result: PricingResult, vatRateBp: number | null): OrderMoney {
		return {
			currency: result.currency,
			currencyExponent: result.currencyExponent,
			subtotal: result.subtotal,
			orderAdjustments: result.orderAdjustments,
			discountAmount: result.discountTotal,
			shippingAmount: result.shippingAmount,
			taxAmount: result.taxAmount,
			taxRateBp: result.taxAmount === null ? null : vatRateBp,
			taxIncluded: result.taxAmount === null ? null : true,
			orderTotal: result.orderTotal,
			// Not from pricing. §14: what a courier collects is a payment fact, and this
			// translation picking the common case is not the model deriving it.
			codAmount: result.orderTotal,
			pricing: {
				authority: result.authority,
				priceListRef: result.priceListRef,
				pricingVersion: result.pricingVersion,
				appliedOffer: result.appliedOffer,
				appliedCoupon: result.appliedCoupon,
				pricedAt: result.pricedAt,
			},
		};
	}

	it('accepts every adjustment kind pricing can produce', () => {
		// Compile-time, and the reason the order vocabulary is a superset rather than a
		// copy: adding a kind to pricing stops compiling here instead of silently arriving
		// as an adjustment the order domain cannot name.
		const asOrderAdjustment = (adjustment: PriceAdjustment): OrderAdjustment => adjustment;
		expect(asOrderAdjustment).toBeTypeOf('function');
	});

	it('carries the auditability fields of a pricing result unchanged', () => {
		// Also compile-time. `OrderPricingProvenance` is a structural subset of
		// `PricingResult`, so provenance survives without a field-by-field copy.
		const asProvenance = (result: PricingResult): OrderPricingProvenance => result;
		expect(asProvenance(rsPricing()).authority).toBe('crm.price-cart');
	});

	it('turns a priced three-pack into a canonical order that satisfies its invariants', () => {
		const priced = rsPricing();
		const translated = {
			paymentMethod: 'cod' as const,
			lines: priced.lines.map(asOrderLine),
			money: asOrderMoney(priced, 2000),
		};

		expect(checkOrderMoney(translated)).toEqual([]);
		expect(translated.lines[0]?.lineSubtotal).toEqual(rsd(479_000));
		expect(translated.money.pricing?.pricedAt).toBe('2026-08-15T00:00:00.000Z');
	});

	it('loses nothing a pricing result carried', () => {
		const priced = rsPricing({
			orderAdjustments: [{kind: 'coupon', ref: 'CLUB10', label: '250 RSD', amount: rsd(-25_000)}],
			discountTotal: rsd(-25_000),
			shippingAmount: rsd(28_000),
			taxAmount: rsd(80_333),
			orderTotal: rsd(482_000),
			appliedCoupon: 'CLUB10',
			pricingVersion: 'crm-2026-08',
		});
		const carried = asOrderMoney(priced, 2000);
		const lines = priced.lines.map(asOrderLine);

		expect(checkOrderMoney({paymentMethod: 'cod', lines, money: carried})).toEqual([]);
		expect(carried.subtotal).toEqual(priced.subtotal);
		expect(carried.orderAdjustments).toEqual(priced.orderAdjustments);
		expect(carried.discountAmount).toEqual(priced.discountTotal);
		expect(carried.shippingAmount).toEqual(priced.shippingAmount);
		expect(carried.taxAmount).toEqual(priced.taxAmount);
		expect(carried.orderTotal).toEqual(priced.orderTotal);
		expect(carried.currencyExponent).toBe(priced.currencyExponent);
		expect(carried.pricing).toEqual({
			authority: priced.authority,
			priceListRef: priced.priceListRef,
			pricingVersion: priced.pricingVersion,
			appliedOffer: priced.appliedOffer,
			appliedCoupon: priced.appliedCoupon,
			pricedAt: priced.pricedAt,
		});
		// The one derived figure not carried across, because it is recomputable and
		// authoritative nowhere.
		expect(effectiveUnitAmount(lines[0]!, 'ordered')).toEqual(priced.lines[0]?.effectiveUnitAmount);
	});

	it('accepts a frozen snapshot, so a later price change cannot rewrite the order', () => {
		// §22 and §15 together: the snapshot is deep-frozen and detached from whatever
		// priced it, and it still satisfies the canonical order's invariants afterwards.
		const snapshot = capturePricingSnapshot(rsPricing());
		const translated = {
			paymentMethod: 'cod' as const,
			lines: snapshot.pricing.lines.map(asOrderLine),
			money: asOrderMoney(snapshot.pricing, 2000),
		};

		expect(Object.isFrozen(snapshot.pricing.lines[0]?.lineSubtotal)).toBe(true);
		expect(checkOrderMoney(translated)).toEqual([]);
	});
});
