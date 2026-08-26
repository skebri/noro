import {describe, expect, it} from 'vitest';

import {blockedSubscriptionChargeAdapter, NEXT_SUB_PAYMENT_BLOCKED_REASON, nextMonthlyChargeDate, nextSubPaymentNotImplemented, subscriptionExpDateFrom} from './subscriptions';
import type {PaymentSubscriptionRecord} from './types';

describe('subscriptionExpDateFrom', () => {
	it('reads DDMMYYYY into an ISO date', () => {
		expect(subscriptionExpDateFrom('31122027')).toBe('2027-12-31');
		expect(subscriptionExpDateFrom('01012030')).toBe('2030-01-01');
	});

	it('refuses impossible dates and other shapes', () => {
		expect(subscriptionExpDateFrom('31022027')).toBeNull();
		expect(subscriptionExpDateFrom('2027-12-31')).toBeNull();
		expect(subscriptionExpDateFrom('')).toBeNull();
		expect(subscriptionExpDateFrom(null)).toBeNull();
	});
});

describe('nextMonthlyChargeDate', () => {
	it('adds one calendar month', () => {
		expect(nextMonthlyChargeDate(new Date('2026-08-26T10:00:00Z')).toISOString()).toBe('2026-09-26T10:00:00.000Z');
	});

	it('clamps to the shorter month and never skips one', () => {
		expect(nextMonthlyChargeDate(new Date('2026-01-31T10:00:00Z')).toISOString()).toBe('2026-02-28T10:00:00.000Z');
		expect(nextMonthlyChargeDate(new Date('2028-01-31T10:00:00Z')).toISOString()).toBe('2028-02-29T10:00:00.000Z');
		expect(nextMonthlyChargeDate(new Date('2026-12-15T10:00:00Z')).toISOString()).toBe('2027-01-15T10:00:00.000Z');
	});
});

describe('the recurring charge', () => {
	it('is blocked until CorvusPay confirms the /next_sub_payment hash, and sends nothing', async () => {
		const subscription = {id: 'sub', status: 'active'} as PaymentSubscriptionRecord;
		const outcome = await blockedSubscriptionChargeAdapter().chargeNext({subscription, corvusOrderNumber: 'N2XYZ'});
		expect(outcome).toEqual({kind: 'blocked', reason: NEXT_SUB_PAYMENT_BLOCKED_REASON});
		expect(nextSubPaymentNotImplemented().code).toBe('not_implemented');
	});
});
