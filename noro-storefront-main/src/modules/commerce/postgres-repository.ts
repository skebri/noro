import type {SQL} from 'drizzle-orm';
import {sql} from 'drizzle-orm';

import type {
	AvailabilityPolicy,
	CommercialMarketCode,
	MarketCommercialStatus,
	PaymentMethod,
} from '@/modules/markets';

import type {
	CommercialConfigRepository,
	CountryCommercialSnapshot,
	MarketCountrySnapshot,
	PaymentMethodConfiguration,
} from './repository';
import type {FulfilmentType, OMSIntegrationStatus, OMSRouteCandidate} from './routing';

/**
 * The Postgres implementation of the commercial configuration boundary.
 *
 * **One statement.** §16 of the owner decisions asks that resolution not combine
 * configuration from different logical moments, and a single `SELECT` is the strongest
 * available guarantee of that: one statement is one MVCC snapshot, with no isolation level
 * to configure and no transaction for a caller to forget to open. Three separate queries
 * under the default READ COMMITTED would each see their own snapshot, so a seed run landing
 * between them could pair a membership with another membership's payment methods — rare,
 * silent, and exactly the class of bug that is never reproduced.
 *
 * The two child collections come back as aggregated JSON rather than as joined rows,
 * because joining a membership to its payment methods *and* its routes multiplies them
 * into a cartesian product that the caller then has to de-duplicate. Aggregating in the
 * database keeps the row count equal to the membership count and keeps the de-duplication
 * out of TypeScript.
 *
 * Written as raw SQL rather than Drizzle's query builder for the aggregation: `json_agg`
 * with a per-aggregate `ORDER BY` inside a correlated subquery has no clean builder
 * expression, and a hand-written statement that reads like the shape it returns is easier
 * to verify than a builder chain that compiles to something nobody has looked at.
 *
 * **No credentials are read.** The statement selects `credentials_reference`, which is a
 * pointer into secret storage and never a secret — the database refuses to store anything
 * else in that column. Nothing here resolves the pointer, reads an environment variable or
 * contacts a provider.
 */

/**
 * The minimum this repository needs from a database handle.
 *
 * Structural rather than Drizzle's concrete database type, and deliberately so: production
 * runs node-postgres against Neon while `tests/commercial-resolution.test.ts` runs PGlite,
 * and the two have different driver generics. Naming only `execute` keeps one
 * implementation covering both, so the code the tests exercise is the code that runs.
 */
export type CommercialConfigDatabase = {
	execute(query: SQL): Promise<unknown>;
};

/** Shape of one row of the snapshot query. `mc`/`m` columns are null for a country no market sells into. */
type SnapshotRow = {
	country_id: string;
	country_iso2: string;
	country_is_active: boolean;
	market_country_id: string | null;
	is_enabled: boolean | null;
	is_default: boolean | null;
	currency: string | null;
	currency_exponent: number | null;
	vat_rate_bp: number | null;
	price_list_ref: string | null;
	availability_policy: AvailabilityPolicy | null;
	membership_commercial_status: MarketCommercialStatus | null;
	market_id: string | null;
	market_code: string | null;
	market_commercial_status: MarketCommercialStatus | null;
	default_price_list_ref: string | null;
	payment_methods: RawPaymentMethod[] | null;
	routes: RawRoute[] | null;
};

type RawPaymentMethod = {method: PaymentMethod; isDefault: boolean; displayOrder: number};

type RawRoute = {
	provider: string;
	providerAccount: string;
	fulfilmentType: FulfilmentType;
	priority: number;
	enabled: boolean;
	integrationStatus: OMSIntegrationStatus;
	credentialsReference: string;
	capabilities: Record<string, unknown> | null;
	configuration: Record<string, unknown> | null;
};

/**
 * Country, memberships, payment methods and routes, as of one snapshot.
 *
 * `LEFT JOIN` from `countries` on purpose: a country that exists geographically but that
 * no market sells into must come back as a row with a null membership rather than as no
 * rows at all, so the resolver can tell "Noro does not know this country" from "no market
 * sells there". Those have different remedies.
 */
function snapshotQuery(countryIso2: string): SQL {
	return sql`
		select
			c.id                        as country_id,
			c.iso2                      as country_iso2,
			c.is_active                 as country_is_active,
			mc.id                       as market_country_id,
			mc.is_enabled               as is_enabled,
			mc.is_default               as is_default,
			mc.currency                 as currency,
			mc.currency_exponent        as currency_exponent,
			mc.vat_rate_bp              as vat_rate_bp,
			mc.price_list_ref           as price_list_ref,
			mc.availability_policy      as availability_policy,
			mc.commercial_status        as membership_commercial_status,
			m.id                        as market_id,
			m.code                      as market_code,
			m.commercial_status         as market_commercial_status,
			m.default_price_list_ref    as default_price_list_ref,
			(
				select coalesce(
					json_agg(
						json_build_object(
							'method',       pm.payment_method,
							'isDefault',    pm.is_default,
							'displayOrder', pm.display_order
						)
						order by pm.display_order, pm.payment_method
					),
					'[]'::json
				)
				from market_country_payment_methods pm
				where pm.market_country_id = mc.id
			) as payment_methods,
			(
				select coalesce(
					json_agg(
						json_build_object(
							'provider',             r.provider,
							'providerAccount',      r.provider_account,
							'fulfilmentType',       r.fulfilment_type,
							'priority',             r.priority,
							'enabled',              r.is_enabled,
							'integrationStatus',    r.integration_status,
							'credentialsReference', r.credentials_reference,
							'capabilities',         r.capabilities,
							'configuration',        r.configuration
						)
						order by r.priority, r.provider_account
					),
					'[]'::json
				)
				from oms_routes r
				where r.market_country_id = mc.id
			) as routes
		from countries c
		left join market_countries mc on mc.country_id = c.id
		left join markets m on m.id = mc.market_id
		where c.iso2 = ${countryIso2}
		order by m.code
	`;
}

/**
 * Unwraps a driver result to rows.
 *
 * node-postgres returns `{rows}` and PGlite returns an array, and this repository is
 * written once for both. The alternative — a driver-specific repository each — means the
 * one the tests cover is not the one production runs.
 */
function rowsOf(result: unknown): SnapshotRow[] {
	if (Array.isArray(result)) return result as SnapshotRow[];
	if (typeof result === 'object' && result !== null && 'rows' in result) {
		return (result as {rows: SnapshotRow[]}).rows;
	}
	return [];
}

function toRoute(raw: RawRoute): OMSRouteCandidate {
	return {
		provider: raw.provider,
		providerAccount: raw.providerAccount,
		fulfilmentType: raw.fulfilmentType,
		priority: raw.priority,
		enabled: raw.enabled,
		integrationStatus: raw.integrationStatus,
		credentialsReference: raw.credentialsReference,
		capabilities: raw.capabilities ?? {},
		configuration: raw.configuration ?? {},
	};
}

function toMembership(row: SnapshotRow): MarketCountrySnapshot | null {
	// A country with no memberships produces one all-null row from the left join. Every
	// column below is NOT NULL in the schema, so a null here means "no membership" and
	// never "a membership missing a currency".
	if (
		row.market_country_id === null ||
		row.market_id === null ||
		row.market_code === null ||
		row.currency === null ||
		row.currency_exponent === null ||
		row.availability_policy === null ||
		row.membership_commercial_status === null ||
		row.market_commercial_status === null ||
		row.is_enabled === null ||
		row.is_default === null
	) {
		return null;
	}

	const paymentMethods: PaymentMethodConfiguration[] = (row.payment_methods ?? []).map(entry => ({
		method: entry.method,
		isDefault: entry.isDefault,
		displayOrder: entry.displayOrder,
	}));

	return {
		marketCountryId: row.market_country_id,
		marketId: row.market_id,
		marketCode: row.market_code as CommercialMarketCode,
		marketCommercialStatus: row.market_commercial_status,
		marketDefaultPriceListRef: row.default_price_list_ref,
		isEnabled: row.is_enabled,
		isDefault: row.is_default,
		// `char(3)` is fixed width, so a currency arrives exactly three characters — but a
		// trim costs nothing and a padded currency code reaching money formatting is the kind
		// of bug that shows up as a rendering artefact rather than as an error.
		currency: row.currency.trim(),
		currencyExponent: row.currency_exponent,
		vatRateBp: row.vat_rate_bp,
		priceListRef: row.price_list_ref,
		availabilityPolicy: row.availability_policy,
		commercialStatus: row.membership_commercial_status,
		paymentMethods,
		routes: (row.routes ?? []).map(toRoute),
	};
}

export function postgresCommercialConfigRepository(db: CommercialConfigDatabase): CommercialConfigRepository {
	return {
		async loadCountryCommercialConfig(countryIso2: string): Promise<CountryCommercialSnapshot | null> {
			const rows = rowsOf(await db.execute(snapshotQuery(countryIso2)));

			const first = rows[0];
			if (first === undefined) return null;

			const memberships: MarketCountrySnapshot[] = [];
			for (const row of rows) {
				const membership = toMembership(row);
				if (membership !== null) memberships.push(membership);
			}

			return {
				countryId: first.country_id,
				countryIso2: first.country_iso2.trim(),
				countryIsActive: first.country_is_active,
				memberships,
			};
		},
	};
}
