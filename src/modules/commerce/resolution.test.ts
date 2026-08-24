import {afterEach, describe, expect, it, vi} from 'vitest';

import {
	type CommercialContextInput,
	type CommercialResolutionOutcome,
	CHANNEL_CONFIGURATION,
	CommercialResolutionError,
	failureOriginOf,
	inMemoryCommercialConfigRepository,
	isConfigurationFailure,
	isDispatchable,
	matchTrustedCommercialDomain,
	orderSubmission,
	RESOLUTION_FAILURE_CODES,
	requireCommercialContext,
	resolveCommercialContext,
	TRUSTED_COMMERCIAL_DOMAINS,
} from './index';
import type {CountryCommercialSnapshot, MarketCountrySnapshot, PaymentMethodConfiguration} from './repository';
import type {OMSRouteCandidate} from './routing';

/**
 * Commercial resolution, against an in-memory configuration snapshot.
 *
 * These are the decision tests: which market, which payment method, which courier, and —
 * more often — which typed refusal. They run against a fixture rather than Postgres
 * because the interesting cases are the ones that do not exist in the seed. A membership
 * offering two payment methods and nominating neither, a suspended market, two live
 * candidate markets for one country: each is one line here and a migration there.
 *
 * `tests/commercial-resolution.test.ts` runs the same resolver over the real schema and
 * the real seed, so the fixtures below cannot drift into describing a database shape that
 * does not exist.
 *
 * Croatia is the case to read first. She is a live member of `BALKAN_COD` and a planned
 * member of `EU`, and every guarantee in this file is really the same guarantee: no input
 * a landing page can write turns the first into the second.
 *
 * The suite `channel, domain and market are three different things` is the regression
 * boundary for this phase. `shopify_eu` used to be allowlisted for `EU` and `global_store`
 * likewise, so a Croatian order from the European Shopify store was aimed at a card market
 * that has never taken an order, and the storefront channel was defined as a market it
 * cannot yet sell. Those tests are what stop either coming back.
 */

// ── Fixtures ─────────────────────────────────────────────────────────────────────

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

function cod(isDefault = true): PaymentMethodConfiguration[] {
	return [{method: 'cod', isDefault, displayOrder: 0}];
}

function card(isDefault = true): PaymentMethodConfiguration[] {
	return [{method: 'card', isDefault, displayOrder: 0}];
}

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
		vatRateBp: null,
		priceListRef: null,
		availabilityPolicy: 'accept_without_stock',
		commercialStatus: 'live',
		paymentMethods: cod(),
		routes: [route()],
		...overrides,
	};
}

function snapshot(iso2: string, memberships: MarketCountrySnapshot[]): CountryCommercialSnapshot {
	return {
		countryId: `30000000-0000-0000-0000-0000000000${iso2.charCodeAt(0).toString(16)}`,
		countryIso2: iso2,
		countryIsActive: true,
		memberships,
	};
}

/**
 * The current live configuration, as §7 of the owner decisions states it, plus Croatia's
 * second membership.
 *
 * Croatia has two rows here and one country identity, which is the whole point of the
 * schema split this resolver sits on top of.
 */
const CONFIGURATION: Record<string, CountryCommercialSnapshot> = {
	RS: snapshot('RS', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-0000000000rs'.replace('rs', '11'),
			marketId: IDS.rsMarket,
			marketCode: 'RS',
			currency: 'RSD',
			vatRateBp: 2000,
			isDefault: true,
			routes: [
				route({provider: 'topoms', providerAccount: 'topoms_rs', integrationStatus: 'automated', credentialsReference: 'secret:oms/topoms/rs'}),
			],
		}),
	]),
	BA: snapshot('BA', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000021',
			currency: 'BAM',
			routes: [route({provider: 'ecomsoft', providerAccount: 'ecomsoft_ba', credentialsReference: 'secret:oms/ecomsoft/ba'})],
		}),
	]),
	ME: snapshot('ME', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000022',
			currency: 'EUR',
			routes: [route({providerAccount: 'trackify_cg', credentialsReference: 'secret:oms/trackify/cg'})],
		}),
	]),
	MK: snapshot('MK', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000023',
			currency: 'MKD',
			routes: [route({providerAccount: 'trackify_mk', credentialsReference: 'secret:oms/trackify/mk'})],
		}),
	]),
	HR: snapshot('HR', [
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000024',
			currency: 'EUR',
			routes: [route({providerAccount: 'trackify_hr'})],
		}),
		// The card market. Planned, card-only, 25 % VAT, and no courier at all.
		membership({
			marketCountryId: '20000000-0000-0000-0000-000000000025',
			marketId: IDS.euMarket,
			marketCode: 'EU',
			marketCommercialStatus: 'planned',
			commercialStatus: 'planned',
			currency: 'EUR',
			vatRateBp: 2500,
			paymentMethods: card(),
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
			isDefault: true,
			paymentMethods: card(),
			routes: [],
		}),
	]),
};

const repository = inMemoryCommercialConfigRepository(CONFIGURATION);

function resolve(input: Partial<CommercialContextInput> & Pick<CommercialContextInput, 'channel'>) {
	return resolveCommercialContext(repository, {countryInput: 'HR', ...input});
}

/** Narrows a resolved outcome, failing the test with the failure code when it is not. */
function resolved(outcome: CommercialResolutionOutcome) {
	if (outcome.outcome === 'failed') {
		throw new Error(`Expected resolution to succeed, got ${outcome.failure.code}: ${outcome.failure.detail}`);
	}
	return outcome.resolution;
}

/** Narrows a failed outcome. */
function failed(outcome: CommercialResolutionOutcome) {
	if (outcome.outcome === 'resolved') {
		throw new Error(`Expected resolution to fail, got market ${outcome.resolution.marketCode}`);
	}
	return outcome.failure;
}

// ── The current live operation ───────────────────────────────────────────────────

describe('the markets Noro sells through today', () => {
	it('resolves a Serbian order to the Serbian market, dinars, cash and TOPOMS', async () => {
		const resolution = resolved(await resolve({channel: 'shopify_rs', countryInput: 'Srbija'}));

		expect(resolution.marketCode).toBe('RS');
		expect(resolution.countryIso2).toBe('RS');
		expect(resolution.currency).toBe('RSD');
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.vatRateBp).toBe(2000);
		expect(resolution.omsRoute?.providerAccount).toBe('topoms_rs');
	});

	it.each([
		['Bosna i Hercegovina', 'BAM', 'ecomsoft_ba'],
		['Crna Gora', 'EUR', 'trackify_cg'],
		['Severna Makedonija', 'MKD', 'trackify_mk'],
		['Hrvatska', 'EUR', 'trackify_hr'],
	])('routes a Balkan landing-page order from %s in %s through %s', async (country, currency, account) => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: country}));

		expect(resolution.marketCode).toBe('BALKAN_COD');
		expect(resolution.currency).toBe(currency);
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.omsRoute?.providerAccount).toBe(account);
	});

	it('reaches the same Balkan configuration from every landing page, because none is configured', async () => {
		// The seven hostnames are entry origins, not commerce engines. None of them appears
		// in any configuration, and an eighth needs no code change.
		const origins = [
			'drops.noro.rs',
			'tape.noro.rs',
			'sleep.noro.rs',
			'try.noro.rs',
			'bih.noro.rs',
			'mk.noro.rs',
			'mne.noro.rs',
			'a-landing-page-nobody-has-built-yet.example',
		];

		for (const reportedDomainOrigin of origins) {
			const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR', reportedDomainOrigin}));
			expect(resolution.marketCode).toBe('BALKAN_COD');
			expect(resolution.marketCountryId).toBe('20000000-0000-0000-0000-000000000024');
		}
	});
});

// ── Croatia: country is not market ───────────────────────────────────────────────

describe('Croatia, the reason country cannot select a market', () => {
	it('resolves the Balkan market and never the card market for an ordinary order', async () => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));

		// Both memberships exist and are visible in the snapshot. Only one is reachable.
		expect(CONFIGURATION.HR!.memberships.map(m => m.marketCode)).toEqual(['BALKAN_COD', 'EU']);
		expect(resolution.marketCode).toBe('BALKAN_COD');
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.vatRateBp).toBeNull();
	});

	it('gives the two memberships different money, tax and couriers from one country identity', async () => {
		const balkan = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));
		const card = resolved(
			await resolve({channel: 'admin', countryInput: 'HR', explicitMarket: 'EU', allowNonLiveMarkets: true}),
		);

		expect(balkan.countryId).toBe(card.countryId);
		expect(balkan.marketCountryId).not.toBe(card.marketCountryId);
		expect([balkan.paymentMethod, card.paymentMethod]).toEqual(['cod', 'card']);
		expect([balkan.vatRateBp, card.vatRateBp]).toEqual([null, 2500]);
		expect([balkan.omsRoute?.providerAccount, card.omsRoute]).toEqual(['trackify_hr', null]);
	});

	it('cannot be pushed into the card market by anything a landing page can write', async () => {
		// Every untrusted lever at once: a hint naming EU, an origin naming the European
		// storefront, and a request for the card payment the EU membership offers.
		const outcomes = await Promise.all([
			resolve({channel: 'custom_lp', marketHint: 'EU'}),
			resolve({channel: 'custom_lp', reportedDomainOrigin: 'noro.eu'}),
			resolve({channel: 'custom_lp', reportedDomainOrigin: 'https://noro.eu:443/lander'}),
			resolve({channel: 'custom_lp', marketHint: 'EU', reportedDomainOrigin: 'noro.eu'}),
		]);

		for (const outcome of outcomes) {
			expect(resolved(outcome).marketCode).toBe('BALKAN_COD');
		}
	});

	it('records a market hint that disagrees, without letting it decide', async () => {
		const outcome = await resolve({channel: 'custom_lp', marketHint: 'EU'});

		expect(resolved(outcome).marketCode).toBe('BALKAN_COD');
		expect(outcome.diagnostics.marketHintMismatch).toBe(true);
		expect(outcome.diagnostics.marketSource).toBe('channel_country');
	});

	it('reports no mismatch when the hint happens to be right', async () => {
		const outcome = await resolve({channel: 'custom_lp', marketHint: 'BALKAN_COD'});

		expect(outcome.diagnostics.marketHintMismatch).toBe(false);
	});
});

// ── Channel ≠ domain ≠ market ────────────────────────────────────────────────────

describe('channel, domain and market are three different things', () => {
	it('sells Serbia and only Serbia through the Serbian Shopify store', async () => {
		expect(resolved(await resolve({channel: 'shopify_rs', countryInput: 'RS'})).marketCode).toBe('RS');
		// Croatia is live and simply not this channel's to sell.
		expect(failed(await resolve({channel: 'shopify_rs', countryInput: 'HR'})).code).toBe('market_not_found');
		expect(CHANNEL_CONFIGURATION.shopify_rs.marketCeiling).toEqual(['RS']);
	});

	it.each([
		['BA', 'BAM', 'ecomsoft_ba'],
		['ME', 'EUR', 'trackify_cg'],
		['MK', 'MKD', 'trackify_mk'],
		['HR', 'EUR', 'trackify_hr'],
	])('sells %s through the European Shopify store as Balkan cash on delivery', async (country, currency, account) => {
		// What `noro.eu` actually does today. The channel is named for a hostname and its
		// orders are Balkan, so the market it resolves is the Balkan operation.
		const resolution = resolved(await resolve({channel: 'shopify_eu', countryInput: country}));

		expect(resolution.marketCode).toBe('BALKAN_COD');
		expect(resolution.currency).toBe(currency);
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.omsRoute?.providerAccount).toBe(account);
		// Unverified, not zero. This phase changed no tax position.
		expect(resolution.vatRateBp).toBeNull();
	});

	it.each(['BA', 'ME', 'MK', 'HR'])(
		'cannot be escalated to the card market for %s by anything on the request',
		async country => {
			const attempts = await Promise.all([
				resolve({channel: 'shopify_eu', countryInput: country, marketHint: 'EU'}),
				resolve({channel: 'shopify_eu', countryInput: country, reportedDomainOrigin: 'noro.eu'}),
				resolve({channel: 'shopify_eu', countryInput: country, reportedDomainOrigin: 'https://www.noro.eu/cart'}),
				resolve({channel: 'shopify_eu', countryInput: country, marketHint: 'EU', reportedDomainOrigin: 'noro.eu'}),
				resolve({channel: 'shopify_eu', countryInput: country, requestedPaymentMethod: 'cod', marketHint: 'EU'}),
			]);

			for (const attempt of attempts) {
				expect(resolved(attempt).marketCode).toBe('BALKAN_COD');
				expect(attempt.diagnostics.marketScope).not.toContain('EU');
			}
		},
	);

	it('refuses the European Shopify store the two levers that could open a closed market', async () => {
		// Neither is silently dropped: a caller passing either believes it works.
		expect(failed(await resolve({channel: 'shopify_eu', explicitMarket: 'EU'})).code).toBe('invalid_channel_context');
		expect(failed(await resolve({channel: 'shopify_eu', allowNonLiveMarkets: true})).code).toBe(
			'invalid_channel_context',
		);
	});

	it('sells both live markets through one landing-page channel, letting the country pick', async () => {
		const serbian = resolved(await resolve({channel: 'custom_lp', countryInput: 'RS'}));
		expect(serbian.marketCode).toBe('RS');
		expect(serbian.currency).toBe('RSD');
		expect(serbian.omsRoute?.providerAccount).toBe('topoms_rs');

		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'})).marketCode).toBe('BALKAN_COD');
	});

	it('gives no public channel a ceiling that names the planned card market, except the storefront', () => {
		const publicChannels = Object.entries(CHANNEL_CONFIGURATION).filter(([, config]) => config.trust === 'public');

		expect(Object.fromEntries(publicChannels.map(([channel, config]) => [channel, config.marketCeiling]))).toEqual({
			shopify_rs: ['RS'],
			shopify_eu: ['BALKAN_COD'],
			custom_lp: ['RS', 'BALKAN_COD'],
			global_store: ['RS', 'BALKAN_COD', 'EU'],
		});

		for (const [channel, config] of publicChannels) {
			// No public channel may state a market or reach one that is closed, whatever its
			// ceiling says. And only the storefront names `EU` at all.
			expect(config.mayStateMarketExplicitly).toBe(false);
			expect(config.mayResolveNonLiveMarkets).toBe(false);
			expect(config.marketCeiling.includes('EU')).toBe(channel === 'global_store');
		}
	});

	it('does not make the storefront channel synonymous with any market', async () => {
		// The assertion a hard-coded channel could never satisfy: three markets in the
		// ceiling, and none resolvable until the server says which apply.
		expect(CHANNEL_CONFIGURATION.global_store.marketCeiling).toEqual(['RS', 'BALKAN_COD', 'EU']);
		expect(CHANNEL_CONFIGURATION.global_store.requiresTrustedMarketScope).toBe(true);

		const bare = failed(await resolve({channel: 'global_store', countryInput: 'HR'}));
		expect(bare.code).toBe('market_scope_not_established');
		expect(bare.origin).toBe('configuration');

		// Given Serbian context it is a Serbian storefront…
		const serbian = resolved(await resolve({channel: 'global_store', countryInput: 'RS', trustedMarketScope: ['RS']}));
		expect(serbian.marketCode).toBe('RS');
		expect(serbian.currency).toBe('RSD');

		// …and with Balkan context the same channel and the same country resolve the Balkan
		// operation. One channel, several markets, no second channel invented for either.
		const balkan = resolved(
			await resolve({channel: 'global_store', countryInput: 'HR', trustedMarketScope: ['BALKAN_COD']}),
		);
		expect(balkan.marketCode).toBe('BALKAN_COD');
		expect(balkan.omsRoute?.providerAccount).toBe('trackify_hr');
	});

	it('narrows the storefront channel by configured hostname as well as by supplied scope', async () => {
		const outcome = await resolve({channel: 'global_store', countryInput: 'RS', reportedDomainOrigin: 'noro.rs'});

		// A hostname that matched server-owned commercial configuration is the other form of
		// trusted context, so it satisfies the requirement on its own.
		expect(resolved(outcome).marketCode).toBe('RS');
		expect(outcome.diagnostics.marketSource).toBe('trusted_domain');
		expect(outcome.diagnostics.marketScope).toEqual(['RS']);
	});

	it('leaves an unconfigured hostname unable to satisfy the storefront requirement', async () => {
		// A hostname nobody configured commercially contributes nothing, so the storefront
		// still has no scope — it is not treated as permission by virtue of being plausible.
		for (const reportedDomainOrigin of ['drops.noro.rs', 'testing.noro.rs', 'noro-store.example']) {
			const failure = failed(await resolve({channel: 'global_store', countryInput: 'HR', reportedDomainOrigin}));
			expect(failure.code).toBe('market_scope_not_established');
		}
	});

	it('cannot be handed a market outside the channel ceiling', async () => {
		// Trusted scope narrows the ceiling and can never widen it. Offering the card market to
		// the Serbian Shopify store offers nothing at all.
		const failure = failed(await resolve({channel: 'shopify_rs', countryInput: 'RS', trustedMarketScope: ['EU']}));
		expect(failure.code).toBe('market_scope_not_established');
		expect(failure.origin).toBe('configuration');

		// A scope naming a market the channel may not reach is intersected, not honoured.
		const outcome = await resolve({
			channel: 'shopify_eu',
			countryInput: 'HR',
			trustedMarketScope: ['BALKAN_COD', 'EU'],
		});
		expect(resolved(outcome).marketCode).toBe('BALKAN_COD');
		expect(outcome.diagnostics.marketScope).toEqual(['BALKAN_COD']);
	});

	it('takes no market scope from the submission contract', () => {
		const base = {
			source: 'shop',
			sourceReference: 'storefront-1',
			customer: {
				firstName: 'Ana',
				lastName: 'Horvat',
				phone: '+385 91 000 0000',
				address: 'Ilica 1',
				city: 'Zagreb',
				country: 'HR',
			},
			attribution: {domainOrigin: 'noro.eu'},
		};

		expect(orderSubmission.safeParse(base).success).toBe(true);

		// Server-produced context is not a field of the contract, and the contract is
		// `.strict()` — so a source that tries to supply it is refused rather than having the
		// key stripped, which would leave it believing the value applied.
		for (const key of ['trustedMarketScope', 'allowedMarkets', 'market', 'marketCeiling']) {
			expect(orderSubmission.safeParse({...base, [key]: ['EU']}).success).toBe(false);
		}
	});

	it('gives no hostname commercial access to the planned card market', () => {
		for (const domain of TRUSTED_COMMERCIAL_DOMAINS) {
			expect(domain.markets).not.toContain('EU');
		}

		// `noro.eu` is the case this phase exists for: a hostname whose name says Europe and
		// whose commercial meaning is the Balkan cash-on-delivery operation.
		expect(TRUSTED_COMMERCIAL_DOMAINS.find(domain => domain.host === 'noro.eu')?.markets).toEqual(['BALKAN_COD']);
		expect(matchTrustedCommercialDomain('https://noro.eu:443/checkout')?.markets).toEqual(['BALKAN_COD']);
		expect(matchTrustedCommercialDomain('NORO.EU')?.markets).toEqual(['BALKAN_COD']);

		// Landing pages, the disputed preview host and preview deployments have no commercial
		// identity, and there is no suffix rule that would quietly give one to a subdomain.
		for (const host of [
			'drops.noro.rs',
			'tape.noro.rs',
			'bih.noro.rs',
			'testing.noro.rs',
			'noro-git-main.vercel.app',
			'localhost',
			'evil-noro.eu',
			'noro.eu.attacker.example',
		]) {
			expect(matchTrustedCommercialDomain(host)).toBeNull();
		}
	});

	it('can represent a future European route for Croatia without touching the Croatian country row', async () => {
		// One Croatia, two memberships, and a future European configuration is a trusted scope
		// plus an activation decision on the market — never a second Croatia.
		expect(CONFIGURATION.HR!.memberships.map(m => m.marketCode)).toEqual(['BALKAN_COD', 'EU']);

		const future = failed(await resolve({channel: 'global_store', countryInput: 'HR', trustedMarketScope: ['EU']}));

		// Representable: the scope reached the European membership of that same Croatia.
		// Inactive: that membership is planned, and no public channel may resolve one.
		expect(future.code).toBe('market_not_live');
		expect(future.origin).toBe('configuration');

		// And the live answer for the same country is untouched.
		expect(resolved(await resolve({channel: 'shopify_eu', countryInput: 'HR'})).marketCode).toBe('BALKAN_COD');
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'})).marketCode).toBe('BALKAN_COD');
	});
});

// ── Planned and suspended ────────────────────────────────────────────────────────

describe('a market that is configured but not open for business', () => {
	it('refuses a German order through the storefront channel, which has no commercial context', async () => {
		// Germany is a member of the card market only, and `global_store` may not resolve on
		// its ceiling alone. The refusal names the real gap: nothing on the server says what
		// this entry point is allowed to sell.
		const failure = failed(await resolve({channel: 'global_store', countryInput: 'Deutschland'}));

		expect(failure.code).toBe('market_scope_not_established');
		expect(failure.origin).toBe('configuration');
	});

	it('refuses a German order through the storefront even when the server hands it the card market', async () => {
		// The scope is as wide as it can be and the market is still planned. Trusted context
		// decides which markets are *eligible*; it does not decide whether Noro is selling.
		const failure = failed(await resolve({channel: 'global_store', countryInput: 'DE', trustedMarketScope: ['EU']}));

		expect(failure.code).toBe('market_not_live');
		expect(failure.origin).toBe('configuration');
	});

	it('refuses a German order through the European Shopify store, which does not sell there', async () => {
		// The corrected reason. `shopify_eu` sells the Balkan cash-on-delivery operation, and
		// Germany is not a member of it — so the failure is that nothing this channel reaches
		// sells into Germany, not that a market it reaches is closed.
		const failure = failed(await resolve({channel: 'shopify_eu', countryInput: 'DE'}));

		expect(failure.code).toBe('market_not_found');
		expect(failure.origin).toBe('configuration');
	});

	it('refuses a suspended market as firmly as a planned one', async () => {
		const suspended = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({commercialStatus: 'suspended'})]),
		});

		const outcome = await resolveCommercialContext(suspended, {channel: 'custom_lp', countryInput: 'HR'});
		expect(failed(outcome).code).toBe('market_not_live');
	});

	it('refuses a live membership inside a suspended market', async () => {
		// Both statuses are checked. A market taken offline must not keep selling through
		// memberships that were never individually updated.
		const suspendedMarket = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({marketCommercialStatus: 'suspended', commercialStatus: 'live'})]),
		});

		const outcome = await resolveCommercialContext(suspendedMarket, {channel: 'custom_lp', countryInput: 'HR'});
		expect(failed(outcome).code).toBe('market_not_live');
	});

	it('accepts a pilot market, because a pilot is selling', async () => {
		const pilot = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({marketCommercialStatus: 'pilot', commercialStatus: 'pilot'})]),
		});

		const outcome = await resolveCommercialContext(pilot, {channel: 'custom_lp', countryInput: 'HR'});
		expect(resolved(outcome).commercialStatus).toBe('pilot');
	});

	it('refuses a disabled membership separately from a planned one', async () => {
		const disabled = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({isEnabled: false})]),
		});

		// A different remedy from `market_not_live`: someone switched this off deliberately
		// and the question is whether to switch it back on.
		const outcome = await resolveCommercialContext(disabled, {channel: 'custom_lp', countryInput: 'HR'});
		expect(failed(outcome).code).toBe('market_country_disabled');
	});

	it('refuses a country no market in the channel sells into', async () => {
		// Slovenia is a member of the card market only, and this fixture has no SI snapshot
		// at all — the shape of "normalises fine, nobody sells there".
		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'Slovenija'})).code).toBe('market_not_found');
	});

	it('refuses a country the Serbian channel does not reach, without leaking into the Balkan market', async () => {
		// Croatia is configured and live — just not for this channel.
		const failure = failed(await resolve({channel: 'shopify_rs', countryInput: 'HR'}));
		expect(failure.code).toBe('market_not_found');
	});
});

// ── Trust boundary ───────────────────────────────────────────────────────────────

describe('the trust boundary', () => {
	it('refuses an intake channel it does not recognise', async () => {
		const failure = failed(await resolve({channel: 'totally_legitimate_partner'}));

		expect(failure.code).toBe('invalid_channel_context');
		expect(failure.origin).toBe('configuration');
	});

	it.each(['', '  ', 'ADMIN', 'Admin'])('refuses the channel %p rather than coercing it', async channel => {
		expect(failed(await resolve({channel})).code).toBe('invalid_channel_context');
	});

	it('refuses a public channel that tries to state its own market', async () => {
		// Not silently ignored: a caller passing this believes it works, and the belief is
		// the dangerous part.
		const failure = failed(await resolve({channel: 'custom_lp', explicitMarket: 'EU'}));
		expect(failure.code).toBe('invalid_channel_context');
	});

	it('refuses a public channel that asks to resolve a market that is not live', async () => {
		expect(failed(await resolve({channel: 'custom_lp', allowNonLiveMarkets: true})).code).toBe(
			'invalid_channel_context',
		);
	});

	it.each(['ATLANTIS', 'EU_CARD', 'balkan_cod'])(
		'refuses even an administrator naming the market %p, which no ceiling contains',
		async explicitMarket => {
			// `admin` may state a market, and the ceiling still binds. A market code nobody
			// configured cannot be conjured by naming it, and the comparison is exact — so
			// `balkan_cod` is not `BALKAN_COD`, because a market code is an identifier and
			// case-folding one is how two markets become one by accident.
			const outcome = await resolveCommercialContext(repository, {
				channel: 'admin',
				countryInput: 'HR',
				explicitMarket,
				allowNonLiveMarkets: true,
			});
			expect(failed(outcome).code).toBe('invalid_channel_context');
		},
	);

	it('requires both the channel capability and the caller opt-in to reach a planned market', async () => {
		// The capability alone is not enough.
		const withoutOptIn = await resolve({channel: 'admin', explicitMarket: 'EU'});
		expect(failed(withoutOptIn).code).toBe('market_not_live');

		// And the opt-in alone is not enough — proved by `system`, which is internal, may
		// state a market, and may not resolve one that is closed.
		const withoutCapability = await resolve({channel: 'system', explicitMarket: 'EU', allowNonLiveMarkets: true});
		expect(failed(withoutCapability).code).toBe('invalid_channel_context');

		// Both together.
		expect(resolved(await resolve({channel: 'admin', explicitMarket: 'EU', allowNonLiveMarkets: true})).marketCode).toBe(
			'EU',
		);
	});

	it('refuses to choose when an internal caller opens two live markets for one country', async () => {
		const bothLive = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [
				membership({marketCountryId: 'a', marketCode: 'BALKAN_COD'}),
				membership({marketCountryId: 'b', marketCode: 'EU', marketId: IDS.euMarket, paymentMethods: card()}),
			]),
		});

		// Two valid answers is exactly when a resolver must not guess. The remedy is to state
		// the market, which `admin` may do.
		const outcome = await resolveCommercialContext(bothLive, {channel: 'admin', countryInput: 'HR'});
		const failure = failed(outcome);
		expect(failure.code).toBe('ambiguous_market_resolution');
		expect(outcome.diagnostics.candidateMarketCodes).toEqual(['BALKAN_COD', 'EU']);

		const stated = await resolveCommercialContext(bothLive, {
			channel: 'admin',
			countryInput: 'HR',
			explicitMarket: 'EU',
		});
		expect(resolved(stated).marketCode).toBe('EU');
	});

	it('honours a reported origin only when it matches commercial configuration and overlaps the scope', async () => {
		// `noro.rs` is commercially configured as RS and sits inside `shopify_rs`'s ceiling, so
		// it is honoured — and it agrees with where the country would have led anyway.
		const honoured = await resolve({channel: 'shopify_rs', countryInput: 'RS', reportedDomainOrigin: 'noro.rs'});
		expect(honoured.diagnostics.domainOriginTrusted).toBe(true);
		expect(honoured.diagnostics.domainOriginHonoured).toBe(true);
		expect(honoured.diagnostics.marketSource).toBe('trusted_domain');
		expect(honoured.diagnostics.marketScope).toEqual(['RS']);
		expect(resolved(honoured).marketCode).toBe('RS');

		// `noro.eu` is commercially configured too — as the Balkan operation — and shares
		// nothing with `shopify_rs`'s ceiling. Trusted, and still not honoured: it narrows
		// nothing and widens nothing, and the Serbian order resolves RS exactly as it would
		// have without the claim.
		const ignored = await resolve({channel: 'shopify_rs', countryInput: 'RS', reportedDomainOrigin: 'noro.eu'});
		expect(ignored.diagnostics.domainOriginTrusted).toBe(true);
		expect(ignored.diagnostics.domainOriginHonoured).toBe(false);
		expect(ignored.diagnostics.marketSource).toBe('channel_country');
		expect(resolved(ignored).marketCode).toBe('RS');

		// A hostname with no commercial configuration is not trusted at all. Every landing
		// page is in this category, on purpose.
		const unknown = await resolve({channel: 'custom_lp', countryInput: 'HR', reportedDomainOrigin: 'drops.noro.rs'});
		expect(unknown.diagnostics.domainOriginTrusted).toBe(false);
		expect(unknown.diagnostics.domainOriginHonoured).toBe(false);
	});

	it('lets an internal caller name a market that a reported origin would have excluded', async () => {
		// An operator re-resolving a historical order knows more than its attribution string,
		// so `explicitMarket` outranks a matched domain. The ceiling still binds.
		const outcome = await resolve({
			channel: 'admin',
			countryInput: 'HR',
			reportedDomainOrigin: 'noro.rs',
			explicitMarket: 'EU',
			allowNonLiveMarkets: true,
		});

		expect(resolved(outcome).marketCode).toBe('EU');
		expect(outcome.diagnostics.marketSource).toBe('explicit_market');
	});

	it('reports market_country_not_found when a dictated market does not sell to the country', async () => {
		// Distinct from `market_not_found`: a specific market was named, and the gap is in
		// that market's membership list rather than in the channel's reach.
		const outcome = await resolve({channel: 'admin', countryInput: 'BA', explicitMarket: 'EU'});
		expect(failed(outcome).code).toBe('market_country_not_found');
	});
});

// ── Country ──────────────────────────────────────────────────────────────────────

describe('country resolution', () => {
	it.each([
		['RS', 'RS'],
		['SRB', 'RS'],
		['Serbia', 'RS'],
		['Srbija', 'RS'],
		['Србија', 'RS'],
		['  srbija  ', 'RS'],
	])('normalises %p to %s through the existing normaliser', async (input, expected) => {
		expect(resolved(await resolve({channel: 'shopify_rs', countryInput: input})).countryIso2).toBe(expected);
	});

	it.each([
		['BA', 'BAM'],
		['BIH', 'BAM'],
		['ME', 'EUR'],
		['MNE', 'EUR'],
		['CG', 'EUR'],
		['MK', 'MKD'],
		['MKD', 'MKD'],
		['HR', 'EUR'],
		['HRV', 'EUR'],
		['Croatia', 'EUR'],
		['Hrvatska', 'EUR'],
	])('accepts %p and prices it in %s', async (input, currency) => {
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: input})).currency).toBe(currency);
	});

	it.each(['Narnia', 'XX', '', '   ', 'Kosovo i Metohija', null, undefined, 42, {iso2: 'HR'}])(
		'refuses %p as an unknown country',
		async input => {
			const failure = failed(await resolve({channel: 'custom_lp', countryInput: input}));
			expect(failure.code).toBe('unknown_country');
			expect(failure.origin).toBe('customer_input');
		},
	);

	it.each(['Republika Srpska', 'republika srpska', 'REPUBLIKA-SRPSKA', 'Srpska', 'Република Српска'])(
		'refuses %p as ambiguous rather than as Serbia',
		async input => {
			const failure = failed(await resolve({channel: 'custom_lp', countryInput: input}));

			// The distinction that matters operationally: an operator handles a legible,
			// undecidable value differently from a typo, and neither may become `RS`.
			expect(failure.code).toBe('ambiguous_country');
			expect(failure.origin).toBe('customer_input');
			expect(failure.detail).toMatch(/Bosnia and Herzegovina/);
		},
	);

	it('never interpolates the submitted country text into a failure message', async () => {
		// These strings reach logs. The caller has the submission and can attach it as
		// structured data; a message that quotes it turns every log line into a data export.
		const failure = failed(await resolve({channel: 'custom_lp', countryInput: 'Kneza Miloša 12, Beograd'}));
		expect(failure.detail).not.toMatch(/Miloša|Beograd/);
	});
});

// ── Payment ──────────────────────────────────────────────────────────────────────

describe('payment resolution', () => {
	it('takes the single configured method when only one is offered', async () => {
		const single = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({paymentMethods: [{method: 'cod', isDefault: false, displayOrder: 0}]})]),
		});

		// No default nominated, and none needed: there is nothing to choose between.
		const outcome = await resolveCommercialContext(single, {channel: 'custom_lp', countryInput: 'HR'});
		expect(resolved(outcome).paymentMethod).toBe('cod');
	});

	it('takes the nominated default when several are offered', async () => {
		const several = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [
				membership({
					paymentMethods: [
						{method: 'card', isDefault: false, displayOrder: 0},
						{method: 'cod', isDefault: true, displayOrder: 1},
					],
				}),
			]),
		});

		const resolution = resolved(await resolveCommercialContext(several, {channel: 'custom_lp', countryInput: 'HR'}));
		expect(resolution.paymentMethod).toBe('cod');
		// Display order is preserved, because a checkout renders the choice.
		expect(resolution.offeredPaymentMethods).toEqual(['card', 'cod']);
	});

	it('honours an explicit choice among the offered methods', async () => {
		const several = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [
				membership({
					paymentMethods: [
						{method: 'cod', isDefault: true, displayOrder: 0},
						{method: 'card', isDefault: false, displayOrder: 1},
					],
				}),
			]),
		});

		const outcome = await resolveCommercialContext(several, {
			channel: 'custom_lp',
			countryInput: 'HR',
			requestedPaymentMethod: 'card',
		});
		expect(resolved(outcome).paymentMethod).toBe('card');
	});

	it.each(['card', 'CARD', ' card '])('refuses the choice %p when the membership does not offer it', async requested => {
		// The Balkan membership is cash only. A client asking for a card is a customer-input
		// problem, and answering it with cash anyway would charge the wrong way.
		const failure = failed(await resolve({channel: 'custom_lp', countryInput: 'HR', requestedPaymentMethod: requested}));
		expect(failure.code).toBe('payment_method_not_offered');
		expect(failure.origin).toBe('customer_input');
	});

	it.each(['bitcoin', 'invoice', '', 7, {}])('refuses the nonsense payment selection %p', async requested => {
		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'HR', requestedPaymentMethod: requested})).code).toBe(
			'payment_method_not_offered',
		);
	});

	it('fails explicitly when a membership offers no payment method at all', async () => {
		const none = inMemoryCommercialConfigRepository({HR: snapshot('HR', [membership({paymentMethods: []})])});

		// The rule this test exists for: **no fallback to cash on delivery** merely because
		// every current Noro order is cash on delivery.
		const failure = failed(await resolveCommercialContext(none, {channel: 'custom_lp', countryInput: 'HR'}));
		expect(failure.code).toBe('payment_method_unavailable');
		expect(failure.origin).toBe('configuration');
	});

	it('fails when several methods are offered and none is nominated', async () => {
		const ambiguous = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [
				membership({
					paymentMethods: [
						{method: 'cod', isDefault: false, displayOrder: 0},
						{method: 'card', isDefault: false, displayOrder: 1},
					],
				}),
			]),
		});

		// Taking the first would be guessing which money to collect.
		const outcome = await resolveCommercialContext(ambiguous, {channel: 'custom_lp', countryInput: 'HR'});
		expect(failed(outcome).code).toBe('payment_method_unavailable');
	});

	it('still resolves when the customer chooses, even with no default nominated', async () => {
		const ambiguous = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [
				membership({
					paymentMethods: [
						{method: 'cod', isDefault: false, displayOrder: 0},
						{method: 'card', isDefault: false, displayOrder: 1},
					],
				}),
			]),
		});

		const outcome = await resolveCommercialContext(ambiguous, {
			channel: 'custom_lp',
			countryInput: 'HR',
			requestedPaymentMethod: 'cod',
		});
		expect(resolved(outcome).paymentMethod).toBe('cod');
	});
});

// ── Pricing, tax, availability ───────────────────────────────────────────────────

describe('pricing and tax remain unresolved rather than invented', () => {
	it('reports a null price list without failing, because pricing is still the CRM\u2019s', async () => {
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'})).priceList).toBeNull();
	});

	it('fails when a caller needs pricing and none is configured', async () => {
		const failure = failed(await resolve({channel: 'custom_lp', countryInput: 'HR', requires: {pricing: true}}));

		expect(failure.code).toBe('price_list_unavailable');
		expect(failure.origin).toBe('configuration');
	});

	it('resolves the membership price list, then the market default', async () => {
		const priced = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({priceListRef: 'crm:balkan-hr-2026'})]),
			BA: snapshot('BA', [membership({priceListRef: null, marketDefaultPriceListRef: 'crm:balkan-default'})]),
		});

		const hr = await resolveCommercialContext(priced, {
			channel: 'custom_lp',
			countryInput: 'HR',
			requires: {pricing: true},
		});
		expect(resolved(hr).priceList).toBe('crm:balkan-hr-2026');

		const ba = await resolveCommercialContext(priced, {
			channel: 'custom_lp',
			countryInput: 'BA',
			requires: {pricing: true},
		});
		expect(resolved(ba).priceList).toBe('crm:balkan-default');
	});

	it('keeps an unverified VAT rate null and never zero', async () => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));

		// Zero would assert that no tax applies to a Croatian cash-on-delivery export.
		// Nobody has established that.
		expect(resolution.vatRateBp).toBeNull();
		expect(resolution.vatRateBp).not.toBe(0);
	});

	it('fails when a caller needs authoritative tax and the treatment is unverified', async () => {
		const failure = failed(await resolve({channel: 'custom_lp', countryInput: 'HR', requires: {tax: true}}));

		expect(failure.code).toBe('tax_configuration_unverified');
		expect(failure.origin).toBe('configuration');
	});

	it('passes the tax requirement where a rate is confirmed', async () => {
		const outcome = await resolve({channel: 'shopify_rs', countryInput: 'RS', requires: {tax: true}});
		expect(resolved(outcome).vatRateBp).toBe(2000);
	});

	it('reports the availability policy and never looks at stock', async () => {
		// Accepting orders Noro cannot ship is deliberate. The resolver reports the policy and
		// has no inventory dependency to consult, so an out-of-stock product cannot make a
		// market ineligible.
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'})).availabilityPolicy).toBe(
			'accept_without_stock',
		);
	});
});

// ── OMS route ────────────────────────────────────────────────────────────────────

describe('OMS route resolution is metadata only', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('returns a manual route as valid routing that code may not dispatch', async () => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));

		expect(resolution.omsRoute).toMatchObject({
			provider: 'trackify',
			providerAccount: 'trackify_hr',
			fulfilmentType: 'cod_delivery',
			integrationStatus: 'manual',
		});
		// The distinction the business runs on: the route exists and is correct, and a person
		// works it. Resolution succeeding is what puts the order in front of that person.
		expect(isDispatchable(resolution.omsRoute!)).toBe(false);
	});

	it('marks the Serbian TOPOMS route dispatchable without dispatching anything', async () => {
		const fetchSpy = vi.spyOn(globalThis, 'fetch');

		const resolution = resolved(await resolve({channel: 'shopify_rs', countryInput: 'RS'}));

		expect(resolution.omsRoute?.integrationStatus).toBe('automated');
		expect(isDispatchable(resolution.omsRoute!)).toBe(true);
		// Dispatchable is a fact about the route, not an instruction. Nothing left the process.
		expect(fetchSpy).not.toHaveBeenCalled();
	});

	it('names where credentials live and never what they are', async () => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));

		expect(resolution.omsRoute?.credentialsReference).toBe('secret:oms/trackify/hr');
		expect(resolution.omsRoute?.credentialsReference).toMatch(/^(env|secret|vault|n8n):/);
	});

	it('claims no provider capabilities, because none is verified', async () => {
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'})).omsRoute?.capabilities).toEqual({});
	});

	it('picks the lowest-priority enabled route and ignores disabled ones', async () => {
		const many = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [
				membership({
					routes: [
						route({providerAccount: 'trackify_hr_backup', priority: 0, enabled: false}),
						route({providerAccount: 'trackify_hr', priority: 1}),
						route({providerAccount: 'ecomsoft_hr', priority: 2}),
					],
				}),
			]),
		});

		const outcome = await resolveCommercialContext(many, {channel: 'custom_lp', countryInput: 'HR'});
		expect(resolved(outcome).omsRoute?.providerAccount).toBe('trackify_hr');
	});

	it('resolves with a null route by default, because a market may legitimately have none', async () => {
		const unrouted = inMemoryCommercialConfigRepository({HR: snapshot('HR', [membership({routes: []})])});

		const outcome = await resolveCommercialContext(unrouted, {channel: 'custom_lp', countryInput: 'HR'});
		expect(resolved(outcome).omsRoute).toBeNull();
	});

	it('fails when a caller needs a courier and none is enabled', async () => {
		const unrouted = inMemoryCommercialConfigRepository({HR: snapshot('HR', [membership({routes: []})])});

		const outcome = await resolveCommercialContext(unrouted, {
			channel: 'custom_lp',
			countryInput: 'HR',
			requires: {omsRoute: true},
		});
		const failure = failed(outcome);
		expect(failure.code).toBe('oms_route_not_found');
		// Held, not handed to whichever courier serves a neighbouring country.
		expect(failure.origin).toBe('configuration');
	});

	it('fails the courier requirement when every configured route is disabled', async () => {
		const disabled = inMemoryCommercialConfigRepository({
			HR: snapshot('HR', [membership({routes: [route({enabled: false})]})]),
		});

		const outcome = await resolveCommercialContext(disabled, {
			channel: 'custom_lp',
			countryInput: 'HR',
			requires: {omsRoute: true},
		});
		expect(failed(outcome).code).toBe('oms_route_not_found');
	});
});

// ── Failure taxonomy ─────────────────────────────────────────────────────────────

describe('the failure taxonomy', () => {
	it('accounts for every code the owner decisions name', async () => {
		const required = [
			'unknown_country',
			'ambiguous_country',
			'market_not_found',
			'market_not_live',
			'market_country_not_found',
			'market_country_disabled',
			'payment_method_unavailable',
			'price_list_unavailable',
			'tax_configuration_unverified',
			'oms_route_not_found',
			'invalid_channel_context',
			'market_scope_not_established',
			'ambiguous_market_resolution',
		];

		for (const code of required) {
			expect(Object.keys(RESOLUTION_FAILURE_CODES)).toContain(code);
		}
	});

	it('separates a customer-input problem from a Noro configuration problem', async () => {
		const customerInput = Object.entries(RESOLUTION_FAILURE_CODES)
			.filter(([, origin]) => origin === 'customer_input')
			.map(([code]) => code);

		// Only these three can be fixed by reading the submission again. Everything else needs
		// a decision from someone at Noro, and collapsing the two makes the queue useless.
		expect(customerInput.sort()).toEqual(['ambiguous_country', 'payment_method_not_offered', 'unknown_country']);
	});

	it('agrees with its own helpers', () => {
		expect(failureOriginOf('unknown_country')).toBe('customer_input');
		expect(failureOriginOf('market_not_live')).toBe('configuration');
		expect(isConfigurationFailure('market_not_live')).toBe(true);
		expect(isConfigurationFailure('unknown_country')).toBe(false);
	});

	it('throws a typed error from the asserting form', async () => {
		await expect(requireCommercialContext(repository, {channel: 'custom_lp', countryInput: 'Narnia'})).rejects.toThrow(
			CommercialResolutionError,
		);

		try {
			await requireCommercialContext(repository, {channel: 'custom_lp', countryInput: 'Narnia'});
			expect.unreachable('should have thrown');
		} catch (error) {
			// The code and the diagnostics travel with the exception, so a caller that chose
			// the throwing form still has everything the outcome form would have given it.
			expect(error).toBeInstanceOf(CommercialResolutionError);
			const failure = error as CommercialResolutionError;
			expect(failure.code).toBe('unknown_country');
			expect(failure.origin).toBe('customer_input');
			expect(failure.diagnostics.resolutionResult).toBe('failed');
		}
	});

	it('returns the resolution from the asserting form on success', async () => {
		const resolution = await requireCommercialContext(repository, {channel: 'custom_lp', countryInput: 'HR'});
		expect(resolution.marketCode).toBe('BALKAN_COD');
	});
});

// ── Diagnostics ──────────────────────────────────────────────────────────────────

describe('diagnostics', () => {
	it('describes a successful resolution in loggable fields', async () => {
		const outcome = await resolve({channel: 'custom_lp', countryInput: 'Hrvatska'});

		expect(outcome.diagnostics).toEqual({
			channel: 'custom_lp',
			resolutionResult: 'resolved',
			failureCode: null,
			countryIso2: 'HR',
			marketCode: 'BALKAN_COD',
			marketCountryId: '20000000-0000-0000-0000-000000000024',
			paymentMethod: 'cod',
			omsProvider: 'trackify',
			omsProviderAccount: 'trackify_hr',
			marketSource: 'channel_country',
			marketScope: ['RS', 'BALKAN_COD'],
			candidateMarketCodes: ['BALKAN_COD'],
			domainOriginTrusted: false,
			domainOriginHonoured: false,
			marketHintMismatch: false,
		});
	});

	it('describes a failure too, since a failure is what needs debugging', async () => {
		const outcome = await resolve({channel: 'global_store', countryInput: 'DE', trustedMarketScope: ['EU']});

		expect(outcome.diagnostics.resolutionResult).toBe('failed');
		expect(outcome.diagnostics.failureCode).toBe('market_not_live');
		expect(outcome.diagnostics.channel).toBe('global_store');
		// The country got as far as normalising, so it is reported; nothing after it did.
		expect(outcome.diagnostics.countryIso2).toBe('DE');
		expect(outcome.diagnostics.marketCountryId).toBeNull();
		// The scope and where it came from are what explain the refusal.
		expect(outcome.diagnostics.marketScope).toEqual(['EU']);
		expect(outcome.diagnostics.marketSource).toBe('trusted_market_scope');
	});

	it('carries no personal data and no credential', async () => {
		const outcome = await resolve({
			channel: 'custom_lp',
			countryInput: 'Hrvatska',
			reportedDomainOrigin: 'drops.noro.rs',
		});

		const serialised = JSON.stringify(outcome.diagnostics);
		// The whole object is logged verbatim, so it must hold identifiers and codes only.
		for (const forbidden of ['secret:', 'env:', 'vault:', 'n8n:', 'Hrvatska', 'drops.noro.rs']) {
			expect(serialised).not.toContain(forbidden);
		}
	});

	it('reports the channel even when the channel is what was wrong', async () => {
		const outcome = await resolve({channel: 'nope'});

		expect(outcome.diagnostics.channel).toBe('nope');
		expect(outcome.diagnostics.failureCode).toBe('invalid_channel_context');
	});
});
