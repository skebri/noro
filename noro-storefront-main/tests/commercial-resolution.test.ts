import {eq, sql} from 'drizzle-orm';
import {afterAll, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest';

import type {CommercialContextInput, CommercialResolutionOutcome} from '@/modules/commerce';
import {isDispatchable, resolveCommercialContext} from '@/modules/commerce';
// Imported by its own path rather than from the barrel: the adapter needs Drizzle's `sql`
// tag, and `@/modules/commerce` is kept free of it so client bundles cannot inherit it.
import {postgresCommercialConfigRepository} from '@/modules/commerce/postgres-repository';
import {countries, marketCountries, marketCountryPaymentMethods, markets} from '@/server/db/schema';

import {seedMarkets} from '../scripts/seed-markets';
import {createTestDatabase, type TestDatabase, truncateAll} from './support/database';

/**
 * Commercial resolution over the real schema, the real migrations and the real seed.
 *
 * `src/modules/commerce/resolution.test.ts` proves the *decisions* against fixtures. This
 * suite proves the other half: that the Postgres repository produces a snapshot the
 * resolver reads the same way, and that the configuration actually seeded into Postgres
 * resolves to the operation §7 of the owner decisions describes.
 *
 * The failure it exists to catch is a repository that quietly disagrees with the fixtures —
 * a `char(3)` currency arriving space-padded, `vat_rate_bp` arriving as the string `'2000'`,
 * an aggregated payment-method array arriving in the wrong order, a null VAT arriving as
 * `0`. Every one of those passes a fixture test and misprices a real order.
 *
 * Nothing here dispatches anything. `fetch` is stubbed for the whole suite and asserted
 * never to have been called.
 */

let db: TestDatabase;
let repository: ReturnType<typeof postgresCommercialConfigRepository>;
let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
	db = await createTestDatabase();
	repository = postgresCommercialConfigRepository(db);
	// Any provider call at all is a failure of this phase, so make one impossible rather
	// than merely unobserved.
	fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
		throw new Error('Commercial resolution must not perform network I/O.');
	});
});

beforeEach(async () => {
	await truncateAll(db);
	await seedMarkets(db);
});

afterAll(async () => {
	expect(fetchSpy).not.toHaveBeenCalled();
	vi.restoreAllMocks();
	await db.$close();
});

function resolve(input: Partial<CommercialContextInput> & Pick<CommercialContextInput, 'channel'>) {
	return resolveCommercialContext(repository, {countryInput: 'HR', ...input});
}

function resolved(outcome: CommercialResolutionOutcome) {
	if (outcome.outcome === 'failed') {
		throw new Error(`Expected resolution to succeed, got ${outcome.failure.code}: ${outcome.failure.detail}`);
	}
	return outcome.resolution;
}

function failed(outcome: CommercialResolutionOutcome) {
	if (outcome.outcome === 'resolved') {
		throw new Error(`Expected resolution to fail, got market ${outcome.resolution.marketCode}`);
	}
	return outcome.failure;
}

// ── The verified live operation ──────────────────────────────────────────────────

describe('the operation Noro runs today, resolved from Postgres', () => {
	it('resolves Serbia to the Serbian market, dinars, cash and TOPOMS', async () => {
		const resolution = resolved(await resolve({channel: 'shopify_rs', countryInput: 'Srbija'}));

		expect(resolution.marketCode).toBe('RS');
		expect(resolution.currency).toBe('RSD');
		expect(resolution.currencyExponent).toBe(2);
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.vatRateBp).toBe(2000);
		expect(resolution.availabilityPolicy).toBe('accept_without_stock');
		expect(resolution.omsRoute).toMatchObject({
			provider: 'topoms',
			providerAccount: 'topoms_rs',
			fulfilmentType: 'cod_delivery',
			integrationStatus: 'automated',
		});
	});

	it.each([
		['Bosna i Hercegovina', 'BA', 'BAM', 'ecomsoft', 'ecomsoft_ba'],
		['Crna Gora', 'ME', 'EUR', 'trackify', 'trackify_cg'],
		['Severna Makedonija', 'MK', 'MKD', 'trackify', 'trackify_mk'],
		['Hrvatska', 'HR', 'EUR', 'trackify', 'trackify_hr'],
	])(
		'resolves %s to the Balkan market in %s through %s',
		async (input, iso2, currency, provider, account) => {
			const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: input}));

			expect(resolution.marketCode).toBe('BALKAN_COD');
			expect(resolution.countryIso2).toBe(iso2);
			expect(resolution.currency).toBe(currency);
			expect(resolution.paymentMethod).toBe('cod');
			expect(resolution.omsRoute).toMatchObject({provider, providerAccount: account});
			// Every Balkan route is worked by a person today. Resolution succeeding is what
			// puts the order in front of them.
			expect(isDispatchable(resolution.omsRoute!)).toBe(false);
		},
	);

	it.each([
		['BA', 'BAM', 'ecomsoft', 'ecomsoft_ba'],
		['ME', 'EUR', 'trackify', 'trackify_cg'],
		['MK', 'MKD', 'trackify', 'trackify_mk'],
		['HR', 'EUR', 'trackify', 'trackify_hr'],
	])('resolves %s from the European Shopify store to the Balkan market', async (iso2, currency, provider, account) => {
		// The correction, against the real seed. `noro.eu` sells these four countries through
		// the live cash-on-delivery operation, so its channel resolves that market and not the
		// card market its name suggests.
		const resolution = resolved(await resolve({channel: 'shopify_eu', countryInput: iso2}));

		expect(resolution.marketCode).toBe('BALKAN_COD');
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.currency).toBe(currency);
		expect(resolution.omsRoute).toMatchObject({provider, providerAccount: account});
		expect(resolution.vatRateBp).toBeNull();
	});

	it('resolves the informal codes the business actually writes', async () => {
		// `CG` is what Trackify's Montenegro account is called; `BIH` is what everyone types.
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'CG'})).omsRoute?.providerAccount).toBe(
			'trackify_cg',
		);
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'BIH'})).omsRoute?.providerAccount).toBe(
			'ecomsoft_ba',
		);
	});

	it('returns identifiers that are really the seeded rows', async () => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));

		const [expected] = await db
			.select({
				marketCountryId: marketCountries.id,
				marketId: markets.id,
				countryId: countries.id,
			})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'BALKAN_COD' and ${countries.iso2} = 'HR'`);

		expect(resolution.marketCountryId).toBe(expected!.marketCountryId);
		expect(resolution.marketId).toBe(expected!.marketId);
		expect(resolution.countryId).toBe(expected!.countryId);
	});
});

// ── Croatia against the real schema ──────────────────────────────────────────────

describe('Croatia, against one country row and two memberships', () => {
	it('resolves the Balkan market while the card membership sits alongside it', async () => {
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));
		expect(resolution.marketCode).toBe('BALKAN_COD');

		// Both memberships are in the database, against exactly one Croatia.
		const memberships = await db
			.select({code: markets.code})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(eq(countries.iso2, 'HR'));
		expect(memberships.map(m => m.code).sort()).toEqual(['BALKAN_COD', 'EU']);
		expect(await db.select().from(countries).where(eq(countries.iso2, 'HR'))).toHaveLength(1);
	});

	it('never resolves the card market for an ordinary Balkan order, whatever the payload says', async () => {
		const attempts = await Promise.all([
			resolve({channel: 'custom_lp', marketHint: 'EU'}),
			resolve({channel: 'custom_lp', reportedDomainOrigin: 'noro.eu'}),
			resolve({channel: 'custom_lp', requestedPaymentMethod: 'cod', marketHint: 'EU'}),
			resolve({channel: 'custom_lp', countryInput: 'Croatia', marketHint: 'EU'}),
		]);

		for (const attempt of attempts) {
			expect(resolved(attempt).marketCode).toBe('BALKAN_COD');
		}
	});

	it('gives the two memberships different tax, payment and courier answers', async () => {
		const balkan = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));
		const card = resolved(
			await resolve({channel: 'admin', countryInput: 'HR', explicitMarket: 'EU', allowNonLiveMarkets: true}),
		);

		expect(balkan.countryId).toBe(card.countryId);
		expect(balkan.marketCountryId).not.toBe(card.marketCountryId);
		expect([balkan.vatRateBp, card.vatRateBp]).toEqual([null, 2500]);
		expect([balkan.paymentMethod, card.paymentMethod]).toEqual(['cod', 'card']);
		expect(balkan.omsRoute?.providerAccount).toBe('trackify_hr');
		// The card market has no courier, and none was invented for it.
		expect(card.omsRoute).toBeNull();
	});
});

// ── The planned market ───────────────────────────────────────────────────────────

describe('the European market is configuration, not a business', () => {
	it('is unreachable from every public channel, for a different reason in each case', async () => {
		// `shopify_eu` does not sell to Germany at all — the Balkan operation has no German
		// membership. The channel's name is not evidence that it does.
		expect(failed(await resolve({channel: 'shopify_eu', countryInput: 'Deutschland'})).code).toBe('market_not_found');
		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'Deutschland'})).code).toBe('market_not_found');

		// `global_store` could sell there one day, and has no server-owned commercial context
		// saying it may.
		expect(failed(await resolve({channel: 'global_store', countryInput: 'Deutschland'})).code).toBe(
			'market_scope_not_established',
		);

		// And with the widest scope the server could give it, the market itself is still closed.
		const scoped = failed(
			await resolve({channel: 'global_store', countryInput: 'Deutschland', trustedMarketScope: ['EU']}),
		);
		expect(scoped.code).toBe('market_not_live');
		expect(scoped.origin).toBe('configuration');
	});

	it('stays closed for Croatia however the request is dressed up', async () => {
		// Croatia is the case that matters: she is a live member of the Balkan operation and a
		// planned member of the card market, so every one of these has a plausible-looking
		// route to the wrong answer.
		for (const attempt of await Promise.all([
			resolve({channel: 'shopify_eu', countryInput: 'HR', marketHint: 'EU'}),
			resolve({channel: 'shopify_eu', countryInput: 'HR', reportedDomainOrigin: 'noro.eu'}),
			resolve({channel: 'shopify_eu', countryInput: 'Hrvatska', requestedPaymentMethod: 'cod', marketHint: 'EU'}),
			resolve({channel: 'custom_lp', countryInput: 'HR', reportedDomainOrigin: 'https://www.noro.eu/lander'}),
		])) {
			expect(resolved(attempt).marketCode).toBe('BALKAN_COD');
		}

		// The two channels that reach EU at all cannot ask for it.
		expect(failed(await resolve({channel: 'shopify_eu', countryInput: 'HR', explicitMarket: 'EU'})).code).toBe(
			'invalid_channel_context',
		);
		expect(failed(await resolve({channel: 'global_store', countryInput: 'HR', explicitMarket: 'EU'})).code).toBe(
			'invalid_channel_context',
		);
	});

	it('is seeded as planned, which is why', async () => {
		const [eu] = await db.select({status: markets.commercialStatus}).from(markets).where(eq(markets.code, 'EU'));
		expect(eu?.status).toBe('planned');
	});

	it('resolves for an administrator who asks for it explicitly, and only then', async () => {
		const resolution = resolved(
			await resolve({channel: 'admin', countryInput: 'DE', explicitMarket: 'EU', allowNonLiveMarkets: true}),
		);

		expect(resolution.marketCode).toBe('EU');
		expect(resolution.commercialStatus).toBe('planned');
		expect(resolution.vatRateBp).toBe(1900);
		expect(resolution.paymentMethod).toBe('card');
		expect(resolution.omsRoute).toBeNull();
	});

	it('leaves Slovenia unreachable from a Balkan landing page', async () => {
		// SI is seeded into the card market only. §14 classifies that as future, and the
		// resolver treats it as such rather than quietly selling there.
		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'Slovenija'})).code).toBe('market_not_found');
	});
});

// ── Repository fidelity ──────────────────────────────────────────────────────────

describe('the snapshot the repository returns', () => {
	it('loads a country, its memberships, payment methods and routes in one read', async () => {
		const snapshot = await repository.loadCountryCommercialConfig('HR');

		expect(snapshot).not.toBeNull();
		expect(snapshot!.countryIso2).toBe('HR');
		expect(snapshot!.countryIsActive).toBe(true);
		expect(snapshot!.memberships.map(m => m.marketCode).sort()).toEqual(['BALKAN_COD', 'EU']);

		const balkan = snapshot!.memberships.find(m => m.marketCode === 'BALKAN_COD')!;
		expect(balkan.paymentMethods).toEqual([{method: 'cod', isDefault: true, displayOrder: 0}]);
		expect(balkan.routes).toHaveLength(1);
		expect(balkan.routes[0]).toMatchObject({providerAccount: 'trackify_hr', enabled: true, priority: 0});
	});

	it('returns typed numbers rather than strings from the driver', async () => {
		// `vat_rate_bp` as `'2000'` would pass every `toBeTruthy` and fail every arithmetic.
		const snapshot = await repository.loadCountryCommercialConfig('RS');
		const rs = snapshot!.memberships[0]!;

		expect(typeof rs.vatRateBp).toBe('number');
		expect(rs.vatRateBp).toBe(2000);
		expect(typeof rs.currencyExponent).toBe('number');
		expect(typeof rs.isEnabled).toBe('boolean');
		expect(typeof rs.routes[0]!.priority).toBe('number');
		expect(typeof rs.routes[0]!.enabled).toBe('boolean');
	});

	it('returns a currency of exactly three characters, unpadded', async () => {
		// `char(3)` is fixed width. A padded `'EUR '` reaching money formatting shows up as a
		// rendering artefact rather than an error.
		for (const iso2 of ['RS', 'BA', 'ME', 'MK', 'HR']) {
			const snapshot = await repository.loadCountryCommercialConfig(iso2);
			for (const membership of snapshot!.memberships) {
				expect(membership.currency).toHaveLength(3);
				expect(membership.currency).toBe(membership.currency.trim());
			}
		}
	});

	it('preserves a null VAT rate as null', async () => {
		const snapshot = await repository.loadCountryCommercialConfig('BA');
		const balkan = snapshot!.memberships.find(m => m.marketCode === 'BALKAN_COD')!;

		expect(balkan.vatRateBp).toBeNull();
		expect(balkan.vatRateBp).not.toBe(0);
	});

	it('returns an empty capability object rather than null', async () => {
		const snapshot = await repository.loadCountryCommercialConfig('HR');
		const balkan = snapshot!.memberships.find(m => m.marketCode === 'BALKAN_COD')!;

		expect(balkan.routes[0]!.capabilities).toEqual({});
		expect(balkan.routes[0]!.configuration).toEqual({});
	});

	it('returns an empty route list for a membership with no courier', async () => {
		const snapshot = await repository.loadCountryCommercialConfig('DE');
		expect(snapshot!.memberships[0]!.routes).toEqual([]);
	});

	it('returns null for a country the commerce database has never heard of', async () => {
		// `BG` normalises — it is in KNOWN_COUNTRIES — and no market references it, so it is
		// not seeded. The distinction between "unreadable" and "unserved" survives the trip.
		expect(await repository.loadCountryCommercialConfig('BG')).toBeNull();
	});

	it('returns a country with no memberships as a country with no memberships', async () => {
		// Not the same as null. The country exists geographically and nothing sells there.
		await db.delete(marketCountries).where(
			sql`${marketCountries.countryId} = (select id from countries where iso2 = 'IE')`,
		);

		const snapshot = await repository.loadCountryCommercialConfig('IE');
		expect(snapshot).not.toBeNull();
		expect(snapshot!.countryIso2).toBe('IE');
		expect(snapshot!.memberships).toEqual([]);

		const outcome = await resolveCommercialContext(repository, {channel: 'admin', countryInput: 'Ireland'});
		expect(failed(outcome).code).toBe('market_not_found');
	});

	it('orders payment methods by display order, as configured', async () => {
		const [membership] = await db
			.select({id: marketCountries.id})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'BALKAN_COD' and ${countries.iso2} = 'HR'`);

		// A second method, deliberately later in display order and not the default.
		await db
			.insert(marketCountryPaymentMethods)
			.values({marketCountryId: membership!.id, paymentMethod: 'card', isDefault: false, displayOrder: 5});

		const snapshot = await repository.loadCountryCommercialConfig('HR');
		const balkan = snapshot!.memberships.find(m => m.marketCode === 'BALKAN_COD')!;
		expect(balkan.paymentMethods.map(p => p.method)).toEqual(['cod', 'card']);

		// And the nominated default still wins over display order.
		const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'}));
		expect(resolution.paymentMethod).toBe('cod');
		expect(resolution.offeredPaymentMethods).toEqual(['cod', 'card']);
	});
});

// ── Configuration failures against real rows ─────────────────────────────────────

describe('configuration failures, against rows that really exist', () => {
	async function balkanCroatiaId(): Promise<string> {
		const [row] = await db
			.select({id: marketCountries.id})
			.from(marketCountries)
			.innerJoin(markets, eq(marketCountries.marketId, markets.id))
			.innerJoin(countries, eq(marketCountries.countryId, countries.id))
			.where(sql`${markets.code} = 'BALKAN_COD' and ${countries.iso2} = 'HR'`);
		return row!.id;
	}

	it('refuses a disabled membership', async () => {
		await db.update(marketCountries).set({isEnabled: false}).where(eq(marketCountries.id, await balkanCroatiaId()));

		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'HR'})).code).toBe('market_country_disabled');
	});

	it('refuses a suspended membership', async () => {
		await db
			.update(marketCountries)
			.set({commercialStatus: 'suspended'})
			.where(eq(marketCountries.id, await balkanCroatiaId()));

		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'HR'})).code).toBe('market_not_live');
	});

	it('refuses a suspended market even where the membership is still live', async () => {
		await db.update(markets).set({commercialStatus: 'suspended'}).where(eq(markets.code, 'BALKAN_COD'));

		expect(failed(await resolve({channel: 'custom_lp', countryInput: 'HR'})).code).toBe('market_not_live');
	});

	it('refuses a membership left with no payment method, rather than assuming cash', async () => {
		await db
			.delete(marketCountryPaymentMethods)
			.where(eq(marketCountryPaymentMethods.marketCountryId, await balkanCroatiaId()));

		const failure = failed(await resolve({channel: 'custom_lp', countryInput: 'HR'}));
		expect(failure.code).toBe('payment_method_unavailable');
		expect(failure.origin).toBe('configuration');
	});

	it('holds an order when the courier row is removed and a courier is required', async () => {
		await db.execute(sql`delete from oms_routes where market_country_id = ${await balkanCroatiaId()}`);

		const outcome = await resolve({channel: 'custom_lp', countryInput: 'HR', requires: {omsRoute: true}});
		expect(failed(outcome).code).toBe('oms_route_not_found');

		// Without the requirement it still resolves, with a null route — the order is
		// commercially accepted and simply not routable yet.
		expect(resolved(await resolve({channel: 'custom_lp', countryInput: 'HR'})).omsRoute).toBeNull();
	});

	it('keeps every Balkan price list unresolved, because pricing is still the CRM\u2019s', async () => {
		for (const country of ['BA', 'ME', 'MK', 'HR']) {
			const resolution = resolved(await resolve({channel: 'custom_lp', countryInput: country}));
			expect(resolution.priceList).toBeNull();

			const failure = failed(await resolve({channel: 'custom_lp', countryInput: country, requires: {pricing: true}}));
			expect(failure.code).toBe('price_list_unavailable');
		}
	});

	it('keeps every Balkan VAT treatment unverified', async () => {
		for (const country of ['BA', 'ME', 'MK', 'HR']) {
			expect(resolved(await resolve({channel: 'custom_lp', countryInput: country})).vatRateBp).toBeNull();
			expect(failed(await resolve({channel: 'custom_lp', countryInput: country, requires: {tax: true}})).code).toBe(
				'tax_configuration_unverified',
			);
		}
	});
});

// ── Nothing was dispatched ───────────────────────────────────────────────────────

describe('no OMS was called', () => {
	it('exposes a credentials pointer and never a credential', async () => {
		for (const country of ['RS', 'BA', 'ME', 'MK', 'HR']) {
			const channel = country === 'RS' ? 'shopify_rs' : 'custom_lp';
			const resolution = resolved(await resolve({channel, countryInput: country}));

			expect(resolution.omsRoute?.credentialsReference).toMatch(/^(env|secret|vault|n8n):/);
		}
	});

	it('resolves every live membership without touching the network', async () => {
		for (const [channel, country] of [
			['shopify_rs', 'RS'],
			['custom_lp', 'RS'],
			['custom_lp', 'BA'],
			['custom_lp', 'ME'],
			['custom_lp', 'MK'],
			['custom_lp', 'HR'],
			['shopify_eu', 'BA'],
			['shopify_eu', 'ME'],
			['shopify_eu', 'MK'],
			['shopify_eu', 'HR'],
		] as const) {
			resolved(await resolve({channel, countryInput: country}));
		}

		// The suite-wide stub throws on any call, so reaching here is the assertion. Checking
		// the spy as well makes the intent explicit rather than incidental.
		expect(fetchSpy).not.toHaveBeenCalled();
	});
});
