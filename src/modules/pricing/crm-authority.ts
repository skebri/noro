import 'server-only';

import {
	CrmError,
	crmMarketCodeForCountry,
	fetchProduct,
	priceCart,
	type PriceCartRequest,
	type PriceCartResponse,
} from '@/server/integrations/crm';

import {type PricingAuthority, type PricingOutcome, priced, pricingFailed} from './authority';
import {crmCurrencyMatches, crmDecimalToMoney} from './crm-money';
import {type PricingFailureCode, pricingFailure} from './errors';
import {add, money, multiply, subtract, sum, taxIncludedIn, zero, type Money} from './money';
import {checkPricingResult} from './snapshot';
import type {PriceAdjustment, PricingLine, PricingRequest, PricingResult} from './types';

/**
 * The CRM as a shop pricing authority.
 *
 * ## Scope: the shop cart, and nothing else
 *
 * The CRM has **two** pricing implementations, and conflating them is the mistake this file
 * exists to prevent. `server/storefront/order-intake.js` exports both:
 *
 * - `priceShopCart(payload)` — full-catalogue carts. Reads `products` by handle,
 *   `product_markets.sell_price`, `quantity_tiers`, `bundle_items`, market-scoped coupons
 *   (`lp_id IS NULL`) and `markets.shipping_fee` / `free_shipping_threshold`. `processShopOrder`
 *   calls it, so a shop quote and a shop order are priced by the same function — verified in
 *   source, not inferred.
 * - `processOrder(payload)` — landing pages. Reads `lp_content.price_tiers_json` by
 *   `tier_index`, LP-scoped coupons, per-tier shipping overrides, and expands a bundle LP into
 *   components. It shares no code path with `priceShopCart` beyond `createOrder`.
 *
 * This adapter wraps the first and must never be pointed at the second. An LP tier carries an
 * `orderedQuantity ≠ fulfilmentQuantity` promotion ("3+1") that `PricingSelection` cannot
 * express and this mapping would silently flatten.
 *
 * ## Why a second CRM read is unavoidable
 *
 * `POST /shop/price-cart` answers with a line's *total* and nothing else. The canonical model
 * needs a list unit price too, because a priced line is `baseUnitAmount × quantity + Σ
 * adjustments` and that is the shape which lets a three-pack of Drops at 4.790 RSD be stored
 * losslessly — 479.000 minor units do not divide by three, so a model built on a unit price
 * has to round and lose a dinar.
 *
 * There is no arithmetic that recovers a list price from a pack total, so the list price is
 * read from the catalogue and the difference becomes a `quantity_tier` adjustment. That is
 * one extra CRM read per distinct handle, and it disappears in Phase 3 when a Postgres price
 * list answers both questions in one query.
 *
 * ## The four things the CRM does that must not reach the domain
 *
 * Each has a guard below, and each is a real behaviour read out of
 * `server/storefront/order-intake.js`:
 *
 * 1. **A missing price is zero.** `shopLine` computes
 *    `const baseUnit = pm && pm.sell_price != null ? pm.sell_price : 0`, so a market with no
 *    `product_markets` row — which is every market in the seed, since `config-db.js` inserts a
 *    SKU and no `sell_price` — prices a real cart at 0.00 and returns HTTP 200. Guard:
 *    `assertLinePriced`.
 * 2. **An unknown handle is dropped, not refused.** `priceShopCart` does `if (!r) continue`,
 *    so a cart of three products where one handle is wrong is priced, successfully, as two.
 *    Guard: `matchRequestedLines`.
 * 3. **An unknown variant falls back to another variant's price.** `marketRowAny` tries the
 *    exact variant, then the variant-`NULL` row, then `ORDER BY id LIMIT 1` — any row for the
 *    product. Guard: the list-price lookup resolves variants exactly and returns
 *    `unknown_product` rather than a sibling's price.
 * 4. **Nothing computes tax.** `markets.vat_rate` exists, is editable in the admin UI, and is
 *    read by no pricing or order code anywhere in the CRM. Its column default is `0`, which is
 *    precisely why it must not be believed. Tax here is derived from the market membership's
 *    verified rate or left null.
 */

// ── The list-price seam ──────────────────────────────────────────────────────────

export type ListPriceRef = {
	readonly productRef: string;
	readonly variantRef: string | null;
};

/** `\u0000` cannot occur in a handle or a numeric variant id, so the join is unambiguous. */
export function listPriceKey(ref: ListPriceRef): string {
	return `${ref.productRef}\u0000${ref.variantRef ?? ''}`;
}

/**
 * What the catalogue says one unit of a ref lists at.
 *
 * Three outcomes rather than `Money | null`, because "this product does not exist" and "this
 * product exists and nobody has priced it here" need different failure codes: the first is
 * bad customer input and the second is a Noro configuration gap someone has to fill.
 */
export type ListPriceResolution =
	| {readonly outcome: 'resolved'; readonly unitAmount: Money}
	| {readonly outcome: 'unknown_product'}
	| {readonly outcome: 'price_not_configured'};

export type CrmListPriceRequest = {
	readonly refs: readonly ListPriceRef[];
	/** Already translated. This seam never sees a canonical country code. */
	readonly crmMarketCode: string;
	readonly currency: string;
	readonly currencyExponent: number;
	readonly requestId?: string | undefined;
};

export type CrmListPriceLookup = (
	request: CrmListPriceRequest,
) => Promise<ReadonlyMap<string, ListPriceResolution>>;

/** Injectable so a test can price a cart without a CRM. */
export type CrmPriceCartCall = (request: PriceCartRequest) => Promise<PriceCartResponse>;

export type CrmShopPricingOptions = {
	/** Defaults to `crmCatalogListPrices`. */
	readonly listPrices?: CrmListPriceLookup;
	/** Defaults to the real `priceCart` endpoint. */
	readonly priceCart?: CrmPriceCartCall;
	/**
	 * Handles verified as genuinely free of charge.
	 *
	 * Empty, and it should stay empty until a free product actually exists. It is here so
	 * that the zero-price guard refuses a *configuration gap* rather than refusing the
	 * concept of a free line — the distinction §14 of the brief asks for. Adding a handle is
	 * a commercial assertion and belongs in a commit message.
	 */
	readonly verifiedFreeOffers?: ReadonlySet<string>;
	readonly requestId?: string | undefined;
	/** Test seam for `pricedAt`. */
	readonly now?: () => Date;
};

export const CRM_SHOP_PRICING_AUTHORITY_ID = 'crm.shop.price-cart';

// ── The default list-price lookup ────────────────────────────────────────────────

/**
 * Reads list unit prices from the CRM catalogue, one request per distinct handle.
 *
 * `GET /shop/product` returns the product's own `product_markets.sell_price` and, separately,
 * a price per variant. A `variantRef` therefore resolves against `variants[]` by id and
 * nowhere else, which is what closes the CRM's silent variant fallback: if the catalogue does
 * not carry that variant, this says `unknown_product` instead of quietly answering with a
 * different colour's price.
 */
export const crmCatalogListPrices: CrmListPriceLookup = async request => {
	const {refs, crmMarketCode, currency, currencyExponent, requestId} = request;
	const resolutions = new Map<string, ListPriceResolution>();

	const handles = [...new Set(refs.map(ref => ref.productRef))];
	const products = new Map<string, Awaited<ReturnType<typeof fetchProduct>>['product']>();

	await Promise.all(
		handles.map(async handle => {
			try {
				const response = await fetchProduct({
					// The CRM resolves a shop by slug *or* by market; `/shop/product` reads
					// `req.query.market` first, so the market code is what decides the price row.
					shopSlug: 'noro-rs',
					market: crmMarketCode,
					handle,
					requestId,
				});
				products.set(handle, response.product);
			} catch (error) {
				if (error instanceof CrmError && error.kind === 'not_found') {
					products.set(handle, null);
					return;
				}
				throw error;
			}
		}),
	);

	for (const ref of refs) {
		const key = listPriceKey(ref);
		const product = products.get(ref.productRef);

		if (!product) {
			resolutions.set(key, {outcome: 'unknown_product'});
			continue;
		}

		const raw =
			ref.variantRef === null
				? product.price
				: (product.variants ?? []).find(variant => variant.id === ref.variantRef)?.price;

		if (ref.variantRef !== null && raw === undefined) {
			resolutions.set(key, {outcome: 'unknown_product'});
			continue;
		}

		if (raw === null || raw === undefined) {
			resolutions.set(key, {outcome: 'price_not_configured'});
			continue;
		}

		const converted = crmDecimalToMoney(raw, currency, 'catalog.price', {exponent: currencyExponent});
		resolutions.set(
			key,
			converted.ok ? {outcome: 'resolved', unitAmount: converted.money} : {outcome: 'price_not_configured'},
		);
	}

	return resolutions;
};

// ── The authority ────────────────────────────────────────────────────────────────

export function createCrmShopPricingAuthority(options: CrmShopPricingOptions = {}): PricingAuthority {
	const listPrices = options.listPrices ?? crmCatalogListPrices;
	const callPriceCart = options.priceCart ?? priceCart;
	const verifiedFreeOffers = options.verifiedFreeOffers ?? new Set<string>();
	const now = options.now ?? (() => new Date());

	return {
		id: CRM_SHOP_PRICING_AUTHORITY_ID,

		async price(request: PricingRequest): Promise<PricingOutcome> {
			const {context, selection} = request;
			const fail = (code: PricingFailureCode, detail: string): PricingOutcome =>
				pricingFailed(pricingFailure(code, detail));

			if (selection.lines.length === 0) {
				return fail('empty_selection', 'the shop cart carried no lines');
			}

			// `selectedOffer` is a landing-page tier index. The shop cart has no offer concept,
			// and accepting one silently would let a caller believe an offer applied.
			if (selection.selectedOffer !== undefined) {
				return fail(
					'offer_not_applicable',
					'the CRM shop cart has no offer selection; tier indexes belong to the landing-page authority',
				);
			}

			if (selection.shippingMethodRef !== undefined) {
				return fail(
					'shipping_price_not_configured',
					'the CRM applies one shipping rule per market and cannot honour a selected method',
				);
			}

			const crmMarketCode = crmMarketCodeForCountry(context.countryIso2);
			if (crmMarketCode === null) {
				return fail(
					'price_list_not_resolved',
					`the CRM has no market for ${context.countryIso2}; it carries nine and none of them is this country`,
				);
			}

			const toMoney = (value: unknown, field: string) =>
				crmDecimalToMoney(value, context.currency, field, {exponent: context.currencyExponent});

			// ── 1. Ask the CRM ───────────────────────────────────────────────────────
			let response: PriceCartResponse;
			try {
				response = await callPriceCart({
					marketCode: crmMarketCode,
					couponCode: selection.couponCode,
					items: selection.lines.map(line => ({
						handle: line.productRef,
						variant_id: line.variantRef ?? null,
						qty: line.quantity,
					})),
					requestId: options.requestId,
				});
			} catch (error) {
				if (error instanceof CrmError && error.kind === 'invalid_response') {
					return fail('authority_response_invalid', 'the CRM price-cart response failed schema validation');
				}
				if (error instanceof CrmError && (error.kind === 'bad_request' || error.kind === 'not_found')) {
					return fail('price_list_not_resolved', `the CRM refused to price market ${crmMarketCode}`);
				}
				return fail('authority_unavailable', 'the CRM price-cart endpoint could not be reached');
			}

			// ── 2. Currency ──────────────────────────────────────────────────────────
			if (!crmCurrencyMatches(response.currency, context.currency)) {
				return fail(
					'price_list_currency_mismatch',
					`the CRM priced market ${crmMarketCode} in ${response.currency ?? 'no currency'}; ` +
						`the membership sells in ${context.currency}`,
				);
			}

			// ── 3. Requested-line completeness ───────────────────────────────────────
			if (!response.lines) {
				return fail(
					'authority_response_invalid',
					'the CRM returned no line breakdown, so a dropped line could not be detected',
				);
			}

			const matched = matchRequestedLines(selection.lines, response.lines);
			if (matched.outcome === 'failed') return fail(matched.code, matched.detail);

			// ── 4. Coupon ────────────────────────────────────────────────────────────
			const couponError = response.couponError ?? response.coupon_error ?? null;
			if (selection.couponCode === undefined) {
				if (response.coupon) {
					return fail('authority_response_invalid', 'the CRM applied a coupon that was not requested');
				}
			} else {
				if (couponError) return fail(couponFailureCode(couponError), 'the CRM rejected the coupon code');
				if (!response.coupon) {
					return fail('coupon_not_found', 'the CRM applied no coupon and reported no reason');
				}
				if (response.coupon.code.trim().toUpperCase() !== selection.couponCode.trim().toUpperCase()) {
					return fail('authority_response_invalid', 'the CRM applied a different coupon than the one requested');
				}
			}

			// ── 5. Money ─────────────────────────────────────────────────────────────
			const reportedSubtotal = response.base ?? response.subtotal;
			if (reportedSubtotal === null || reportedSubtotal === undefined) {
				return fail('authority_response_invalid', 'the CRM reported no subtotal');
			}

			const amounts = {
				subtotal: toMoney(reportedSubtotal, 'subtotal'),
				discount: toMoney(response.discount ?? 0, 'discount'),
				shipping: toMoney(response.shipping ?? 0, 'shipping'),
				// The one field converted with `allowNegative`. `priceShopCart` computes
				// `base - discount + shipping` with no floor, so an over-large fixed coupon
				// produces a negative total — and refusing it here as a bad *number* would lose
				// the reason. It is classified below, once the arithmetic has been reconciled.
				total: crmDecimalToMoney(response.total, context.currency, 'total', {
					exponent: context.currencyExponent,
					allowNegative: true,
				}),
			};

			for (const [field, outcome] of Object.entries(amounts)) {
				if (!outcome.ok) {
					return fail('authority_response_invalid', `${field}: ${outcome.detail}`);
				}
			}
			// Narrowed by the loop above; TypeScript cannot see through `Object.entries`.
			if (!amounts.subtotal.ok || !amounts.discount.ok || !amounts.shipping.ok || !amounts.total.ok) {
				return fail('authority_response_invalid', 'a reported amount failed conversion');
			}

			// ── 6. Lines ─────────────────────────────────────────────────────────────
			const refs: ListPriceRef[] = selection.lines.map(line => ({
				productRef: line.productRef,
				variantRef: line.variantRef ?? null,
			}));

			let resolutions: ReadonlyMap<string, ListPriceResolution>;
			try {
				resolutions = await listPrices({
					refs,
					crmMarketCode,
					currency: context.currency,
					currencyExponent: context.currencyExponent,
					requestId: options.requestId,
				});
			} catch {
				return fail('authority_unavailable', 'the CRM catalogue could not be read for list prices');
			}

			const lines: PricingLine[] = [];

			for (const [index, selected] of selection.lines.entries()) {
				const crmLine = matched.byIndex[index];
				if (!crmLine) {
					return fail('authority_response_invalid', `line ${index} was not matched to a CRM line`);
				}

				const lineTotal = toMoney(crmLine.line_total, `lines[${index}].line_total`);
				if (!lineTotal.ok) return fail('authority_response_invalid', `lines[${index}]: ${lineTotal.detail}`);

				// Zero-price safety. A CRM line total of zero is what a missing `sell_price`
				// produces, and it is indistinguishable in the response from a real free line —
				// so it is refused unless a free offer has been verified for this handle.
				if (lineTotal.money.amountMinor === 0 && !verifiedFreeOffers.has(selected.productRef)) {
					return fail(
						'price_not_configured',
						`line ${index} priced at zero and no verified free offer covers it; ` +
							`the CRM returns zero for a product with no sell_price on this market`,
					);
				}

				const resolution = resolutions.get(listPriceKey(refs[index] as ListPriceRef));
				if (!resolution || resolution.outcome === 'unknown_product') {
					return fail('unknown_product', `line ${index} is not in the CRM catalogue for market ${crmMarketCode}`);
				}
				if (resolution.outcome === 'price_not_configured') {
					return fail('price_not_configured', `line ${index} has no list price on market ${crmMarketCode}`);
				}

				const baseUnitAmount = resolution.unitAmount;
				const baseAmount = multiply(baseUnitAmount, selected.quantity);
				const delta = subtract(lineTotal.money, baseAmount);

				// A line priced *above* list means a `quantity_tiers` row is set higher than
				// `sell_price × qty`. The CRM would charge it; an adjustment cannot express it,
				// because adjustments are zero or negative by construction.
				if (delta.amountMinor > 0) {
					return fail(
						'tier_configuration_invalid',
						`line ${index} is priced above its list total on market ${crmMarketCode}`,
					);
				}

				const adjustments: PriceAdjustment[] =
					delta.amountMinor === 0
						? []
						: [
								{
									kind: 'quantity_tier',
									// Quantity-exact, and deliberately so: the CRM matches
									// `quantity_tiers.min_qty = ?`, never `>=`, despite the column name.
									ref: `crm:quantity_tier:${crmMarketCode}:${selected.quantity}`,
									label: null,
									amount: delta,
								},
							];

				lines.push({
					productRef: selected.productRef,
					variantRef: selected.variantRef ?? null,
					quantity: selected.quantity,
					baseUnitAmount,
					effectiveUnitAmount: divideForDisplay(lineTotal.money, selected.quantity),
					lineSubtotal: lineTotal.money,
					adjustments,
				});
			}

			// ── 7. Reconciliation against what the CRM said ──────────────────────────
			const subtotal = sum(
				lines.map(line => line.lineSubtotal),
				context.currency,
			);
			if (subtotal.amountMinor !== amounts.subtotal.money.amountMinor) {
				return fail(
					'authority_response_invalid',
					`the CRM subtotal ${amounts.subtotal.money.amountMinor} is not the sum of its own line totals ` +
						`(${subtotal.amountMinor})`,
				);
			}

			// The CRM reports a discount as a positive number to subtract. Every adjustment in
			// this model is zero or negative so a consumer adds it and cannot forget the sign.
			const discountTotal = money(-amounts.discount.money.amountMinor, context.currency);
			const orderAdjustments: PriceAdjustment[] =
				discountTotal.amountMinor === 0
					? []
					: [
							{
								kind: 'coupon',
								ref: response.coupon ? `crm:coupon:${response.coupon.code.trim().toUpperCase()}` : null,
								label: null,
								amount: discountTotal,
							},
						];

			const orderTotal = add(add(subtotal, discountTotal), amounts.shipping.money);
			if (orderTotal.amountMinor !== amounts.total.money.amountMinor) {
				return fail(
					'authority_response_invalid',
					`the CRM total ${amounts.total.money.amountMinor} is not subtotal + discount + shipping ` +
						`(${orderTotal.amountMinor})`,
				);
			}

			// A negative total is always a defect; which defect depends on whether a coupon
			// could account for it. Reporting `coupon_not_applicable` when no coupon was
			// involved would send someone looking at the coupon table for a bug in pricing.
			if (orderTotal.amountMinor < 0) {
				return response.coupon
					? fail('coupon_not_applicable', 'the coupon exceeds the cart and the CRM applied it without a floor')
					: fail('authority_response_invalid', 'the CRM produced a negative total with no coupon applied');
			}

			// ── 8. Tax ───────────────────────────────────────────────────────────────
			// Never from `markets.vat_rate`. The CRM stores it, defaults it to 0, and reads it
			// nowhere; treating that default as a fiscal position is how zero tax gets asserted
			// for a market nobody has assessed. Null stays null.
			const taxAmount = context.vatRateBp === null ? null : taxIncludedIn(orderTotal, context.vatRateBp);

			const result: PricingResult = {
				currency: context.currency,
				currencyExponent: context.currencyExponent,
				lines,
				subtotal,
				orderAdjustments,
				discountTotal,
				// Free shipping arrives as a shipping amount of zero. The CRM compares the
				// pre-discount subtotal against `markets.free_shipping_threshold` and returns the
				// result, never the fee it waived, so there is nothing to record as a
				// `shipping_discount` without inventing the amount.
				shippingAmount: amounts.shipping.money,
				taxAmount,
				orderTotal,
				authority: CRM_SHOP_PRICING_AUTHORITY_ID,
				// The CRM publishes neither a price-list reference nor a rules version. Null says
				// "this price is not reproducible from a version" instead of implying it is.
				priceListRef: null,
				pricingVersion: null,
				appliedOffer: null,
				appliedCoupon: response.coupon?.code ?? null,
				pricedAt: now().toISOString(),
			};

			const problems = checkPricingResult(result, context);
			if (problems.length > 0) {
				return fail(
					'authority_response_invalid',
					`the mapped result violates ${problems.length} pricing invariant(s): ` +
						problems.map(problem => `${problem.code}@${problem.field}`).join(', '),
				);
			}

			return priced(result);
		},
	};
}

// ── Helpers ──────────────────────────────────────────────────────────────────────

type CrmLine = NonNullable<PriceCartResponse['lines']>[number];

type LineMatch =
	| {readonly outcome: 'matched'; readonly byIndex: readonly CrmLine[]}
	| {readonly outcome: 'failed'; readonly code: PricingFailureCode; readonly detail: string};

/**
 * Pairs every requested line with exactly one CRM line, or refuses.
 *
 * This is the guard for the CRM's `if (!r) continue`. A cart of three products where one
 * handle does not resolve comes back priced as two, with a `total` that looks entirely
 * plausible — the customer is quoted for a subset of what they asked for and no field in the
 * response says so. The only way to see it is to count.
 *
 * Matching is positional-with-verification rather than by index alone: the CRM builds `lines`
 * by iterating the request, so order is preserved in practice, but relying on that silently
 * would make a future reorder a mispricing. Each requested line is matched to the first
 * unconsumed CRM line with the same handle, variant and quantity.
 */
function matchRequestedLines(
	requested: PricingRequest['selection']['lines'],
	returned: readonly CrmLine[],
): LineMatch {
	if (returned.length !== requested.length) {
		return {
			outcome: 'failed',
			code: returned.length < requested.length ? 'unknown_product' : 'authority_response_invalid',
			detail:
				`the CRM priced ${returned.length} of ${requested.length} requested lines; ` +
				'it drops a handle it cannot resolve rather than refusing the cart',
		};
	}

	const consumed = new Set<number>();
	const byIndex: CrmLine[] = [];

	for (const [index, line] of requested.entries()) {
		const wantedVariant = line.variantRef ?? null;
		const found = returned.findIndex(
			(candidate, candidateIndex) =>
				!consumed.has(candidateIndex) &&
				candidate.handle === line.productRef &&
				(candidate.variant_id ?? null) === wantedVariant &&
				candidate.qty === line.quantity,
		);

		if (found === -1) {
			return {
				outcome: 'failed',
				code: 'unknown_product',
				detail: `requested line ${index} has no matching CRM line of the same handle, variant and quantity`,
			};
		}

		consumed.add(found);
		byIndex.push(returned[found] as CrmLine);
	}

	return {outcome: 'matched', byIndex};
}

/**
 * Maps the CRM's Serbian coupon rejection strings onto the failure taxonomy.
 *
 * The strings are literals in `priceShopCart` and there are exactly three. Anything else is a
 * string the CRM grew after this was written, and `coupon_not_applicable` is the safe landing
 * place: it tells the customer the code did not apply without asserting *why*.
 *
 * Matched on a normalised substring rather than equality, because these are user-visible copy
 * that an admin may reword.
 */
function couponFailureCode(error: string): PricingFailureCode {
	const normalised = error.toLowerCase();
	if (normalised.includes('istek')) return 'coupon_expired';
	if (normalised.includes('još ne važi') || normalised.includes('jos ne vazi')) return 'coupon_not_applicable';
	if (normalised.includes('nevaž') || normalised.includes('nevaz')) return 'coupon_not_found';
	return 'coupon_not_applicable';
}

/**
 * `lineSubtotal ÷ quantity`, for display.
 *
 * Never a term in any sum — see `PricingLine.effectiveUnitAmount`. For the three-pack of Drops
 * this is 1.596,67 RSD, and three of those are 4.790,01, which is why the pack total is the
 * authoritative figure and this one is not.
 */
function divideForDisplay(lineSubtotal: Money, quantity: number): Money {
	if (quantity <= 0) return zero(lineSubtotal.currency);
	const exact = lineSubtotal.amountMinor / quantity;
	return money(Math.sign(exact) * Math.floor(Math.abs(exact) + 0.5), lineSubtotal.currency);
}
