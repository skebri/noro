import type {
	AvailabilityPolicy,
	CommercialMarketCode,
	CurrencyCode,
	MarketCommercialStatus,
	PaymentMethod,
	PriceListRef,
} from '@/modules/markets';

import type {OMSRouteCandidate} from './routing';

/**
 * The commercial configuration boundary.
 *
 * This is the first runtime reader of `market_countries`,
 * `market_country_payment_methods` and `oms_routes` — until now those tables were
 * written by the seed and read by nothing. §15 of the owner decisions asks for a clean
 * boundary before that changes, and the reason is worth stating plainly: a resolver with
 * Drizzle calls inlined into its branches can only be tested against a database, so the
 * interesting cases — a membership with no payment method, two live candidate markets for
 * one country, a suspended market — become fixture-construction exercises instead of
 * assertions.
 *
 * With the boundary, `resolveCommercialContext` is a pure function of a snapshot. Its
 * tests build the snapshot directly and run in milliseconds; a second suite runs the same
 * resolver over the Postgres implementation to prove the snapshot is faithful.
 *
 * ## One operation, on purpose
 *
 * There is a single method. §16 asks that resolution not combine configuration from
 * different logical moments, and the cheapest way to guarantee that is to make it
 * impossible to ask twice: the repository returns a country, all of its memberships,
 * their payment methods and their routes in one snapshot. The Postgres implementation
 * satisfies this with one statement, so the snapshot is a single MVCC view without any
 * isolation-level configuration to get wrong.
 */

/** A payment method a membership offers, as configured. */
export type PaymentMethodConfiguration = {
	readonly method: PaymentMethod;
	readonly isDefault: boolean;
	/** Lower sorts first. The repository returns these already ordered. */
	readonly displayOrder: number;
};

/**
 * One country's participation in one market, with everything hanging off it.
 *
 * Flat rather than nested market/country objects because every consumer wants the joined
 * view, and a snapshot that has to be re-assembled by the caller invites the caller to
 * re-assemble it differently each time.
 */
export type MarketCountrySnapshot = {
	readonly marketCountryId: string;

	readonly marketId: string;
	readonly marketCode: CommercialMarketCode;
	/** The market's own lifecycle state, distinct from the membership's. */
	readonly marketCommercialStatus: MarketCommercialStatus;
	/** Inherited when the membership states no price list of its own. */
	readonly marketDefaultPriceListRef: PriceListRef | null;

	readonly isEnabled: boolean;
	readonly isDefault: boolean;
	readonly currency: CurrencyCode;
	readonly currencyExponent: number;
	/** Basis points, or null where the tax treatment is unverified. Never coerce to 0. */
	readonly vatRateBp: number | null;
	readonly priceListRef: PriceListRef | null;
	readonly availabilityPolicy: AvailabilityPolicy;
	readonly commercialStatus: MarketCommercialStatus;

	/** In `display_order`. Empty is a real, invalid state the resolver must report. */
	readonly paymentMethods: readonly PaymentMethodConfiguration[];
	/** In `priority`. Empty for a membership nobody has chosen a courier for. */
	readonly routes: readonly OMSRouteCandidate[];
};

/**
 * A country and every market that sells into it, as of one moment.
 *
 * Croatia's snapshot has one country identity and two memberships. That sentence is what
 * the schema split was for, and this is the shape that carries it into the resolver.
 */
export type CountryCommercialSnapshot = {
	readonly countryId: string;
	readonly countryIso2: string;
	readonly countryIsActive: boolean;
	readonly memberships: readonly MarketCountrySnapshot[];
};

export interface CommercialConfigRepository {
	/**
	 * Loads a country's commercial configuration, or null if the country is not in the
	 * commerce database at all.
	 *
	 * Takes a normalised ISO alpha-2. Normalisation is the resolver's job and happens
	 * before this is called, so the repository never sees free text — which also means it
	 * cannot accidentally become a second place where country aliases are interpreted.
	 */
	loadCountryCommercialConfig(countryIso2: string): Promise<CountryCommercialSnapshot | null>;
}

/**
 * A repository backed by an object literal, for tests.
 *
 * Deliberately dumb: it looks up a key and returns what it was given. It performs no
 * ordering, no filtering and no defaulting, because every one of those would be a second
 * implementation of behaviour the Postgres repository owns, and a test that passes
 * against a helpful fake and fails against Postgres is worse than no test.
 */
export function inMemoryCommercialConfigRepository(
	snapshots: Readonly<Record<string, CountryCommercialSnapshot>>,
): CommercialConfigRepository {
	return {
		loadCountryCommercialConfig(countryIso2: string): Promise<CountryCommercialSnapshot | null> {
			return Promise.resolve(snapshots[countryIso2] ?? null);
		},
	};
}
