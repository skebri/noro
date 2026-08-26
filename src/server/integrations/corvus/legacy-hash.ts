import {createHash} from 'node:crypto';

/**
 * The SHA-1 `hash` field of the CorvusPay management API (manual v5.3.29, §4.1).
 *
 * This is a plain SHA-1 over a concatenation, **not** an HMAC, and it is only what the
 * provider mandates for these endpoints. It lives in this one file, is exported for the
 * management client alone, and must never be reused for anything Noro designs itself —
 * SHA-1 is not a signature scheme, it is a legacy field format.
 *
 * Three formulas are documented, and only these three are implemented:
 *
 * | Endpoint(s) | Formula | Manual |
 * | --- | --- | --- |
 * | `/complete`, `/cancel`, `/refund` | `SHA1(key + order_number + store_id)` | §4.1.1 |
 * | `/partial_complete`, `/partial_refund`, `/next_sub_payment` **with** a new amount | `SHA1(key + order_number + store_id + version + new_amount + currency)` | §4.1.9.1 |
 * | `/status` | `SHA1(key + order_number + store_id + currency_code + timestamp + version)` | §4.1.10 |
 *
 * `/next_sub_payment` **without** `new_amount`/`currency` is not implemented: §4.1.8 refers
 * to §4.1.9.1, which only shows the six-field form, and Corvus has been asked to confirm.
 * Guessing here would produce a charge attempt with an unverifiable hash.
 */

function sha1Hex(message: string): string {
	return createHash('sha1').update(message, 'utf8').digest('hex');
}

function requireText(name: string, value: string): string {
	if (typeof value !== 'string' || value.length === 0) throw new TypeError(`${name} is required for the CorvusPay hash.`);
	return value;
}

/** §4.1.1 — `/complete`, `/cancel`, `/refund`, and the subscription variant of `/complete`. */
export function corvusTransactionHash(secretKey: string, input: {orderNumber: string; storeId: string}): string {
	return sha1Hex(requireText('secretKey', secretKey) + requireText('orderNumber', input.orderNumber) + requireText('storeId', input.storeId));
}

/** §4.1.9.1 — `/partial_complete`, `/partial_refund`, and `/next_sub_payment` with `new_amount` + `currency`. */
export function corvusAmountChangeHash(
	secretKey: string,
	input: {orderNumber: string; storeId: string; version: string; newAmount: string; currency: string},
): string {
	return sha1Hex(
		requireText('secretKey', secretKey) +
			requireText('orderNumber', input.orderNumber) +
			requireText('storeId', input.storeId) +
			requireText('version', input.version) +
			requireText('newAmount', input.newAmount) +
			requireText('currency', input.currency),
	);
}

/** §4.1.10 — `/status`. `currencyCode` is the numeric ISO 4217 code, `timestamp` is `yyyyMMddHHmmss`. */
export function corvusStatusHash(
	secretKey: string,
	input: {orderNumber: string; storeId: string; currencyCode: string; timestamp: string; version: string},
): string {
	return sha1Hex(
		requireText('secretKey', secretKey) +
			requireText('orderNumber', input.orderNumber) +
			requireText('storeId', input.storeId) +
			requireText('currencyCode', input.currencyCode) +
			requireText('timestamp', input.timestamp) +
			requireText('version', input.version),
	);
}
