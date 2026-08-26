import {describe, expect, it} from 'vitest';

import {corvusCancelReturnOrderNumber, corvusReturnParamsFrom, verifyCorvusSuccessReturn} from './return';
import {corvusSignature} from './signature';

/** A fixture key. Not a credential of any store. */
const KEY = 'fixture-secret-key-not-a-real-credential';

function signedReturn(fields: Record<string, string>, key = KEY): Record<string, string> {
	return {...fields, signature: corvusSignature(fields, key)};
}

const SUCCESS = {order_number: 'N1ABC', language: 'en', approval_code: '955512'};

describe('verifyCorvusSuccessReturn', () => {
	it('accepts a return signed over every returned parameter', () => {
		const result = verifyCorvusSuccessReturn(signedReturn(SUCCESS), KEY);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.result.orderNumber).toBe('N1ABC');
		expect(result.result.approvalCode).toBe('955512');
		expect(result.result.language).toBe('en');
		expect(result.result.accountId).toBeNull();
		expect(result.result.subscriptionExpDate).toBeNull();
		expect(result.result.parameters).toEqual(SUCCESS);
		expect('signature' in result.result.parameters).toBe(false);
	});

	it('signs over extra parameters Corvus may add, so the field list is never fixed', () => {
		const withExtras = signedReturn({...SUCCESS, account_id: '1234567890123456789012', subscription_exp_date: '31122027', foo: 'bar'});
		const result = verifyCorvusSuccessReturn(withExtras, KEY);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.result.accountId).toBe('1234567890123456789012');
		expect(result.result.subscriptionExpDate).toBe('31122027');
	});

	it('rejects a tampered parameter, an added parameter and a removed parameter', () => {
		const signed = signedReturn(SUCCESS);
		expect(verifyCorvusSuccessReturn({...signed, approval_code: '000000'}, KEY)).toEqual({ok: false, reason: 'signature_mismatch'});
		expect(verifyCorvusSuccessReturn({...signed, amount: '10.00'}, KEY)).toEqual({ok: false, reason: 'signature_mismatch'});
		const {language: _language, ...removed} = signed;
		expect(verifyCorvusSuccessReturn(removed, KEY)).toEqual({ok: false, reason: 'signature_mismatch'});
	});

	it('rejects a return signed with another store’s key', () => {
		expect(verifyCorvusSuccessReturn(signedReturn(SUCCESS, 'another-key'), KEY)).toEqual({ok: false, reason: 'signature_mismatch'});
	});

	it('rejects a missing signature and a missing order number before any comparison', () => {
		expect(verifyCorvusSuccessReturn(SUCCESS, KEY)).toEqual({ok: false, reason: 'missing_signature'});
		expect(verifyCorvusSuccessReturn({...SUCCESS, signature: ''}, KEY)).toEqual({ok: false, reason: 'missing_signature'});
		const {order_number: _order, ...noOrder} = signedReturn(SUCCESS);
		expect(verifyCorvusSuccessReturn(noOrder, KEY)).toEqual({ok: false, reason: 'missing_order_number'});
	});

	it('accepts an uppercase hex signature', () => {
		const signed = signedReturn(SUCCESS);
		expect(verifyCorvusSuccessReturn({...signed, signature: signed.signature!.toUpperCase()}, KEY).ok).toBe(true);
	});
});

describe('corvusReturnParamsFrom', () => {
	it('flattens query or form entries into a record', () => {
		expect(corvusReturnParamsFrom(new URLSearchParams('order_number=N1&language=en').entries())).toEqual({order_number: 'N1', language: 'en'});
	});

	it('refuses repeated names, oversized values, odd names and too many parameters', () => {
		expect(corvusReturnParamsFrom([['a', '1'], ['a', '2']])).toBeNull();
		expect(corvusReturnParamsFrom([['a', 'x'.repeat(513)]])).toBeNull();
		expect(corvusReturnParamsFrom([['bad name', 'x']])).toBeNull();
		expect(corvusReturnParamsFrom(Array.from({length: 65}, (_, i) => [`p${i}`, 'x'] as [string, string]))).toBeNull();
	});

	it('produces a prototype-less record so a parameter cannot shadow Object methods or poison a prototype', () => {
		const params = corvusReturnParamsFrom([['constructor', 'x'], ['__proto__', 'y']]);
		expect(params).not.toBeNull();
		expect(Object.getPrototypeOf(params)).toBeNull();
		expect(params!.constructor).toBe('x');
		expect(Object.prototype.hasOwnProperty.call(params, '__proto__')).toBe(true);
		expect(({} as Record<string, unknown>).y).toBeUndefined();
	});
});

describe('corvusCancelReturnOrderNumber', () => {
	it('reads the order number and nothing else from an unsigned cancel return', () => {
		expect(corvusCancelReturnOrderNumber({order_number: 'N1', language: 'hr'})).toBe('N1');
		expect(corvusCancelReturnOrderNumber({language: 'hr'})).toBeNull();
		expect(corvusCancelReturnOrderNumber({order_number: ''})).toBeNull();
	});
});
