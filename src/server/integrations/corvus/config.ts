import {CORVUS_API_VERSION, CORVUS_BEST_BEFORE_MAX_SECONDS} from './checkout-form';
import {CorvusError} from './errors';
import type {CorvusClientCertificate} from './management-client';

/**
 * CorvusPay configuration, resolved from server-only environment variables.
 *
 * ## Accounts, not markets
 *
 * Corvus knows stores (`store_id` + secret key); Noro knows markets. This file owns the
 * store side only: an **account key** (`eu`, `rs`) names one Corvus store with its
 * credentials. Which market uses which account is the domain's decision
 * (`src/modules/payments/merchant-accounts.ts`), and it may change when Corvus confirms
 * whether one store may serve both domains.
 *
 * ## Fail closed
 *
 * An account is *enabled* only when its flag is `true` **and** its store id and secret key
 * are both present. A flag without credentials is a configuration error raised at the point
 * of use, never a silent fallback to another account — the failure mode being avoided is a
 * Serbian order charged through the Croatian store because one variable was missing.
 *
 * ## Nothing here is public
 *
 * No value from this module may be returned to a browser. The hosted-form builder copies
 * the store id into the form (Corvus requires it there), and that is the only field that
 * leaves the server.
 */

export type CorvusAccountKey = 'eu' | 'rs';

export type CorvusAccountConfig = {
	key: CorvusAccountKey;
	storeId: string;
	/** Present only in memory, on the server. Never logged, never serialised. */
	secretKey: string;
};

export type CorvusConfiguration = {
	environment: 'test' | 'production';
	apiVersion: string;
	checkoutUrl: string;
	apiBaseUrl: string;
	/** Origin + optional base path that receives returns, without trailing slash. */
	returnBaseUrl: string;
	/** Same-origin path the browser is sent to after a return is processed. */
	resultPath: string;
	requireComplete: boolean;
	bestBeforeSeconds: number;
	subscriptionsEnabled: boolean;
	certificate: CorvusClientCertificate | null;
	reconcile: {maxAttempts: number; intervalSeconds: number; pendingTimeoutSeconds: number};
	/** Enabled accounts only; a disabled or incomplete account is simply absent. */
	accounts: Readonly<Partial<Record<CorvusAccountKey, CorvusAccountConfig>>>;
	/** Accounts whose flag is on but whose credentials are incomplete — surfaced, never used. */
	misconfigured: readonly CorvusAccountKey[];
};

export type CorvusConfigurationSource = Readonly<Record<string, string | number | undefined>>;

const TEST_CHECKOUT_URL = 'https://wallet.test.corvuspay.com/checkout/';
const TEST_API_BASE_URL = 'https://testcps.corvus.hr';

function text(source: CorvusConfigurationSource, name: string): string | undefined {
	const value = source[name];
	if (value === undefined || value === null) return undefined;
	const trimmed = String(value).trim();
	return trimmed.length > 0 ? trimmed : undefined;
}

function flag(source: CorvusConfigurationSource, name: string): boolean {
	return text(source, name) === 'true';
}

function integer(source: CorvusConfigurationSource, name: string, fallback: number): number {
	const value = text(source, name);
	if (value === undefined) return fallback;
	const parsed = Number.parseInt(value, 10);
	return Number.isFinite(parsed) ? parsed : fallback;
}

/** PEM values in environment variables usually arrive with literal `\n`; restore real newlines. */
function pem(value: string | undefined): string | undefined {
	if (value === undefined) return undefined;
	const restored = value.includes('\\n') ? value.replace(/\\n/g, '\n') : value;
	return restored.includes('-----BEGIN') ? restored : undefined;
}

/**
 * Resolves the configuration from a plain record (the validated `env`, or a test fixture).
 *
 * Throws `configuration_invalid` for contradictions that would make every card checkout
 * wrong — a production environment pointed at the test checkout, a missing return base
 * URL — and reports incomplete accounts in `misconfigured` so that a health check can show
 * them without enabling them.
 */
export function parseCorvusConfiguration(source: CorvusConfigurationSource): CorvusConfiguration {
	const environment = text(source, 'CORVUSPAY_ENV') === 'production' ? 'production' : 'test';
	const checkoutUrl = text(source, 'CORVUSPAY_CHECKOUT_URL') ?? (environment === 'test' ? TEST_CHECKOUT_URL : undefined);
	const apiBaseUrl = text(source, 'CORVUSPAY_API_BASE_URL') ?? (environment === 'test' ? TEST_API_BASE_URL : undefined);
	const returnBaseUrl = text(source, 'CORVUSPAY_RETURN_BASE_URL');

	if (!checkoutUrl || !apiBaseUrl) {
		throw new CorvusError(
			'configuration_invalid',
			'CORVUSPAY_CHECKOUT_URL and CORVUSPAY_API_BASE_URL are required for a production CorvusPay environment; the manual documents test hosts only.',
		);
	}
	if (environment === 'production' && (checkoutUrl.includes('.test.') || apiBaseUrl.startsWith('https://testcps.'))) {
		throw new CorvusError('configuration_invalid', 'CORVUSPAY_ENV=production cannot point at the CorvusPay test hosts.');
	}
	if (!returnBaseUrl) {
		throw new CorvusError('configuration_invalid', 'CORVUSPAY_RETURN_BASE_URL is required: Corvus must be told where to send the buyer back.');
	}
	let returnOrigin: URL;
	try {
		returnOrigin = new URL(returnBaseUrl);
	} catch {
		throw new CorvusError('configuration_invalid', 'CORVUSPAY_RETURN_BASE_URL is not an absolute URL.');
	}
	const returnIsLocal = returnOrigin.hostname === 'localhost' || returnOrigin.hostname === '127.0.0.1';
	if (returnOrigin.protocol !== 'https:' && !(returnIsLocal && returnOrigin.protocol === 'http:')) {
		throw new CorvusError('configuration_invalid', 'CORVUSPAY_RETURN_BASE_URL must be https (http only for localhost).');
	}

	const accounts: Partial<Record<CorvusAccountKey, CorvusAccountConfig>> = {};
	const misconfigured: CorvusAccountKey[] = [];
	for (const key of ['eu', 'rs'] as const) {
		const prefix = `CORVUSPAY_${key.toUpperCase()}_`;
		if (!flag(source, `${prefix}ENABLED`)) continue;
		const storeId = text(source, `${prefix}STORE_ID`);
		const secretKey = text(source, `${prefix}SECRET_KEY`);
		if (!storeId || !/^\d+$/.test(storeId) || !secretKey) {
			misconfigured.push(key);
			continue;
		}
		accounts[key] = {key, storeId, secretKey};
	}

	const certPem = pem(text(source, 'CORVUSPAY_CLIENT_CERT_PEM'));
	const keyPem = pem(text(source, 'CORVUSPAY_CLIENT_KEY_PEM'));
	const certificate: CorvusClientCertificate | null =
		certPem && keyPem ? {certPem, keyPem, passphrase: text(source, 'CORVUSPAY_CLIENT_KEY_PASSPHRASE')} : null;

	const bestBefore = Math.min(integer(source, 'CORVUSPAY_BEST_BEFORE_SECONDS', CORVUS_BEST_BEFORE_MAX_SECONDS), CORVUS_BEST_BEFORE_MAX_SECONDS);

	return {
		environment,
		apiVersion: text(source, 'CORVUSPAY_API_VERSION') ?? CORVUS_API_VERSION,
		checkoutUrl,
		apiBaseUrl: apiBaseUrl.replace(/\/+$/, ''),
		returnBaseUrl: returnBaseUrl.replace(/\/+$/, ''),
		resultPath: text(source, 'CORVUSPAY_RESULT_PATH') ?? '/checkouts/payment-result',
		requireComplete: flag(source, 'CORVUSPAY_REQUIRE_COMPLETE'),
		bestBeforeSeconds: Math.max(60, bestBefore),
		subscriptionsEnabled: flag(source, 'CORVUSPAY_SUBSCRIPTIONS_ENABLED'),
		certificate,
		reconcile: {
			maxAttempts: integer(source, 'CORVUSPAY_RECONCILE_MAX_ATTEMPTS', 12),
			intervalSeconds: integer(source, 'CORVUSPAY_RECONCILE_INTERVAL_SECONDS', 300),
			pendingTimeoutSeconds: integer(source, 'CORVUSPAY_PENDING_TIMEOUT_SECONDS', 24 * 3600),
		},
		accounts,
		misconfigured,
	};
}

/**
 * The account for a key, or a `configuration_invalid` error.
 *
 * Distinguishes "disabled" from "enabled but incomplete" in the message, because the
 * operator's fix is different, while refusing both.
 */
export function corvusAccount(configuration: CorvusConfiguration, key: CorvusAccountKey): CorvusAccountConfig {
	const account = configuration.accounts[key];
	if (account) return account;
	if (configuration.misconfigured.includes(key)) {
		throw new CorvusError(
			'configuration_invalid',
			`CorvusPay account "${key}" is enabled but CORVUSPAY_${key.toUpperCase()}_STORE_ID / _SECRET_KEY are incomplete; refusing to take card payments for it.`,
		);
	}
	throw new CorvusError('configuration_invalid', `CorvusPay account "${key}" is not enabled (CORVUSPAY_${key.toUpperCase()}_ENABLED).`);
}

/** Return URL for a given route on the configured return origin. */
export function corvusReturnUrl(configuration: CorvusConfiguration, path: '/success' | '/cancel'): string {
	return `${configuration.returnBaseUrl}/api/v1/payments/corvus/return${path}`;
}

/** Presence booleans for health output — never a value. */
export function corvusConfigurationPresence(configuration: CorvusConfiguration): Record<string, boolean | string> {
	return {
		environment: configuration.environment,
		eu: configuration.accounts.eu !== undefined,
		rs: configuration.accounts.rs !== undefined,
		misconfigured: configuration.misconfigured.join(',') || 'none',
		certificate: configuration.certificate !== null,
		subscriptions: configuration.subscriptionsEnabled,
		requireComplete: configuration.requireComplete,
	};
}
