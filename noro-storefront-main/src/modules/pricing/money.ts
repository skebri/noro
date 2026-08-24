/**
 * Money.
 *
 * Every amount in this application is an **integer number of minor units** — para for RSD,
 * cents for EUR — carried together with its currency. Nothing anywhere multiplies or adds
 * a float that represents money.
 *
 * The reason is not theoretical. The current code stores prices as JavaScript numbers in
 * major units and does arithmetic on them in the browser: `NoroCartDrawer` computes
 * `subtotal`, the checkout computes a discount, and `0.1 + 0.2 === 0.30000000000000004`
 * applies to all of it. In RSD the error usually hides below the displayed precision; in
 * EUR, where the smallest unit is a cent and totals are two decimal places, it surfaces as
 * a line total that is one cent off the sum of its parts — and a payment intent that a PSP
 * rejects for not matching the order.
 *
 * Integers remove that entirely. The only place a float is permitted is the CRM boundary,
 * because that is what arrives on the wire, and `fromMajor` is the one function that
 * crosses it.
 *
 * This module is deliberately free of server dependencies: prices are formatted in the
 * browser, so it has to run there too. What client code must never do is *compute* an
 * amount — see the `unit_price` ESLint rule.
 */

export type Money = {
	/** Integer. Negative is legal, for a discount or a refund. */
	readonly amountMinor: number;
	/** ISO-4217, uppercase. */
	readonly currency: string;
};

/**
 * How many minor units make one major unit, as a power of ten.
 *
 * Both current currencies are 2. Held per market in the registry rather than assumed here,
 * because a market with a zero-exponent currency (JPY) or a three-exponent one (BHD) would
 * otherwise be off by a factor of a hundred, and the failure is silent.
 */
export const DEFAULT_EXPONENT = 2;

export class CurrencyMismatchError extends Error {
	constructor(left: string, right: string) {
		super(`Cannot combine ${left} and ${right}. Amounts in different currencies have no common total.`);
		this.name = 'CurrencyMismatchError';
	}
}

export function money(amountMinor: number, currency: string): Money {
	if (!Number.isInteger(amountMinor)) {
		// Catching this here rather than rounding silently: a fractional minor unit means a
		// float leaked into the arithmetic, and rounding it away hides where.
		throw new TypeError(`Money must be an integer number of minor units; received ${amountMinor}.`);
	}
	return {amountMinor, currency: currency.toUpperCase()};
}

export function zero(currency: string): Money {
	return money(0, currency);
}

/**
 * Converts a major-unit amount — what the CRM sends — into minor units.
 *
 * Rounds half away from zero, matching what a person expects and what invoices show.
 * `Math.round` is not used: it rounds half *up*, so −0.5 becomes −0 rather than −1, which
 * makes a discount of exactly half a minor unit disagree with the line it applies to.
 *
 * The multiply-then-round order matters too. `1.005 * 100` is `100.49999999999999`, so the
 * epsilon nudge below is what stops a value that is exactly representable in decimal from
 * rounding down.
 */
export function fromMajor(amount: number, currency: string, exponent: number = DEFAULT_EXPONENT): Money {
	if (!Number.isFinite(amount)) {
		throw new TypeError(`Cannot convert ${amount} to money.`);
	}

	const scaled = amount * 10 ** exponent;
	const nudged = scaled + Math.sign(scaled) * Number.EPSILON * Math.abs(scaled);
	const rounded = Math.sign(nudged) * Math.floor(Math.abs(nudged) + 0.5);

	return money(rounded, currency);
}

/**
 * Converts back to major units.
 *
 * For display and for the CRM boundary only. Never feed the result back into arithmetic —
 * that is the round trip this module exists to prevent.
 */
export function toMajor(amount: Money, exponent: number = DEFAULT_EXPONENT): number {
	return amount.amountMinor / 10 ** exponent;
}

function assertSameCurrency(left: Money, right: Money): void {
	if (left.currency !== right.currency) throw new CurrencyMismatchError(left.currency, right.currency);
}

export function add(left: Money, right: Money): Money {
	assertSameCurrency(left, right);
	return money(left.amountMinor + right.amountMinor, left.currency);
}

export function subtract(left: Money, right: Money): Money {
	assertSameCurrency(left, right);
	return money(left.amountMinor - right.amountMinor, left.currency);
}

/** Multiplies by a whole quantity. Integer in, integer out, so no rounding is involved. */
export function multiply(amount: Money, quantity: number): Money {
	if (!Number.isInteger(quantity)) {
		throw new TypeError(`Quantity must be a whole number; received ${quantity}.`);
	}
	return money(amount.amountMinor * quantity, amount.currency);
}

export function sum(amounts: readonly Money[], currency?: string): Money {
	if (amounts.length === 0) {
		if (!currency) {
			// An empty cart still has a currency, and guessing one produces a total in the
			// wrong currency rather than an error.
			throw new TypeError('Cannot sum an empty list without knowing the currency.');
		}
		return zero(currency);
	}

	return amounts.reduce((total, next) => add(total, next));
}

/**
 * Applies a percentage, given in basis points.
 *
 * Basis points rather than a float rate for the same reason amounts are integers: `0.2` is
 * not exactly representable, and a VAT rate that is slightly off is applied to every line
 * of every order. 2000 bp is 20 %.
 */
export function applyBasisPoints(amount: Money, basisPoints: number): Money {
	if (!Number.isInteger(basisPoints)) {
		throw new TypeError(`Basis points must be an integer; received ${basisPoints}.`);
	}

	const product = amount.amountMinor * basisPoints;
	const rounded = Math.sign(product) * Math.floor(Math.abs(product) / 10_000 + 0.5);
	return money(rounded, amount.currency);
}

/**
 * Extracts the tax already included in a tax-inclusive amount.
 *
 * Both markets display tax-inclusive prices, so this — not `applyBasisPoints` — is how VAT
 * is derived. For a €30.00 price at 19 %, the tax is €4.79 and the net €25.21; computing it
 * as 19 % *of* €30.00 gives €5.70 and overstates the liability by nearly a euro per order.
 */
export function taxIncludedIn(gross: Money, basisPoints: number): Money {
	if (!Number.isInteger(basisPoints)) {
		throw new TypeError(`Basis points must be an integer; received ${basisPoints}.`);
	}

	const denominator = 10_000 + basisPoints;
	const product = gross.amountMinor * basisPoints;
	const rounded = Math.sign(product) * Math.floor(Math.abs(product) / denominator + 0.5);
	return money(rounded, gross.currency);
}

/**
 * Splits an amount across weights so the parts sum **exactly** back to it.
 *
 * This is the rounding reconciliation the architecture calls for, and the reason it has to
 * exist: a 10 % discount on three lines of 3.33 rounds to 0.33 three times, which is 0.99
 * against a 1.00 discount — so the order total disagrees with the sum of its lines by a
 * cent. A PSP rejects that. An accountant notices it. Distributing the remainder makes it
 * impossible.
 *
 * Uses the largest-remainder method: floor every share, then hand the leftover units out
 * one at a time to whichever shares were cut hardest. Ties go to the earlier line, so the
 * result is deterministic and a re-price produces the same allocation.
 */
export function allocate(amount: Money, weights: readonly number[]): Money[] {
	if (weights.length === 0) throw new TypeError('Cannot allocate across no weights.');
	if (weights.some(weight => !Number.isFinite(weight) || weight < 0)) {
		throw new TypeError('Allocation weights must be finite and non-negative.');
	}

	const totalWeight = weights.reduce((total, weight) => total + weight, 0);

	if (totalWeight === 0) {
		// No basis for weighting, so spread evenly rather than putting it all on line one.
		return allocate(amount, weights.map(() => 1));
	}

	const sign = amount.amountMinor < 0 ? -1 : 1;
	const magnitude = Math.abs(amount.amountMinor);

	const exact = weights.map(weight => (magnitude * weight) / totalWeight);
	const floors = exact.map(Math.floor);
	let remainder = magnitude - floors.reduce((total, value) => total + value, 0);

	const order = exact
		.map((value, index) => ({index, fraction: value - Math.floor(value)}))
		.sort((a, b) => b.fraction - a.fraction || a.index - b.index);

	const shares = [...floors];
	for (const {index} of order) {
		if (remainder <= 0) break;
		shares[index] = (shares[index] ?? 0) + 1;
		remainder -= 1;
	}

	return shares.map(share => money(sign * share, amount.currency));
}

export type FormatOptions = {
	/** BCP-47 locale for grouping and decimal separators. */
	locale?: string;
	exponent?: number;
	/** Where the currency code goes relative to the number. */
	position?: 'suffix' | 'prefix';
	/** Omits the currency code entirely. */
	omitCurrency?: boolean;
};

/**
 * The one money formatter.
 *
 * There are currently three, and they disagree: `money()` in `shopApi.ts` renders
 * `1,890.00 RSD`, the checkout has its own that puts the code first, and the landing pages
 * interpolate raw numbers. Consolidating them matters beyond tidiness — a price rendered
 * two ways on the same page reads as a pricing bug to a customer.
 *
 * The default reproduces the live noro.rs output exactly: `en-US` grouping, always two
 * decimals, currency code after the number. That is deliberately *not* correct Serbian
 * formatting — `sr-RS` would give `1.890,00` — but it is what is on the site today and what
 * its customers recognise, so the format changes as a considered decision rather than as a
 * side effect of this refactor. `Intl.NumberFormat` with `style: 'currency'` is avoided for
 * the same reason: for RSD it emits `RSD 1,890.00`, moving the code to the front.
 */
export function format(amount: Money, options: FormatOptions = {}): string {
	const {locale = 'en-US', exponent = DEFAULT_EXPONENT, position = 'suffix', omitCurrency = false} = options;

	const formatted = new Intl.NumberFormat(locale, {
		minimumFractionDigits: exponent,
		maximumFractionDigits: exponent,
	}).format(toMajor(amount, exponent));

	if (omitCurrency) return formatted;
	return position === 'prefix' ? `${amount.currency} ${formatted}` : `${formatted} ${amount.currency}`;
}

/**
 * Formats a major-unit number.
 *
 * A bridge, and a temporary one. The cart, the product cards and the checkout all hold
 * prices as major-unit numbers today, and converting them to `Money` means rewriting the
 * cart engine — which is Phase 2 work, deliberately excluded here, because doing it before
 * the market kernel exists is how `RSD` gets baked in again.
 *
 * So they keep their numbers and share this application's single formatter, rather than
 * keeping their own copy of it. Every call site is a Phase 2 to-do; the type signature is
 * what marks them.
 */
export function formatAmount(amount: number, currency = 'RSD', options: FormatOptions = {}): string {
	const exponent = options.exponent ?? DEFAULT_EXPONENT;
	return format(fromMajor(amount || 0, currency, exponent), options);
}

export function isZero(amount: Money): boolean {
	return amount.amountMinor === 0;
}

export function isNegative(amount: Money): boolean {
	return amount.amountMinor < 0;
}

export function equals(left: Money, right: Money): boolean {
	return left.currency === right.currency && left.amountMinor === right.amountMinor;
}

/** Negative comparisons sort ascending, as `Array.prototype.sort` expects. */
export function compare(left: Money, right: Money): number {
	assertSameCurrency(left, right);
	return left.amountMinor - right.amountMinor;
}
