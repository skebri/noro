import {afterEach, describe, expect, it, vi} from 'vitest';

import {CircuitBreaker, CircuitOpenError} from './circuit-breaker';

/**
 * The breaker is the component that decides whether a CRM outage costs one timeout or
 * thousands, so its state machine is tested directly rather than through the client.
 */

afterEach(() => {
	vi.useRealTimers();
});

function failing(): () => Promise<never> {
	return () => Promise.reject(new Error('boom'));
}

describe('closed', () => {
	it('passes calls through and returns their value', async () => {
		const breaker = new CircuitBreaker('t');
		await expect(breaker.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
		expect(breaker.currentState).toBe('closed');
	});

	it('stays closed below the failure threshold', async () => {
		const breaker = new CircuitBreaker('t', {failureThreshold: 3});

		await expect(breaker.run(failing())).rejects.toThrow('boom');
		await expect(breaker.run(failing())).rejects.toThrow('boom');

		expect(breaker.currentState).toBe('closed');
	});

	it('resets the failure count on a success, so scattered failures never trip it', async () => {
		const breaker = new CircuitBreaker('t', {failureThreshold: 3});

		await expect(breaker.run(failing())).rejects.toThrow();
		await expect(breaker.run(failing())).rejects.toThrow();
		await breaker.run(() => Promise.resolve('ok'));
		await expect(breaker.run(failing())).rejects.toThrow();
		await expect(breaker.run(failing())).rejects.toThrow();

		expect(breaker.currentState).toBe('closed');
	});
});

describe('opening', () => {
	it('opens on consecutive failures at the threshold', async () => {
		const breaker = new CircuitBreaker('t', {failureThreshold: 3});

		for (let i = 0; i < 3; i += 1) {
			await expect(breaker.run(failing())).rejects.toThrow('boom');
		}

		expect(breaker.currentState).toBe('open');
	});

	it('rejects immediately once open, without running the operation', async () => {
		const breaker = new CircuitBreaker('t', {failureThreshold: 1});
		await expect(breaker.run(failing())).rejects.toThrow('boom');

		const operation = vi.fn(() => Promise.resolve('ok'));
		await expect(breaker.run(operation)).rejects.toThrow(CircuitOpenError);

		// The entire purpose: no call, no timeout, no held-open function.
		expect(operation).not.toHaveBeenCalled();
	});

	it('ignores failures the caller classifies as healthy', async () => {
		const breaker = new CircuitBreaker('t', {failureThreshold: 1});
		const notFound = new Error('404');

		// A missing product must not take the catalog down.
		await expect(breaker.run(() => Promise.reject(notFound), () => false)).rejects.toThrow('404');

		expect(breaker.currentState).toBe('closed');
	});
});

describe('recovery', () => {
	it('moves to half-open once the reset window has passed', async () => {
		vi.useFakeTimers();
		const breaker = new CircuitBreaker('t', {failureThreshold: 1, resetAfterMs: 1000});

		await expect(breaker.run(failing())).rejects.toThrow();
		expect(breaker.currentState).toBe('open');

		vi.advanceTimersByTime(999);
		expect(breaker.currentState).toBe('open');

		vi.advanceTimersByTime(1);
		expect(breaker.currentState).toBe('half_open');
	});

	it('closes after a successful probe', async () => {
		vi.useFakeTimers();
		const breaker = new CircuitBreaker('t', {failureThreshold: 1, resetAfterMs: 1000});

		await expect(breaker.run(failing())).rejects.toThrow();
		vi.advanceTimersByTime(1000);

		await expect(breaker.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
		expect(breaker.currentState).toBe('closed');
	});

	it('reopens immediately when the probe fails, rather than waiting again', async () => {
		vi.useFakeTimers();
		const breaker = new CircuitBreaker('t', {failureThreshold: 3, resetAfterMs: 1000});

		for (let i = 0; i < 3; i += 1) await expect(breaker.run(failing())).rejects.toThrow();
		vi.advanceTimersByTime(1000);

		await expect(breaker.run(failing())).rejects.toThrow('boom');

		// Straight back to open on one failed probe: the threshold does not apply again,
		// because the dependency has just demonstrated it is still down.
		expect(breaker.currentState).toBe('open');
	});

	it('admits only one probe while half-open', async () => {
		vi.useFakeTimers();
		const breaker = new CircuitBreaker('t', {failureThreshold: 1, resetAfterMs: 1000});

		await expect(breaker.run(failing())).rejects.toThrow();
		vi.advanceTimersByTime(1000);

		let release: (value: string) => void = () => {};
		const blocked = new Promise<string>(resolve => {
			release = resolve;
		});

		const probe = breaker.run(() => blocked);
		// A burst against a recovering dependency knocks it over again, so the second
		// caller is refused rather than queued.
		await expect(breaker.run(() => Promise.resolve('second'))).rejects.toThrow(CircuitOpenError);

		release('first');
		await expect(probe).resolves.toBe('first');
		expect(breaker.currentState).toBe('closed');
	});

	it('requires the configured number of probes before closing', async () => {
		vi.useFakeTimers();
		const breaker = new CircuitBreaker('t', {failureThreshold: 1, resetAfterMs: 1000, successThreshold: 2});

		await expect(breaker.run(failing())).rejects.toThrow();
		vi.advanceTimersByTime(1000);

		await breaker.run(() => Promise.resolve('ok'));
		expect(breaker.currentState).toBe('half_open');

		await breaker.run(() => Promise.resolve('ok'));
		expect(breaker.currentState).toBe('closed');
	});
});
