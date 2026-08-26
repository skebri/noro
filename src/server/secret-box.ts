import {createCipheriv, createDecipheriv, randomBytes} from 'node:crypto';

/**
 * Authenticated encryption for the few values that must be stored and must not be readable
 * from a database dump: today, the CorvusPay subscription `account_id`, which is the
 * credential that charges a card without the cardholder present.
 *
 * AES-256-GCM with a random 96-bit nonce per value. The token format is versioned so a key
 * rotation or an algorithm change can coexist with stored values:
 *
 * ```text
 * v1.<nonce b64url>.<tag b64url>.<ciphertext b64url>
 * ```
 *
 * The key comes from `PAYMENTS_ENCRYPTION_KEY`, 32 bytes as base64 or hex. It is not derived
 * from anything else and is not the Corvus secret key: a leaked signing key must not
 * unlock stored credentials, and vice versa.
 *
 * No `server-only` import, for the same reason `./security.ts` has none: the caller passes
 * the key in, so importing this module leaks nothing.
 */

export type SecretBox = {
	seal(plaintext: string, associatedData?: string): string;
	open(token: string, associatedData?: string): string;
};

const VERSION = 'v1';
const KEY_BYTES = 32;
const NONCE_BYTES = 12;

/** Decodes a 32-byte key from base64, base64url or hex. Anything else is refused. */
export function decodeSecretBoxKey(encoded: string): Buffer {
	const trimmed = encoded.trim();
	if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return Buffer.from(trimmed, 'hex');
	const buffer = Buffer.from(trimmed, 'base64');
	if (buffer.length !== KEY_BYTES) {
		throw new Error(`PAYMENTS_ENCRYPTION_KEY must decode to ${KEY_BYTES} bytes (base64 or hex); it does not.`);
	}
	return buffer;
}

function b64url(buffer: Buffer): string {
	return buffer.toString('base64url');
}

export function createSecretBox(key: Buffer): SecretBox {
	if (key.length !== KEY_BYTES) throw new Error(`A secret box key must be ${KEY_BYTES} bytes.`);

	return {
		seal(plaintext, associatedData) {
			const nonce = randomBytes(NONCE_BYTES);
			const cipher = createCipheriv('aes-256-gcm', key, nonce);
			if (associatedData) cipher.setAAD(Buffer.from(associatedData, 'utf8'));
			const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
			return [VERSION, b64url(nonce), b64url(cipher.getAuthTag()), b64url(ciphertext)].join('.');
		},

		open(token, associatedData) {
			const parts = token.split('.');
			if (parts.length !== 4 || parts[0] !== VERSION) throw new Error('Unrecognised secret box token.');
			const [, nonce, tag, ciphertext] = parts as [string, string, string, string];
			const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'base64url'));
			decipher.setAuthTag(Buffer.from(tag, 'base64url'));
			if (associatedData) decipher.setAAD(Buffer.from(associatedData, 'utf8'));
			// `final()` throws on a bad tag, which is the whole point: a tampered or
			// mis-keyed token yields an error, never garbage.
			return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
		},
	};
}
