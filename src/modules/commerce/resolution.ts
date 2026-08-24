import type {CommercialMarketCode, KnownCountry, MarketCommercialStatus, PaymentMethod} from '@/modules/markets';
import {classifyCountryInput} from '@/modules/markets';

import type {ChannelConfiguration, IntakeChannel} from './channels';
import {channelConfiguration, isIntakeChannel, matchTrustedCommercialDomain} from './channels';
import type {CommercialConfigRepository, MarketCountrySnapshot} from './repository';
import type {CommercialResolution, OMSRouteCandidate} from './routing';
import {selectOMSRoute} from './routing';

/**
 * Commercial resolution.
 *
 * One deterministic server-side function answering one question: *for this trusted Noro
 * intake context and this customer country, which commercial configuration applies?*
 * Currency, VAT, payment method, price list and courier all come out of it, and none of
 * them may be asserted by whoever submitted the order.
 *
 * ## Why country alone cannot answer it
 *
 * Croatia is a member of `BALKAN_COD` — euros, cash at the door, Trackify HR — and of the
 * Western-Europe card market, with a different tax answer and a courier nobody has
 * chosen. `HR → first membership` would resolve one of those two by row order, and the
 * wrong one hands a parcel to a courier that will not collect the cash.
 *
 * So the key is the *pair*: a trusted channel and a normalised country. `custom_lp` may
 * reach `RS` and `BALKAN_COD`; Croatia belongs to exactly one of them; the answer is
 * unambiguous without any per-landing-page configuration. When a channel really can reach
 * two live markets for one country, this function refuses rather than picks — see
 * `ambiguous_market_resolution`.
 *
 * ## Why the channel's name cannot answer it either
 *
 * A channel is not a market, and neither is a hostname. `shopify_eu` is a Shopify store
 * that sells Balkan cash on delivery; `noro.eu` is a hostname whose orders are Bosnian,
 * Montenegrin, Macedonian and Croatian. Selection therefore reads a channel's *market
 * ceiling* — the widest set it could ever reach — and narrows it with server-owned
 * commercial context. Neither the channel's name nor any string in the payload contributes
 * a market. See `./channels.ts`.
 *
 * ## What it never does
 *
 * It does not trust the browser for money, guess a payment method, coerce a null VAT rate
 * to zero, invent a price list, choose a courier by proximity, load a credential, or call
 * a provider. Every one of those has a typed failure instead, and the failure names
 * whether a customer or an operator has to act.
 *
 * The algorithm, its trust model and its failure taxonomy are documented in
 * docs/architecture/10-commercial-resolution.md.
 */

// ── Failure taxonomy ─────────────────────────────────────────────────────────────

/**
 * Who has to do something about a failure.
 *
 * §14 of the owner decisions asks that configuration failures not be collapsed into
 * generic validation errors, and this is the axis that keeps them apart. It decides which
 * queue a failed resolution lands in: `customer_input` means read the address again or
 * phone the customer; `configuration` means a person at Noro has a decision to make and
 * no amount of re-reading the submission will help.
 *
 * Deliberately not the same axis as `ErrorDisposition` in `./status.ts`, which asks
 * whether a *provider* call can be retried. Nothing here is retryable: re-running the
 * same resolution over the same configuration returns the same answer.
 */
export type ResolutionFailureOrigin = 'customer_input' | 'configuration';

/**
 * Every way resolution can fail, and whose problem each one is.
 *
 * The two country failures are the only `customer_input` entries that arrive as text, and
 * they are split because an operator treats them differently: `unknown_country` reads as
 * a typo to correct, `ambiguous_country` says the value is legible and undecidable.
 *
 * `payment_method_unavailable` and `payment_method_not_offered` are likewise split rather
 * than merged. Both mean "no payment method was selected", and the remedies have nothing
 * in common — one is a membership that nobody finished configuring, the other is a client
 * asking for a method this membership does not offer.
 */
export const RESOLUTION_FAILURE_CODES = {
	/** The country text matched no alias. See modules/markets/country.ts. */
	unknown_country: 'customer_input',
	/** The country text is legible and names a place two countries could claim. */
	ambiguous_country: 'customer_input',
	/** A client asked for a payment method this membership does not offer. */
	payment_method_not_offered: 'customer_input',

	/** No market within this channel's scope sells into this country. */
	market_not_found: 'configuration',
	/** A market was selected and is `planned` or `suspended`. Not open for business. */
	market_not_live: 'configuration',
	/** A specific market was named or matched, and it has no membership for this country. */
	market_country_not_found: 'configuration',
	/** The membership exists and is switched off. */
	market_country_disabled: 'configuration',
	/** The membership offers no payment method, or offers several and nominates none. */
	payment_method_unavailable: 'configuration',
	/** The caller requires pricing and no price-list reference is configured. */
	price_list_unavailable: 'configuration',
	/** The caller requires tax and the membership's VAT treatment is unverified. */
	tax_configuration_unverified: 'configuration',
	/** The caller requires a courier and the membership has no enabled route. */
	oms_route_not_found: 'configuration',
	/** The channel is unknown, or used a capability its configuration does not grant. */
	invalid_channel_context: 'configuration',
	/**
	 * The channel needs server-owned commercial context to narrow its market ceiling, and
	 * none was established.
	 *
	 * Distinct from `invalid_channel_context`: the channel is legitimate and the caller used
	 * it correctly. What is missing is configuration — a commercial domain entry for the
	 * entry point, or a market scope the intake boundary should have supplied. The remedy is
	 * a Noro decision about what that entry point is allowed to sell.
	 */
	market_scope_not_established: 'configuration',
	/** Two or more live memberships were in scope. Resolution refuses to pick. */
	ambiguous_market_resolution: 'configuration',
} as const satisfies Record<string, ResolutionFailureOrigin>;

export type ResolutionFailureCode = keyof typeof RESOLUTION_FAILURE_CODES;

export function failureOriginOf(code: ResolutionFailureCode): ResolutionFailureOrigin {
	return RESOLUTION_FAILURE_CODES[code];
}

/** True when a failed resolution needs a Noro decision rather than better customer data. */
export function isConfigurationFailure(code: ResolutionFailureCode): boolean {
	return RESOLUTION_FAILURE_CODES[code] === 'configuration';
}

/**
 * A failure, in the shape the exception queue consumes.
 *
 * `detail` is written for the person who has to fix it and never interpolates untrusted
 * input, because this string reaches logs. The submitted country text stays with the
 * caller, which already has it.
 */
export type ResolutionFailure = {
	readonly code: ResolutionFailureCode;
	readonly origin: ResolutionFailureOrigin;
	readonly detail: string;
};

/**
 * Thrown by {@link requireCommercialContext}, for callers where a failure is exceptional.
 *
 * Most callers should use {@link resolveCommercialContext} and branch on the outcome —
 * a landing-page order for an unserved country is an ordinary business event, not an
 * exception. This exists for internal code paths where the configuration is known to be
 * present and its absence is a bug.
 */
export class CommercialResolutionError extends Error {
	readonly code: ResolutionFailureCode;
	readonly origin: ResolutionFailureOrigin;
	readonly diagnostics: ResolutionDiagnostics;

	constructor(failure: ResolutionFailure, diagnostics: ResolutionDiagnostics) {
		super(`Commercial resolution failed (${failure.code}): ${failure.detail}`);
		this.name = 'CommercialResolutionError';
		this.code = failure.code;
		this.origin = failure.origin;
		this.diagnostics = diagnostics;
	}
}

// ── Input ────────────────────────────────────────────────────────────────────────

/**
 * Which signal narrowed the market scope.
 *
 * Recorded because a misrouted parcel is diagnosed by knowing *why* a market was chosen,
 * not just which one. `channel_country` is the ordinary path for a single-market public
 * channel; `trusted_market_scope` and `trusted_domain` are the two forms of server-owned
 * commercial context, and neither can be produced by a payload.
 */
export type MarketResolutionSource =
	| 'explicit_market'
	| 'trusted_domain'
	| 'trusted_market_scope'
	| 'channel_country';

/**
 * What the caller needs resolution to have produced.
 *
 * All default to false, so ordinary resolution succeeds with a null price list and a null
 * VAT rate — which is the current, honest state of Noro's configuration and must not be an
 * error by default. A caller that is about to compute a total says so, and then a missing
 * price list becomes `price_list_unavailable` instead of a silently free order.
 *
 * This is the mechanism §10 and §11 ask for: the resolver reports what is configured, and
 * the *caller's* needs decide whether a gap is fatal.
 */
export type CommercialRequirements = {
	/** Fail if no price-list reference resolves. */
	readonly pricing?: boolean;
	/** Fail if the membership's VAT rate is null. */
	readonly tax?: boolean;
	/** Fail if no enabled OMS route exists. */
	readonly omsRoute?: boolean;
};

/**
 * Everything resolution takes, grouped by how much it is trusted.
 *
 * The grouping is the security model, so it is expressed in the field names and comments
 * rather than only in documentation. Anything in the untrusted group may narrow the answer
 * or be ignored; none of it can widen the set of markets the channel may reach.
 */
export type CommercialContextInput = {
	// ── Trusted: established by the server, never read from a payload ──────────────

	/**
	 * The intake channel.
	 *
	 * **Trusted by contract.** It must be derived from the credential or endpoint the
	 * request arrived on — not from a field in the body. A public submission that could
	 * name its own channel could name `admin`, and every other guarantee here would be
	 * decoration. The next phase's intake boundary owns establishing it; this function's job
	 * is to honour the market ceiling that comes with it.
	 */
	readonly channel: IntakeChannel | string;

	/**
	 * The commercial markets this request's entry point is permitted to sell.
	 *
	 * **Trusted by contract, and server-produced.** It is not a field of `orderSubmission` —
	 * which is `.strict()`, so a payload carrying `trustedMarketScope` or `allowedMarkets` is
	 * refused at the boundary rather than having the key stripped. The intake boundary
	 * derives it from what it knows about the request: the authenticated channel credential,
	 * the storefront deployment the request arrived at, the operator's own permissions.
	 *
	 * It **narrows** the channel's ceiling and can never widen it, so supplying a market the
	 * channel may not reach adds nothing, and supplying a set that misses the ceiling
	 * entirely is `market_scope_not_established` rather than a silent fallback to the
	 * ceiling.
	 *
	 * This is what makes `global_store` possible without making it unrestricted: one public
	 * channel serving several markets, with the eligible set decided per deployment by the
	 * server instead of by the channel's name.
	 */
	readonly trustedMarketScope?: readonly CommercialMarketCode[] | null;

	// ── Untrusted: free text from the submission ───────────────────────────────────

	/** Raw country text. Normalised here; never interpreted anywhere else. */
	readonly countryInput: unknown;
	/**
	 * The hostname the client says it came from.
	 *
	 * **Untrusted.** `domainOrigin = "noro.eu"` is a string, not proof. It contributes only
	 * by matching the server-owned commercial domain configuration, and even a match is
	 * ignored when it has nothing in common with the scope already permitted — so it can
	 * narrow the answer and never widen it.
	 */
	readonly reportedDomainOrigin?: string | null;
	/**
	 * A payment method the customer chose.
	 *
	 * **Untrusted.** Checked against the membership's configured set; anything else is
	 * `payment_method_not_offered` rather than a silent substitution.
	 */
	readonly requestedPaymentMethod?: unknown;
	/**
	 * The market a source believes it serves.
	 *
	 * **Untrusted, and never load-bearing.** Recorded in diagnostics and compared with the
	 * resolved market so a mismatch is visible, exactly as `orderSubmission.marketHint`
	 * promises. It does not participate in selection: a landing page that guesses wrong
	 * would otherwise route by its own guess, and a hostile one would pick its market.
	 */
	readonly marketHint?: unknown;

	// ── Internal: honoured only where the channel's configuration grants it ────────

	/**
	 * A market stated outright.
	 *
	 * Honoured only for a channel with `mayStateMarketExplicitly`; from a public channel it
	 * is `invalid_channel_context` rather than being quietly dropped, because a caller that
	 * passes it believes it works. Bounded by the channel's ceiling and by any
	 * `trustedMarketScope`, so an internal caller cannot name its way outside either.
	 */
	readonly explicitMarket?: string | null;
	/**
	 * Opt in to resolving a `planned` or `suspended` market.
	 *
	 * Requires *both* this flag and a channel with `mayResolveNonLiveMarkets`. Two
	 * independent conditions, because §8 asks that public resolution never reach a planned
	 * market accidentally, and one flag is one mistake away from being set.
	 */
	readonly allowNonLiveMarkets?: boolean;

	readonly requires?: CommercialRequirements;
};

// ── Diagnostics ──────────────────────────────────────────────────────────────────

/**
 * Structured facts about one resolution, for logging.
 *
 * Deliberately free of personal data and secrets: no name, no address, no phone, no
 * postal code, no credential — not even the raw country text, which is customer-entered
 * and can carry an address fragment. Everything here is an identifier, a code or a
 * boolean, so the whole object is safe to log verbatim.
 *
 * Produced on failure as well as success. A failed resolution is the case someone actually
 * needs to debug, and returning nothing to log about it is how a resolution failure
 * becomes an unexplained missing order.
 */
export type ResolutionDiagnostics = {
	readonly channel: string;
	readonly resolutionResult: 'resolved' | 'failed';
	readonly failureCode: ResolutionFailureCode | null;

	readonly countryIso2: string | null;
	readonly marketCode: string | null;
	readonly marketCountryId: string | null;
	readonly paymentMethod: PaymentMethod | null;
	readonly omsProvider: string | null;
	readonly omsProviderAccount: string | null;

	readonly marketSource: MarketResolutionSource | null;
	/**
	 * The market codes selection was allowed to consider, after trusted narrowing.
	 *
	 * The answer to "why did this channel not see the market I expected". A ceiling of three
	 * markets narrowed to one by a configured domain looks identical in every other field.
	 */
	readonly marketScope: readonly string[];
	/** Live memberships that were in scope. More than one is why resolution can refuse. */
	readonly candidateMarketCodes: readonly string[];
	/** The reported origin matched server-owned commercial domain configuration. */
	readonly domainOriginTrusted: boolean;
	/** That match overlapped the permitted scope and therefore narrowed it. */
	readonly domainOriginHonoured: boolean;
	/** A market hint was supplied and disagrees with the resolved market. */
	readonly marketHintMismatch: boolean;
};

// ── Outcome ──────────────────────────────────────────────────────────────────────

export type CommercialResolutionOutcome =
	| {readonly outcome: 'resolved'; readonly resolution: CommercialResolution; readonly diagnostics: ResolutionDiagnostics}
	| {readonly outcome: 'failed'; readonly failure: ResolutionFailure; readonly diagnostics: ResolutionDiagnostics};

/**
 * Market lifecycle states a public caller may resolve into.
 *
 * `pilot` is included and `planned` is not, and the difference is whether Noro is selling.
 * A pilot market is taking real orders from real customers in a limited way — refusing it
 * would break the pilot. A planned market has never taken an order, and resolving into one
 * is how an unconfirmed market gets activated by whoever next runs the resolver.
 */
const PUBLICLY_RESOLVABLE_STATUSES: readonly MarketCommercialStatus[] = ['live', 'pilot'];

function isPubliclyResolvable(membership: MarketCountrySnapshot): boolean {
	return (
		PUBLICLY_RESOLVABLE_STATUSES.includes(membership.marketCommercialStatus) &&
		PUBLICLY_RESOLVABLE_STATUSES.includes(membership.commercialStatus)
	);
}

const PAYMENT_METHODS: readonly PaymentMethod[] = ['cod', 'card'];

function asPaymentMethod(value: unknown): PaymentMethod | null {
	if (typeof value !== 'string') return null;
	const lower = value.trim().toLowerCase() as PaymentMethod;
	return PAYMENT_METHODS.includes(lower) ? lower : null;
}

/**
 * Resolves the commercial configuration for one intake context and one country.
 *
 * Returns an outcome rather than throwing, for the same reason `checkOrderMoney` returns
 * problems: a failure here is usually a business event that needs recording, and an
 * exception thrown out of the middle of intake loses the diagnostics that explain it.
 *
 * The steps are ordered so that the earliest possible failure is also the most specific
 * one. Country before market, because an unreadable country cannot select anything; scope
 * before liveness, so a `planned` market reports `market_not_live` rather than
 * disappearing into `market_not_found`; ambiguity last among market checks, so it only
 * fires when there genuinely are two valid answers.
 *
 * Market scope is itself ordered, highest precedence first: a market stated by an internal
 * caller, then a matched commercial domain, then a scope supplied by the intake boundary,
 * then the channel's ceiling. Each layer may only narrow the one above it.
 */
export async function resolveCommercialContext(
	repository: CommercialConfigRepository,
	input: CommercialContextInput,
): Promise<CommercialResolutionOutcome> {
	const draft: Mutable<ResolutionDiagnostics> = {
		channel: typeof input.channel === 'string' ? input.channel : 'unknown',
		resolutionResult: 'failed',
		failureCode: null,
		countryIso2: null,
		marketCode: null,
		marketCountryId: null,
		paymentMethod: null,
		omsProvider: null,
		omsProviderAccount: null,
		marketSource: null,
		marketScope: [],
		candidateMarketCodes: [],
		domainOriginTrusted: false,
		domainOriginHonoured: false,
		marketHintMismatch: false,
	};

	const fail = (code: ResolutionFailureCode, detail: string): CommercialResolutionOutcome => ({
		outcome: 'failed',
		failure: {code, origin: RESOLUTION_FAILURE_CODES[code], detail},
		diagnostics: {...draft, resolutionResult: 'failed', failureCode: code},
	});

	// ── 1. Channel ────────────────────────────────────────────────────────────────
	if (!isIntakeChannel(input.channel)) {
		return fail('invalid_channel_context', 'The intake channel is not one this deployment recognises.');
	}
	const channel: IntakeChannel = input.channel;
	const config: ChannelConfiguration = channelConfiguration(channel);

	const wantsExplicitMarket = typeof input.explicitMarket === 'string' && input.explicitMarket.trim() !== '';
	if (wantsExplicitMarket && !config.mayStateMarketExplicitly) {
		return fail(
			'invalid_channel_context',
			`Channel ${channel} may not state a market outright; its market is derived from the country it sells to.`,
		);
	}

	const wantsNonLive = input.allowNonLiveMarkets === true;
	if (wantsNonLive && !config.mayResolveNonLiveMarkets) {
		return fail(
			'invalid_channel_context',
			`Channel ${channel} may not resolve a market that is not open for business.`,
		);
	}
	// Both the capability and the request. Either alone resolves live markets only.
	const nonLiveAllowed = wantsNonLive && config.mayResolveNonLiveMarkets;

	// ── 2. Country ────────────────────────────────────────────────────────────────
	const classified = classifyCountryInput(input.countryInput);
	if (classified.outcome === 'ambiguous') {
		return fail('ambiguous_country', classified.reason);
	}
	if (classified.outcome === 'unknown') {
		return fail(
			'unknown_country',
			'The submitted country did not normalise to an ISO-3166-1 alpha-2 code. An operator must read the address.',
		);
	}
	const countryIso2: KnownCountry = classified.country;
	draft.countryIso2 = countryIso2;

	// ── 3. One consistent snapshot ────────────────────────────────────────────────
	const snapshot = await repository.loadCountryCommercialConfig(countryIso2);
	if (snapshot === null) {
		return fail(
			'market_not_found',
			`${countryIso2} normalised but is not present in commercial configuration, so no market sells into it.`,
		);
	}

	// ── 4. Market scope ───────────────────────────────────────────────────────────
	//
	// The channel contributes a *ceiling* — the widest set it could ever reach — and every
	// other signal narrows it. Nothing widens it, which is the property that makes the
	// channel's name inert: `shopify_eu` reaches `BALKAN_COD` because that is its ceiling,
	// and no payload, hostname or hint can add a market to it.

	// 4a. Scope established by the intake boundary. Server-produced, never from the payload.
	let permitted: readonly string[] = config.marketCeiling;
	const trustedScopeSupplied = input.trustedMarketScope !== undefined && input.trustedMarketScope !== null;
	if (trustedScopeSupplied) {
		const supplied = new Set<string>(input.trustedMarketScope!);
		permitted = config.marketCeiling.filter(market => supplied.has(market));
		if (permitted.length === 0) {
			return fail(
				'market_scope_not_established',
				`The trusted market scope supplied for channel ${channel} shares no market with the ceiling ` +
					'that channel is configured for, so nothing is eligible.',
			);
		}
	}

	// 4b. A hostname that matched server-owned commercial configuration.
	const trustedDomain = matchTrustedCommercialDomain(input.reportedDomainOrigin);
	draft.domainOriginTrusted = trustedDomain !== null;
	const domainPermits = trustedDomain === null ? null : new Set<string>(trustedDomain.markets);
	const domainNarrows = domainPermits === null ? [] : permitted.filter(market => domainPermits.has(market));

	let scope: readonly string[];
	let marketSource: MarketResolutionSource;
	let scopeIsDictated: boolean;
	// Whether a trusted signal — not merely the channel's own ceiling — chose this scope.
	let scopeIsTrustedContext = trustedScopeSupplied;

	if (wantsExplicitMarket) {
		// An internal caller naming a market outranks a hostname on the submission: an
		// operator re-resolving a historical order knows more than its attribution string.
		// It is still bounded by the ceiling and by any trusted scope.
		const stated = input.explicitMarket!.trim();
		if (!permitted.includes(stated)) {
			return fail(
				'invalid_channel_context',
				`Channel ${channel} named market ${stated}, which is not within the market scope available to it.`,
			);
		}
		scope = [stated];
		marketSource = 'explicit_market';
		scopeIsDictated = true;
		scopeIsTrustedContext = true;
	} else if (domainNarrows.length > 0) {
		// Both conditions matter: matching the commercial domain table is what makes the
		// hostname trusted at all, and the overlap requirement is what stops a client
		// reaching another market by naming a hostname. A match with no overlap — `noro.eu`
		// on a Serbian Shopify order — is simply not honoured.
		draft.domainOriginHonoured = true;
		scope = domainNarrows;
		marketSource = 'trusted_domain';
		scopeIsDictated = true;
		scopeIsTrustedContext = true;
	} else if (trustedScopeSupplied) {
		scope = permitted;
		marketSource = 'trusted_market_scope';
		scopeIsDictated = true;
	} else {
		scope = permitted;
		marketSource = 'channel_country';
		scopeIsDictated = false;
	}

	// 4c. A channel with a wide ceiling may not resolve on the ceiling alone. `global_store`
	// is the case: the storefront must be able to sell into several markets, and which one
	// applies is a per-deployment server decision rather than a property of the channel.
	if (config.requiresTrustedMarketScope && !scopeIsTrustedContext) {
		return fail(
			'market_scope_not_established',
			`Channel ${channel} may sell into more than one commercial market, so it requires server-owned ` +
				'commercial context — a configured domain, or a market scope from the intake boundary — before ' +
				'a market can be selected. Its name selects nothing.',
		);
	}

	draft.marketSource = marketSource;
	draft.marketScope = scope;

	const inScope = snapshot.memberships.filter(membership => scope.includes(membership.marketCode));
	if (inScope.length === 0) {
		return scopeIsDictated
			? fail(
					'market_country_not_found',
					`The market scope for this request (${scope.join(', ')}) has no membership for ${countryIso2}, ` +
						'so nothing in it sells there.',
				)
			: fail(
					'market_not_found',
					`No market available to channel ${channel} sells into ${countryIso2}.`,
				);
	}

	// ── 5. Enabled ────────────────────────────────────────────────────────────────
	const enabled = inScope.filter(membership => membership.isEnabled);
	if (enabled.length === 0) {
		return fail(
			'market_country_disabled',
			`Every membership for ${countryIso2} in scope is disabled. Selling there is switched off deliberately.`,
		);
	}

	// ── 6. Live ───────────────────────────────────────────────────────────────────
	const eligible = nonLiveAllowed ? enabled : enabled.filter(isPubliclyResolvable);
	if (eligible.length === 0) {
		return fail(
			'market_not_live',
			`Every membership for ${countryIso2} in scope is planned or suspended. ` +
				'Configuration exists; the business does not.',
		);
	}
	draft.candidateMarketCodes = eligible.map(membership => membership.marketCode);

	// ── 7. Exactly one ────────────────────────────────────────────────────────────
	if (eligible.length > 1) {
		return fail(
			'ambiguous_market_resolution',
			`${countryIso2} is a live member of ${eligible.length} markets available to channel ${channel} ` +
				`(${eligible.map(m => m.marketCode).join(', ')}). Resolution will not choose; state the market explicitly.`,
		);
	}

	const membership = eligible[0]!;
	draft.marketCode = membership.marketCode;
	draft.marketCountryId = membership.marketCountryId;

	const hint = typeof input.marketHint === 'string' ? input.marketHint.trim() : '';
	draft.marketHintMismatch = hint !== '' && hint !== membership.marketCode;

	// ── 8. Payment ────────────────────────────────────────────────────────────────
	const offered = membership.paymentMethods;
	if (offered.length === 0) {
		return fail(
			'payment_method_unavailable',
			`Membership ${membership.marketCode}/${countryIso2} offers no payment method. ` +
				'There is no way for this customer to pay, and cash on delivery is not assumed.',
		);
	}

	let paymentMethod: PaymentMethod;
	if (input.requestedPaymentMethod !== undefined && input.requestedPaymentMethod !== null) {
		const requested = asPaymentMethod(input.requestedPaymentMethod);
		if (requested === null || !offered.some(entry => entry.method === requested)) {
			return fail(
				'payment_method_not_offered',
				`The requested payment method is not offered by ${membership.marketCode}/${countryIso2}, ` +
					`which offers ${offered.map(entry => entry.method).join(', ')}.`,
			);
		}
		paymentMethod = requested;
	} else {
		const nominated = offered.find(entry => entry.isDefault);
		if (nominated === undefined) {
			// One offered method needs no default. Several do, and picking the first would be
			// guessing which money to collect.
			if (offered.length > 1) {
				return fail(
					'payment_method_unavailable',
					`Membership ${membership.marketCode}/${countryIso2} offers ${offered.length} payment methods ` +
						'and nominates no default, so there is nothing to select without a customer choice.',
				);
			}
			paymentMethod = offered[0]!.method;
		} else {
			paymentMethod = nominated.method;
		}
	}
	draft.paymentMethod = paymentMethod;

	// ── 9. Price list ─────────────────────────────────────────────────────────────
	//
	// A reference, resolved by inheritance and never invented. Null is the current state
	// of every membership, because pricing is still the CRM's — so it is only fatal for a
	// caller that said it needs pricing.
	const priceList = membership.priceListRef ?? membership.marketDefaultPriceListRef ?? null;
	if (input.requires?.pricing === true && priceList === null) {
		return fail(
			'price_list_unavailable',
			`No price-list reference is configured for ${membership.marketCode}/${countryIso2}, ` +
				'and pricing may not be taken from the client.',
		);
	}

	// ── 10. Tax ───────────────────────────────────────────────────────────────────
	//
	// Null means unverified, not zero. The Balkan memberships are all null: whether Noro
	// charges tax on a cash-on-delivery export into them is a question nobody has answered.
	if (input.requires?.tax === true && membership.vatRateBp === null) {
		return fail(
			'tax_configuration_unverified',
			`${membership.marketCode}/${countryIso2} has no confirmed VAT treatment. ` +
				'Null means unverified; charging zero tax would be inventing a fiscal position.',
		);
	}

	// ── 11. OMS route: metadata only ──────────────────────────────────────────────
	//
	// `selectOMSRoute` picks the enabled route with the lowest priority. Nothing is
	// dispatched, no credential is read, no provider is called. `integrationStatus` on the
	// returned candidate is what says whether code may dispatch later — a `manual` route is
	// valid routing metadata that happens to be worked by a person.
	const omsRoute: OMSRouteCandidate | null = selectOMSRoute(membership.routes);
	if (input.requires?.omsRoute === true && omsRoute === null) {
		return fail(
			'oms_route_not_found',
			`No enabled OMS route is configured for ${membership.marketCode}/${countryIso2}. ` +
				'An order here is held rather than handed to a courier configured for somewhere else.',
		);
	}
	if (omsRoute !== null) {
		draft.omsProvider = omsRoute.provider;
		draft.omsProviderAccount = omsRoute.providerAccount;
	}

	const resolution: CommercialResolution = {
		countryId: snapshot.countryId,
		countryIso2,
		marketId: membership.marketId,
		marketCode: membership.marketCode as CommercialMarketCode,
		marketCountryId: membership.marketCountryId,
		currency: membership.currency,
		currencyExponent: membership.currencyExponent,
		paymentMethod,
		offeredPaymentMethods: offered.map(entry => entry.method),
		vatRateBp: membership.vatRateBp,
		priceList,
		availabilityPolicy: membership.availabilityPolicy,
		commercialStatus: membership.commercialStatus,
		omsRoute,
	};

	return {
		outcome: 'resolved',
		resolution,
		diagnostics: {...draft, resolutionResult: 'resolved', failureCode: null},
	};
}

/**
 * Asserting form, for internal callers where a missing configuration is a bug.
 *
 * Public intake should not use this: an order for a country Noro does not serve is an
 * ordinary event that belongs on a record, not an exception thrown through a request
 * handler.
 */
export async function requireCommercialContext(
	repository: CommercialConfigRepository,
	input: CommercialContextInput,
): Promise<CommercialResolution> {
	const outcome = await resolveCommercialContext(repository, input);
	if (outcome.outcome === 'failed') {
		throw new CommercialResolutionError(outcome.failure, outcome.diagnostics);
	}
	return outcome.resolution;
}

/** Local mutable view for assembling a readonly diagnostics record. */
type Mutable<T> = {-readonly [K in keyof T]: T[K]};
