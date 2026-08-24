import type {
	AvailabilityPolicy,
	CommercialMarketCode,
	CountryCode,
	CurrencyCode,
	KnownCountry,
	MarketCommercialStatus,
	PaymentMethod,
	PriceListRef,
} from '@/modules/markets';

/**
 * Fulfilment routing.
 *
 * Routing answers one question — *which provider account ships this order* — and the
 * owner brief is emphatic about what the answer may not be keyed on. Country alone is
 * not enough: Croatia is served by Trackify HR for the Balkan cash-on-delivery
 * operation and would be served by something else entirely for a Western-Europe card
 * order. The key is therefore the **market membership**, not the country.
 *
 * ```text
 * market_country  →  oms_routes  →  provider / provider account
 * ```
 *
 * Two rules are load-bearing.
 *
 * **No secrets.** A route carries a {@link CredentialsReference} — a pointer into secret
 * storage — and never an API key. §6 of the owner decisions is explicit, and the
 * `oms_routes` table described in the brief, with its empty API-key column, is the
 * pattern being avoided. The database enforces the scheme with a check constraint so
 * that a pasted key is rejected rather than stored.
 *
 * **No invented capabilities.** Every provider's capability set is empty here.
 * `docs/architecture/09-integration-audit.md` records sixty capability cells across the
 * five providers, all UNKNOWN, and none of them can be resolved by reading this
 * repository. An empty `capabilities` object is the honest representation; a plausible
 * guess would be indistinguishable from verified fact three weeks from now.
 *
 * This module is types, vocabularies, validation and pure selection. It deliberately
 * contains no HTTP client, no provider adapter and no status mapping — see §18 of the
 * owner decisions, which puts those out of scope until provider contracts exist. Note
 * also that every import above is type-only, because `scripts/seed-markets.ts` loads
 * this file in plain Node where the `@/*` alias does not resolve.
 */

// ── Vocabularies ─────────────────────────────────────────────────────────────────

/**
 * Providers named by the business today.
 *
 * `provider` is a text column rather than an enum in the database, deliberately:
 * onboarding a courier should be a row, not a migration, and the brief already implies
 * more accounts than providers. This list is what is *known*, used to validate seed
 * data, not a closed set.
 */
export const OMS_PROVIDERS = ['topoms', 'ecomsoft', 'trackify'] as const;

export type OMSProvider = (typeof OMS_PROVIDERS)[number];

/**
 * What kind of fulfilment a route performs.
 *
 * Two values, both grounded: every current Balkan route collects cash at the door, and
 * a card market would not. No third value is invented — a route type nobody operates
 * is a routing branch nobody has tested.
 */
export const FULFILMENT_TYPES = ['cod_delivery', 'prepaid_delivery'] as const;

export type FulfilmentType = (typeof FULFILMENT_TYPES)[number];

/**
 * How much of a route is automated.
 *
 * The distinction the brief makes and the audit confirms: TOPOMS is an automated
 * integration that works in production, while Bosnia, Montenegro, North Macedonia and
 * Croatia are worked by a human re-typing rows from a spreadsheet. Both are real routes
 * of record, so both are enabled; only one may be dispatched to by code.
 *
 * `planned` is a route that exists as configuration and must not be dispatched to at
 * all.
 */
export const OMS_INTEGRATION_STATUSES = ['automated', 'manual', 'planned'] as const;

export type OMSIntegrationStatus = (typeof OMS_INTEGRATION_STATUSES)[number];

// ── Credentials references ───────────────────────────────────────────────────────

/**
 * Where a route's credentials live. Never the credentials themselves.
 *
 * - `env:` a server environment variable, resolved through `src/server/env.ts`
 * - `secret:` a path in deployment secret storage
 * - `vault:` a path in an external credential manager
 * - `n8n:` a credential n8n owns, for an integration n8n owns end to end
 */
export const CREDENTIALS_REFERENCE_SCHEMES = ['env', 'secret', 'vault', 'n8n'] as const;

export type CredentialsReferenceScheme = (typeof CREDENTIALS_REFERENCE_SCHEMES)[number];

/** `secret:oms/trackify/hr`, `env:OMS_TOPOMS_RS_TOKEN`. */
export type CredentialsReference = string;

/**
 * The same pattern the `oms_routes` check constraint applies.
 *
 * Kept in step with the database on purpose: validating in one place only means either
 * a bad row reaches storage or a good row is rejected after a deploy. The scheme prefix
 * is what makes a raw key structurally impossible to mistake for a reference.
 */
const CREDENTIALS_REFERENCE_PATTERN = new RegExp(
	`^(${CREDENTIALS_REFERENCE_SCHEMES.join('|')}):[A-Za-z0-9_][A-Za-z0-9_./-]{0,190}$`,
);

export function isCredentialsReference(value: unknown): value is CredentialsReference {
	return typeof value === 'string' && CREDENTIALS_REFERENCE_PATTERN.test(value);
}

export class InvalidCredentialsReferenceError extends Error {
	readonly code = 'invalid_credentials_reference';

	/** Which field was wrong — a route, a market, a config key. Never the value. */
	readonly scope: string;

	constructor(scope: string) {
		// The offending value is never interpolated. If someone has pasted an API key
		// into configuration, this message is the one place it would be copied into a log.
		super(
			`${scope} must name where its credentials live, as one of ` +
				`${CREDENTIALS_REFERENCE_SCHEMES.map(s => `${s}:…`).join(', ')}. ` +
				'Credentials themselves belong in secret storage, never in a commerce table.',
		);
		this.name = 'InvalidCredentialsReferenceError';
		// Assigned rather than declared as a constructor parameter property: `npm run db:seed`
		// loads this module through Node's strip-only type removal, which rejects parameter
		// properties outright because they emit code rather than only erasing types.
		this.scope = scope;
	}
}

export function requireCredentialsReference(value: unknown, scope: string): CredentialsReference {
	if (!isCredentialsReference(value)) throw new InvalidCredentialsReferenceError(scope);
	return value;
}

// ── Routes ───────────────────────────────────────────────────────────────────────

/**
 * A route as it is configured, before an order needs one.
 *
 * `priority` orders candidates for the same membership, lowest first. It is unique per
 * enabled route per membership in the database, because two routes tied on priority
 * make "which courier gets this parcel" depend on row order — and a parcel handed to
 * the wrong courier is not recoverable by re-running anything.
 */
export type OMSRouteCandidate = {
	readonly provider: string;
	readonly providerAccount: string;
	readonly fulfilmentType: FulfilmentType;
	readonly priority: number;
	readonly enabled: boolean;
	readonly integrationStatus: OMSIntegrationStatus;
	readonly credentialsReference: CredentialsReference;
	/** Verified provider capabilities. Empty until a provider contract is in hand. */
	readonly capabilities: Readonly<Record<string, unknown>>;
	readonly configuration: Readonly<Record<string, unknown>>;
};

/**
 * Seed shape for `oms_routes`, keyed by the membership it belongs to.
 *
 * Market and country are codes rather than identifiers: the seed resolves them to a
 * `market_countries` row and refuses if the membership does not exist, which is what
 * stops a route being configured for a country a market does not sell into.
 */
export type OMSRouteSeed = {
	readonly market: CommercialMarketCode;
	readonly country: CountryCode;
	readonly provider: OMSProvider;
	readonly providerAccount: string;
	readonly fulfilmentType: FulfilmentType;
	readonly priority: number;
	readonly enabled?: boolean;
	readonly integrationStatus: OMSIntegrationStatus;
	readonly credentialsReference: CredentialsReference;
	readonly capabilities?: Readonly<Record<string, unknown>>;
	readonly configuration?: Readonly<Record<string, unknown>>;
};

/**
 * Current routes of record.
 *
 * Straight from the business brief, and no further. Serbia is automated through TOPOMS;
 * the other four are a person reading a spreadsheet, which is exactly why they are
 * modelled — an unmodelled manual step is invisible in every report.
 *
 * There are **no routes for the card market**. §5 of the owner decisions says not to
 * assume future routing, so the memberships exist with no route and any attempt to
 * dispatch one raises rather than guessing a courier.
 *
 * `capabilities` is `{}` everywhere. See the module note above.
 */
export const OMS_ROUTE_SEED: readonly OMSRouteSeed[] = [
	{
		market: 'RS',
		country: 'RS',
		provider: 'topoms',
		providerAccount: 'topoms_rs',
		fulfilmentType: 'cod_delivery',
		priority: 0,
		integrationStatus: 'automated',
		credentialsReference: 'secret:oms/topoms/rs',
	},
	{
		market: 'BALKAN_COD',
		country: 'BA',
		provider: 'ecomsoft',
		providerAccount: 'ecomsoft_ba',
		fulfilmentType: 'cod_delivery',
		priority: 0,
		integrationStatus: 'manual',
		credentialsReference: 'secret:oms/ecomsoft/ba',
	},
	{
		// Account named for Crna Gora, which is what the business calls it; the country is
		// ISO `ME`. `country.ts` maps both, and this is the row that made that necessary.
		market: 'BALKAN_COD',
		country: 'ME',
		provider: 'trackify',
		providerAccount: 'trackify_cg',
		fulfilmentType: 'cod_delivery',
		priority: 0,
		integrationStatus: 'manual',
		credentialsReference: 'secret:oms/trackify/cg',
	},
	{
		market: 'BALKAN_COD',
		country: 'MK',
		provider: 'trackify',
		providerAccount: 'trackify_mk',
		fulfilmentType: 'cod_delivery',
		priority: 0,
		integrationStatus: 'manual',
		credentialsReference: 'secret:oms/trackify/mk',
	},
	{
		market: 'BALKAN_COD',
		country: 'HR',
		provider: 'trackify',
		providerAccount: 'trackify_hr',
		fulfilmentType: 'cod_delivery',
		priority: 0,
		integrationStatus: 'manual',
		credentialsReference: 'secret:oms/trackify/hr',
	},
];

/**
 * Picks the route for a membership: enabled, lowest priority.
 *
 * Returns null rather than throwing, and null is a routing *decision* — the caller
 * raises an operator exception, the same way an unrecognised country does. An order
 * with no route is held, never dropped and never sent to whichever provider happened
 * to be configured for a neighbouring country.
 *
 * `automated` is not required here. Selection says which account owns the shipment;
 * whether code may dispatch to it is `integrationStatus`, and a manual route selected
 * correctly is what puts the order in front of the person who works it.
 */
export function selectOMSRoute(candidates: readonly OMSRouteCandidate[]): OMSRouteCandidate | null {
	const enabled = candidates.filter(candidate => candidate.enabled);
	if (enabled.length === 0) return null;

	return enabled.reduce((best, candidate) => (candidate.priority < best.priority ? candidate : best));
}

/** True when a route may be dispatched to by code rather than by a person. */
export function isDispatchable(route: OMSRouteCandidate): boolean {
	return route.enabled && route.integrationStatus === 'automated';
}

// ── Commercial resolution ────────────────────────────────────────────────────────

/**
 * What the server decides about an order's commercial context, in one shape.
 *
 * §10 of the owner decisions lists exactly these fields as server-produced, and the
 * point of naming them together is that **a submission provides none of them**. A
 * landing page sends free text and a market hint; everything here is derived from the
 * normalised country, the intake channel and the `market_countries` row that results.
 * `resolveCommercialContext` in `./resolution.ts` is what produces it.
 *
 * `priceList` and `omsRoute` are nullable because both can legitimately be unresolved:
 * pricing still lives in the CRM, and a membership with no configured route is the
 * expected state for the card market today. Nullable and checked beats non-null and
 * fabricated.
 *
 * There is deliberately no `isDispatchable` field. It is a function of `omsRoute` and
 * `isDispatchable` already computes it; storing the answer alongside the input is how the
 * two drift apart.
 */
export type CommercialResolution = {
	readonly countryId: string;
	readonly marketId: string;
	readonly marketCountryId: string;
	readonly marketCode: CommercialMarketCode;
	/** Normalised ISO-3166-1 alpha-2. Never the free text that produced it. */
	readonly countryIso2: KnownCountry;
	readonly currency: CurrencyCode;
	readonly currencyExponent: number;
	/** The one method this order will be paid by. */
	readonly paymentMethod: PaymentMethod;
	/**
	 * Every method the membership offers, in display order.
	 *
	 * Carried because a checkout has to render the choice it is allowed to offer, and
	 * re-reading the membership to find out would be a second query answering a question
	 * this resolution already answered.
	 */
	readonly offeredPaymentMethods: readonly PaymentMethod[];
	/**
	 * VAT in basis points, or null where the membership's tax treatment is unconfirmed.
	 * A consumer must raise rather than substitute zero.
	 */
	readonly vatRateBp: number | null;
	readonly priceList: PriceListRef | null;
	readonly availabilityPolicy: AvailabilityPolicy;
	/**
	 * The membership's lifecycle state.
	 *
	 * Always `live` or `pilot` for a public resolution — the resolver refuses anything else
	 * — so its value carries information only for an internal caller that opted into
	 * resolving planned configuration, which is exactly who needs to know.
	 */
	readonly commercialStatus: MarketCommercialStatus;
	readonly omsRoute: OMSRouteCandidate | null;
};
