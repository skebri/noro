import 'server-only';

import {commercialConfigRepository} from '@/modules/commerce/server';
import {shopPricingAuthority} from '@/modules/pricing/server';
import {db} from '@/server/db/client';
import {env} from '@/server/env';
import type {CorvusConfiguration, CorvusManagementClient} from '@/server/integrations/corvus';
import {corvusAccount, createCorvusManagementClient, parseCorvusConfiguration} from '@/server/integrations/corvus';
import {logger} from '@/server/logging';
import {createSecretBox, decodeSecretBoxKey, type SecretBox} from '@/server/secret-box';

import type {PaymentDependencies} from './dependencies';
import {blockedCrmHandoff} from './handoff';
import {postgresPaymentRepository} from './postgres-repository';
import type {MerchantAccountKey} from './types';

/**
 * Production wiring for card payments.
 *
 * The swap point, matching `modules/commerce/intake-server.ts`: the only file in this
 * module that touches `@/server/db/client`, `@/server/env` or a real provider transport.
 * Routes reach it through a dynamic import so that `next build` — which evaluates route
 * modules — never needs a database or a Corvus store to succeed.
 *
 * ## What is wired, and what deliberately is not
 *
 * | Piece | State | Why |
 * | --- | --- | --- |
 * | Checkout, form signing, return verification | **live** where an account is configured | needs only the store id and secret key |
 * | `/status` confirmation, reconciliation | **implemented, blocked** without a client certificate | the management API is mutual-TLS; no certificate has been issued yet |
 * | Handoff to the order of record | **blocked** | the CRM has no prepaid-order contract — see `./handoff.ts` |
 * | Subscriptions | **model only** | `/next_sub_payment` waits on the hash confirmation — see `./subscriptions.ts` |
 * | RS account | **disabled** in `./merchant-accounts.ts` | pending the merchant-structure answer from Corvus |
 */

/** The configuration as the environment describes it. Throws `CorvusError` on a contradiction. */
export function corvusConfigurationFromEnv(): CorvusConfiguration {
	return parseCorvusConfiguration(env);
}

function secretBoxFromEnv(): SecretBox | null {
	if (!env.PAYMENTS_ENCRYPTION_KEY) return null;
	return createSecretBox(decodeSecretBoxKey(env.PAYMENTS_ENCRYPTION_KEY));
}

function managementClientFactory(config: CorvusConfiguration): (accountKey: MerchantAccountKey) => CorvusManagementClient | null {
	const clients = new Map<MerchantAccountKey, CorvusManagementClient>();
	return accountKey => {
		const cached = clients.get(accountKey);
		if (cached) return cached;
		if (!config.accounts[accountKey]) return null;
		const account = corvusAccount(config, accountKey);
		const client = createCorvusManagementClient({
			baseUrl: config.apiBaseUrl,
			storeId: account.storeId,
			secretKey: account.secretKey,
			apiVersion: config.apiVersion,
			certificate: config.certificate,
		});
		clients.set(accountKey, client);
		return client;
	};
}

export function paymentDependencies(options: {requestId?: string | undefined} = {}): PaymentDependencies {
	const config = corvusConfigurationFromEnv();
	return {
		repository: postgresPaymentRepository(db),
		commercialConfig: commercialConfigRepository(),
		pricing: shopPricingAuthority({requestId: options.requestId}),
		config,
		managementClientFor: managementClientFactory(config),
		handoff: blockedCrmHandoff(),
		secretBox: secretBoxFromEnv(),
		now: () => new Date(),
		logger,
	};
}

export {createCardCheckout} from './checkout-service';
export {reconcileDuePayments, requeueParkedPayments} from './reconciliation';
export {handleCancelReturn, handleSuccessReturn} from './return-service';
export {publicPaymentStatus} from './status-service';
