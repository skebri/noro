import {describe, expect, it} from 'vitest';

import {corvusAccount, corvusConfigurationPresence, corvusReturnUrl, parseCorvusConfiguration} from './config';
import {CorvusError} from './errors';

/** Fixture values. Not credentials of any store. */
const EU = {CORVUSPAY_EU_ENABLED: 'true', CORVUSPAY_EU_STORE_ID: '2029', CORVUSPAY_EU_SECRET_KEY: 'fixture-eu-secret-key'};
const RETURN = {CORVUSPAY_RETURN_BASE_URL: 'https://noro.eu'};

describe('parseCorvusConfiguration', () => {
	it('defaults to the documented test hosts, API 1.6, sale mode and the manual’s 900 s best_before', () => {
		const config = parseCorvusConfiguration({...RETURN, ...EU});
		expect(config.environment).toBe('test');
		expect(config.checkoutUrl).toBe('https://wallet.test.corvuspay.com/checkout/');
		expect(config.apiBaseUrl).toBe('https://testcps.corvus.hr');
		expect(config.apiVersion).toBe('1.6');
		expect(config.requireComplete).toBe(false);
		expect(config.bestBeforeSeconds).toBe(900);
		expect(config.resultPath).toBe('/checkouts/payment-result');
		expect(config.subscriptionsEnabled).toBe(false);
		expect(config.certificate).toBeNull();
		expect(config.reconcile).toEqual({maxAttempts: 12, intervalSeconds: 300, pendingTimeoutSeconds: 86_400});
	});

	it('enables an account only when the flag, the store id and the secret key are all present', () => {
		const config = parseCorvusConfiguration({...RETURN, ...EU});
		expect(config.accounts.eu).toEqual({key: 'eu', storeId: '2029', secretKey: 'fixture-eu-secret-key'});
		expect(config.accounts.rs).toBeUndefined();
		expect(config.misconfigured).toEqual([]);
	});

	it('fails closed: an enabled flag without credentials is reported as misconfigured and never used', () => {
		const config = parseCorvusConfiguration({...RETURN, CORVUSPAY_RS_ENABLED: 'true', CORVUSPAY_RS_STORE_ID: '99'});
		expect(config.accounts.rs).toBeUndefined();
		expect(config.misconfigured).toEqual(['rs']);
		expect(() => corvusAccount(config, 'rs')).toThrow(/enabled but/);
	});

	it('fails closed: a disabled account is refused with a different message', () => {
		const config = parseCorvusConfiguration({...RETURN, ...EU});
		expect(() => corvusAccount(config, 'rs')).toThrow(/not enabled/);
		expect(corvusAccount(config, 'eu').storeId).toBe('2029');
	});

	it('never falls back from one account to another', () => {
		const config = parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_RS_ENABLED: 'true'});
		let caught: unknown;
		try {
			corvusAccount(config, 'rs');
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(CorvusError);
		expect((caught as CorvusError).code).toBe('configuration_invalid');
		expect((caught as CorvusError).message).not.toContain('fixture-eu-secret-key');
	});

	it('refuses a non-numeric store id', () => {
		const config = parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_EU_STORE_ID: 'abc'});
		expect(config.accounts.eu).toBeUndefined();
		expect(config.misconfigured).toEqual(['eu']);
	});

	it('requires a return base URL and refuses a non-https one except localhost', () => {
		expect(() => parseCorvusConfiguration({...EU})).toThrow(/RETURN_BASE_URL/);
		expect(() => parseCorvusConfiguration({...EU, CORVUSPAY_RETURN_BASE_URL: 'http://noro.eu'})).toThrow(/https/);
		expect(() => parseCorvusConfiguration({...EU, CORVUSPAY_RETURN_BASE_URL: 'not a url'})).toThrow(/absolute/);
		expect(parseCorvusConfiguration({...EU, CORVUSPAY_RETURN_BASE_URL: 'http://localhost:3005/'}).returnBaseUrl).toBe('http://localhost:3005');
	});

	it('refuses a production environment that still points at the test hosts or names no hosts', () => {
		expect(() => parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_ENV: 'production'})).toThrow(/required for a production/);
		expect(() =>
			parseCorvusConfiguration({
				...RETURN,
				...EU,
				CORVUSPAY_ENV: 'production',
				CORVUSPAY_CHECKOUT_URL: 'https://wallet.test.corvuspay.com/checkout/',
				CORVUSPAY_API_BASE_URL: 'https://cps.example',
			}),
		).toThrow(/test hosts/);
	});

	it('restores escaped newlines in PEM values and ignores values that are not PEM', () => {
		const config = parseCorvusConfiguration({
			...RETURN,
			...EU,
			CORVUSPAY_CLIENT_CERT_PEM: '-----BEGIN CERTIFICATE-----\\nAAA\\n-----END CERTIFICATE-----',
			CORVUSPAY_CLIENT_KEY_PEM: '-----BEGIN PRIVATE KEY-----\\nBBB\\n-----END PRIVATE KEY-----',
			CORVUSPAY_CLIENT_KEY_PASSPHRASE: 'pass',
		});
		expect(config.certificate?.certPem).toBe('-----BEGIN CERTIFICATE-----\nAAA\n-----END CERTIFICATE-----');
		expect(config.certificate?.keyPem).toContain('\nBBB\n');
		expect(config.certificate?.passphrase).toBe('pass');

		const half = parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_CLIENT_CERT_PEM: 'garbage'});
		expect(half.certificate).toBeNull();
	});

	it('caps best_before at 900 seconds and floors it at 60', () => {
		expect(parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_BEST_BEFORE_SECONDS: '5000'}).bestBeforeSeconds).toBe(900);
		expect(parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_BEST_BEFORE_SECONDS: '10'}).bestBeforeSeconds).toBe(60);
	});

	it('builds the two return URLs on the configured origin only', () => {
		const config = parseCorvusConfiguration({...RETURN, ...EU});
		expect(corvusReturnUrl(config, '/success')).toBe('https://noro.eu/api/v1/payments/corvus/return/success');
		expect(corvusReturnUrl(config, '/cancel')).toBe('https://noro.eu/api/v1/payments/corvus/return/cancel');
	});

	it('reports presence for health output without a single value', () => {
		const presence = corvusConfigurationPresence(parseCorvusConfiguration({...RETURN, ...EU, CORVUSPAY_RS_ENABLED: 'true'}));
		expect(presence).toEqual({
			environment: 'test',
			eu: true,
			rs: false,
			misconfigured: 'rs',
			certificate: false,
			subscriptions: false,
			requireComplete: false,
		});
		expect(JSON.stringify(presence)).not.toContain('2029');
		expect(JSON.stringify(presence)).not.toContain('fixture');
	});
});
