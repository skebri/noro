import {afterEach, describe, expect, it, vi} from 'vitest';

import {logger, redact, REDACTED} from './logging';

/**
 * Redaction is the reason this module exists, so it is tested as a security control
 * rather than as a formatting helper. Two failure modes matter and they pull in
 * opposite directions: leaking personal data, and over-redacting until the logs are
 * useless and someone turns the whole thing off. Both are asserted.
 */

afterEach(() => {
	vi.restoreAllMocks();
});

function captured(fn: () => void): Record<string, unknown> {
	const lines: string[] = [];
	vi.spyOn(console, 'log').mockImplementation(line => lines.push(String(line)));
	vi.spyOn(console, 'warn').mockImplementation(line => lines.push(String(line)));
	vi.spyOn(console, 'error').mockImplementation(line => lines.push(String(line)));
	fn();
	expect(lines).toHaveLength(1);
	return JSON.parse(lines[0]!) as Record<string, unknown>;
}

describe('personal data never reaches the log', () => {
	it('redacts denied keys', () => {
		const output = redact({
			email: 'kupac@example.com',
			phone: '+381601234567',
			firstName: 'Ana',
			lastName: 'Petrović',
			address1: 'Knez Mihailova 10',
			city: 'Beograd',
			zipCode: '11000',
		}) as Record<string, unknown>;

		for (const value of Object.values(output)) {
			expect(value).toBe(REDACTED);
		}
	});

	it('matches keys regardless of case and separators', () => {
		expect(redact({FIRST_NAME: 'Ana'})).toEqual({FIRST_NAME: REDACTED});
		expect(redact({'first-name': 'Ana'})).toEqual({'first-name': REDACTED});
		expect(redact({firstname: 'Ana'})).toEqual({firstname: REDACTED});
	});

	it('redacts prefixed variants without enumerating them', () => {
		expect(redact({customer_email: 'a@b.com', billingPhone: '+3816012345', shippingAddress: 'x'})).toEqual({
			customer_email: REDACTED,
			billingPhone: REDACTED,
			shippingAddress: REDACTED,
		});
	});

	it('redacts nested structures, not just the top level', () => {
		expect(redact({order: {id: 'ord_1', customer: {email: 'a@b.com'}}})).toEqual({
			order: {id: 'ord_1', customer: {email: REDACTED}},
		});
	});

	it('redacts personal data inside arrays', () => {
		expect(redact({recipients: [{email: 'a@b.com'}, {email: 'c@d.com'}]})).toEqual({
			recipients: [{email: REDACTED}, {email: REDACTED}],
		});
	});

	it('redacts an email embedded in free text under an innocuous key', () => {
		const output = redact({message: 'order failed for kupac@example.com, retrying'}) as {message: string};
		expect(output.message).toBe(`order failed for ${REDACTED}, retrying`);
	});

	it('redacts a phone number embedded in free text', () => {
		const output = redact({reason: 'invalid number +381 60 123 4567'}) as {reason: string};
		expect(output.reason).toContain(REDACTED);
		expect(output.reason).not.toContain('4567');
	});

	it('redacts a card number embedded in free text', () => {
		const output = redact({detail: 'card 4242424242424242 declined'}) as {detail: string};
		expect(output.detail).toBe(`card ${REDACTED} declined`);
	});

	it('redacts a whole free-text field, since customer notes can contain anything', () => {
		expect(redact({note: 'ring the upstairs bell', comment: 'x'})).toEqual({note: REDACTED, comment: REDACTED});
	});

	it('redacts credentials, not only personal data', () => {
		expect(
			redact({authorization: 'Bearer abc', apiKey: 'k', cookie: 'session=1', DATABASE_URL: 'postgres://u:p@h/d'}),
		).toEqual({authorization: REDACTED, apiKey: REDACTED, cookie: REDACTED, DATABASE_URL: REDACTED});
	});

	it('redacts values inside a Headers object', () => {
		const headers = new Headers({authorization: 'Bearer abc', 'x-request-id': 'req_1'});
		expect(redact(headers)).toEqual({authorization: REDACTED, 'x-request-id': 'req_1'});
	});

	it('redacts an email in an error message', () => {
		const output = redact(new Error('no account for kupac@example.com')) as {message: string};
		expect(output.message).toBe(`no account for ${REDACTED}`);
	});
});

describe('operationally useful data survives', () => {
	it('keeps identifiers, codes and amounts', () => {
		expect(
			redact({
				requestId: 'a1b2c3',
				market: 'RS',
				country: 'DE',
				locale: 'sr-RS',
				orderId: 'ord_01H',
				totalMinor: 599900,
				vatRateBp: 2000,
				status: 404,
				quantity: 2,
			}),
		).toEqual({
			requestId: 'a1b2c3',
			market: 'RS',
			country: 'DE',
			locale: 'sr-RS',
			orderId: 'ord_01H',
			totalMinor: 599900,
			vatRateBp: 2000,
			status: 404,
			quantity: 2,
		});
	});

	it('does not redact an ISO date, which has eight digits', () => {
		const output = redact({msg: 'scheduled for 2026-08-14'}) as {msg: string};
		expect(output.msg).toBe('scheduled for 2026-08-14');
	});

	it('does not redact an ISO timestamp', () => {
		const output = redact({at: '2026-08-14T14:12:00.000Z'}) as {at: string};
		expect(output.at).toBe('2026-08-14T14:12:00.000Z');
	});

	it('does not redact keys that merely end in "name"', () => {
		expect(redact({hostname: 'noro.rs', eventName: 'order.created', variantName: 'M'})).toEqual({
			hostname: 'noro.rs',
			eventName: 'order.created',
			variantName: 'M',
		});
	});
});

describe('malformed input cannot break logging', () => {
	it('survives a circular reference', () => {
		const node: Record<string, unknown> = {id: 1};
		node.self = node;
		expect(redact(node)).toEqual({id: 1, self: '[circular]'});
	});

	it('stops at a depth limit', () => {
		const deep = {a: {b: {c: {d: {e: {f: {g: 'too far'}}}}}}};
		expect(JSON.stringify(redact(deep))).toContain('[depth limit]');
	});

	it('truncates a long array and says how many were dropped', () => {
		const output = redact({items: Array.from({length: 25}, (_, i) => i)}) as {items: unknown[]};
		expect(output.items).toHaveLength(21);
		expect(output.items[20]).toBe('[+5 more]');
	});

	it('truncates an oversized string', () => {
		const output = redact({blob: 'x'.repeat(2000)}) as {blob: string};
		expect(output.blob.endsWith('…[truncated]')).toBe(true);
		expect(output.blob.length).toBeLessThan(600);
	});
});

describe('output shape', () => {
	it('writes a single line of JSON carrying level, time and message', () => {
		const entry = captured(() => logger.error('order intake failed'));
		expect(entry.level).toBe('error');
		expect(entry.msg).toBe('order intake failed');
		expect(typeof entry.time).toBe('string');
	});

	it('attaches child context to every line', () => {
		const entry = captured(() => logger.child({requestId: 'req_1', scope: 'crm'}).warn('slow response'));
		expect(entry).toMatchObject({requestId: 'req_1', scope: 'crm', msg: 'slow response'});
	});

	it('redacts the message itself, not only the fields', () => {
		const entry = captured(() => logger.error('failed for kupac@example.com'));
		expect(entry.msg).toBe(`failed for ${REDACTED}`);
	});

	it('routes errors to stderr so they are not lost in stdout', () => {
		const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
		vi.spyOn(console, 'log').mockImplementation(() => {});
		logger.error('boom');
		expect(errorSpy).toHaveBeenCalledOnce();
	});
});
