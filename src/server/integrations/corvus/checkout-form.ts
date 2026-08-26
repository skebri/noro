import {formatCorvusAmount, isCorvusCurrency} from './amount';
import {CorvusError} from './errors';
import {isValidCorvusOrderNumber} from './order-number';
import {corvusSignature} from './signature';

/**
 * The hosted-form POST (manual v5.3.29, §3.1–§3.4).
 *
 * Builds the exact parameter set the browser will submit to the Corvus Form Service and
 * signs it. Everything here is server-produced: the amount comes from the pricing snapshot,
 * the return URLs from server configuration, the order number from the persisted attempt.
 * The returned `fields` are public by construction — they are about to be rendered into a
 * form on the customer's device — and the secret key is used only to compute `signature`,
 * never returned.
 *
 * Field rules applied (all from §3.1–§3.3 unless noted):
 * - `version` 1.6; `store_id` integer; `order_number` ≤ 36 alphanumeric (§3.1 + test script);
 * - `language` one of hr, en, it, de, rs, sl, mk, sq; `currency` ISO alpha from the listed set;
 * - `amount` with a decimal point (§3.2); `cart` ≤ 255; `require_complete` `true`/`false`;
 * - `cardholder_country_code` ISO 3166-1 alpha-2 — listed in the **mandatory** table;
 * - `success_url`/`cancel_url` ≤ 200 characters, override the portal values (§3.3, §3.4.1);
 * - `best_before` UNIX seconds, at most 900 s ahead (§3.4.2);
 * - `subscription=true` only when a subscription is being initiated (§3.2.3);
 * - `additional_order_number` ≤ 36, shown in portal reports (§3.3).
 */

export const CORVUS_API_VERSION = '1.6';
export const CORVUS_LANGUAGES = ['hr', 'en', 'it', 'de', 'rs', 'sl', 'mk', 'sq'] as const;
export type CorvusLanguage = (typeof CORVUS_LANGUAGES)[number];
export const CORVUS_BEST_BEFORE_MAX_SECONDS = 900;
const CART_MAX_LENGTH = 255;
const RETURN_URL_MAX_LENGTH = 200;
const ADDITIONAL_ORDER_NUMBER_MAX_LENGTH = 36;

export type CorvusCheckoutFormInput = {
	/** Absolute hosted-checkout URL for the environment, e.g. `https://wallet.test.corvuspay.com/checkout/`. */
	checkoutUrl: string;
	storeId: string;
	/** Used to sign; never emitted. */
	secretKey: string;
	version?: string;
	orderNumber: string;
	language: string;
	currency: string;
	amountMinor: number;
	currencyExponent?: number;
	cart: string;
	requireComplete: boolean;
	cardholderCountryCode: string;
	successUrl: string;
	cancelUrl: string;
	/** UNIX seconds; validated against `now`. Optional. */
	bestBefore?: number | undefined;
	now?: Date;
	subscription?: boolean;
	additionalOrderNumber?: string | undefined;
	cardholder?: {
		name?: string | undefined;
		surname?: string | undefined;
		email?: string | undefined;
	};
};

export type CorvusCheckoutForm = {
	action: string;
	method: 'POST';
	fields: Readonly<Record<string, string>>;
};

function invalid(message: string): CorvusError {
	return new CorvusError('request_invalid', message);
}

function assertReturnUrl(name: string, value: string, allowedOrigins: readonly string[]): string {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw invalid(`${name} is not an absolute URL.`);
	}
	const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
	if (url.protocol !== 'https:' && !(isLocal && url.protocol === 'http:')) {
		throw invalid(`${name} must use https (http is tolerated for localhost only).`);
	}
	if (url.username || url.password) throw invalid(`${name} must not carry credentials.`);
	if (!allowedOrigins.includes(url.origin)) throw invalid(`${name} origin is not the configured return origin.`);
	if (value.length > RETURN_URL_MAX_LENGTH) throw invalid(`${name} exceeds ${RETURN_URL_MAX_LENGTH} characters.`);
	return value;
}

/** ASCII-only cart description, ≤ 255 characters, never empty. Spaces are avoided by design — see §3.2.2 notes in the adapter tests. */
export function normalizeCorvusCart(description: string): string {
	const ascii = description
		.normalize('NFKD')
		.replace(/[^\x20-\x7e]/g, '')
		.replace(/\s+/g, '')
		.trim();
	const value = ascii.length > 0 ? ascii : 'order';
	return value.length > CART_MAX_LENGTH ? value.slice(0, CART_MAX_LENGTH) : value;
}

function optionalCardholderField(value: string | undefined, maxLength: number): string | null {
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	if (trimmed.length === 0 || trimmed.length > maxLength) return null;
	return trimmed;
}

/**
 * Builds and signs the form.
 *
 * `allowedReturnOrigins` is the set of origins the server is prepared to receive returns on
 * — the configured return base URL. A URL from anywhere else is refused so that no caller
 * can point a customer's return at a third party.
 */
export function buildCorvusCheckoutForm(
	input: CorvusCheckoutFormInput,
	allowedReturnOrigins: readonly string[],
): CorvusCheckoutForm {
	if (!/^\d+$/.test(input.storeId)) throw invalid('store_id must be an integer.');
	if (!isValidCorvusOrderNumber(input.orderNumber)) throw invalid('order_number must be 1–36 letters or digits.');
	const language = input.language.toLowerCase();
	if (!(CORVUS_LANGUAGES as readonly string[]).includes(language)) throw invalid(`language ${input.language} is not supported by the hosted form.`);
	const currency = input.currency.toUpperCase();
	if (!isCorvusCurrency(currency)) throw invalid(`currency ${input.currency} is not in the documented list.`);
	const country = input.cardholderCountryCode.toUpperCase();
	if (!/^[A-Z]{2}$/.test(country)) throw invalid('cardholder_country_code must be ISO 3166-1 alpha-2.');
	if (input.additionalOrderNumber !== undefined && !/^[A-Za-z0-9_-]{1,36}$/.test(input.additionalOrderNumber)) {
		throw invalid(`additional_order_number must be 1–${ADDITIONAL_ORDER_NUMBER_MAX_LENGTH} characters.`);
	}

	let checkout: URL;
	try {
		checkout = new URL(input.checkoutUrl);
	} catch {
		throw invalid('checkoutUrl is not an absolute URL.');
	}
	if (checkout.protocol !== 'https:') throw invalid('The hosted checkout URL must be https.');
	if (checkout.search) throw invalid('The hosted checkout URL must not carry query parameters (POST only, §3.2).');

	const fields: Record<string, string> = {
		version: input.version ?? CORVUS_API_VERSION,
		store_id: input.storeId,
		order_number: input.orderNumber,
		language,
		currency,
		amount: formatCorvusAmount(input.amountMinor, input.currencyExponent ?? 2),
		cart: normalizeCorvusCart(input.cart),
		require_complete: input.requireComplete ? 'true' : 'false',
		cardholder_country_code: country,
		success_url: assertReturnUrl('success_url', input.successUrl, allowedReturnOrigins),
		cancel_url: assertReturnUrl('cancel_url', input.cancelUrl, allowedReturnOrigins),
	};

	if (input.bestBefore !== undefined) {
		const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000);
		if (!Number.isInteger(input.bestBefore)) throw invalid('best_before must be UNIX seconds.');
		if (input.bestBefore <= nowSeconds) throw invalid('best_before must be in the future.');
		if (input.bestBefore - nowSeconds > CORVUS_BEST_BEFORE_MAX_SECONDS) {
			throw invalid(`best_before may be at most ${CORVUS_BEST_BEFORE_MAX_SECONDS} seconds ahead (§3.4.2).`);
		}
		fields.best_before = String(input.bestBefore);
	}

	if (input.subscription) fields.subscription = 'true';
	if (input.additionalOrderNumber !== undefined) fields.additional_order_number = input.additionalOrderNumber;

	const name = optionalCardholderField(input.cardholder?.name, 40);
	const surname = optionalCardholderField(input.cardholder?.surname, 40);
	const email = optionalCardholderField(input.cardholder?.email, 100);
	if (name) fields.cardholder_name = name;
	if (surname) fields.cardholder_surname = surname;
	if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.cardholder_email = email;

	fields.signature = corvusSignature(fields, input.secretKey);

	return {action: checkout.toString(), method: 'POST', fields: Object.freeze(fields)};
}
