import 'server-only';

import {db} from '@/server/db/client';
import {env} from '@/server/env';
import {logger} from '@/server/logging';

import type {IntakeAuthenticationStrategy, IntakeCredentialRegistry, IntakeRateLimiter} from './ingress';
import {
	emptyIntakeCredentialRegistry,
	environmentSecretResolver,
	hmacIntegrationStrategy,
	internalServiceStrategy,
	noReplayGuard,
	shopifyWebhookStrategy,
	unlimitedIntakeRateLimiter,
} from './ingress';
import type {OrderIntakeDependencies} from './intake-service';
import {postgresCommercialConfigRepository} from './postgres-repository';
import {postgresOrderSubmissionRepository} from './postgres-submission-repository';

/**
 * Production wiring for order intake.
 *
 * The swap point, matching `./server.ts`. It is a separate file for the same reason that one
 * is: `@/server/db/client` carries `import 'server-only'`, so anything that touches it
 * poisons its own import graph for client components. Everything above this file — the
 * service, the ingress adapters, both repositories — takes its dependencies as arguments and
 * is driven by PGlite in the tests.
 *
 * ## What is provisioned here, and what deliberately is not
 *
 * | Ingress | State | Why |
 * | --- | --- | --- |
 * | Internal (`admin`, `migration`, `system`) | **live** where `INTERNAL_API_SECRET` is set | the secret already exists and is already validated by `src/server/env.ts` |
 * | Signed integration (HMAC) | **implemented, no credentials** | no partner identity has been provisioned. Inventing one would mean inventing a secret |
 * | Shopify webhook | **implemented, no shops** | connecting a shop would change a production webhook, which this phase must not do |
 * | Direct browser | **no adapter** | see `PUBLIC_BROWSER_INGRESS_STATUS` |
 * | Rate limiting | **none** | no shared store is provisioned; an in-process counter would look like protection and provide none |
 *
 * An empty registry means every signed request is refused. That is the correct default for
 * an internet-facing endpoint — a caller with no provisioned identity is not a caller — and
 * it is why this endpoint being reachable changes nothing about production today.
 */

/**
 * Integration identities. Empty.
 *
 * A future implementation reads a table holding key id, channel, scope, enabled and a
 * **secret reference**. Never a secret: `isCredentialsReference` rejects anything without a
 * scheme prefix, which is the same rule the `oms_routes` check constraint already enforces
 * in the database.
 */
function integrationCredentials(): IntakeCredentialRegistry {
	return emptyIntakeCredentialRegistry;
}

/** Registered Shopify shops, keyed by shop domain. Empty: production Shopify is untouched. */
function shopifyShops(): IntakeCredentialRegistry {
	return emptyIntakeCredentialRegistry;
}

/**
 * The adapters, in the order they are offered the request.
 *
 * Internal first, so a request presenting an internal secret is judged as an internal
 * request and refused as one if the secret is wrong, rather than falling through to a
 * weaker check. Nothing here accepts an unauthenticated caller, so a browser posting
 * directly is refused with `no_credential_presented`.
 */
export function intakeAuthenticationStrategies(): readonly IntakeAuthenticationStrategy[] {
	const secrets = environmentSecretResolver(name => process.env[name]);

	return [
		internalServiceStrategy({expectedSecret: env.INTERNAL_API_SECRET}),
		shopifyWebhookStrategy({shops: shopifyShops(), secrets, replayGuard: noReplayGuard}),
		hmacIntegrationStrategy({credentials: integrationCredentials(), secrets, replayGuard: noReplayGuard}),
	];
}

/**
 * The rate limiter this deployment has.
 *
 * None. Named honestly rather than filled with an in-memory counter that would reset on
 * every cold start and count each instance separately. The seam and the key selection are
 * built; the store is a provisioning decision.
 */
export function intakeRateLimiter(): IntakeRateLimiter {
	return unlimitedIntakeRateLimiter;
}

export function orderIntakeDependencies(): OrderIntakeDependencies {
	const scoped = logger.child({scope: 'order-intake'});

	return {
		submissions: postgresOrderSubmissionRepository(db),
		commercialConfig: postgresCommercialConfigRepository(db),
		diagnostics: diagnostics => {
			// The whole object is safe to write: every field is an identifier Noro minted, a
			// code from a closed vocabulary, or a boolean. No payload, no country text, no
			// source reference. See `IntakeDiagnostics`.
			scoped.info('order submission recorded', {...diagnostics});
		},
		onPersistenceError: (stage, error) => {
			// The error, not the submission. A driver error message can quote the statement's
			// parameters, so it goes through the logger's redaction rather than being
			// interpolated into a message.
			scoped.error('order intake persistence failed', {stage, err: error});
		},
	};
}
