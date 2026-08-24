import {createHash, createHmac} from 'node:crypto';

import type {CommercialMarketCode} from '@/modules/markets';
import {safeEqual} from '@/server/security';

import type {IntakeChannel} from './channels';
import {channelConfiguration, isIntakeChannel, matchTrustedCommercialDomain} from './channels';
import type {CredentialsReference} from './routing';
import {isCredentialsReference} from './routing';
import type {IngressType} from './submissions';

/**
 * The ingress boundary: where a request becomes a trusted channel context.
 *
 * The commercial resolver trusts `channel` and `trustedMarketScope` **by contract**. This
 * file is where that contract is honoured — the one place in the system permitted to decide
 * what a caller is, and the only source of the type the resolver's trust depends on.
 *
 * ```text
 * request  ──► claims?  ──►  verify credential  ──►  AuthenticatedIntakeContext
 *                                                     channel
 *                                                     ingressType
 *                                                     trustedMarketScope
 *                                                     trustedDomain
 *                                                     credentialIdentity
 * ```
 *
 * ## Why there is no single API-key scheme
 *
 * Noro's callers are not one kind of thing, and pretending they are is how a shared secret
 * ends up in browser JavaScript. Four genuinely different trust models, each with its own
 * adapter:
 *
 * | Caller | Adapter | How trust is established |
 * | --- | --- | --- |
 * | Noro's own Next.js server, on behalf of a browser | {@link firstPartyIntakeContext} | the deployment the code is running in; no credential travels |
 * | A partner landing page with a backend | {@link hmacIntegrationStrategy} | a signature over method, path, timestamp, key id and body digest |
 * | Shopify | {@link shopifyWebhookStrategy} | Shopify's own webhook signature over the raw body |
 * | Admin, migration, n8n, scheduled work | {@link internalServiceStrategy} | the internal shared secret, then an explicitly named internal channel |
 *
 * A landing page with **no** backend is a fifth case and has deliberately **no adapter**.
 * The only ways to serve it are to put a privileged secret in JavaScript, which is not a
 * secret, or to build a public adapter with its own anti-abuse design. Neither is done here;
 * see docs/architecture/13-custom-lp-integration.md.
 *
 * ## Why the context cannot be forged
 *
 * {@link AuthenticatedIntakeContext} is branded at the type level *and* recorded in a
 * module-private `WeakSet` when issued. A cast gets past the compiler; it does not get past
 * {@link isServerIssuedIntakeContext}, which `processOrderSubmission` checks before it does
 * anything. So "the request body must never construct this type" is enforced at runtime
 * rather than asserted in a comment.
 *
 * The five factories below are the ingress adapters. They read headers, hosts and registry
 * rows. **None of them reads a request body**, which is the property that makes a public
 * submission unable to nominate `admin`, widen its market scope, or reach `EU`.
 */

// ── The trusted context ──────────────────────────────────────────────────────────

declare const serverIssued: unique symbol;

export type IntakeContextFields = {
	/** The channel, established by the adapter. Never a payload field. */
	readonly channel: IntakeChannel;
	readonly ingressType: IngressType;
	/**
	 * The markets this entry point may sell, or null where none was established.
	 *
	 * Null is not an error and not a wildcard. It means "no server-owned narrowing", which
	 * leaves the channel's own ceiling to decide — and for a channel that
	 * `requiresTrustedMarketScope`, leaves resolution to fail with
	 * `market_scope_not_established` rather than to guess.
	 */
	readonly trustedMarketScope: readonly CommercialMarketCode[] | null;
	/** The host the server established, where it established one. Not the reported origin. */
	readonly trustedDomain: string | null;
	/** The credential's identifier, for audit. Never the credential's value. */
	readonly credentialIdentity: string | null;
};

/**
 * A channel context that a Noro ingress adapter produced.
 *
 * The brand is a symbol this module does not export, so an object literal cannot satisfy
 * the type from outside. The `WeakSet` behind {@link isServerIssuedIntakeContext} covers the
 * remaining case, which is a cast.
 */
export type AuthenticatedIntakeContext = IntakeContextFields & {
	readonly [serverIssued]: 'noro-ingress';
};

const issuedContexts = new WeakSet<object>();

function issueContext(fields: IntakeContextFields): AuthenticatedIntakeContext {
	const context = Object.freeze({...fields}) as AuthenticatedIntakeContext;
	issuedContexts.add(context);
	return context;
}

/**
 * Whether this value was produced by an ingress adapter in this process.
 *
 * The runtime half of the guarantee. A hand-built object cast to
 * `AuthenticatedIntakeContext` — which is what a compromised or careless caller would
 * produce — is not in the set and is refused.
 */
export function isServerIssuedIntakeContext(value: unknown): value is AuthenticatedIntakeContext {
	return typeof value === 'object' && value !== null && issuedContexts.has(value);
}

// ── Adapter A: first-party server ────────────────────────────────────────────────

/**
 * The context for Noro's own server acting on behalf of a browser.
 *
 * ```text
 * browser  ──►  Noro Next.js server  ──►  processOrderSubmission
 * ```
 *
 * The browser holds nothing. It cannot: anything a browser can present, anyone can present.
 * Trust comes instead from *where the code is running* — this factory is reachable only from
 * Noro's own server-side code, and the market scope it produces comes from the deployment's
 * own hostname matched against {@link matchTrustedCommercialDomain}, which is server-owned
 * configuration.
 *
 * An unrecognised host — a preview deployment, `localhost`, a hostname nobody has granted
 * commercial meaning — yields a null scope rather than a guess. `global_store`
 * `requiresTrustedMarketScope`, so the submission is received, stored, and held as
 * `needs_operator` with `market_scope_not_established`. The customer's data survives a
 * deployment nobody finished configuring; the sale is not silently accepted on one.
 *
 * `EU` is unreachable through this path twice over: no entry in `TRUSTED_COMMERCIAL_DOMAINS`
 * grants it, and `global_store` may not resolve a market that is not open for business.
 *
 * **Not wired into any page or server action by this phase.** The endpoint is dark; this is
 * the factory the storefront checkout will call when it is not.
 */
export function firstPartyIntakeContext(input: {readonly host: string | null | undefined}): AuthenticatedIntakeContext {
	const trusted = matchTrustedCommercialDomain(input.host);

	return issueContext({
		channel: 'global_store',
		ingressType: 'first_party_server',
		trustedMarketScope: trusted === null ? null : trusted.markets,
		trustedDomain: trusted === null ? null : trusted.hostname,
		credentialIdentity: null,
	});
}

// ── Credentials ──────────────────────────────────────────────────────────────────

/**
 * An integration identity.
 *
 * Holds a **pointer** to a secret, never a secret — the same rule `oms_routes` already
 * enforces in the database, applied here so there is one answer in the system to "where do
 * credentials live". A registry backed by a table would store exactly these columns and
 * would be rejected by the same `isCredentialsReference` check if anyone pasted a key into
 * it.
 */
export type IntakeCredential = {
	/** Public identifier, sent in the clear on every request. Safe to log. */
	readonly keyId: string;
	/** The channel this credential speaks for. Must be a public channel; see below. */
	readonly channel: IntakeChannel;
	/** The markets this integration may sell. Null leaves the channel ceiling to decide. */
	readonly trustedMarketScope: readonly CommercialMarketCode[] | null;
	readonly enabled: boolean;
	/** `env:NAME`, `secret:path`, `vault:path`, `n8n:id`. Never the secret itself. */
	readonly secretReference: CredentialsReference;
};

export interface IntakeCredentialRegistry {
	findByKeyId(keyId: string): Promise<IntakeCredential | null>;
}

/**
 * The registry every deployment has until someone provisions an integration.
 *
 * Empty, so every signed request is rejected with `unknown_credential`. That is the correct
 * default for an internet-facing endpoint: a caller with no provisioned identity is not a
 * caller, and an adapter that defaulted to permissive would be indistinguishable from one
 * that had been configured.
 */
export const emptyIntakeCredentialRegistry: IntakeCredentialRegistry = {
	findByKeyId: () => Promise.resolve(null),
};

export function inMemoryIntakeCredentialRegistry(
	credentials: readonly IntakeCredential[],
): IntakeCredentialRegistry {
	const byKeyId = new Map(credentials.map(credential => [credential.keyId, credential]));
	return {findByKeyId: keyId => Promise.resolve(byKeyId.get(keyId) ?? null)};
}

export interface IntakeSecretResolver {
	/** The secret behind a reference, or null when this deployment cannot resolve it. */
	resolve(reference: CredentialsReference): Promise<string | null>;
}

/**
 * Resolves `env:NAME` and nothing else.
 *
 * `secret:`, `vault:` and `n8n:` are legitimate reference schemes with no store wired up in
 * this deployment, so they resolve to null and the request is refused with
 * `credential_secret_unavailable`. Refusing is the point: a reference that cannot be
 * resolved must not fall back to a weaker check, and an unresolvable secret must never be
 * treated as "no secret required".
 *
 * Takes the environment reader as an argument rather than closing over `process.env`, so
 * this file stays free of configuration and a test needs no environment mutation.
 */
export function environmentSecretResolver(
	readEnv: (name: string) => string | undefined,
): IntakeSecretResolver {
	return {
		resolve(reference) {
			if (!isCredentialsReference(reference)) return Promise.resolve(null);
			const [scheme, ...rest] = reference.split(':');
			if (scheme !== 'env') return Promise.resolve(null);
			const value = readEnv(rest.join(':'));
			return Promise.resolve(value === undefined || value === '' ? null : value);
		},
	};
}

// ── Replay protection ────────────────────────────────────────────────────────────

/**
 * Somewhere to remember a nonce for the length of the signature window.
 *
 * Separate from the signature check because the two have different homes: signature
 * verification is arithmetic and belongs in the process, while remembering what has already
 * been seen is shared state and belongs in something every instance can reach.
 */
export interface IntakeReplayGuard {
	/** True if this nonce is new. False if it has been seen inside the window. */
	remember(nonce: string, ttlSeconds: number): Promise<boolean>;
}

/**
 * The default: no nonce tracking, timestamp window only.
 *
 * Honest about what it is. Without shared state a captured request can be replayed inside
 * the tolerance window, so the window is kept short and the gap is written down here and in
 * docs/architecture/12-order-intake-boundary.md rather than papered over with an in-process
 * cache that does nothing in a horizontally scaled deployment.
 */
export const noReplayGuard: IntakeReplayGuard = {remember: () => Promise.resolve(true)};

/**
 * A process-local replay guard. **Tests and single-instance development only.**
 *
 * On Vercel every request may land on a different instance, so this catches a replay only by
 * luck. It exists so the replay *path* is tested, not so it can be deployed.
 */
export function inMemoryReplayGuard(now: () => number = Date.now): IntakeReplayGuard {
	const seen = new Map<string, number>();
	return {
		remember(nonce, ttlSeconds) {
			const current = now();
			for (const [key, expiry] of seen) if (expiry <= current) seen.delete(key);
			if (seen.has(nonce)) return Promise.resolve(false);
			seen.set(nonce, current + ttlSeconds * 1000);
			return Promise.resolve(true);
		},
	};
}

// ── The request, as an adapter sees it ───────────────────────────────────────────

/**
 * Everything an adapter may read.
 *
 * Note what is here and what is not: method, path, host, headers, the **raw** body text and
 * the client address. There is no parsed body, deliberately — an adapter that could read a
 * parsed field would eventually read `channel` out of one.
 *
 * `rawBody` is the exact bytes as text. Re-serialising parsed JSON changes key order and
 * whitespace, so a digest over it stops matching, which is the single most common way
 * signature verification is broken.
 */
export type IntakeRequestEnvelope = {
	readonly method: string;
	/** Path only, without query string. Part of the signed material. */
	readonly path: string;
	readonly host: string | null;
	readonly headers: Headers;
	readonly rawBody: string;
	/** For rate limiting only. Never for authentication — it is a header on Vercel. */
	readonly clientIp: string | null;
};

// ── Authentication outcome ───────────────────────────────────────────────────────

export const INTAKE_AUTH_FAILURE_CODES = [
	/** Nothing on the request looked like any credential this endpoint accepts. */
	'no_credential_presented',
	'unknown_credential',
	'credential_disabled',
	/** The credential exists and this deployment cannot resolve its secret. */
	'credential_secret_unavailable',
	'signature_missing',
	'signature_invalid',
	'signature_stale',
	'signature_replayed',
	/** The credential authenticated and asked for a channel it may not speak for. */
	'channel_not_permitted',
	/** The ingress exists in the architecture and has no adapter enabled here. */
	'ingress_not_configured',
] as const;

export type IntakeAuthFailureCode = (typeof INTAKE_AUTH_FAILURE_CODES)[number];

export type IntakeAuthenticationOutcome =
	| {readonly outcome: 'authenticated'; readonly context: AuthenticatedIntakeContext}
	| {
			readonly outcome: 'rejected';
			readonly code: IntakeAuthFailureCode;
			/** For Noro's logs. Never interpolates a secret, a signature or a body. */
			readonly detail: string;
	  };

export type IntakeAuthenticationStrategy = {
	readonly ingressType: IngressType;
	/**
	 * Whether this request presents this ingress's credentials at all.
	 *
	 * Separate from verifying them so that a request carrying an internal header is refused
	 * as a bad internal request rather than falling through to a weaker adapter. Strategy
	 * confusion — trying each scheme until one passes — is how a caller reaches the
	 * permissions of whichever check is loosest.
	 */
	claims(envelope: IntakeRequestEnvelope): boolean;
	authenticate(envelope: IntakeRequestEnvelope): Promise<IntakeAuthenticationOutcome>;
};

function reject(code: IntakeAuthFailureCode, detail: string): IntakeAuthenticationOutcome {
	return {outcome: 'rejected', code, detail};
}

/**
 * Runs the first strategy that claims the request.
 *
 * First-match rather than best-match, and no fallthrough on failure. A request that presents
 * an internal secret is an internal request; if the secret is wrong it is a *failed* internal
 * request, not an anonymous one to be tried against the next scheme.
 */
export async function authenticateIntakeRequest(
	envelope: IntakeRequestEnvelope,
	strategies: readonly IntakeAuthenticationStrategy[],
): Promise<IntakeAuthenticationOutcome> {
	for (const strategy of strategies) {
		if (strategy.claims(envelope)) return strategy.authenticate(envelope);
	}

	return reject(
		'no_credential_presented',
		'The request carried no credential this endpoint recognises. Public browser submission is not an enabled ingress.',
	);
}

// ── Adapter E: internal callers ──────────────────────────────────────────────────

/**
 * The channels an internal caller may ask for.
 *
 * `n8n` is not among them because it is not a channel: it is a *transport* for internal
 * work, and the work it performs is `system` (scheduled reconciliation) or `migration`
 * (backfill). Giving an automation tool its own channel would mean deciding its market
 * ceiling separately from the job it is doing.
 */
const INTERNAL_CHANNELS: readonly IntakeChannel[] = ['admin', 'migration', 'system'];

export const INTAKE_CHANNEL_HEADER = 'x-noro-intake-channel';

/**
 * Internal callers: admin actions, migration backfill, scheduled system work, n8n.
 *
 * Two steps, and the order matters. The internal secret is verified first; only then is the
 * requested channel read. A caller that cannot prove it is internal never reaches the code
 * that could grant it `admin`.
 *
 * The expected secret is passed in rather than read here, matching `./server.ts`: this file
 * stays free of configuration, and a deployment with no `INTERNAL_API_SECRET` rejects every
 * internal request instead of accepting every one — `verifySecret` treats a missing expected
 * value as a refusal, not a wildcard.
 */
export function internalServiceStrategy(options: {
	readonly expectedSecret: string | null | undefined;
}): IntakeAuthenticationStrategy {
	return {
		ingressType: 'internal_service',
		claims(envelope) {
			return envelope.headers.has('authorization') || envelope.headers.has('x-internal-secret');
		},
		authenticate(envelope) {
			const {expectedSecret} = options;
			if (!expectedSecret) {
				return Promise.resolve(
					reject('ingress_not_configured', 'No internal secret is configured, so internal intake is closed.'),
				);
			}

			const presented =
				/^Bearer[ ]+(.+)$/i.exec(envelope.headers.get('authorization')?.trim() ?? '')?.[1] ??
				envelope.headers.get('x-internal-secret');

			if (!safeEqual(presented, expectedSecret)) {
				return Promise.resolve(reject('unknown_credential', 'The internal credential did not verify.'));
			}

			const requested = envelope.headers.get(INTAKE_CHANNEL_HEADER)?.trim() ?? 'system';
			if (!isIntakeChannel(requested) || !INTERNAL_CHANNELS.includes(requested)) {
				return Promise.resolve(
					reject(
						'channel_not_permitted',
						`An internal caller asked for a channel that is not one of ${INTERNAL_CHANNELS.join(', ')}.`,
					),
				);
			}

			return Promise.resolve({
				outcome: 'authenticated',
				context: issueContext({
					channel: requested,
					ingressType: 'internal_service',
					// Internal channels have the widest ceiling already; narrowing here would be
					// this adapter inventing policy that `CHANNEL_CONFIGURATION` owns.
					trustedMarketScope: null,
					trustedDomain: null,
					credentialIdentity: `internal:${requested}`,
				}),
			} as const);
		},
	};
}

// ── Adapter B: signed server-to-server integration ───────────────────────────────

export const INTAKE_KEY_ID_HEADER = 'x-noro-key-id';
export const INTAKE_SIGNATURE_HEADER = 'x-noro-signature';
export const INTAKE_TIMESTAMP_HEADER = 'x-noro-timestamp';
export const INTAKE_NONCE_HEADER = 'x-noro-nonce';

/** Default signature lifetime. Short, because without a nonce store it is the only replay bound. */
export const DEFAULT_SIGNATURE_TOLERANCE_SECONDS = 300;

/**
 * The exact bytes a signature covers.
 *
 * ```text
 * NORO-INTAKE-V1
 * POST
 * /api/v1/commerce/orders
 * 1786800000
 * lp_drops_01
 * <sha256 hex of the raw body>
 * ```
 *
 * Every line is there because leaving it out permits a specific attack:
 *
 * - **Version** — so a future scheme cannot be confused with this one by an old verifier.
 * - **Method and path** — without them a signature captured from one endpoint is valid on
 *   another, which matters the moment a second signed endpoint exists.
 * - **Timestamp** — signed, not merely sent, so a captured request cannot have its
 *   timestamp moved forward while the signature stays valid.
 * - **Key id** — so a signature made with one identity cannot be replayed as another.
 * - **Body digest** rather than the body — the digest is fixed-length and the comparison
 *   cost does not depend on payload size.
 *
 * The secret never appears in the signed material or on the request. It is the HMAC key.
 */
export function intakeSigningString(input: {
	readonly method: string;
	readonly path: string;
	readonly timestamp: string;
	readonly keyId: string;
	readonly rawBody: string;
}): string {
	const bodyDigest = createHash('sha256').update(input.rawBody, 'utf8').digest('hex');
	return [
		'NORO-INTAKE-V1',
		input.method.toUpperCase(),
		input.path,
		input.timestamp,
		input.keyId,
		bodyDigest,
	].join('\n');
}

/** The signature a client should send. Exported so the integration guide and its tests agree. */
export function signIntakeRequest(
	secret: string,
	input: Parameters<typeof intakeSigningString>[0],
): string {
	return createHmac('sha256', secret).update(intakeSigningString(input), 'utf8').digest('hex');
}

/**
 * A partner backend calling Noro with a scoped credential and a signature.
 *
 * The preferred pattern for a custom landing page: the secret lives on the partner's server,
 * the browser holds nothing, and the credential carries its own market scope so one partner
 * cannot sell into a market another was provisioned for.
 *
 * The channel comes from the credential, and the credential must name a **public** channel.
 * A registry row naming `admin` is refused with `channel_not_permitted` rather than honoured,
 * so a misconfigured or compromised registry still cannot mint an internal context. That is
 * a second, independent barrier: even with a write to the credential store, this path does
 * not reach `admin`.
 *
 * With no credentials provisioned — the current state — every request here is
 * `unknown_credential`.
 */
export function hmacIntegrationStrategy(options: {
	readonly credentials: IntakeCredentialRegistry;
	readonly secrets: IntakeSecretResolver;
	readonly replayGuard?: IntakeReplayGuard;
	readonly toleranceSeconds?: number;
	readonly now?: () => number;
}): IntakeAuthenticationStrategy {
	const tolerance = options.toleranceSeconds ?? DEFAULT_SIGNATURE_TOLERANCE_SECONDS;
	const replayGuard = options.replayGuard ?? noReplayGuard;
	const now = options.now ?? Date.now;

	return {
		ingressType: 'server_integration',
		claims(envelope) {
			return envelope.headers.has(INTAKE_KEY_ID_HEADER) || envelope.headers.has(INTAKE_SIGNATURE_HEADER);
		},
		async authenticate(envelope) {
			const keyId = envelope.headers.get(INTAKE_KEY_ID_HEADER)?.trim() ?? '';
			const signature = envelope.headers.get(INTAKE_SIGNATURE_HEADER)?.trim() ?? '';
			const timestamp = envelope.headers.get(INTAKE_TIMESTAMP_HEADER)?.trim() ?? '';

			if (keyId === '' || signature === '') {
				return reject('signature_missing', 'A signed integration request needs both a key id and a signature.');
			}
			if (timestamp === '') {
				return reject('signature_missing', 'A signed integration request must carry a timestamp.');
			}

			// Before the credential lookup: a stale request is refused without touching the
			// registry, so timing does not distinguish a known key id from an unknown one.
			const sentAt = Number(timestamp);
			if (!Number.isFinite(sentAt) || Math.abs(now() / 1000 - sentAt) > tolerance) {
				return reject('signature_stale', `The request timestamp is outside the ${tolerance}s signature window.`);
			}

			const credential = await options.credentials.findByKeyId(keyId);
			if (credential === null) {
				return reject('unknown_credential', 'No integration credential is provisioned for the presented key id.');
			}
			if (!credential.enabled) {
				return reject('credential_disabled', 'The integration credential is provisioned and switched off.');
			}
			if (channelConfiguration(credential.channel).trust !== 'public') {
				return reject(
					'channel_not_permitted',
					'An integration credential may only speak for a public channel. Internal channels use internal authentication.',
				);
			}

			const secret = await options.secrets.resolve(credential.secretReference);
			if (secret === null) {
				return reject(
					'credential_secret_unavailable',
					'The credential names a secret this deployment cannot resolve. Refusing rather than weakening the check.',
				);
			}

			const expected = signIntakeRequest(secret, {
				method: envelope.method,
				path: envelope.path,
				timestamp,
				keyId,
				rawBody: envelope.rawBody,
			});

			// Constant-time: `expected === signature` returns as soon as two bytes differ, so
			// its timing reveals how much of a guess was right.
			if (!safeEqual(expected, signature.toLowerCase())) {
				return reject('signature_invalid', 'The request signature did not verify.');
			}

			const nonce = envelope.headers.get(INTAKE_NONCE_HEADER)?.trim();
			if (nonce) {
				const fresh = await replayGuard.remember(`${keyId}:${nonce}`, tolerance);
				if (!fresh) return reject('signature_replayed', 'This nonce has already been used inside the signature window.');
			}

			return {
				outcome: 'authenticated',
				context: issueContext({
					channel: credential.channel,
					ingressType: 'server_integration',
					trustedMarketScope: credential.trustedMarketScope,
					trustedDomain: null,
					credentialIdentity: credential.keyId,
				}),
			} as const;
		},
	};
}

// ── Adapter D: Shopify webhooks ──────────────────────────────────────────────────

export const SHOPIFY_SIGNATURE_HEADER = 'x-shopify-hmac-sha256';
export const SHOPIFY_SHOP_DOMAIN_HEADER = 'x-shopify-shop-domain';
export const SHOPIFY_WEBHOOK_ID_HEADER = 'x-shopify-webhook-id';

/**
 * Shopify, on Shopify's own terms.
 *
 * Not a generic API-key caller and not signed the way Noro's own integrations are: Shopify
 * sends a base64 HMAC-SHA256 of the raw body under `x-shopify-hmac-sha256`, with a
 * per-store shared secret, and **no timestamp**. That last part is the important
 * difference — there is no window to bound a replay with, so the only defence is
 * remembering `x-shopify-webhook-id`, which needs the durable replay guard this phase does
 * not have. Recorded as a gap rather than concealed by a check that would not run.
 *
 * The channel comes from the shop domain in the registry, so `noro.eu` maps to `shopify_eu`
 * — whose ceiling is `BALKAN_COD`, not `EU`. The store's name still decides nothing.
 *
 * **Production Shopify is untouched.** No shop is registered, so every request here is
 * `unknown_credential`; the live Shopify and Google Sheet flows continue exactly as they
 * are. Mapping a Shopify order payload onto `orderSubmission` is the remaining piece and is
 * deliberately absent: no verified Shopify payload contract exists in this repository, and
 * guessing one produces a mapper that looks tested and is not. See {@link ShopifyOrderMapper}.
 */
export function shopifyWebhookStrategy(options: {
	/** Keyed by shop domain, e.g. `noro-rs.myshopify.com`. */
	readonly shops: IntakeCredentialRegistry;
	readonly secrets: IntakeSecretResolver;
	readonly replayGuard?: IntakeReplayGuard;
}): IntakeAuthenticationStrategy {
	const replayGuard = options.replayGuard ?? noReplayGuard;

	return {
		ingressType: 'shopify_webhook',
		claims(envelope) {
			return envelope.headers.has(SHOPIFY_SIGNATURE_HEADER) || envelope.headers.has(SHOPIFY_SHOP_DOMAIN_HEADER);
		},
		async authenticate(envelope) {
			const shopDomain = envelope.headers.get(SHOPIFY_SHOP_DOMAIN_HEADER)?.trim().toLowerCase() ?? '';
			const signature = envelope.headers.get(SHOPIFY_SIGNATURE_HEADER)?.trim() ?? '';

			if (shopDomain === '' || signature === '') {
				return reject('signature_missing', 'A Shopify webhook needs both a shop domain and a signature.');
			}

			const shop = await options.shops.findByKeyId(shopDomain);
			if (shop === null) return reject('unknown_credential', 'No Shopify shop is registered under that domain.');
			if (!shop.enabled) return reject('credential_disabled', 'The Shopify shop is registered and switched off.');
			if (channelConfiguration(shop.channel).trust !== 'public') {
				return reject('channel_not_permitted', 'A Shopify shop may only speak for a public channel.');
			}

			const secret = await options.secrets.resolve(shop.secretReference);
			if (secret === null) {
				return reject(
					'credential_secret_unavailable',
					'The shop names a webhook secret this deployment cannot resolve.',
				);
			}

			const expected = createHmac('sha256', secret).update(envelope.rawBody, 'utf8').digest('base64');
			if (!safeEqual(expected, signature)) {
				return reject('signature_invalid', 'The Shopify webhook signature did not verify.');
			}

			const webhookId = envelope.headers.get(SHOPIFY_WEBHOOK_ID_HEADER)?.trim();
			if (webhookId) {
				const fresh = await replayGuard.remember(`shopify:${shopDomain}:${webhookId}`, DEFAULT_SIGNATURE_TOLERANCE_SECONDS);
				if (!fresh) return reject('signature_replayed', 'This Shopify webhook id has already been delivered.');
			}

			return {
				outcome: 'authenticated',
				context: issueContext({
					channel: shop.channel,
					ingressType: 'shopify_webhook',
					trustedMarketScope: shop.trustedMarketScope,
					trustedDomain: shopDomain,
					credentialIdentity: shopDomain,
				}),
			} as const;
		},
	};
}

/**
 * The seam a Shopify order payload crosses to become a canonical submission.
 *
 * Declared and unimplemented, on purpose. Once it exists, the common service is reached the
 * same way every other ingress reaches it, and nothing downstream knows Shopify was the
 * transport — which is the property the whole intake design is for.
 */
export interface ShopifyOrderMapper {
	/** Returns an unvalidated `orderSubmission`-shaped object. Validation stays at the boundary. */
	toOrderSubmission(payload: unknown, shopDomain: string): unknown;
}

// ── Adapter C: the landing page with no backend ──────────────────────────────────

/**
 * Deliberately absent.
 *
 * The seven landing pages' topology is unverified, and one of them may well post to Noro
 * straight from the browser. There are only two ways to serve that, and neither is done
 * here:
 *
 * 1. Put an integration secret in JavaScript. That is not a secret; it is a published key
 *    with which anyone can submit orders as that landing page.
 * 2. Build a dedicated public adapter whose security comes from somewhere other than a
 *    secret — exact trusted host mapping, durable rate limiting keyed on IP, bot
 *    protection, and short-lived server-minted tokens where a page can obtain one.
 *
 * `Origin` is not authentication and is not treated as such anywhere in this file. A browser
 * sets it honestly; anything that is not a browser sets it to whatever it likes. It is
 * usable as a secondary signal alongside real controls and as nothing on its own.
 *
 * `public_browser` exists in {@link INGRESS_TYPES} and in the database enum so that enabling
 * this path is a visible decision with an audit trail. Until the topology is confirmed and
 * the controls above exist, the honest state is that the ingress is not configured, and a
 * request that presents no credential is refused with `no_credential_presented`.
 */
export const PUBLIC_BROWSER_INGRESS_STATUS = 'not_configured' as const;

// ── Rate limiting ────────────────────────────────────────────────────────────────

export type RateLimitDecision = {readonly allowed: true} | {readonly allowed: false; readonly retryAfterSeconds: number};

export interface IntakeRateLimiter {
	check(key: string): Promise<RateLimitDecision>;
}

/**
 * The identity a limit is counted against.
 *
 * Different per ingress, because the thing worth limiting is different. Counting an
 * integration's requests by IP would throttle one partner's whole platform behind one
 * egress address; counting browser traffic by credential would count everything as one
 * caller, since there is no credential.
 */
export function intakeRateLimitKey(context: IntakeContextFields, envelope: IntakeRequestEnvelope): string {
	switch (context.ingressType) {
		case 'server_integration':
			return `credential:${context.credentialIdentity ?? 'unknown'}`;
		case 'shopify_webhook':
			return `shop:${context.credentialIdentity ?? 'unknown'}`;
		case 'internal_service':
			return `internal:${context.channel}`;
		case 'first_party_server':
		case 'public_browser':
			return `ip:${envelope.clientIp ?? 'unknown'}`;
	}
}

/**
 * The limiter this deployment has: none.
 *
 * Named for what it is rather than called a default. A durable limiter needs shared state —
 * Postgres, Upstash, Vercel KV — and none is provisioned; inventing an infrastructure
 * dependency to fill the seam would be worse than leaving it visible. An in-memory counter
 * would be worse still, because it *looks* like protection and provides none across
 * instances.
 */
export const unlimitedIntakeRateLimiter: IntakeRateLimiter = {check: () => Promise.resolve({allowed: true})};

/**
 * A fixed-window counter. **Tests and single-instance development only.**
 *
 * Not production-safe in a horizontally scaled deployment: each instance counts its own
 * traffic, so the effective limit is the configured limit times the instance count, and it
 * resets on every cold start.
 */
export function inMemoryFixedWindowRateLimiter(options: {
	readonly limit: number;
	readonly windowSeconds: number;
	readonly now?: () => number;
}): IntakeRateLimiter {
	const now = options.now ?? Date.now;
	const windows = new Map<string, {count: number; resetAt: number}>();

	return {
		check(key) {
			const current = now();
			const existing = windows.get(key);

			if (existing === undefined || existing.resetAt <= current) {
				windows.set(key, {count: 1, resetAt: current + options.windowSeconds * 1000});
				return Promise.resolve({allowed: true} as const);
			}

			if (existing.count >= options.limit) {
				return Promise.resolve({
					allowed: false,
					retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - current) / 1000)),
				} as const);
			}

			existing.count += 1;
			return Promise.resolve({allowed: true} as const);
		},
	};
}
