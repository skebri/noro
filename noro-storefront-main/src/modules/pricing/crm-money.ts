import {DEFAULT_EXPONENT, fromMajor, type Money} from './money';

/**
 * The CRM money boundary.
 *
 * Every amount the CRM sends is a decimal in major units, and every amount this application
 * reasons about is an integer in minor units. This is the one function allowed to cross
 * between them, and it is a checked crossing rather than a cast.
 *
 * ## What is actually on the other side
 *
 * `storefront.db` stores prices as SQLite `REAL` — a double, with no declared scale —
 * and `noro_orders` stores them as `NUMERIC(14,2)`, which `node-postgres` hands back as a
 * string that becomes a double on the way here. The CRM's own arithmetic is
 * `round2 = n => Math.round(n * 100) / 100`, applied to line totals and order totals but
 * *not* to a shipping fee or a fixed coupon value, which are read straight out of a `REAL`
 * column an admin typed into.
 *
 * So the wire can carry a value with more precision than the currency has, and it can carry
 * one that is a float artefact. `fromMajor` alone would round both away silently. Rounding
 * a price silently is how a customer is charged a number nobody quoted, so this function
 * refuses instead and the caller turns the refusal into `authority_response_invalid`.
 *
 * ## Why the precision check is a string round-trip
 *
 * The obvious check — multiply by 100 and compare to the nearest integer — needs a
 * tolerance, and any tolerance is either loose enough to accept a third decimal place or
 * tight enough to reject `1596.67`, whose double is `1596.6699999999...`. `toFixed`
 * produces the shortest decimal that round-trips, so comparing `Number(v.toFixed(2))` with
 * `v` asks the exact question that matters — *is this value expressible in this currency's
 * minor unit?* — with no tolerance to tune.
 *
 * `0.1 + 0.2` fails it, which is correct: `0.30000000000000004` is not thirty cents, it is
 * evidence that a float accumulated somewhere upstream.
 */

export const CRM_MONEY_PROBLEMS = [
	/** `NaN`, which passes every `typeof` check and poisons every sum it reaches. */
	'not_a_number',
	/** `Infinity` or `-Infinity`. */
	'not_finite',
	/** A price, total or shipping amount below zero. Discounts are negated by the caller. */
	'negative',
	/** More decimal places than the currency has minor units, or a float artefact. */
	'excess_precision',
	/** Beyond `Number.MAX_SAFE_INTEGER` in minor units, where integer arithmetic stops being exact. */
	'out_of_range',
] as const;

export type CrmMoneyProblem = (typeof CRM_MONEY_PROBLEMS)[number];

export type CrmMoneyOutcome =
	| {readonly ok: true; readonly money: Money}
	| {readonly ok: false; readonly problem: CrmMoneyProblem; readonly detail: string};

export type CrmMoneyOptions = {
	/** Minor units per major unit, as a power of ten. From the market membership. */
	readonly exponent?: number;
	/**
	 * Permits a negative amount.
	 *
	 * Off by default because every field the CRM sends is non-negative — it reports a
	 * discount as a positive number to be subtracted, and the sign flip is the caller's
	 * deliberate act. A negative line total arriving from the CRM is a defect, not a credit.
	 */
	readonly allowNegative?: boolean;
};

/**
 * Converts one CRM decimal amount into `Money`, or says why it cannot.
 *
 * `field` names the thing being converted and appears in the detail string. It is a
 * developer-facing label — `lines[0].line_total` — and never customer input, because the
 * detail reaches logs.
 */
export function crmDecimalToMoney(
	value: unknown,
	currency: string,
	field: string,
	options: CrmMoneyOptions = {},
): CrmMoneyOutcome {
	const {exponent = DEFAULT_EXPONENT, allowNegative = false} = options;

	if (typeof value !== 'number') {
		return {ok: false, problem: 'not_a_number', detail: `${field} is ${typeof value}, not a number`};
	}
	if (Number.isNaN(value)) {
		return {ok: false, problem: 'not_a_number', detail: `${field} is NaN`};
	}
	if (!Number.isFinite(value)) {
		return {ok: false, problem: 'not_finite', detail: `${field} is ${value > 0 ? 'Infinity' : '-Infinity'}`};
	}
	if (!allowNegative && value < 0) {
		return {ok: false, problem: 'negative', detail: `${field} is negative`};
	}

	// `toFixed` gives up on exponential notation past 1e21, and a price that large is out of
	// range anyway — checked below on the minor-unit value, which is where it matters.
	if (Number.isFinite(value) && Math.abs(value) < 1e21 && Number(value.toFixed(exponent)) !== value) {
		return {
			ok: false,
			problem: 'excess_precision',
			detail: `${field} has more precision than ${currency.toUpperCase()} expresses at exponent ${exponent}`,
		};
	}

	const minor = value * 10 ** exponent;
	if (!Number.isSafeInteger(Math.round(minor))) {
		return {ok: false, problem: 'out_of_range', detail: `${field} exceeds the exact integer range in minor units`};
	}

	return {ok: true, money: fromMajor(value, currency, exponent)};
}

/**
 * The currency check, kept next to the conversion because the two failures are one mistake.
 *
 * A number converted at the right exponent and labelled with the wrong currency is worse
 * than a number that failed to convert: every downstream sum succeeds, `checkPricingResult`
 * sees one consistent currency throughout, and a MKD order is settled in EUR at sixty times
 * the price. `Money` carries a currency for this reason; comparing it to the market
 * membership's is what makes carrying it useful.
 */
export function crmCurrencyMatches(reported: string | null | undefined, expected: string): boolean {
	if (typeof reported !== 'string') return false;
	return reported.trim().toUpperCase() === expected.trim().toUpperCase();
}
