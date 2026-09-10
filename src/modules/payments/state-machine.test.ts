import {describe, expect, it} from 'vitest';

import {assertTransition, canTransition, IllegalPaymentTransitionError, isTerminalPaymentStatus, legalTransitionsFrom, STATUS_QUERY_OUTCOMES} from './state-machine';
import {isOpenPaymentStatus, PAYMENT_STATUSES, type PaymentStatus} from './types';

describe('payment state machine', () => {
	it('walks the happy path: created → pending_redirect → pending_confirmation → paid', () => {
		expect(canTransition('created', 'pending_redirect')).toBe(true);
		expect(canTransition('pending_redirect', 'pending_confirmation')).toBe(true);
		expect(canTransition('pending_confirmation', 'paid')).toBe(true);
		expect(canTransition('pending_confirmation', 'authorized')).toBe(true);
		expect(canTransition('authorized', 'paid')).toBe(true);
	});

	it('never lets a browser-stage state jump straight to paid except through a provider answer', () => {
		// `created` has no form yet, so no provider answer can exist for it.
		expect(canTransition('created', 'paid')).toBe(false);
		expect(canTransition('created', 'authorized')).toBe(false);
		// `pending_redirect → paid` exists for reconciliation of a customer who never came
		// back; the *service* restricts it to a `/status` answer, and this table records that
		// the move is a status-query outcome.
		expect(canTransition('pending_redirect', 'paid')).toBe(true);
		expect(STATUS_QUERY_OUTCOMES).toContain('paid');
	});

	it('never un-captures money', () => {
		for (const to of ['declined', 'expired', 'cancelled', 'pending_redirect', 'pending_confirmation', 'created'] as const) {
			expect(canTransition('paid', to), `paid → ${to}`).toBe(false);
		}
		expect(legalTransitionsFrom('paid')).toEqual(['refund_pending', 'partially_refunded', 'refunded', 'failed']);
	});

	it('makes declined, cancelled, refunded and failed final', () => {
		for (const status of ['declined', 'cancelled', 'refunded', 'failed'] as const) {
			expect(isTerminalPaymentStatus(status), status).toBe(true);
			expect(legalTransitionsFrom(status)).toEqual([]);
		}
	});

	it('lets an expired attempt be reopened by provider evidence only', () => {
		expect(isTerminalPaymentStatus('expired')).toBe(false);
		expect(legalTransitionsFrom('expired')).toEqual(['authorized', 'paid', 'declined']);
		expect(canTransition('expired', 'pending_confirmation')).toBe(false);
		expect(canTransition('expired', 'pending_redirect')).toBe(false);
	});

	it('does not list same-state moves; replays are events, not transitions', () => {
		for (const status of PAYMENT_STATUSES) {
			expect(canTransition(status, status), status).toBe(false);
		}
	});

	it('routes refunds through refund_pending and lets a refused refund fall back to paid', () => {
		expect(canTransition('paid', 'refund_pending')).toBe(true);
		expect(canTransition('refund_pending', 'paid')).toBe(true);
		expect(canTransition('refund_pending', 'refunded')).toBe(true);
		expect(canTransition('partially_refunded', 'refunded')).toBe(true);
		expect(canTransition('refunded', 'paid')).toBe(false);
	});

	it('throws a typed error for an illegal move', () => {
		expect(() => assertTransition('declined', 'paid')).toThrow(IllegalPaymentTransitionError);
		try {
			assertTransition('paid', 'declined');
		} catch (error) {
			expect(error).toBeInstanceOf(IllegalPaymentTransitionError);
			expect((error as IllegalPaymentTransitionError).from).toBe('paid');
			expect((error as IllegalPaymentTransitionError).to).toBe('declined');
		}
		expect(() => assertTransition('created', 'pending_redirect')).not.toThrow();
	});

	it('names every status exactly once in the table', () => {
		const reachable = new Set<PaymentStatus>();
		for (const status of PAYMENT_STATUSES) for (const to of legalTransitionsFrom(status)) reachable.add(to);
		// Everything but `created` is reachable from somewhere.
		expect([...PAYMENT_STATUSES].filter(status => status !== 'created' && !reachable.has(status))).toEqual([]);
	});

	it('marks only the browser-stage states as open for polling', () => {
		expect(PAYMENT_STATUSES.filter(isOpenPaymentStatus)).toEqual(['created', 'pending_redirect', 'pending_confirmation']);
	});
});
