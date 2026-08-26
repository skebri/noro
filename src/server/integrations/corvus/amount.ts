/**
 * Money at the CorvusPay boundary.
 *
 * Inside the application every amount is an integer number of minor units. Corvus wants a
 * decimal string with a point and never a comma (manual v5.3.29, §3.2), and answers `/status`
 * with `<transaction-amount>` as an **integer in minor units** (§6.3.11: `1000` for 10.00).
 * Both conversions are integer arithmetic on strings; no float is ever constructed, because
 * `1.005 * 100` is where a cent goes missing.
 *
 * This module is deliberately independent of `@/modules/pricing` (an adapter may not import
 * the domain) and therefore restates the exponent instead of importing `Money`.
 */

/** ISO 4217 numeric codes for the currencies the manual lists (§3.1, §4.1.4). */
const NUMERIC_CURRENCY_CODES: Readonly<Record<string, string>> = {
	EUR: '978',
	RSD: '941',
	BAM: '977',
	MKD: '807',
	BGN: '975',
	ALL: '008',
	GBP: '826',
	USD: '840',
	CHF: '756',
	DKK: '208',
	NOK: '578',
	SEK: '752',
	CAD: '124',
	HUF: '348',
	BHD: '048',
	AUD: '036',
	RUB: '643',
	PLN: '985',
	RON: '946',
	CZK: '203',
	ISK: '352',
	TRY: '949',
	ILS: '376',
	AED: '784',
	CNY: '156',
	JPY: '392',
};

export function isCorvusCurrency(code: string): boolean {
	return Object.prototype.hasOwnProperty.call(NUMERIC_CURRENCY_CODES, code.toUpperCase());
}

/** `EUR` → `978`. Throws for a currency the manual does not list, rather than guessing. */
export function corvusNumericCurrencyCode(alpha: string): string {
	const code = NUMERIC_CURRENCY_CODES[alpha.toUpperCase()];
	if (!code) throw new RangeError(`${alpha} is not a currency CorvusPay documents; refusing to invent a numeric code.`);
	return code;
}

/**
 * Integer minor units → `"123.45"`.
 *
 * Positive amounts only: the hosted form and the management API never take a negative or a
 * zero amount, and a zero here is almost always a pricing failure upstream.
 */
export function formatCorvusAmount(amountMinor: number, exponent = 2): string {
	if (!Number.isSafeInteger(amountMinor)) throw new TypeError(`Amount must be an integer number of minor units; received ${amountMinor}.`);
	if (amountMinor <= 0) throw new RangeError(`CorvusPay amounts must be positive; received ${amountMinor}.`);
	if (!Number.isInteger(exponent) || exponent < 0 || exponent > 4) throw new RangeError(`Unsupported currency exponent ${exponent}.`);
	if (exponent === 0) return String(amountMinor);
	const scale = 10 ** exponent;
	const major = Math.floor(amountMinor / scale);
	const minor = String(amountMinor % scale).padStart(exponent, '0');
	return `${major}.${minor}`;
}

/** A `/status` `<transaction-amount>` value — digits only — as integer minor units. */
export function parseCorvusMinorAmount(text: string | null | undefined): number | null {
	if (typeof text !== 'string') return null;
	const trimmed = text.trim();
	if (!/^\d{1,15}$/.test(trimmed)) return null;
	return Number.parseInt(trimmed, 10);
}

/** `"123.45"` → 12345 minor units, for values the API echoes back in major units. */
export function parseCorvusMajorAmount(text: string, exponent = 2): number | null {
	const match = /^(\d{1,13})(?:\.(\d{1,4}))?$/.exec(text.trim());
	if (!match) return null;
	const whole = match[1] ?? '0';
	const fraction = (match[2] ?? '').padEnd(exponent, '0');
	if (fraction.length > exponent) return null;
	return Number.parseInt(whole, 10) * 10 ** exponent + (exponent === 0 ? 0 : Number.parseInt(fraction, 10));
}
