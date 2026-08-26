import type {CommercialConfigRepository} from '@/modules/commerce';
import type {PricingAuthority} from '@/modules/pricing';
import type {CorvusConfiguration, CorvusManagementClient} from '@/server/integrations/corvus';
import type {Logger} from '@/server/logging';
import type {SecretBox} from '@/server/secret-box';

import type {PaidOrderHandoff} from './handoff';
import type {PaymentRepository} from './repository';
import type {MerchantAccountKey} from './types';

/**
 * Everything the payment services need, passed in.
 *
 * Nothing in `src/modules/payments` opens a connection, reads `process.env` or calls a
 * provider on its own: the services are functions of these dependencies, the tests supply
 * PGlite, a fixture configuration, a stub transport and a fixed clock, and `./server.ts`
 * supplies production. That is what makes "the tested code is the code that ships" true
 * for a payment path, where it matters most.
 */
export type PaymentDependencies = {
	readonly repository: PaymentRepository;
	/** Market memberships, for the pricing context. The same repository commerce resolution reads. */
	readonly commercialConfig: CommercialConfigRepository;
	readonly pricing: PricingAuthority;
	readonly config: CorvusConfiguration;
	/**
	 * A management-API client for an account, or `null` when the account is not enabled.
	 * The client reports `available: false` when there is no client certificate; callers
	 * treat both as "cannot ask the provider" and never as "the provider said no".
	 */
	readonly managementClientFor: (accountKey: MerchantAccountKey) => CorvusManagementClient | null;
	readonly handoff: PaidOrderHandoff;
	/** Encrypts the subscription charging credential at rest. `null` disables subscriptions. */
	readonly secretBox: SecretBox | null;
	readonly now: () => Date;
	readonly logger: Logger;
};
