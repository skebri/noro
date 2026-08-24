import {createHash} from 'node:crypto';

import type {PaymentMethod} from '@/modules/markets';

import type {IntakeChannel} from './channels';
import type {SubmissionState} from './intake';
import type {OrderSource, OrderSubmission} from './order';
import {ORDER_SOURCES} from './order';
import type {ResolutionFailureCode, ResolutionFailureOrigin} from './resolution';
import {RESOLUTION_FAILURE_CODES} from './resolution';

/**
 * The durable submission: its vocabulary, its identity, and its semantic fingerprint.
 *
 * Everything here is about the row in `order_submissions` rather than about the HTTP
 * request that produced it. Three concerns, in order of how much care they need:
 *
 * 1. **Identity** — `source` and `sourceReference`, extracted before validation, because a
 *    submission with no identity cannot be stored idempotently and one with an identity
 *    can be stored even when the rest of it is refused.
 * 2. **Semantic equality** — a fingerprint of what a submission *means*, so a retry can be
 *    told apart from a reused reference carrying a different order.
 * 3. **Failure vocabulary** — the resolver's taxonomy, extended by the small number of
 *    failures that happen at intake rather than during resolution.
 *
 * ## Why this file is not exported from `./index.ts`
 *
 * It imports `node:crypto`. The barrel is domain-safe — a client component importing
 * `@/modules/commerce` pulls in no driver, no query builder and no Node built-in — and
 * re-exporting a hash function would quietly end that, exactly as re-exporting the
 * Postgres repository once did. Intake is reached by its own paths, the same way
 * `./postgres-repository` is.
 */

// ── Payload version ──────────────────────────────────────────────────────────────

/**
 * The contract version a submission was interpreted under.
 *
 * Stored per row rather than assumed, because the reason to keep a received payload at all
 * is to be able to re-read it later — and re-reading it requires knowing which rules were
 * applied. It is not the API version: the URL carries that, and one URL may outlive several
 * payload revisions.
 */
export const SUBMISSION_PAYLOAD_VERSION = 'v1';

// ── Ingress vocabulary ───────────────────────────────────────────────────────────

/**
 * How a submission physically reached the intake service.
 *
 * Deliberately a second axis next to the channel. `custom_lp` is one channel and can arrive
 * two ways — a signed server-to-server call, or, if that compatibility path were ever
 * enabled, straight from a browser — and those have entirely different trust properties. An
 * auditor asking "could this have been forged" needs to know which happened, and the
 * channel alone does not say.
 *
 * `public_browser` has no adapter. It exists so that enabling the direct-browser path later
 * is a visible configuration decision with an audit trail, rather than a silent widening of
 * what `custom_lp` already means.
 */
export const INGRESS_TYPES = [
	/** Browser → Noro's own Next.js server → intake service, in process. No secret in the browser. */
	'first_party_server',
	/** A partner's backend → signed HTTP call. The preferred pattern for a custom landing page. */
	'server_integration',
	/** A Shopify webhook, verified with Shopify's own signature scheme. */
	'shopify_webhook',
	/** Admin, migration, n8n or a scheduled job, on an internal credential. */
	'internal_service',
	/** Architecture only. No adapter is registered and none is enabled. */
	'public_browser',
] as const;

export type IngressType = (typeof INGRESS_TYPES)[number];

// ── Failure vocabulary ───────────────────────────────────────────────────────────

/**
 * Failures that belong to intake rather than to commercial resolution.
 *
 * Deliberately tiny. Everything that can be decided from configuration is the resolver's,
 * and duplicating its codes here would produce two answers to "why was this held". The one
 * case the resolver cannot express is a payload it never saw: a submission whose identity is
 * legible but whose body does not satisfy the contract.
 */
export const INTAKE_FAILURE_CODES = {
	/**
	 * The body carried a usable identity and did not satisfy `orderSubmission`.
	 *
	 * `customer_input` because the remedy is at the source: a missing field, a bad quantity,
	 * or — the case this is really for — a forbidden commerce field such as a price, which
	 * `.strict()` refuses rather than strips. A landing page that has been sending a price
	 * for a year finds out on its next submission instead of never.
	 */
	invalid_submission_schema: 'customer_input',
} as const satisfies Record<string, ResolutionFailureOrigin>;

export type IntakeFailureCode = keyof typeof INTAKE_FAILURE_CODES;

/** Every failure that can be recorded against a stored submission. */
export type SubmissionFailureCode = ResolutionFailureCode | IntakeFailureCode;

export function submissionFailureOriginOf(code: SubmissionFailureCode): ResolutionFailureOrigin {
	return code in INTAKE_FAILURE_CODES
		? INTAKE_FAILURE_CODES[code as IntakeFailureCode]
		: RESOLUTION_FAILURE_CODES[code as ResolutionFailureCode];
}

// ── Identity ─────────────────────────────────────────────────────────────────────

/**
 * The pair that names a business submission.
 *
 * Extracted *before* full validation, and that ordering is the whole point. §16 asks that a
 * malformed request which cannot produce a meaningful identity be distinguished from a
 * valid business submission that fails validation, and this is where the line is drawn: with
 * an identity, a refused submission is still storable, auditable and idempotent. Without
 * one, there is nothing to be idempotent about, and storing it would mean accepting
 * unbounded unaddressable rows from anything that can reach the endpoint.
 */
export type SubmissionIdentity = {
	readonly source: OrderSource;
	readonly sourceReference: string;
};

const MAX_SOURCE_REFERENCE_LENGTH = 200;

/**
 * Reads the identity out of an unvalidated body, or returns null.
 *
 * Reads two fields and interprets nothing else. It applies the same bounds
 * `orderSubmission` does, so a reference this accepts is one the full schema would also
 * accept — otherwise a submission could acquire an identity it could never be stored under.
 */
export function extractSubmissionIdentity(body: unknown): SubmissionIdentity | null {
	if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;

	const candidate = body as Record<string, unknown>;

	const source = candidate.source;
	if (typeof source !== 'string' || !(ORDER_SOURCES as readonly string[]).includes(source)) return null;

	const reference = candidate.sourceReference;
	if (typeof reference !== 'string') return null;

	const trimmed = reference.trim();
	if (trimmed === '' || trimmed.length > MAX_SOURCE_REFERENCE_LENGTH) return null;

	return {source: source as OrderSource, sourceReference: trimmed};
}

// ── Semantic equality ────────────────────────────────────────────────────────────

/**
 * The canonical form a submission is fingerprinted from.
 *
 * Built field by field with an explicit key order rather than by sorting an arbitrary
 * object, so `JSON.stringify` over it is deterministic by construction. A generic
 * key-sorting serialiser would be shorter and would also silently pick up any field added
 * to `orderSubmission` later — including one that ought not to affect equality.
 *
 * ## What is in it, and why
 *
 * Everything that changes **what gets shipped, to whom, or what it costs**:
 *
 * | Field | Why it is material |
 * | --- | --- |
 * | `source`, `sourceReference` | the identity itself; a fingerprint that omitted it would collide across sources |
 * | `customer` | who receives the parcel and where |
 * | `items` | what is in it |
 * | `selectedOffer`, `couponCode` | which offer was bought and at what discount |
 * | `note` | delivery instructions an operator acts on; a changed note is a changed order |
 *
 * ## What is deliberately out
 *
 * - **The whole `attribution` object.** Marketing provenance does not change the parcel.
 *   It also contains the fields that vary per attempt — `eventId` is server-generated when
 *   absent, and click identifiers change between a first submission and its retry — so
 *   including it would turn ordinary retries into conflicts, which is the failure mode that
 *   makes people switch idempotency off.
 * - **`marketHint`.** Never load-bearing anywhere else; treating a changed hint as a changed
 *   order would give it authority by the back door.
 * - **Anything about the HTTP attempt.** No timestamp, no request id, no header.
 *
 * ## Normalisation
 *
 * Applied per field rather than blanket, so that "the same order, typed slightly
 * differently" is one fingerprint while two genuinely different values stay apart:
 *
 * - Free text a human wrote — names, address, city, country, note — is case-folded and has
 *   internal whitespace collapsed. `Ulica  5` and `ulica 5` are one address.
 * - `phone` keeps its digits and a leading `+` and loses formatting, so `+381 60 123-4567`
 *   and `+381601234567` do not conflict.
 * - `email` is case-folded; `postalCode` and `couponCode` are case-folded and de-spaced.
 * - Product identifiers — `channelSku`, `channelVariantId`, `handle` — keep their case.
 *   Case-folding them could merge two SKUs that a catalogue genuinely distinguishes, and
 *   the cost of being wrong there is a wrong parcel rather than a spurious conflict.
 * - `items` are sorted by their own canonical form, because line order is a property of how
 *   a client assembled the request, not of the order.
 */
export type CanonicalSubmission = {
	readonly source: string;
	readonly sourceReference: string;
	readonly customer: {
		readonly firstName: string;
		readonly lastName: string;
		readonly phone: string;
		readonly email: string | null;
		readonly address: string;
		readonly city: string;
		readonly postalCode: string | null;
		readonly country: string;
	};
	readonly items: readonly {
		readonly channelSku: string | null;
		readonly channelProductId: string | null;
		readonly channelVariantId: string | null;
		readonly handle: string | null;
		readonly quantity: number;
	}[];
	readonly selectedOffer: string | null;
	readonly couponCode: string | null;
	readonly note: string | null;
};

/** Collapses runs of whitespace and case-folds. For text a person typed. */
function humanText(value: string): string {
	return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Keeps identifier case, collapses whitespace. For values a catalogue owns. */
function identifier(value: string | undefined): string | null {
	if (value === undefined) return null;
	const collapsed = value.trim().replace(/\s+/g, ' ');
	return collapsed === '' ? null : collapsed;
}

/** Digits and a leading `+`. Formatting is presentation, not identity. */
function phoneDigits(value: string): string {
	const trimmed = value.trim();
	const plus = trimmed.startsWith('+') ? '+' : '';
	return plus + trimmed.replace(/\D/g, '');
}

function foldedCode(value: string | undefined): string | null {
	if (value === undefined) return null;
	const folded = value.replace(/\s+/g, '').toLowerCase();
	return folded === '' ? null : folded;
}

export function canonicalSubmission(submission: OrderSubmission): CanonicalSubmission {
	const items = submission.items.map(line => ({
		channelSku: identifier(line.channelSku),
		channelProductId: identifier(line.channelProductId),
		channelVariantId: identifier(line.channelVariantId),
		handle: identifier(line.handle),
		quantity: line.quantity,
	}));

	// Sorted by serialised form: total, stable, and independent of how a client happened to
	// order its lines. Two identical lines sort adjacently rather than being deduplicated —
	// two of the same thing is a real order, not a duplicate.
	items.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));

	return {
		source: submission.source,
		sourceReference: submission.sourceReference.trim(),
		customer: {
			firstName: humanText(submission.customer.firstName),
			lastName: humanText(submission.customer.lastName),
			phone: phoneDigits(submission.customer.phone),
			email: submission.customer.email === undefined ? null : foldedCode(submission.customer.email),
			address: humanText(submission.customer.address),
			city: humanText(submission.customer.city),
			postalCode: foldedCode(submission.customer.postalCode),
			country: humanText(submission.customer.country),
		},
		items,
		selectedOffer: identifier(submission.selectedOffer),
		couponCode: foldedCode(submission.couponCode),
		note: submission.note === undefined ? null : humanText(submission.note),
	};
}

/**
 * The semantic fingerprint of a submission.
 *
 * SHA-256 over the canonical form. Hex, lower case, sixty-four characters — which the
 * database also checks, so a fingerprint computed some other way cannot be stored.
 *
 * The hash is over normalised *content*, never over raw JSON text. Two clients sending the
 * same order with different key ordering or different whitespace produce the same
 * fingerprint, which is the property that stops a formatting change from looking like a
 * changed order.
 *
 * It is not an identifier and is never exposed: it is derived from customer data, so
 * publishing it would leak a value an attacker could confirm a guessed address against.
 */
export function submissionContentHash(submission: OrderSubmission): string {
	return createHash('sha256').update(JSON.stringify(canonicalSubmission(submission)), 'utf8').digest('hex');
}

/**
 * The fingerprint of a body that failed validation.
 *
 * A refused submission still has to be stored idempotently — a landing page retrying a
 * malformed request must not produce a row per attempt — but it has no canonical form,
 * because there is no valid submission to canonicalise. Hashing the received JSON is the
 * honest fallback: two byte-identical refused bodies are one row, and a body that changed
 * at all is treated as a different attempt.
 *
 * Deliberately a different function from {@link submissionContentHash}, and domain-separated
 * by a prefix, so a refused body can never collide with a valid submission's fingerprint.
 */
export function rejectedBodyContentHash(body: unknown): string {
	return createHash('sha256').update(`invalid_submission_schema\u0000${JSON.stringify(body) ?? 'undefined'}`, 'utf8').digest('hex');
}

// ── The durable record, as application code sees it ──────────────────────────────

/**
 * One row of `order_submissions`, without its payload.
 *
 * The omission is deliberate and is the cheapest PII control available: the service writes
 * the customer's details once and never receives them back, so no amount of logging,
 * serialising or returning a record can leak an address. An operator screen that genuinely
 * needs the payload will read it through a separate, deliberate call.
 */
export type OrderSubmissionRecord = {
	readonly id: string;
	readonly source: OrderSource;
	readonly sourceReference: string;
	readonly idempotencyKey: string;
	readonly contentHash: string;

	readonly ingressType: IngressType;
	readonly trustedChannel: IntakeChannel;
	readonly credentialIdentity: string | null;
	readonly trustedDomain: string | null;
	readonly trustedMarketScope: readonly string[] | null;
	readonly reportedDomainOrigin: string | null;
	readonly payloadVersion: string;

	readonly state: SubmissionState;
	readonly failureCode: SubmissionFailureCode | null;
	readonly failureOrigin: ResolutionFailureOrigin | null;
	readonly commercialCommitment: boolean;

	readonly countryIso2: string | null;
	readonly marketId: string | null;
	readonly marketCountryId: string | null;
	readonly marketCode: string | null;
	readonly currency: string | null;
	readonly paymentMethod: PaymentMethod | null;

	readonly canonicalOrderId: string | null;

	readonly receivedAt: Date;
	readonly resolvedAt: Date | null;
};
