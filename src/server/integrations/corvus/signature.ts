import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * CorvusPay hosted-form signature (Integration and Message Protocol v5.3.29, §3.2.2).
 *
 * The signed message is every transmitted parameter except `signature`, sorted
 * alphabetically by parameter name and concatenated as `nameValue` with no separator of any
 * kind. Values keep whatever spaces they contain. The HMAC-SHA256 digest is hex-encoded and
 * compared case-insensitively (§3.2.2 step 3).
 *
 * The same rule verifies the success return (§3.4.1.1): Corvus signs "the parameters
 * returned in the success response", so verification recomputes the digest over every
 * returned parameter except `signature` — never over a fixed field list, because "other
 * parameters may also be included" depending on the store's configuration.
 *
 * Sorting uses plain code-unit order (`Array.prototype.sort` with no comparator). Every
 * documented parameter name is lowercase ASCII with underscores, and the manual's worked
 * example orders `cardholder_country_code` before `cart`, which is what code-unit order
 * produces. A locale-aware sort could differ for a future non-ASCII name; it is not used.
 */

export type CorvusFields = Readonly<Record<string, string>>;

/** The message Corvus signs: `k1v1k2v2…` over the sorted parameters, `signature` excluded. */
export function corvusSignedMessage(fields: CorvusFields): string {
	return Object.keys(fields)
		.filter(name => name !== 'signature')
		.sort()
		.map(name => `${name}${fields[name] ?? ''}`)
		.join('');
}

/** Hex HMAC-SHA256 of the sorted message, lowercase. */
export function corvusSignature(fields: CorvusFields, secretKey: string): string {
	if (secretKey.length === 0) throw new TypeError('A CorvusPay secret key is required to sign.');
	return createHmac('sha256', secretKey).update(corvusSignedMessage(fields), 'utf8').digest('hex');
}

/**
 * Constant-time comparison of two hex digests.
 *
 * Both sides are lowercased first because Corvus compares case-insensitively. A value that
 * is not a hex string of the expected length is rejected before the comparison rather than
 * being coerced, so an attacker cannot learn anything from a malformed input either.
 */
export function hexDigestsEqual(expectedHex: string, presentedHex: string | null | undefined): boolean {
	if (typeof presentedHex !== 'string') return false;
	const expected = expectedHex.toLowerCase();
	const presented = presentedHex.trim().toLowerCase();
	// Whole bytes only: `Buffer.from('abc', 'hex')` silently drops the odd nibble, which
	// would let two different strings compare equal.
	if (!/^(?:[0-9a-f]{2})+$/.test(expected) || !/^(?:[0-9a-f]{2})+$/.test(presented)) return false;
	if (expected.length !== presented.length) return false;
	return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(presented, 'hex'));
}

/**
 * Verifies a CorvusPay-signed parameter set.
 *
 * Returns false when `signature` is absent, malformed or does not match the digest of
 * every other parameter. The caller decides what to do with a failure; nothing here logs
 * the parameters, because a success return carries the approval code.
 */
export function verifyCorvusSignature(params: CorvusFields, secretKey: string): boolean {
	const presented = params.signature;
	if (typeof presented !== 'string' || presented.length === 0) return false;
	return hexDigestsEqual(corvusSignature(params, secretKey), presented);
}
