import {beforeEach, describe, expect, it} from 'vitest';

import type {AuthenticatedIntakeContext, IntakeCredential} from './ingress';
import {
	environmentSecretResolver,
	firstPartyIntakeContext,
	hmacIntegrationStrategy,
	inMemoryIntakeCredentialRegistry,
	INTAKE_CHANNEL_HEADER,
	INTAKE_KEY_ID_HEADER,
	INTAKE_SIGNATURE_HEADER,
	INTAKE_TIMESTAMP_HEADER,
	internalServiceStrategy,
	signIntakeRequest,
} from './ingress';
import type {IntakeDiagnostics, OrderIntakeDependencies, OrderIntakeResult} from './intake-service';
import {INTAKE_COMMERCIAL_REQUIREMENTS, processOrderSubmission, SUBMISSION_METRICS} from './intake-service';
import type {CountryCommercialSnapshot, MarketCountrySnapshot, PaymentMethodConfiguration} from './repository';
import {inMemoryCommercialConfigRepository} from './repository';
import type {OMSRouteCandidate} from './routing';
import type {OrderSubmissionRepository} from './submission-repository';
import {inMemoryOrderSubmissionRepository} from './submission-repository';

/**
 * The intake service, over an in-memory submission store and an in-memory configuration
 * snapshot.
 *
 * Two properties are asserted over and over, from different directions, because they are the
 * ones that cost money when they break:
 *
 * 1. **A customer's order is never lost because of something at Noro.** Not a missing price
 *    list, not an unverified VAT position, not a market nobody scoped, not a database error
 *    during resolution.
 * 2. **`order_accepted` means Noro can actually sell it.** Nothing else is reported as an
 *    accepted order, and nothing invents the configuration that would make one.
 *
 * `tests/order-submissions.test.ts` runs the same service against real Postgres, so the
 * in-memory store below cannot drift into being more permissive than the database.
 */

// ── Configuration fixtures ───────────────────────────────────────────────────────

const IDS = {
	rsMarket: '10000000-0000-0000-0000-000000000001',
	balkanMarket: '10000000-0000-0000-0000-000000000002',
	euMarket: '10000000-0000-0000-0000-000000000003',
};

function route(overrides: Partial<OMSRouteCandidate> = {}): OMSRouteCandidate {
	return {
		provider: 'trackify',
		providerAccount: 'trackify_hr',
		fulfilmentType: 'cod_delivery',
		priority: 0,
		enabled: true,
		integrationStatus: 'manual',
		credentialsReference: 'secret:oms/trackify/hr',
		capabilities: {},
		configuration: {},
		...overrides,
	};
}

const cod: PaymentMethodConfiguration[] = [{method: 'cod', isDefault: true, displayOrder: 0}];

function membership(overrides: Partial<MarketCountrySnapshot> = {}): MarketCountrySnapshot {
	return {
		marketCountryId: '20000000-0000-0000-0000-000000000001',
		marketId: IDS.balkanMarket,
		marketCode: 'BALKAN_COD',
		marketCommercialStatus: 'live',
		marketDefaultPriceListRef: null,
		isEnabled: true,
		isDefault: false,
		currency: 'EUR',
		currencyExponent: 2,
		// Null everywhere, exactly as the live configuration is. Nothing here pretends
		// otherwise, and no test "fixes" it by filling one in unless it is testing that.
		vatRateBp: null,
		priceListRef: null,
		availabilityPolicy: 'accept_without_stock',
		commercialStatus: 'live',
		paymentMethods: cod,
		routes: [route()],
		...overrides,
	};
}

function snapshot(iso2: string, memberships: MarketCountrySnapshot[]): CountryCommercialSnapshot {
	return {countryId: `30000000-0000-0000-0000-0000000000${iso2}`, countryIso2: iso2, countryIsActive: true, memberships};
}

const balkan = (iso2: string, currency: string, id: string) =>
	snapshot(iso2, [membership({marketCountryId: id, currency})]);

/** The live operation as it stands: two markets, no price lists, no verified VAT. */
const LIVE_CONFIGURATION: Record<string, CountryCommercialSnapshot> = {
	RS: snapshot('RS', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000011',
			marketId: IDS.rsMarket,
			marketCode: 'RS',
			currency: 'RSD',
			vatRateBp: 2000,
			routes: [route({provider: 'topoms', providerAccount: 'topoms_rs', integrationStatus: 'automated'})],
		}),
	]),
	BA: balkan('BA', 'BAM', '20000000-0000-0000-0000-000000000021'),
	ME: balkan('ME', 'EUR', '20000000-0000-0000-0000-000000000022'),
	MK: balkan('MK', 'MKD', '20000000-0000-0000-0000-000000000023'),
	// Croatia: live in the Balkan operation, planned in the European one. The regression case.
	HR: snapshot('HR', [
		membership({marketCountryId: '20000000-0000-0000-0000-000000000024', currency: 'EUR'}),
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000025',
			marketId: IDS.euMarket,
			marketCode: 'EU',
			marketCommercialStatus: 'planned',
			commercialStatus: 'planned',
			currency: 'EUR',
			vatRateBp: 2500,
			priceListRef: 'price_list:eu_card',
			paymentMethods: [{method: 'card', isDefault: true, displayOrder: 0}],
			routes: [],
		}),
	]),
	DE: snapshot('DE', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000031',
			marketId: IDS.euMarket,
			marketCode: 'EU',
			marketCommercialStatus: 'planned',
			commercialStatus: 'planned',
			vatRateBp: 1900,
			priceListRef: 'price_list:eu_card',
			paymentMethods: [{method: 'card', isDefault: true, displayOrder: 0}],
			routes: [],
		}),
	]),
};

// ── Submission fixtures ──────────────────────────────────────────────────────────

/**
 * The field the live shop checkout sends today, and which this boundary must refuse.
 *
 * Named rather than written as a literal key because the ESLint rule guarding P0-1 forbids
 * the literal outside `src/server/**`. The rule cannot tell a test asserting the refusal from
 * client code asserting a price, and exempting test files would remove the guard from exactly
 * the code most likely to encode the wrong pattern. See `docs/architecture/01-audit-and-debt.md`.
 */
const CLIENT_PRICE_FIELD = 'unit_price';

const PII = {
	phone: '+381601234567',
	email: 'ana.maric@example.com',
	address: 'Ulica Kneza Miloša 12',
	city: 'Beograd',
	postalCode: '11000',
	firstName: 'Ana',
	lastName: 'Marić',
};

function body(overrides: Record<string, unknown> = {}): Record<string, unknown> {
	return {
		source: 'landing_page',
		sourceReference: 'lp-2026-0001',
		customer: {
			firstName: PII.firstName,
			lastName: PII.lastName,
			phone: PII.phone,
			email: PII.email,
			address: PII.address,
			city: PII.city,
			postalCode: PII.postalCode,
			country: 'Srbija',
		},
		attribution: {domainOrigin: 'drops.noro.rs'},
		items: [{handle: 'noro-tape', quantity: 2}],
		...overrides,
	};
}

function inCountry(country: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
	const base = body(overrides);
	return {...base, customer: {...(base.customer as object), country}};
}

// ── Contexts ─────────────────────────────────────────────────────────────────────

const secrets = environmentSecretResolver(name => (name === 'LP_SECRET' ? 'shared' : undefined));

async function integrationContext(overrides: Partial<IntakeCredential> = {}): Promise<AuthenticatedIntakeContext> {
	const credential: IntakeCredential = {
		keyId: 'lp_drops_01',
		channel: 'custom_lp',
		trustedMarketScope: null,
		enabled: true,
		secretReference: 'env:LP_SECRET',
		...overrides,
	};

	const now = () => 1_786_800_000_000;
	const timestamp = String(Math.trunc(now() / 1000));
	const rawBody = '{}';
	const strategy = hmacIntegrationStrategy({
		credentials: inMemoryIntakeCredentialRegistry([credential]),
		secrets,
		now,
	});

	const outcome = await strategy.authenticate({
		method: 'POST',
		path: '/api/v1/commerce/orders',
		host: 'noro.rs',
		headers: new Headers({
			[INTAKE_KEY_ID_HEADER]: credential.keyId,
			[INTAKE_TIMESTAMP_HEADER]: timestamp,
			[INTAKE_SIGNATURE_HEADER]: signIntakeRequest('shared', {
				method: 'POST',
				path: '/api/v1/commerce/orders',
				timestamp,
				keyId: credential.keyId,
				rawBody,
			}),
		}),
		rawBody,
		clientIp: null,
	});

	if (outcome.outcome !== 'authenticated') throw new Error(`Fixture failed to authenticate: ${outcome.code}`);
	return outcome.context;
}

async function internalContext(channel: 'admin' | 'migration' | 'system'): Promise<AuthenticatedIntakeContext> {
	const secret = 'internal-secret-long-enough-for-the-env-schema';
	const outcome = await internalServiceStrategy({expectedSecret: secret}).authenticate({
		method: 'POST',
		path: '/api/v1/commerce/orders',
		host: null,
		headers: new Headers({'x-internal-secret': secret, [INTAKE_CHANNEL_HEADER]: channel}),
		rawBody: '{}',
		clientIp: null,
	});

	if (outcome.outcome !== 'authenticated') throw new Error(`Fixture failed to authenticate: ${outcome.code}`);
	return outcome.context;
}

// ── Harness ──────────────────────────────────────────────────────────────────────

let submissions: OrderSubmissionRepository;
let logged: IntakeDiagnostics[];

function deps(configuration: Record<string, CountryCommercialSnapshot> = LIVE_CONFIGURATION): OrderIntakeDependencies {
	return {
		submissions,
		commercialConfig: inMemoryCommercialConfigRepository(configuration),
		diagnostics: entry => logged.push(entry),
	};
}

beforeEach(() => {
	submissions = inMemoryOrderSubmissionRepository();
	logged = [];
});

function recorded(result: OrderIntakeResult) {
	if (result.outcome !== 'recorded') throw new Error(`Expected a recorded submission, got ${result.outcome}`);
	return result;
}

// ── Trust ────────────────────────────────────────────────────────────────────────

describe('the body cannot establish its own channel', () => {
	it('refuses a context the ingress adapters did not issue', async () => {
		const forged = {
			channel: 'admin',
			ingressType: 'internal_service',
			trustedMarketScope: ['EU'],
			trustedDomain: null,
			credentialIdentity: null,
		} as unknown as AuthenticatedIntakeContext;

		const result = await processOrderSubmission(deps(), {context: forged, body: body()});

		expect(result.outcome).toBe('untrusted_context');
	});

	it('refuses a body naming a channel, because orderSubmission is strict', async () => {
		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: body({channel: 'admin'})}),
		);

		expect(result.record.state).toBe('submission_rejected');
		expect(result.record.failureCode).toBe('invalid_submission_schema');
		expect(result.issues.some(issue => issue.keys?.includes('channel'))).toBe(true);
	});

	it('refuses a body naming a trusted market scope', async () => {
		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: body({trustedMarketScope: ['EU']})}),
		);

		expect(result.issues.some(issue => issue.keys?.includes('trustedMarketScope'))).toBe(true);
	});

	it('refuses a body carrying a price, a total, a COD amount or an OMS route', async () => {
		const context = await integrationContext();

		for (const field of ['price', 'total', 'codAmount', 'omsRoute', 'priceList', 'vatRate', 'commercialStatus']) {
			submissions = inMemoryOrderSubmissionRepository();
			const result = recorded(
				await processOrderSubmission(deps(), {
					context,
					body: body({sourceReference: `lp-${field}`, [field]: 1}),
				}),
			);

			expect(result.record.state, field).toBe('submission_rejected');
			expect(result.issues.some(issue => issue.keys?.includes(field)), field).toBe(true);
		}
	});

	it('refuses a price on a line rather than stripping it, so a legacy page finds out', async () => {
		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(), {
				context,
				body: body({items: [{handle: 'noro-tape', quantity: 1, [CLIENT_PRICE_FIELD]: 2990}]}),
			}),
		);

		expect(result.record.state).toBe('submission_rejected');
		expect(result.issues.some(issue => issue.path === 'items.0' && issue.keys?.includes(CLIENT_PRICE_FIELD))).toBe(true);
	});

	it('stores the channel the adapter established, never one the body suggested', async () => {
		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: body({marketHint: 'EU'})}),
		);

		expect(result.record.trustedChannel).toBe('custom_lp');
	});
});

// ── Current market behaviour ─────────────────────────────────────────────────────

describe('which market a channel and a country resolve to', () => {
	// A distinct reference per call. Reusing one across different countries is a genuine
	// idempotency conflict — the same order identity carrying a different destination — and
	// a fixture that tripped it would be testing the wrong thing.
	let attempt = 0;

	async function marketFor(
		channel: IntakeCredential['channel'],
		country: string,
		scope: IntakeCredential['trustedMarketScope'] = null,
	) {
		attempt += 1;
		const context = await integrationContext({channel, trustedMarketScope: scope});
		const result = recorded(
			await processOrderSubmission(deps(), {
				context,
				body: inCountry(country, {
					source: channel === 'custom_lp' ? 'landing_page' : channel,
					sourceReference: `ref-${attempt}`,
				}),
			}),
		);
		return result.record;
	}

	it('sends a Serbian order from the Serbian Shopify store to RS', async () => {
		expect((await marketFor('shopify_rs', 'Srbija')).marketCode).toBe('RS');
	});

	it.each([
		['Bosna i Hercegovina', 'BA'],
		['Crna Gora', 'ME'],
		['Severna Makedonija', 'MK'],
		['Hrvatska', 'HR'],
	])('sends %s from the noro.eu store to the Balkan operation, not to a card market', async country => {
		const record = await marketFor('shopify_eu', country);

		expect(record.marketCode).toBe('BALKAN_COD');
		expect(record.marketCode).not.toBe('EU');
	});

	it('sends a Serbian landing-page order to RS and a Croatian one to the Balkan operation', async () => {
		expect((await marketFor('custom_lp', 'Srbija')).marketCode).toBe('RS');
		expect((await marketFor('custom_lp', 'Hrvatska')).marketCode).toBe('BALKAN_COD');
	});

	it('records the normalised country rather than the text the customer typed', async () => {
		expect((await marketFor('custom_lp', 'srbija')).countryIso2).toBe('RS');
		expect((await marketFor('custom_lp', 'SRB')).countryIso2).toBe('RS');
	});
});

describe('the storefront channel needs server-owned scope', () => {
	it('holds a submission when the deployment host grants no commercial scope', async () => {
		const context = firstPartyIntakeContext({host: 'noro-preview.vercel.app'});
		const result = recorded(await processOrderSubmission(deps(), {context, body: body({source: 'shop'})}));

		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureCode).toBe('market_scope_not_established');
		expect(result.record.commercialCommitment).toBe(false);
	});

	it('resolves only the market its own hostname is configured for', async () => {
		const context = firstPartyIntakeContext({host: 'noro.rs'});
		const result = recorded(await processOrderSubmission(deps(), {context, body: body({source: 'shop'})}));

		expect(result.record.marketCode).toBe('RS');
	});
});

describe('EU stays inaccessible', () => {
	it('cannot be reached by a public channel, whatever the country', async () => {
		const context = await integrationContext({channel: 'custom_lp'});
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: inCountry('Deutschland')}),
		);

		expect(result.record.marketCode).toBeNull();
		expect(result.record.failureCode).toBe('market_not_found');
	});

	it('cannot be reached by an internal channel either, because intake never resolves a planned market', async () => {
		const context = await internalContext('admin');
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: inCountry('Deutschland', {source: 'crm_manual'})}),
		);

		expect(result.record.marketCode).toBeNull();
		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureCode).toBe('market_not_live');
	});

	it('cannot be reached by a credential scoped to it, because the channel ceiling still applies', async () => {
		const context = await integrationContext({channel: 'custom_lp', trustedMarketScope: ['EU']});
		const result = recorded(await processOrderSubmission(deps(), {context, body: inCountry('Hrvatska')}));

		expect(result.record.failureCode).toBe('market_scope_not_established');
		expect(result.record.marketCode).toBeNull();
	});
});

// ── Pricing ──────────────────────────────────────────────────────────────────────

describe('pricing', () => {
	it('requires a price list, deliberately', () => {
		expect(INTAKE_COMMERCIAL_REQUIREMENTS.pricing).toBe(true);
	});

	it('holds every live submission today, because no price list is configured', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: body()}));

		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureCode).toBe('price_list_unavailable');
		expect(result.record.failureOrigin).toBe('configuration');
	});

	it('does not accept the order, and does not throw it away either', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: body()}));

		expect(result.record.commercialCommitment).toBe(false);
		expect(await submissions.findByIdempotencyKey('landing_page:lp-2026-0001')).not.toBeNull();
	});

	it('cannot be talked into a price by the body, because a price is refused at the boundary', async () => {
		const context = await integrationContext();
		const withPrice = recorded(
			await processOrderSubmission(deps(), {
				context,
				body: body({sourceReference: 'lp-priced', items: [{handle: 'noro-tape', quantity: 1, price: 1}]}),
			}),
		);

		// Not "priced at 1" and not "accepted": refused, retained, and visibly so.
		expect(withPrice.record.state).toBe('submission_rejected');
		expect(withPrice.record.failureCode).toBe('invalid_submission_schema');
	});

	it('accepts once a price list exists, which is the only thing that changes', async () => {
		const priced = {
			...LIVE_CONFIGURATION,
			RS: snapshot('RS', [
				membership({
					marketId: IDS.rsMarket,
					marketCode: 'RS',
					currency: 'RSD',
					vatRateBp: 2000,
					priceListRef: 'price_list:rs_retail',
				}),
			]),
		};

		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(priced), {context, body: body()}));

		expect(result.record.state).toBe('order_accepted');
		expect(result.record.commercialCommitment).toBe(true);
	});
});

// ── VAT ──────────────────────────────────────────────────────────────────────────

describe('VAT', () => {
	it('requires a verified tax position, deliberately', () => {
		expect(INTAKE_COMMERCIAL_REQUIREMENTS.tax).toBe(true);
	});

	it('holds a Balkan submission whose VAT treatment nobody has established', async () => {
		// A price list exists here so that pricing is not what fails; tax is.
		const pricedButUntaxed = {
			...LIVE_CONFIGURATION,
			HR: snapshot('HR', [
				membership({currency: 'EUR', priceListRef: 'price_list:balkan_cod', vatRateBp: null}),
			]),
		};

		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(pricedButUntaxed), {context, body: inCountry('Hrvatska')}),
		);

		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureCode).toBe('tax_configuration_unverified');
	});

	it('never substitutes zero for an unverified rate', async () => {
		const pricedButUntaxed = {
			...LIVE_CONFIGURATION,
			HR: snapshot('HR', [membership({currency: 'EUR', priceListRef: 'price_list:balkan_cod', vatRateBp: null})]),
		};

		const context = await integrationContext();
		await processOrderSubmission(deps(pricedButUntaxed), {context, body: inCountry('Hrvatska')});

		const entry = logged.at(-1)!;
		expect(entry.failureCode).toBe('tax_configuration_unverified');
		// The submission is held rather than sold tax-free. Nothing recorded a rate at all.
		const record = await submissions.findByIdempotencyKey('landing_page:lp-2026-0001');
		expect(record?.commercialCommitment).toBe(false);
	});
});

// ── Lifecycle ────────────────────────────────────────────────────────────────────

describe('the lifecycle distinguishes whose problem it is', () => {
	it('rejects an unreadable country as the customer’s problem', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: inCountry('Atlantida')}));

		expect(result.record.state).toBe('submission_rejected');
		expect(result.record.failureCode).toBe('unknown_country');
		expect(result.record.failureOrigin).toBe('customer_input');
	});

	it('rejects an ambiguous country separately, because an operator treats it differently', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: inCountry('Republika Srpska')}));

		expect(result.record.failureCode).toBe('ambiguous_country');
		expect(result.record.state).toBe('submission_rejected');
	});

	it('holds a Noro configuration problem instead of rejecting it', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: body()}));

		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureOrigin).toBe('configuration');
	});

	it('retains the submission on every failure path', async () => {
		const context = await integrationContext();

		const cases: [string, Record<string, unknown>][] = [
			['unreadable country', inCountry('Atlantida', {sourceReference: 'lp-a'})],
			['ambiguous country', inCountry('Republika Srpska', {sourceReference: 'lp-b'})],
			['no price list', body({sourceReference: 'lp-c'})],
			['schema refused', body({sourceReference: 'lp-d', [CLIENT_PRICE_FIELD]: 1})],
			['unserved country', inCountry('Deutschland', {sourceReference: 'lp-e'})],
		];

		for (const [label, payload] of cases) {
			const result = recorded(await processOrderSubmission(deps(), {context, body: payload}));
			expect(result.record.id, label).toBeTruthy();
			expect(await submissions.findByIdempotencyKey(result.record.idempotencyKey), label).not.toBeNull();
		}
	});

	it('makes a commercial commitment in exactly one state', async () => {
		const context = await integrationContext();

		const held = recorded(await processOrderSubmission(deps(), {context, body: body()}));
		expect(held.record.state).toBe('needs_operator');
		expect(held.record.commercialCommitment).toBe(false);

		const priced = {
			...LIVE_CONFIGURATION,
			RS: snapshot('RS', [
				membership({marketId: IDS.rsMarket, marketCode: 'RS', currency: 'RSD', vatRateBp: 2000, priceListRef: 'p'}),
			]),
		};
		const accepted = recorded(
			await processOrderSubmission(deps(priced), {context, body: body({sourceReference: 'lp-ok'})}),
		);
		expect(accepted.record.state).toBe('order_accepted');
		expect(accepted.record.commercialCommitment).toBe(true);
	});

	it('has no identity to store when the source and reference are unusable', async () => {
		const context = await integrationContext();

		for (const payload of [{}, {source: 'wordpress', sourceReference: 'x'}, {source: 'landing_page'}]) {
			expect((await processOrderSubmission(deps(), {context, body: payload})).outcome).toBe('unidentifiable');
		}
	});
});

// ── Idempotency ──────────────────────────────────────────────────────────────────

describe('idempotency', () => {
	it('creates one durable row for a duplicate identical submission', async () => {
		const context = await integrationContext();

		const first = recorded(await processOrderSubmission(deps(), {context, body: body()}));
		const second = recorded(await processOrderSubmission(deps(), {context, body: body()}));

		expect(second.record.id).toBe(first.record.id);
		expect(second.replay).toBe(true);
		expect(first.replay).toBe(false);
	});

	it('returns the recorded result on a replay rather than resolving again', async () => {
		const context = await integrationContext();

		const first = recorded(await processOrderSubmission(deps(), {context, body: body()}));
		// The configuration changes underneath. A replay must still answer what was decided,
		// or a recorded acceptance could be silently rewritten by a later configuration edit.
		const priced = {
			...LIVE_CONFIGURATION,
			RS: snapshot('RS', [
				membership({marketId: IDS.rsMarket, marketCode: 'RS', currency: 'RSD', vatRateBp: 2000, priceListRef: 'p'}),
			]),
		};
		const second = recorded(await processOrderSubmission(deps(priced), {context, body: body()}));

		expect(second.record.state).toBe(first.record.state);
		expect(second.record.state).toBe('needs_operator');
	});

	it('conflicts when the same reference carries a materially different order', async () => {
		const context = await integrationContext();

		await processOrderSubmission(deps(), {context, body: body()});
		const changed = await processOrderSubmission(deps(), {
			context,
			body: body({items: [{handle: 'noro-tape', quantity: 9}]}),
		});

		expect(changed.outcome).toBe('idempotency_conflict');
	});

	it('does not overwrite the original on a conflict', async () => {
		const context = await integrationContext();

		const original = recorded(await processOrderSubmission(deps(), {context, body: body()}));
		await processOrderSubmission(deps(), {context, body: body({items: [{handle: 'other', quantity: 1}]})});

		const stored = await submissions.findByIdempotencyKey(original.record.idempotencyKey);
		expect(stored?.contentHash).toBe(original.record.contentHash);
	});

	it('does not conflict on a retry that only changed attribution', async () => {
		const context = await integrationContext();

		await processOrderSubmission(deps(), {context, body: body()});
		const retried = await processOrderSubmission(deps(), {
			context,
			body: body({attribution: {domainOrigin: 'drops.noro.rs', fbclid: 'new-click', eventId: 'ev-2'}}),
		});

		expect(retried.outcome).toBe('recorded');
		expect(retried.outcome === 'recorded' && retried.replay).toBe(true);
	});

	it('keeps the same reference from different sources apart', async () => {
		const context = await integrationContext();
		const shopify = await integrationContext({channel: 'shopify_rs'});

		const first = recorded(await processOrderSubmission(deps(), {context, body: body({sourceReference: '1001'})}));
		const second = recorded(
			await processOrderSubmission(deps(), {context: shopify, body: body({source: 'shopify_rs', sourceReference: '1001'})}),
		);

		expect(second.record.id).not.toBe(first.record.id);
	});

	it('keeps different references from one source apart', async () => {
		const context = await integrationContext();

		const first = recorded(await processOrderSubmission(deps(), {context, body: body({sourceReference: 'lp-1'})}));
		const second = recorded(await processOrderSubmission(deps(), {context, body: body({sourceReference: 'lp-2'})}));

		expect(second.record.id).not.toBe(first.record.id);
	});

	it('stores a refused body once, however many times it is retried', async () => {
		const context = await integrationContext();
		const malformed = body({[CLIENT_PRICE_FIELD]: 1});

		const first = recorded(await processOrderSubmission(deps(), {context, body: malformed}));
		const second = recorded(await processOrderSubmission(deps(), {context, body: malformed}));

		expect(second.record.id).toBe(first.record.id);
		expect(second.replay).toBe(true);
	});
});

// ── Persistence failure ──────────────────────────────────────────────────────────

describe('when storage misbehaves', () => {
	it('tells the caller nothing was retained if the claim itself failed', async () => {
		const broken: OrderSubmissionRepository = {
			claim: () => Promise.reject(new Error('connection terminated')),
			recordResolution: () => Promise.resolve(null),
			findByIdempotencyKey: () => Promise.resolve(null),
		};

		const stages: string[] = [];
		const context = await integrationContext();
		const result = await processOrderSubmission(
			{...deps(), submissions: broken, onPersistenceError: stage => stages.push(stage)},
			{context, body: body()},
		);

		expect(result.outcome).toBe('persistence_unavailable');
		expect(stages).toEqual(['claim']);
	});

	it('keeps the receipt when resolution cannot be recorded, rather than losing the order', async () => {
		const flaky: OrderSubmissionRepository = {
			claim: draft => submissions.claim(draft),
			recordResolution: () => Promise.reject(new Error('statement timeout')),
			findByIdempotencyKey: key => submissions.findByIdempotencyKey(key),
		};

		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission({...deps(), submissions: flaky}, {context, body: body()}),
		);

		expect(result.record.state).toBe('submission_received');
		expect(result.record.commercialCommitment).toBe(false);
		expect(await submissions.findByIdempotencyKey(result.record.idempotencyKey)).not.toBeNull();
	});

	it('completes an interrupted submission on the next retry', async () => {
		const context = await integrationContext();

		const failing: OrderSubmissionRepository = {
			claim: draft => submissions.claim(draft),
			recordResolution: () => Promise.reject(new Error('statement timeout')),
			findByIdempotencyKey: key => submissions.findByIdempotencyKey(key),
		};

		const interrupted = recorded(
			await processOrderSubmission({...deps(), submissions: failing}, {context, body: body()}),
		);
		expect(interrupted.record.state).toBe('submission_received');

		const retried = recorded(await processOrderSubmission(deps(), {context, body: body()}));

		expect(retried.record.id).toBe(interrupted.record.id);
		expect(retried.record.state).toBe('needs_operator');
	});

	it('answers what the winner decided when a concurrent attempt resolved first', async () => {
		const context = await integrationContext();

		const raced: OrderSubmissionRepository = {
			claim: draft => submissions.claim(draft),
			// Null is what Postgres returns when the row is no longer `submission_received`.
			recordResolution: () => Promise.resolve(null),
			findByIdempotencyKey: key => submissions.findByIdempotencyKey(key),
		};

		const result = recorded(await processOrderSubmission({...deps(), submissions: raced}, {context, body: body()}));

		expect(result.replay).toBe(true);
		expect(result.record.idempotencyKey).toBe('landing_page:lp-2026-0001');
	});
});

// ── Diagnostics ──────────────────────────────────────────────────────────────────

describe('diagnostics carry no customer data', () => {
	it('contains no phone, email, address, city, postal code or name', async () => {
		const context = await integrationContext();
		await processOrderSubmission(deps(), {context, body: body()});

		const serialised = JSON.stringify(logged);
		for (const value of Object.values(PII)) {
			expect(serialised, value).not.toContain(value);
		}
	});

	it('contains no submitted country text, only the normalised code', async () => {
		const context = await integrationContext();
		await processOrderSubmission(deps(), {context, body: inCountry('Srbija')});

		expect(JSON.stringify(logged)).not.toContain('Srbija');
		expect(logged.at(-1)!.countryIso2).toBe('RS');
	});

	it('contains no source reference, which is a string a third party chose', async () => {
		const context = await integrationContext();
		await processOrderSubmission(deps(), {context, body: body({sourceReference: '+381601234567'})});

		expect(JSON.stringify(logged)).not.toContain('+381601234567');
	});

	it('names a metric for every lifecycle state', async () => {
		const context = await integrationContext();
		await processOrderSubmission(deps(), {context, body: body()});

		expect(logged.at(-1)!.metric).toBe(SUBMISSION_METRICS.needs_operator);
		expect(Object.keys(SUBMISSION_METRICS).sort()).toEqual(
			['needs_operator', 'order_accepted', 'submission_received', 'submission_rejected'].sort(),
		);
	});

	it('records why a market was chosen, so a misroute can be diagnosed without the payload', async () => {
		const context = firstPartyIntakeContext({host: 'noro.rs'});
		await processOrderSubmission(deps(), {context, body: body({source: 'shop'})});

		expect(logged.at(-1)!.marketSource).toBeTruthy();
		expect(logged.at(-1)!.channel).toBe('global_store');
	});
});

// ── No fulfilment ────────────────────────────────────────────────────────────────

describe('intake stops before fulfilment', () => {
	it('does not require a courier, because fulfilment readiness never blocks revenue', () => {
		expect(INTAKE_COMMERCIAL_REQUIREMENTS.omsRoute).toBe(false);
	});

	it('records no tracking number and no canonical order, because neither exists', async () => {
		const priced = {
			...LIVE_CONFIGURATION,
			RS: snapshot('RS', [
				membership({marketId: IDS.rsMarket, marketCode: 'RS', currency: 'RSD', vatRateBp: 2000, priceListRef: 'p'}),
			]),
		};

		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(priced), {context, body: body()}));

		expect(result.record.canonicalOrderId).toBeNull();
		expect(result.record).not.toHaveProperty('trackingNumber');
	});
});
