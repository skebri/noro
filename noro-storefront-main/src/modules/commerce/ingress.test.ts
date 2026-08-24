import {createHmac} from 'node:crypto';

import {describe, expect, it} from 'vitest';

import type {AuthenticatedIntakeContext, IntakeCredential, IntakeRequestEnvelope} from './ingress';
import {
	authenticateIntakeRequest,
	DEFAULT_SIGNATURE_TOLERANCE_SECONDS,
	emptyIntakeCredentialRegistry,
	environmentSecretResolver,
	firstPartyIntakeContext,
	hmacIntegrationStrategy,
	inMemoryFixedWindowRateLimiter,
	inMemoryIntakeCredentialRegistry,
	inMemoryReplayGuard,
	INTAKE_CHANNEL_HEADER,
	INTAKE_KEY_ID_HEADER,
	INTAKE_NONCE_HEADER,
	INTAKE_SIGNATURE_HEADER,
	INTAKE_TIMESTAMP_HEADER,
	intakeRateLimitKey,
	internalServiceStrategy,
	isServerIssuedIntakeContext,
	PUBLIC_BROWSER_INGRESS_STATUS,
	SHOPIFY_SHOP_DOMAIN_HEADER,
	SHOPIFY_SIGNATURE_HEADER,
	SHOPIFY_WEBHOOK_ID_HEADER,
	shopifyWebhookStrategy,
	signIntakeRequest,
	unlimitedIntakeRateLimiter,
} from './ingress';

/**
 * The trust boundary.
 *
 * Every guarantee below is a variant of one sentence: **nothing a caller sends can decide
 * what that caller is.** The resolver takes `channel` and `trustedMarketScope` on trust, so
 * if a request could nominate either, the market ceilings, the `EU` lockout and the whole
 * commercial resolution phase would be decoration.
 *
 * The tests are grouped by what an attacker would try — become internal, widen scope, reach
 * `EU`, replay a captured request, forge a context object — rather than by which function
 * implements the refusal.
 */

const INTERNAL_SECRET = 'internal-secret-that-is-long-enough-for-env-validation';
const SIGNED_AT = 1_786_800_000_000;

function envelope(overrides: Partial<IntakeRequestEnvelope> = {}): IntakeRequestEnvelope {
	return {
		method: 'POST',
		path: '/api/v1/commerce/orders',
		host: 'noro.rs',
		headers: new Headers(),
		rawBody: '{"source":"landing_page","sourceReference":"lp-1"}',
		clientIp: '203.0.113.7',
		...overrides,
	};
}

function headers(entries: Record<string, string>): Headers {
	return new Headers(entries);
}

const secrets = environmentSecretResolver(name => (name === 'LP_DROPS_SECRET' ? 'a-real-shared-secret' : undefined));

function credential(overrides: Partial<IntakeCredential> = {}): IntakeCredential {
	return {
		keyId: 'lp_drops_01',
		channel: 'custom_lp',
		trustedMarketScope: null,
		enabled: true,
		secretReference: 'env:LP_DROPS_SECRET',
		...overrides,
	};
}

function signed(options: {
	readonly credential?: IntakeCredential;
	readonly secret?: string;
	readonly rawBody?: string;
	readonly path?: string;
	readonly method?: string;
	readonly timestamp?: number;
	readonly nonce?: string;
}): IntakeRequestEnvelope {
	const cred = options.credential ?? credential();
	const rawBody = options.rawBody ?? '{"source":"landing_page","sourceReference":"lp-1"}';
	const path = options.path ?? '/api/v1/commerce/orders';
	const method = options.method ?? 'POST';
	const timestamp = String(options.timestamp ?? Math.trunc(SIGNED_AT / 1000));

	const signature = signIntakeRequest(options.secret ?? 'a-real-shared-secret', {
		method,
		path,
		timestamp,
		keyId: cred.keyId,
		rawBody,
	});

	return envelope({
		method,
		path,
		rawBody,
		headers: headers({
			[INTAKE_KEY_ID_HEADER]: cred.keyId,
			[INTAKE_SIGNATURE_HEADER]: signature,
			[INTAKE_TIMESTAMP_HEADER]: timestamp,
			...(options.nonce === undefined ? {} : {[INTAKE_NONCE_HEADER]: options.nonce}),
		}),
	});
}

const frozenClock = () => SIGNED_AT;

// ── The context itself ───────────────────────────────────────────────────────────

describe('an intake context cannot be forged', () => {
	it('recognises a context an adapter issued', () => {
		expect(isServerIssuedIntakeContext(firstPartyIntakeContext({host: 'noro.rs'}))).toBe(true);
	});

	it('refuses an object that merely has the right shape', () => {
		// This is what a request body reaching the service would look like if a route ever
		// built a context from one. The compiler is bypassed with a cast on purpose: the
		// point is that the runtime check is what actually holds.
		const forged = {
			channel: 'admin',
			ingressType: 'internal_service',
			trustedMarketScope: ['EU'],
			trustedDomain: 'noro.eu',
			credentialIdentity: null,
		} as unknown as AuthenticatedIntakeContext;

		expect(isServerIssuedIntakeContext(forged)).toBe(false);
	});

	it('refuses a shallow copy of a real context, because a copy is not what was issued', () => {
		const real = firstPartyIntakeContext({host: 'noro.rs'});
		expect(isServerIssuedIntakeContext({...real})).toBe(false);
	});

	it('refuses primitives and null', () => {
		for (const value of [null, undefined, 'admin', 7, true]) {
			expect(isServerIssuedIntakeContext(value)).toBe(false);
		}
	});

	it('freezes what it issues, so a later line cannot widen an established scope', () => {
		const context = firstPartyIntakeContext({host: 'noro.rs'});
		expect(Object.isFrozen(context)).toBe(true);
	});
});

// ── First-party ──────────────────────────────────────────────────────────────────

describe('first-party server context', () => {
	it('is always global_store, whatever host it ran on', () => {
		expect(firstPartyIntakeContext({host: 'noro.eu'}).channel).toBe('global_store');
	});

	it('takes its market scope from server-owned domain configuration', () => {
		expect(firstPartyIntakeContext({host: 'noro.rs'}).trustedMarketScope).toEqual(['RS']);
		expect(firstPartyIntakeContext({host: 'noro.eu'}).trustedMarketScope).toEqual(['BALKAN_COD']);
	});

	it('reads noro.eu as the Balkan operation, not as a European market', () => {
		expect(firstPartyIntakeContext({host: 'noro.eu'}).trustedMarketScope).not.toContain('EU');
	});

	it('establishes no scope on a host nobody granted commercial meaning', () => {
		for (const host of ['localhost:3005', 'noro-preview.vercel.app', 'testing.noro.rs', null]) {
			const context = firstPartyIntakeContext({host});
			expect(context.trustedMarketScope).toBeNull();
			expect(context.trustedDomain).toBeNull();
		}
	});

	it('grants EU from no host at all', () => {
		for (const host of ['noro.rs', 'noro.eu', 'www.noro.eu', 'eu.noro.rs', 'noro.de']) {
			expect(firstPartyIntakeContext({host}).trustedMarketScope ?? []).not.toContain('EU');
		}
	});

	it('carries no credential identity, because the browser holds nothing', () => {
		expect(firstPartyIntakeContext({host: 'noro.rs'}).credentialIdentity).toBeNull();
	});
});

// ── No credential ────────────────────────────────────────────────────────────────

describe('a request with no credential', () => {
	const strategies = [
		internalServiceStrategy({expectedSecret: INTERNAL_SECRET}),
		shopifyWebhookStrategy({shops: emptyIntakeCredentialRegistry, secrets}),
		hmacIntegrationStrategy({credentials: emptyIntakeCredentialRegistry, secrets, now: frozenClock}),
	];

	it('is refused, because direct browser submission is not an enabled ingress', async () => {
		const outcome = await authenticateIntakeRequest(envelope(), strategies);

		expect(outcome.outcome).toBe('rejected');
		expect(outcome.outcome === 'rejected' && outcome.code).toBe('no_credential_presented');
	});

	it('is refused however plausibly the body describes itself', async () => {
		const outcome = await authenticateIntakeRequest(
			envelope({rawBody: JSON.stringify({source: 'crm_manual', channel: 'admin', trustedMarketScope: ['EU']})}),
			strategies,
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('no_credential_presented');
	});

	it('is refused however the Origin header is set, because Origin is not authentication', async () => {
		const outcome = await authenticateIntakeRequest(
			envelope({headers: headers({origin: 'https://noro.rs', referer: 'https://noro.rs/checkouts'})}),
			strategies,
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('no_credential_presented');
	});

	it('records the direct-browser ingress as unconfigured rather than pretending it works', () => {
		expect(PUBLIC_BROWSER_INGRESS_STATUS).toBe('not_configured');
	});
});

// ── Internal ─────────────────────────────────────────────────────────────────────

describe('internal callers', () => {
	const strategy = internalServiceStrategy({expectedSecret: INTERNAL_SECRET});

	it('authenticates on the shared secret and defaults to the system channel', async () => {
		const outcome = await strategy.authenticate(
			envelope({headers: headers({authorization: `Bearer ${INTERNAL_SECRET}`})}),
		);

		expect(outcome.outcome).toBe('authenticated');
		expect(outcome.outcome === 'authenticated' && outcome.context.channel).toBe('system');
	});

	it('grants admin only after the secret has verified', async () => {
		const outcome = await strategy.authenticate(
			envelope({
				headers: headers({'x-internal-secret': INTERNAL_SECRET, [INTAKE_CHANNEL_HEADER]: 'admin'}),
			}),
		);

		expect(outcome.outcome === 'authenticated' && outcome.context.channel).toBe('admin');
	});

	it('refuses a wrong secret without falling through to a weaker adapter', async () => {
		const outcome = await authenticateIntakeRequest(
			envelope({headers: headers({authorization: 'Bearer not-the-secret', [INTAKE_CHANNEL_HEADER]: 'admin'})}),
			[strategy, hmacIntegrationStrategy({credentials: emptyIntakeCredentialRegistry, secrets, now: frozenClock})],
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('unknown_credential');
	});

	it('refuses a public channel from an internal credential, so internal auth cannot mint custom_lp', async () => {
		for (const channel of ['custom_lp', 'global_store', 'shopify_rs', 'shopify_eu']) {
			const outcome = await strategy.authenticate(
				envelope({headers: headers({'x-internal-secret': INTERNAL_SECRET, [INTAKE_CHANNEL_HEADER]: channel})}),
			);
			expect(outcome.outcome === 'rejected' && outcome.code).toBe('channel_not_permitted');
		}
	});

	it('refuses a channel that does not exist', async () => {
		const outcome = await strategy.authenticate(
			envelope({headers: headers({'x-internal-secret': INTERNAL_SECRET, [INTAKE_CHANNEL_HEADER]: 'superuser'})}),
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('channel_not_permitted');
	});

	it('is closed entirely when no secret is configured, rather than open to everyone', async () => {
		const unconfigured = internalServiceStrategy({expectedSecret: undefined});
		const outcome = await unconfigured.authenticate(
			envelope({headers: headers({authorization: 'Bearer anything'})}),
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('ingress_not_configured');
	});

	it('establishes no market scope of its own, leaving the channel ceiling to decide', async () => {
		const outcome = await strategy.authenticate(
			envelope({headers: headers({'x-internal-secret': INTERNAL_SECRET, [INTAKE_CHANNEL_HEADER]: 'admin'})}),
		);

		expect(outcome.outcome === 'authenticated' && outcome.context.trustedMarketScope).toBeNull();
	});
});

// ── Signed integrations ──────────────────────────────────────────────────────────

describe('signed server-to-server integrations', () => {
	function strategy(options: Parameters<typeof hmacIntegrationStrategy>[0] | undefined = undefined) {
		return hmacIntegrationStrategy(
			options ?? {
				credentials: inMemoryIntakeCredentialRegistry([credential()]),
				secrets,
				now: frozenClock,
			},
		);
	}

	it('authenticates a correctly signed request and takes the channel from the credential', async () => {
		const outcome = await strategy().authenticate(signed({}));

		expect(outcome.outcome).toBe('authenticated');
		expect(outcome.outcome === 'authenticated' && outcome.context.channel).toBe('custom_lp');
		expect(outcome.outcome === 'authenticated' && outcome.context.credentialIdentity).toBe('lp_drops_01');
		expect(outcome.outcome === 'authenticated' && outcome.context.ingressType).toBe('server_integration');
	});

	it('refuses an unprovisioned key id, which is every request on this deployment today', async () => {
		const outcome = await strategy({credentials: emptyIntakeCredentialRegistry, secrets, now: frozenClock}).authenticate(
			signed({}),
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('unknown_credential');
	});

	it('refuses a disabled credential', async () => {
		const disabled = inMemoryIntakeCredentialRegistry([credential({enabled: false})]);
		const outcome = await strategy({credentials: disabled, secrets, now: frozenClock}).authenticate(signed({}));

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('credential_disabled');
	});

	it('refuses a credential naming an internal channel, so a bad registry row still cannot reach admin', async () => {
		const escalating = inMemoryIntakeCredentialRegistry([credential({channel: 'admin'})]);
		const outcome = await strategy({credentials: escalating, secrets, now: frozenClock}).authenticate(
			signed({credential: credential({channel: 'admin'})}),
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('channel_not_permitted');
	});

	it('refuses a wrong signature', async () => {
		const outcome = await strategy().authenticate(signed({secret: 'the-wrong-secret'}));

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_invalid');
	});

	it('refuses a signature valid for a different body, so a captured signature cannot carry a new order', async () => {
		const original = signed({});
		const tampered: IntakeRequestEnvelope = {...original, rawBody: '{"source":"landing_page","sourceReference":"lp-2"}'};

		const outcome = await strategy().authenticate(tampered);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_invalid');
	});

	it('refuses a signature valid for a different path', async () => {
		const original = signed({path: '/api/v1/commerce/quotes'});
		const moved: IntakeRequestEnvelope = {...original, path: '/api/v1/commerce/orders'};

		const outcome = await strategy().authenticate(moved);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_invalid');
	});

	it('refuses a signature valid for a different method', async () => {
		const original = signed({method: 'PUT'});
		const swapped: IntakeRequestEnvelope = {...original, method: 'POST'};

		const outcome = await strategy().authenticate(swapped);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_invalid');
	});

	it('refuses a signature made under another key id', async () => {
		const other = signed({credential: credential({keyId: 'lp_other_01'})});
		const relabelled: IntakeRequestEnvelope = {
			...other,
			headers: (() => {
				const copy = new Headers(other.headers);
				copy.set(INTAKE_KEY_ID_HEADER, 'lp_drops_01');
				return copy;
			})(),
		};

		const outcome = await strategy().authenticate(relabelled);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_invalid');
	});

	it('refuses a stale timestamp, which bounds how long a captured request stays usable', async () => {
		const stale = Math.trunc(SIGNED_AT / 1000) - DEFAULT_SIGNATURE_TOLERANCE_SECONDS - 1;
		const outcome = await strategy().authenticate(signed({timestamp: stale}));

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_stale');
	});

	it('refuses a timestamp from the future beyond the window', async () => {
		const ahead = Math.trunc(SIGNED_AT / 1000) + DEFAULT_SIGNATURE_TOLERANCE_SECONDS + 1;
		const outcome = await strategy().authenticate(signed({timestamp: ahead}));

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_stale');
	});

	it('refuses a missing timestamp rather than signing the body alone', async () => {
		const complete = signed({});
		const without = new Headers(complete.headers);
		without.delete(INTAKE_TIMESTAMP_HEADER);

		const outcome = await strategy().authenticate({...complete, headers: without});

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_missing');
	});

	it('refuses a replayed nonce inside the window when a replay guard is provided', async () => {
		const guard = inMemoryReplayGuard(frozenClock);
		const withGuard = strategy({
			credentials: inMemoryIntakeCredentialRegistry([credential()]),
			secrets,
			replayGuard: guard,
			now: frozenClock,
		});

		const request = signed({nonce: 'n-1'});
		expect((await withGuard.authenticate(request)).outcome).toBe('authenticated');

		const second = await withGuard.authenticate(request);
		expect(second.outcome === 'rejected' && second.code).toBe('signature_replayed');
	});

	it('refuses a credential whose secret this deployment cannot resolve, rather than weakening the check', async () => {
		const vaulted = inMemoryIntakeCredentialRegistry([credential({secretReference: 'vault:noro/lp/drops'})]);
		const outcome = await strategy({credentials: vaulted, secrets, now: frozenClock}).authenticate(signed({}));

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('credential_secret_unavailable');
	});

	it('carries the credential’s market scope, so one partner cannot sell another’s market', async () => {
		const scoped = inMemoryIntakeCredentialRegistry([credential({trustedMarketScope: ['RS']})]);
		const outcome = await strategy({credentials: scoped, secrets, now: frozenClock}).authenticate(signed({}));

		expect(outcome.outcome === 'authenticated' && outcome.context.trustedMarketScope).toEqual(['RS']);
	});
});

describe('the environment secret resolver', () => {
	it('resolves an env reference', async () => {
		expect(await secrets.resolve('env:LP_DROPS_SECRET')).toBe('a-real-shared-secret');
	});

	it('returns null for a store this deployment does not have', async () => {
		for (const reference of ['secret:noro/lp', 'vault:noro/lp', 'n8n:credential-7']) {
			expect(await secrets.resolve(reference)).toBeNull();
		}
	});

	it('returns null for a value that is not a reference at all, so a pasted key cannot be used', async () => {
		expect(await secrets.resolve('sk_live_abcdefghijklmnop')).toBeNull();
	});
});

// ── Shopify ──────────────────────────────────────────────────────────────────────

describe('Shopify webhooks', () => {
	const shopSecrets = environmentSecretResolver(name => (name === 'SHOPIFY_RS_WEBHOOK' ? 'shopify-shared' : undefined));

	const shop: IntakeCredential = {
		keyId: 'noro-rs.myshopify.com',
		channel: 'shopify_rs',
		trustedMarketScope: null,
		enabled: true,
		secretReference: 'env:SHOPIFY_RS_WEBHOOK',
	};

	function shopifyEnvelope(options: {secret?: string; body?: string; webhookId?: string} = {}): IntakeRequestEnvelope {
		const rawBody = options.body ?? '{"id":5544332211}';
		const signature = createHmac('sha256', options.secret ?? 'shopify-shared')
			.update(rawBody, 'utf8')
			.digest('base64');

		return envelope({
			rawBody,
			headers: headers({
				[SHOPIFY_SIGNATURE_HEADER]: signature,
				[SHOPIFY_SHOP_DOMAIN_HEADER]: 'noro-rs.myshopify.com',
				...(options.webhookId === undefined ? {} : {[SHOPIFY_WEBHOOK_ID_HEADER]: options.webhookId}),
			}),
		});
	}

	it('refuses every shop today, because none is registered and production is untouched', async () => {
		const strategy = shopifyWebhookStrategy({shops: emptyIntakeCredentialRegistry, secrets: shopSecrets});
		const outcome = await strategy.authenticate(shopifyEnvelope());

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('unknown_credential');
	});

	it('verifies Shopify’s own base64 signature over the raw body when a shop is registered', async () => {
		const strategy = shopifyWebhookStrategy({
			shops: inMemoryIntakeCredentialRegistry([shop]),
			secrets: shopSecrets,
		});

		const outcome = await strategy.authenticate(shopifyEnvelope());

		expect(outcome.outcome).toBe('authenticated');
		expect(outcome.outcome === 'authenticated' && outcome.context.ingressType).toBe('shopify_webhook');
		expect(outcome.outcome === 'authenticated' && outcome.context.channel).toBe('shopify_rs');
	});

	it('refuses a forged signature', async () => {
		const strategy = shopifyWebhookStrategy({
			shops: inMemoryIntakeCredentialRegistry([shop]),
			secrets: shopSecrets,
		});

		const outcome = await strategy.authenticate(shopifyEnvelope({secret: 'not-shopifys-secret'}));

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('signature_invalid');
	});

	it('maps the noro.eu store to the Balkan operation rather than to a European market', async () => {
		const euShop: IntakeCredential = {...shop, keyId: 'noro-eu.myshopify.com', channel: 'shopify_eu'};
		const strategy = shopifyWebhookStrategy({
			shops: inMemoryIntakeCredentialRegistry([euShop]),
			secrets: shopSecrets,
		});

		const request = envelope({
			rawBody: '{"id":1}',
			headers: headers({
				[SHOPIFY_SIGNATURE_HEADER]: createHmac('sha256', 'shopify-shared').update('{"id":1}', 'utf8').digest('base64'),
				[SHOPIFY_SHOP_DOMAIN_HEADER]: 'noro-eu.myshopify.com',
			}),
		});

		const outcome = await strategy.authenticate(request);

		expect(outcome.outcome === 'authenticated' && outcome.context.channel).toBe('shopify_eu');
		expect(outcome.outcome === 'authenticated' && (outcome.context.trustedMarketScope ?? [])).not.toContain('EU');
	});

	it('refuses a redelivered webhook id when a replay guard exists', async () => {
		const strategy = shopifyWebhookStrategy({
			shops: inMemoryIntakeCredentialRegistry([shop]),
			secrets: shopSecrets,
			replayGuard: inMemoryReplayGuard(frozenClock),
		});

		const request = shopifyEnvelope({webhookId: 'wh-1'});
		expect((await strategy.authenticate(request)).outcome).toBe('authenticated');

		const second = await strategy.authenticate(request);
		expect(second.outcome === 'rejected' && second.code).toBe('signature_replayed');
	});
});

// ── Strategy selection ───────────────────────────────────────────────────────────

describe('strategy selection', () => {
	it('judges a request by the credential it presents, never by trying each scheme in turn', async () => {
		// An internal header with a bad secret must not fall through to the integration
		// adapter and be judged there. Trying schemes until one passes is how a caller reaches
		// whichever check is loosest.
		const outcome = await authenticateIntakeRequest(
			envelope({
				headers: headers({
					authorization: 'Bearer wrong',
					[INTAKE_KEY_ID_HEADER]: 'lp_drops_01',
					[INTAKE_SIGNATURE_HEADER]: 'deadbeef',
				}),
			}),
			[
				internalServiceStrategy({expectedSecret: INTERNAL_SECRET}),
				hmacIntegrationStrategy({
					credentials: inMemoryIntakeCredentialRegistry([credential()]),
					secrets,
					now: frozenClock,
				}),
			],
		);

		expect(outcome.outcome === 'rejected' && outcome.code).toBe('unknown_credential');
	});
});

// ── Rate limiting ────────────────────────────────────────────────────────────────

describe('rate limiting', () => {
	it('counts an integration by its credential, not by an address its whole platform shares', () => {
		const context = {
			channel: 'custom_lp',
			ingressType: 'server_integration',
			trustedMarketScope: null,
			trustedDomain: null,
			credentialIdentity: 'lp_drops_01',
		} as const;

		expect(intakeRateLimitKey(context, envelope())).toBe('credential:lp_drops_01');
	});

	it('counts browser traffic by address, because there is no credential to count', () => {
		expect(intakeRateLimitKey(firstPartyIntakeContext({host: 'noro.rs'}), envelope())).toBe('ip:203.0.113.7');
	});

	it('counts a webhook by shop and an internal caller by channel', () => {
		const shopContext = {
			channel: 'shopify_rs',
			ingressType: 'shopify_webhook',
			trustedMarketScope: null,
			trustedDomain: 'noro-rs.myshopify.com',
			credentialIdentity: 'noro-rs.myshopify.com',
		} as const;
		const internalContext = {
			channel: 'admin',
			ingressType: 'internal_service',
			trustedMarketScope: null,
			trustedDomain: null,
			credentialIdentity: 'internal:admin',
		} as const;

		expect(intakeRateLimitKey(shopContext, envelope())).toBe('shop:noro-rs.myshopify.com');
		expect(intakeRateLimitKey(internalContext, envelope())).toBe('internal:admin');
	});

	it('is unlimited on this deployment, and says so rather than pretending otherwise', async () => {
		expect(await unlimitedIntakeRateLimiter.check('ip:1.2.3.4')).toEqual({allowed: true});
	});

	it('has a working window implementation for tests, which is all it is for', async () => {
		let clock = 0;
		const limiter = inMemoryFixedWindowRateLimiter({limit: 2, windowSeconds: 60, now: () => clock});

		expect((await limiter.check('ip:1')).allowed).toBe(true);
		expect((await limiter.check('ip:1')).allowed).toBe(true);

		const third = await limiter.check('ip:1');
		expect(third.allowed).toBe(false);
		expect(third.allowed === false && third.retryAfterSeconds).toBeGreaterThan(0);

		clock += 61_000;
		expect((await limiter.check('ip:1')).allowed).toBe(true);
	});
});
