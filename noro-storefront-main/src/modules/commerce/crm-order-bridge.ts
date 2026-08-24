import type {OrderSubmissionRecord} from './submissions';

/**
 * The CRM order bridge — **design only. Nothing here writes an order.**
 *
 * This file states the contract a future bridge must satisfy and implements the parts that
 * can be settled now: the identity it will carry. Everything that would create a CRM order
 * is deliberately absent.
 *
 * ## What changed: the CRM blocker is gone
 *
 * `noro_orders.orders` used to have exactly one unique constraint — `internal_order_id`,
 * minted fresh inside `createOrder` on every call — so a retried request produced a second
 * real order, a second Klaviyo `Placed Order`, a second Meta `Purchase` with a different
 * `event_id` and eventually a second parcel.
 *
 * The CRM now carries intake identity of its own (`server/storefront/order-idempotency.js`,
 * `server/storefront/migrations/2026-08-15-order-intake-idempotency.sql`):
 *
 * ```text
 * orders.source_system         the intake namespace, server-established
 * orders.source_reference      the source's durable reference for one submission
 * orders.source_payload_hash   v1:<sha256> over the canonical business facts
 *
 * UNIQUE (source_system, source_reference) WHERE both are NOT NULL
 * ```
 *
 * `createOrder` inserts with `ON CONFLICT … DO NOTHING`, so one submission is at most one
 * order under concurrency, a replay returns the original `internal_order_id` without
 * re-firing marketing events, and a reference reused for different content is a typed
 * `idempotency_conflict` rather than a silent overwrite.
 *
 * ## What still has to be true before this becomes an implementation
 *
 * 1. **An authenticated server-to-server seam.** `noro_commerce` is an *internal-trust*
 *    namespace in the CRM: a request arriving on the unauthenticated
 *    `POST /public/storefront/orders` is refused if it claims one. That refusal is the
 *    reason the bridge cannot be switched on by configuration alone, and it is deliberate —
 *    a namespace a browser can claim is a namespace an attacker can write orders into.
 * 2. **A settled owner for the canonical order.** `noro_orders.orders` is the operational
 *    system of record: OMS routing, status sync, upsells, the thank-you page and the admin
 *    all read it. This repository must not grow a competing `orders` table while that is
 *    true — `order_submissions` is an inbox, not an order ledger.
 * 3. **The purchase event stays with the CRM.** See `PURCHASE_EVENT_OWNER`.
 */

/**
 * The CRM intake namespace this repository owns.
 *
 * One of the CRM's `SOURCE_SYSTEMS`, and an internal-trust one: only an authenticated
 * server-to-server caller may claim it. It is what makes a bridged order distinguishable
 * from a legacy direct submission in a reconciliation query — `WHERE source_system =
 * 'noro_commerce'` — which is why the reference itself no longer needs a prefix. A prefix
 * would be the namespace written twice, in a column and in a string, free to disagree.
 */
export const CRM_SOURCE_SYSTEM = 'noro_commerce' as const;

/**
 * What the CRM accepts as a reference in this namespace.
 *
 * The CRM validates the same shape on its side and rejects anything else, so this is a
 * local restatement of a remote rule rather than the rule itself. A UUID is required
 * specifically: it is opaque, fixed-width, and cannot accidentally be a phone number, an
 * email address or a composite key like `phone:total`.
 */
export const CRM_SOURCE_REFERENCE_PATTERN =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * The bridge's durable identity for one submission: `order_submissions.id`.
 *
 * Chosen over every alternative because it is the only candidate that is *already durable
 * at the moment a retry happens*. It is server-owned, assigned once when the submission is
 * first persisted, and unchanged by anything the customer or the network does afterwards.
 *
 * Explicitly not:
 * - a per-attempt UUID or timestamp — a new value on every HTTP attempt identifies the
 *   attempt, which is the one thing idempotency must not key on;
 * - phone, email or cart total — PII, and not unique to a submission anyway;
 * - `idempotencyKey` (`source:sourceReference`) — it carries a colon, which the CRM's
 *   reference charset excludes precisely so that composite keys are unrepresentable, and
 *   its two halves are already recorded in two CRM columns.
 */
export function crmSourceReference(submission: Pick<OrderSubmissionRecord, 'id'>): string {
	const reference = submission.id.trim();
	if (!CRM_SOURCE_REFERENCE_PATTERN.test(reference)) {
		throw new TypeError(
			`A CRM source reference must be an order_submissions UUID; received ${JSON.stringify(reference)}.`,
		);
	}
	return reference;
}

/**
 * The `Idempotency-Key` header, and what it is now for.
 *
 * `src/lib/crmPublic.ts` already sends this header from the browser checkout, and the CRM
 * has always ignored it. The CRM can now honour it — mapped to the *public* namespaces
 * `legacy_shop` / `legacy_lp`, chosen by the CRM from the request shape — behind
 * `STOREFRONT_PUBLIC_IDEMPOTENCY=on`, which is off.
 *
 * For this bridge the header is documentation, not authority. It should be sent so a
 * proxy, a log or an operator can correlate an attempt, and it must carry the same value
 * as `crmSourceReference`. The guarantee comes from the unique index on
 * `(source_system, source_reference)`, never from the header: a header alone cannot survive
 * two requests racing, and the CRM never derives authorisation from it.
 */
export const CRM_IDEMPOTENCY_HEADER = 'Idempotency-Key';

/**
 * What a bridge would hand the CRM, and what it must get back.
 *
 * Written as a port rather than a function so the eventual implementation is substitutable
 * and so the shape can be reviewed before anything depends on it.
 *
 * The four outcomes are distinct because they need different handling:
 *
 * - `created` — a sale. Count it.
 * - `replayed` — the same sale, seen twice. The CRM re-fired nothing; neither may we.
 * - `conflict` — this submission id already names a CRM order whose business content
 *   differs. Never retried and never resolved automatically: it means two different orders
 *   are claiming one identity, and only an operator can say which is real.
 * - `unavailable` — the CRM could not be reached. Safe to retry, because retrying is what
 *   the identity above exists to make safe.
 */
export type CrmOrderBridgeResult =
	| {readonly outcome: 'created'; readonly internalOrderId: string}
	| {readonly outcome: 'replayed'; readonly internalOrderId: string}
	| {readonly outcome: 'conflict'; readonly internalOrderId: string | null}
	| {readonly outcome: 'rejected'; readonly reason: string}
	| {readonly outcome: 'unavailable'};

export interface CrmOrderBridge {
	/**
	 * Turns one accepted submission into exactly one CRM operational order.
	 *
	 * Preconditions the implementation must be able to assume, and the caller must establish:
	 * the submission is in a terminal accepted state, its commercial context resolved, and a
	 * `PricingSnapshot` was captured. A bridge never prices.
	 *
	 * Preconditions the implementation must establish for itself: `CRM_SOURCE_SYSTEM` and
	 * `crmSourceReference(submission)` as the identity, an authenticated transport that
	 * entitles it to an internal-trust namespace, canonical product identity mapped to CRM
	 * identity, the market code translated out of canonical geography, and the payment method
	 * and COD amount carried explicitly rather than inferred from the total.
	 */
	send(submission: OrderSubmissionRecord): Promise<CrmOrderBridgeResult>;
}

/**
 * The CRM identifier that `order_submissions.canonical_order_id` should eventually hold.
 *
 * `orders.internal_order_id`, not `orders.id`. Both are unique, but only the first is
 * immutable, already public, and already the join key everything else uses: it is the Meta
 * `event_id`, the thank-you page lookup key, the OMS `order_id` for TOPOMS and Trackify,
 * and what `coupon_usages.order_internal_id` records. `orders.id` is a BIGSERIAL whose
 * value is an artefact of insertion order and means nothing outside one database.
 *
 * A replay returns the original `internal_order_id`, so writing this link is itself
 * idempotent. **Nothing writes it yet** — the bridge that would is not implemented.
 */
export const CRM_CANONICAL_ORDER_ID_SOURCE = 'orders.internal_order_id' as const;

/**
 * The identity a bridge has to carry per line, and where each part comes from.
 *
 * Recorded here because the mapping is the part of the bridge that is genuinely unresolved
 * and will not become clearer by waiting. `CanonicalOrderLine` already has fields for all of
 * it; what the CRM can *populate* is the open question:
 *
 * - `channelHandle` — `products.handle`. Present and reliable, and the only identifier
 *   `price-cart` accepts. It must not become the canonical identity: it is per-product, not
 *   per-variant, editable in the admin UI, and has no meaning outside the CRM.
 * - `channelProductId` / `channelVariantId` — `products.id` / `product_variants.id`. Stable
 *   integers, exposed on `/shop/product`, and what `order_items` actually stores.
 * - `channelSku` / `omsProductCode` — `product_markets.sku`, which is per market: RS uses
 *   `0001`, everywhere else uses `noro-001`, and EarPlugs variants use `0004-1` / `0004-2`.
 *   This is the value the OMS receives, so it is the one that has to be right.
 * - `canonicalSku` — **does not exist yet.** Nothing in the CRM is a stable cross-market,
 *   cross-channel product identity. Minting one is a migration task, not a mapping task, and
 *   leaving it unresolved is the honest state.
 */
export type CrmLineIdentity = {
	readonly channelHandle: string;
	readonly channelProductId: string | null;
	readonly channelVariantId: string | null;
	/** Market-scoped. `product_markets.sku` for the CRM market this order belongs to. */
	readonly channelSku: string | null;
	readonly omsProductCode: string | null;
	/** Null until a canonical catalogue exists. Never defaulted to the handle. */
	readonly canonicalSku: string | null;
};

/**
 * Who emits the purchase event during the transition, and why it is not us.
 *
 * `processShopOrder` calls `fireKlaviyo` and `fireMetaCapi` after `createOrder`. They are
 * now gated on `created === true`, so a replay emits nothing — but the CRM is still what
 * emits. Meta deduplication uses `event_id = internal_order_id`, which is minted inside
 * `createOrder`, so a Next.js-side event fired before the bridge returns cannot carry the
 * id the CRM will use, and the two would not deduplicate.
 *
 * The rule is therefore forced rather than chosen: while the CRM creates the operational
 * order, the CRM owns the purchase event. This constant exists so the decision is greppable
 * and so a future intake path has something to assert against.
 */
export const PURCHASE_EVENT_OWNER = 'crm' as const;
