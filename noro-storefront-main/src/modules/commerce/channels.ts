import type {CommercialMarketCode} from '@/modules/markets';

import type {OrderSource} from './order';

/**
 * Channels, domains and markets — three concepts, deliberately not one.
 *
 * This file exists because collapsing any two of them produces a wrong order.
 *
 * | Concept | Question it answers | Examples |
 * | --- | --- | --- |
 * | **Channel** | *How* did this order enter Noro? | `shopify_rs`, `shopify_eu`, `custom_lp`, `global_store`, `admin`, `migration`, `system` |
 * | **Domain** | *Where* did the customer see it? | `noro.rs`, `noro.eu`, `drops.noro.rs`, `bih.noro.rs`, `tape.noro.rs` |
 * | **Market** | *Which commercial configuration* applies to the money? | `RS`, `BALKAN_COD`, `EU` |
 *
 * A channel name is never a market. `shopify_eu` is the clearest case and the reason this
 * documentation is here: the channel is called `eu` because Noro's second Shopify store
 * was set up on `noro.eu`, and that store's orders today are Bosnian, Montenegrin,
 * Macedonian and Croatian cash-on-delivery — market `BALKAN_COD`. Reading `EU` out of the
 * channel's name routed those orders at a card market that has never taken an order.
 *
 * A domain name is never a market either. `noro.eu` is a hostname with a history; `EU` is
 * a commercial configuration with card payments, destination-rate VAT and no courier. See
 * {@link TRUSTED_COMMERCIAL_DOMAINS} for why this file keeps its own hostname table rather
 * than reading the storefront routing registry.
 *
 * ## Why a second vocabulary next to `ORDER_SOURCES`
 *
 * `ORDER_SOURCES` in `./order.ts` answers "what shape is this payload" — a Shopify
 * webhook, a landing-page form post, a spreadsheet row, an operator's keystrokes. It
 * has no notion of trust, and it cannot grow one without changing the submission
 * contract that is already under test.
 *
 * A channel answers a different question: "what is this caller allowed to resolve".
 * `admin` and `migration` are not payload shapes at all — they are operational contexts
 * that may legitimately look at a `planned` market, which no public caller may ever do.
 * Collapsing the two would mean either that `crm_manual` can activate Western Europe or
 * that an administrator cannot inspect it.
 *
 * The two are bridged by {@link intakeChannelForOrderSource}, which is exhaustive, so
 * adding an order source is a compile error until someone decides its trust level.
 *
 * ## Why landing pages are not channels
 *
 * `drops.noro.rs`, `tape.noro.rs`, `sleep.noro.rs`, `try.noro.rs`, `bih.noro.rs`,
 * `mk.noro.rs` and `mne.noro.rs` are all `custom_lp`. They are entry origins rather than
 * separate commerce engines, and the resolver bears that out: it needs no per-page
 * configuration, because `custom_lp` plus a normalised country is already unambiguous. A
 * Croatian address on any of them resolves `BALKAN_COD`, and the eighth landing page will
 * work on the day it is deployed with no code change.
 *
 * A channel is *how an order reached Noro*, established by the server from the credential
 * or endpoint the request arrived on — never read out of the payload. Untrusted public
 * input cannot activate a commercial market, and the only way to honour that is to have
 * the trusted half of the context be a thing the client cannot write.
 */

export const INTAKE_CHANNELS = [
	/** The Serbian Shopify store. */
	'shopify_rs',
	/**
	 * The second Shopify store, historically set up on `noro.eu`.
	 *
	 * Named for the hostname, not for a market. Its live traffic is Balkan cash on
	 * delivery — see {@link CHANNEL_CONFIGURATION}.
	 */
	'shopify_eu',
	/** Any independently deployed landing page. One channel for all of them, deliberately. */
	'custom_lp',
	/** This Next.js storefront's own checkout. Multi-market by design; see below. */
	'global_store',
	/** An operator or administrator acting deliberately, inside the CRM or an internal tool. */
	'admin',
	/** Backfill and historical re-resolution, which must be able to read retired configuration. */
	'migration',
	/** Automated internal work: retries, reconciliation, scheduled re-resolution. */
	'system',
] as const;

export type IntakeChannel = (typeof INTAKE_CHANNELS)[number];

export function isIntakeChannel(value: unknown): value is IntakeChannel {
	return typeof value === 'string' && (INTAKE_CHANNELS as readonly string[]).includes(value);
}

/**
 * How much a channel's caller is trusted.
 *
 * - `public` — the request ultimately originates from a browser or an outside system.
 *   Nothing it says about market, domain or payment is authoritative.
 * - `internal` — the caller is Noro staff or Noro code, reached through an internal
 *   surface. It may state a market explicitly, and it may be permitted to look at
 *   configuration that is not open for business.
 *
 * There is deliberately no `partner` level yet. Adding one when a partner integration
 * actually exists is a row in {@link CHANNEL_CONFIGURATION}; inventing it now would be a
 * trust boundary nobody has tested.
 */
export type ChannelTrust = 'public' | 'internal';

/**
 * What a channel may resolve.
 *
 * `marketCeiling` is the most important field in this file, and it is named a ceiling
 * rather than a market list on purpose. It is the **widest set of commercial markets this
 * channel could ever reach**, not the market it serves. Selection intersects it with the
 * trusted market scope for the request and then with the country's memberships, so a
 * public channel cannot reach a market it was not configured for however the payload is
 * crafted — and equally, a channel with one entry in its ceiling is not thereby *defined*
 * as that market.
 *
 * `requiresTrustedMarketScope` is what keeps a multi-market public channel from being a
 * blanket grant. When it is set, the ceiling alone resolves nothing: the request must also
 * carry server-owned commercial context — a matched entry in
 * {@link TRUSTED_COMMERCIAL_DOMAINS}, or a `trustedMarketScope` established by the
 * intake boundary — and resolution fails with `market_scope_not_established` when it does
 * not. `global_store` is the channel this exists for.
 *
 * `mayResolveNonLiveMarkets` is a *capability*, not a mode. The caller must also ask, by
 * passing `allowNonLiveMarkets`. Requiring both is what makes "must never do so
 * accidentally" true: neither a mis-set flag nor a mis-classified channel is enough on
 * its own to resolve into a `planned` market.
 */
export type ChannelConfiguration = {
	readonly trust: ChannelTrust;
	/**
	 * The widest set of commercial markets this channel may ever resolve into.
	 *
	 * A ceiling, not an identity. One entry does not make the channel that market.
	 */
	readonly marketCeiling: readonly CommercialMarketCode[];
	/** Whether server-owned commercial context must narrow the ceiling before anything resolves. */
	readonly requiresTrustedMarketScope: boolean;
	/** Whether this channel is *capable* of resolving a `planned` or `suspended` market. */
	readonly mayResolveNonLiveMarkets: boolean;
	/** Whether a caller-supplied market may override the search. Internal channels only. */
	readonly mayStateMarketExplicitly: boolean;
};

/**
 * Server-side channel configuration.
 *
 * The ceilings describe the operation Noro actually runs, which is a Serbian market and a
 * four-country Balkan cash-on-delivery market. Both are verified live. The Western-European
 * card market is `planned` and appears in no public ceiling.
 *
 * ## `shopify_eu` is `BALKAN_COD`
 *
 * The correction this configuration exists to record. `noro.eu` currently sells into
 * Bosnia and Herzegovina, Montenegro, North Macedonia and Croatia through the live Balkan
 * cash-on-delivery operation. Its ceiling is therefore `BALKAN_COD` and nothing else: a
 * Croatian order from that store resolves euros, cash at the door and Trackify HR, exactly
 * as the same order from a landing page does.
 *
 * The channel keeps its name. `shopify_eu` is what the Shopify store is called and what
 * `ORDER_SOURCES` already carries under test; renaming it would be a change to an
 * identifier several integrations spell out, in a phase whose purpose is to stop the name
 * being load-bearing at all. The name is now inert — the ceiling decides.
 *
 * ## `global_store` is not a market
 *
 * The unified Next.js storefront must eventually be able to sell into `RS`, the Balkan
 * operation, and Western Europe when that market opens. Its ceiling therefore lists all
 * three — and `requiresTrustedMarketScope` makes that ceiling useless on its own. Which
 * market applies is decided by the trusted domain or the intake boundary's
 * `trustedMarketScope`, never by the channel name and never by the payload.
 *
 * `EU` is inside the ceiling and remains unreachable for it, for two independent reasons:
 * no entry in {@link TRUSTED_COMMERCIAL_DOMAINS} grants `EU` scope, and `EU` is `planned`
 * while `global_store` may not resolve a market that is not open for business. Being
 * representable and being active are different things, and this row is the place that
 * difference is written down.
 *
 * ## `custom_lp` carries both live markets
 *
 * The case that proves the design: one channel, no per-page configuration, and Croatia
 * still resolves unambiguously because Croatia is a live member of exactly one of the two.
 */
export const CHANNEL_CONFIGURATION: Readonly<Record<IntakeChannel, ChannelConfiguration>> = {
	shopify_rs: {
		trust: 'public',
		marketCeiling: ['RS'],
		requiresTrustedMarketScope: false,
		mayResolveNonLiveMarkets: false,
		mayStateMarketExplicitly: false,
	},
	shopify_eu: {
		trust: 'public',
		// The live Balkan cash-on-delivery operation: BA, ME, MK, HR. Not the planned
		// Western-European card market, whatever the channel is called.
		marketCeiling: ['BALKAN_COD'],
		requiresTrustedMarketScope: false,
		mayResolveNonLiveMarkets: false,
		mayStateMarketExplicitly: false,
	},
	custom_lp: {
		trust: 'public',
		// Serbia and the Balkan operation. A Croatian address reaches `BALKAN_COD` because
		// Croatia is not a member of `RS`, not because the page said so.
		marketCeiling: ['RS', 'BALKAN_COD'],
		requiresTrustedMarketScope: false,
		mayResolveNonLiveMarkets: false,
		mayStateMarketExplicitly: false,
	},
	global_store: {
		trust: 'public',
		marketCeiling: ['RS', 'BALKAN_COD', 'EU'],
		// The ceiling is wide, so it may not be used on its own. Server-owned commercial
		// context has to narrow it first.
		requiresTrustedMarketScope: true,
		mayResolveNonLiveMarkets: false,
		mayStateMarketExplicitly: false,
	},
	admin: {
		trust: 'internal',
		marketCeiling: ['RS', 'BALKAN_COD', 'EU'],
		requiresTrustedMarketScope: false,
		// An administrator inspecting the European configuration is the reason this exists.
		mayResolveNonLiveMarkets: true,
		mayStateMarketExplicitly: true,
	},
	migration: {
		trust: 'internal',
		marketCeiling: ['RS', 'BALKAN_COD', 'EU'],
		requiresTrustedMarketScope: false,
		// Historical rows may reference a membership that has since been suspended. Refusing
		// to re-resolve them would make the backfill lose exactly the orders that need it.
		mayResolveNonLiveMarkets: true,
		mayStateMarketExplicitly: true,
	},
	system: {
		trust: 'internal',
		marketCeiling: ['RS', 'BALKAN_COD', 'EU'],
		requiresTrustedMarketScope: false,
		// Internal, but not permitted to reach a market that is not open for business. A
		// scheduled job that quietly starts resolving into `planned` configuration is how a
		// market gets activated by nobody in particular.
		mayResolveNonLiveMarkets: false,
		mayStateMarketExplicitly: true,
	},
};

export function channelConfiguration(channel: IntakeChannel): ChannelConfiguration {
	return CHANNEL_CONFIGURATION[channel];
}

/**
 * The channel an order source arrives through.
 *
 * Exhaustive by construction: `Record<OrderSource, …>` means a new order source fails to
 * compile until its trust level has been decided. That is the point — the failure mode
 * being designed against is a tenth source defaulting into whichever channel was most
 * permissive.
 *
 * `shop` maps to `global_store` and `landing_page` to `custom_lp`; both are renames of
 * the same concept. `sheet_import` is `migration` because that is what it is — legacy
 * ingestion, never the system of record.
 */
const CHANNEL_BY_ORDER_SOURCE: Readonly<Record<OrderSource, IntakeChannel>> = {
	shopify_rs: 'shopify_rs',
	shopify_eu: 'shopify_eu',
	landing_page: 'custom_lp',
	shop: 'global_store',
	sheet_import: 'migration',
	crm_manual: 'admin',
};

export function intakeChannelForOrderSource(source: OrderSource): IntakeChannel {
	return CHANNEL_BY_ORDER_SOURCE[source];
}

// ── Domain origin: reported versus trusted ───────────────────────────────────────

/**
 * A hostname's commercial meaning: which markets an order entering through it may resolve.
 *
 * `markets` is plural, and that is the second half of the correction. A hostname does not
 * *have* a market; it has a set of markets its orders are permitted to resolve into, which
 * the country then narrows to one. `noro.rs` happens to have a single-entry set today.
 * Modelling it as a set is what lets one hostname serve the Balkan operation and, later,
 * a Western-European configuration without the hostname itself becoming a market name.
 */
export type CommercialDomainConfiguration = {
	readonly host: string;
	readonly markets: readonly CommercialMarketCode[];
};

/**
 * Server-owned commercial domain configuration.
 *
 * ## Why this is not `marketRegistry.domains`
 *
 * The market registry's domain table answers a *rendering* question — which storefront,
 * locale and canonical host to serve for an incoming document request — and `src/proxy.ts`
 * reads it on every page load. `{host: 'noro.eu', market: 'EU'}` there means "serve the
 * European storefront's pages", which is a routing intent for a storefront this
 * application does not yet serve on that hostname.
 *
 * Resolution used to read that table as though it were commercial authority, and that is
 * how a reported origin of `noro.eu` came to imply card payments and destination-rate VAT.
 * The two questions have different answers for the same hostname, so they get different
 * tables. The routing registry is untouched by this phase — no proxy behaviour, canonical
 * URL, `noindex` header or DNS assumption changes.
 *
 * ## What is in here, and what deliberately is not
 *
 * Only hostnames whose *commercial* meaning is verified:
 *
 * - `noro.rs` sells Serbia. Live, automated through TOPOMS.
 * - `noro.eu` sells the Balkan cash-on-delivery operation — BA, ME, MK, HR. That is what
 *   the store on that hostname does today, and it is the fact this phase corrects.
 *
 * Absent, each for a reason:
 *
 * - **The seven landing-page hostnames.** They are entry origins, not commerce engines.
 *   `custom_lp` plus a country already resolves them unambiguously, so adding them would
 *   be configuration that decides nothing — and an eighth page would then need a code
 *   change to work.
 * - **`testing.noro.rs`.** Its business identity is unresolved: the owner decisions call it
 *   the CRM, this repository's routing registry has it as an `RS`/`noindex` storefront
 *   host, and the CRM's browser API points at `crm.noro.rs`. Granting it a commercial
 *   market would be picking a side of an open question, and it is a deployment question
 *   rather than a code one. Its routing entry is left exactly as it is. See Contradiction 3
 *   in docs/architecture/09-integration-audit.md.
 * - **`localhost`, `127.0.0.1` and `*.vercel.app`.** Development and preview hosts have no
 *   commercial identity, and a preview deployment must not be able to sell. A harness that
 *   needs one passes `trustedMarketScope` explicitly, which is a server-side decision
 *   somebody wrote down.
 * - **Any hostname granting `EU`.** No verified Western-European commercial configuration
 *   exists. When one does, it is a row here plus an activation decision on the market
 *   itself — two separate acts, neither of which happens by naming a hostname.
 */
export const TRUSTED_COMMERCIAL_DOMAINS: readonly CommercialDomainConfiguration[] = [
	{host: 'noro.rs', markets: ['RS']},
	{host: 'www.noro.rs', markets: ['RS']},
	{host: 'noro.eu', markets: ['BALKAN_COD']},
	{host: 'www.noro.eu', markets: ['BALKAN_COD']},
];

/**
 * A hostname that matched server-owned commercial configuration, and what it permits.
 *
 * The existence of this type is the trust boundary made visible. A submission's
 * `domainOrigin` is a string a client wrote; it becomes a `TrustedCommercialDomain` only by
 * matching {@link TRUSTED_COMMERCIAL_DOMAINS}, and even then it can only narrow the
 * channel's ceiling — never widen it.
 */
export type TrustedCommercialDomain = {
	readonly hostname: string;
	readonly markets: readonly CommercialMarketCode[];
};

/**
 * Matches a reported origin against the commercial domain configuration, or returns null.
 *
 * Null is the common and expected case rather than a failure. Every landing page returns
 * null and resolves from its channel and country instead; nothing degrades, because the
 * reported origin was never load-bearing.
 *
 * Matching is exact on the normalised hostname. There is no suffix matching: a rule like
 * "anything ending in `.noro.rs`" would hand commercial scope to every subdomain anyone
 * ever points at this application, including ones created by mistake.
 */
export function matchTrustedCommercialDomain(
	reportedDomainOrigin: string | null | undefined,
): TrustedCommercialDomain | null {
	if (typeof reportedDomainOrigin !== 'string') return null;

	// Hostname only: a client may send an origin, a URL or a host with a port, and
	// `noro.rs:443` must not be a different host from `noro.rs`.
	const hostname = reportedDomainOrigin
		.trim()
		.toLowerCase()
		.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
		.split('/')[0]!
		.split('?')[0]!
		.replace(/:\d+$/, '');

	if (hostname === '') return null;

	for (const domain of TRUSTED_COMMERCIAL_DOMAINS) {
		if (domain.host === hostname) return {hostname, markets: domain.markets};
	}

	return null;
}
