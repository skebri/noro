import {randomBytes} from 'node:crypto';

/**
 * CorvusPay `order_number` — one per **payment attempt**, never reused.
 *
 * The manual allows 36 characters and warns that some acquirers reject characters such as
 * č, ć, š, đ, ž (v5.3.29 §3.1); the card test script narrows this to "a combination of
 * uppercase letters, lowercase letters and digits". The strictest reading wins: letters and
 * digits only, no spaces, hyphens, underscores or diacritics. Corvus declines an
 * `order_number` it has already seen (§3.2), and the test environment is shared across
 * merchants, so the value also has to be globally unique rather than merely unique to Noro.
 *
 * Shape: `N` + millisecond timestamp in base 36 (uppercase; 8 characters until 2059) + 20
 * random alphanumeric characters = 29 characters today, always under the 36 allowed. The
 * timestamp keeps portal listings roughly chronological and makes a collision require both
 * the same millisecond and the same 20-character draw.
 *
 * The **internal** order identity is never derived from this value and never embedded in it
 * beyond the timestamp; it travels in `additional_order_number`, which the manual lists as an
 * optional hosted-form field visible in Merchant Portal reports (§3.3).
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const RANDOM_LENGTH = 20;

export const CORVUS_ORDER_NUMBER_MAX_LENGTH = 36;
export const CORVUS_ORDER_NUMBER_PATTERN = /^[A-Za-z0-9]{1,36}$/;

export function isValidCorvusOrderNumber(value: unknown): value is string {
	return typeof value === 'string' && CORVUS_ORDER_NUMBER_PATTERN.test(value);
}

/** Unbiased alphanumeric string of the requested length (rejection sampling over 62 symbols). */
function randomAlphanumeric(length: number): string {
	let out = '';
	// 248 = 4 × 62: the largest multiple of the alphabet size below 256, so a byte is used only
	// when reducing it modulo 62 cannot favour any symbol.
	while (out.length < length) {
		for (const byte of randomBytes(length * 2)) {
			if (byte >= 248) continue;
			out += ALPHABET[byte % ALPHABET.length];
			if (out.length === length) break;
		}
	}
	return out;
}

export function newCorvusOrderNumber(now: Date = new Date()): string {
	const stamp = now.getTime().toString(36).toUpperCase();
	const value = `N${stamp}${randomAlphanumeric(RANDOM_LENGTH)}`;
	if (!isValidCorvusOrderNumber(value)) {
		// Unreachable by construction; kept so a future edit to the shape cannot silently
		// produce a value Corvus would decline.
		throw new Error('Generated CorvusPay order number does not satisfy the documented format.');
	}
	return value;
}
