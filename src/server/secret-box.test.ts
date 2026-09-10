import {randomBytes} from 'node:crypto';

import {describe, expect, it} from 'vitest';

import {createSecretBox, decodeSecretBoxKey} from './secret-box';

describe('secret box', () => {
	const key = randomBytes(32);

	it('round-trips a value and never stores it in the clear', () => {
		const box = createSecretBox(key);
		const token = box.seal('1234567890123456789012', 'subscription-1');
		expect(token).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
		expect(token).not.toContain('1234567890123456789012');
		expect(box.open(token, 'subscription-1')).toBe('1234567890123456789012');
	});

	it('uses a fresh nonce per seal, so equal plaintexts do not produce equal tokens', () => {
		const box = createSecretBox(key);
		expect(box.seal('same')).not.toBe(box.seal('same'));
	});

	it('refuses a tampered token, a wrong key and mismatched associated data', () => {
		const box = createSecretBox(key);
		const token = box.seal('value', 'row-a');
		const [version, nonce, tag, ciphertext] = token.split('.') as [string, string, string, string];
		const flipped = ciphertext.startsWith('A') ? `B${ciphertext.slice(1)}` : `A${ciphertext.slice(1)}`;
		expect(() => box.open([version, nonce, tag, flipped].join('.'), 'row-a')).toThrow();
		expect(() => createSecretBox(randomBytes(32)).open(token, 'row-a')).toThrow();
		expect(() => box.open(token, 'row-b')).toThrow();
		expect(() => box.open('v0.a.b.c')).toThrow(/Unrecognised/);
	});

	it('decodes a 32-byte key from base64 or hex and refuses anything else', () => {
		expect(decodeSecretBoxKey(key.toString('base64'))).toEqual(key);
		expect(decodeSecretBoxKey(key.toString('hex'))).toEqual(key);
		expect(() => decodeSecretBoxKey('too-short')).toThrow(/32 bytes/);
		expect(() => createSecretBox(randomBytes(16))).toThrow(/32 bytes/);
	});
});
