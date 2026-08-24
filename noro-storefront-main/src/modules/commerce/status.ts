/**
 * Canonical status model.
 *
 * The business problem this exists to solve, in the owner's words: statuses stay
 * trapped in the courier panels and never come back, so every reckoning of what was
 * delivered, returned or collected is done by hand. Five providers — TOPOMS,
 * EcomSoft, Trackify CG, Trackify MK, Trackify HR — each with its own vocabulary,
 * and four of the five currently have no automated integration at all.
 *
 * Two decisions shape everything below.
 *
 * **The raw provider status is never discarded.** `normalized` is what the domain
 * reasons about; `raw` is what the provider actually said. Keeping both means a
 * mapping mistake is recoverable — the raw history can be re-normalised — and a
 * dispute with a courier can be settled with their own words rather than our
 * paraphrase. A normalised-only model throws away the evidence.
 *
 * **An unrecognised raw status is never guessed.** It maps to `unknown`, which is a
 * non-terminal state that raises an operator exception. The alternative — falling
 * back to something plausible like `in_transit` — silently invents facts about
 * parcels, and the error only surfaces weeks later when settlement does not
 * reconcile. See §11 of the owner brief: nothing may be logged and discarded.
 *
 * **No provider mappings live in this file, deliberately.** No TOPOMS, EcomSoft or
 * Trackify status vocabulary exists anywhere in this repository, and none was
 * invented. `StatusMapper` is the seam they plug into once the vocabularies are
 * confirmed; see section X of docs/architecture/09-integration-audit.md.
 */

/**
 * The canonical shipment lifecycle.
 *
 * Ordered roughly by progression, but the model is a set rather than a sequence:
 * providers skip states, and some report `delivered` and payment together.
 */
export const SHIPMENT_STATUSES = [
	/** Canonical shipment record exists. Nothing has been sent to a provider yet. */
	'created',
	/** Sent to the provider; no confirmation received. The ambiguous state a retry must be safe in. */
	'submitted',
	/** Provider confirmed and (usually) issued a tracking number. */
	'registered',
	/** Moving through the provider's network. */
	'in_transit',
	/** With a courier for final delivery. Often the last state before a COD outcome. */
	'out_for_delivery',
	/** A delivery attempt failed but the parcel is still in the network — not terminal. */
	'delivery_attempted',
	/** Customer received the parcel. */
	'delivered',
	/**
	 * Customer declined at the door.
	 *
	 * Separate from `returned` because in a COD business this is the dominant failure
	 * mode and the dominant cost: refusal is the customer's decision and drives
	 * marketing and fraud analysis, while `returned` is the parcel's physical movement
	 * back. Collapsing them makes refusal rate — the number this business most needs —
	 * uncomputable.
	 */
	'refused',
	/** Physically back with the sender. */
	'returned',
	/** Cancelled before delivery, by us or by the provider. */
	'cancelled',
	/** Provider lost or destroyed the parcel. Terminal, and a financial claim. */
	'lost',
	/**
	 * The provider rejected the shipment, or a permanent error ended it.
	 *
	 * Distinct from `unknown`: this is a status we understood and it was bad news.
	 */
	'failed',
	/**
	 * A raw status arrived that no mapper recognised.
	 *
	 * Not terminal, and not an error in the provider — an error in our mapping. The
	 * raw value is preserved and an operator resolves it, which is also how new
	 * provider statuses get discovered rather than silently mistranslated.
	 */
	'unknown',
] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

/**
 * Statuses after which a provider will report nothing further.
 *
 * This drives polling: with four providers likely on polling and rate limits nobody
 * has confirmed yet, continuing to poll settled shipments is how a quota gets spent
 * on parcels that were delivered last month.
 *
 * `unknown` is **not** terminal. Polling continues, because the next raw value may be
 * one we do recognise.
 */
const TERMINAL: ReadonlySet<ShipmentStatus> = new Set([
	'delivered',
	'returned',
	'cancelled',
	'lost',
	'failed',
]);

export function isTerminal(status: ShipmentStatus): boolean {
	return TERMINAL.has(status);
}

/**
 * Statuses that mean no revenue will be collected from this shipment.
 *
 * `refused` is here and is not terminal: the customer said no, but the parcel is
 * still travelling back and will report further states.
 */
const REVENUE_LOST: ReadonlySet<ShipmentStatus> = new Set(['refused', 'returned', 'cancelled', 'lost', 'failed']);

export function isRevenueLost(status: ShipmentStatus): boolean {
	return REVENUE_LOST.has(status);
}

/**
 * Whether a shipment should still be polled for updates.
 *
 * `created` is excluded because nothing has been sent yet — there is nothing on the
 * provider's side to ask about.
 */
export function shouldPoll(status: ShipmentStatus): boolean {
	return status !== 'created' && !isTerminal(status);
}

/**
 * How an error should be handled, per §11 of the owner brief: every failure is
 * either retryable or needs a human. There is no third option, and nothing is
 * logged and dropped.
 */
export type ErrorDisposition = 'retryable' | 'requires_operator';

/**
 * Canonical error classes, independent of provider error codes.
 *
 * A provider's own code is preserved verbatim in `errorCode`; this is the class we
 * route on. The distinction matters because `oms_timeout` and `invalid_postal_code`
 * both fail a shipment but only one of them will ever succeed on retry.
 */
export const ERROR_CLASSES = {
	/** Provider unreachable, timed out, or returned 5xx. Retry with backoff. */
	provider_unavailable: 'retryable',
	/** Rate limited. Retry after the provider's window. */
	rate_limited: 'retryable',
	/** Credentials rejected. Retrying with the same credentials cannot help. */
	authentication_failed: 'requires_operator',
	/** Provider rejected the payload — missing postal code, malformed phone. */
	validation_failed: 'requires_operator',
	/** Country did not normalise. See modules/markets/country.ts. */
	unknown_country: 'requires_operator',
	/** No route configured for this country/market pair. */
	no_route: 'requires_operator',
	/** SKU has no mapping for this provider. */
	unknown_sku: 'requires_operator',
	/** Provider reports an existing shipment for this reference. Usually benign — see idempotency. */
	duplicate: 'requires_operator',
	/** Currency did not match what the route expects. A routing or pricing bug, not a data-entry one. */
	currency_mismatch: 'requires_operator',
	/** A raw status arrived that no mapper recognised. */
	unmapped_status: 'requires_operator',
} as const satisfies Record<string, ErrorDisposition>;

export type ErrorClass = keyof typeof ERROR_CLASSES;

export function dispositionOf(errorClass: ErrorClass): ErrorDisposition {
	return ERROR_CLASSES[errorClass];
}

export function isRetryable(errorClass: ErrorClass): boolean {
	return ERROR_CLASSES[errorClass] === 'retryable';
}

/**
 * A normalised status reading, with the provider's own words kept alongside.
 *
 * Field names mirror the columns the owner brief asks for in §4
 * (`oms_status_raw`, `oms_status_normalized`, `oms_error_code`, …) without the
 * `oms_` prefix, which the surrounding type already supplies.
 */
export type ShipmentStatusReading = {
	/** What the domain reasons about. */
	readonly normalized: ShipmentStatus;
	/**
	 * Exactly what the provider said, unmodified.
	 *
	 * `null` only for `created`, which we assert ourselves before any provider has
	 * been contacted.
	 */
	readonly raw: string | null;
	/** The provider's own error code, verbatim. Not interpreted. */
	readonly errorCode: string | null;
	/** The provider's own error message, verbatim. */
	readonly errorMessage: string | null;
	/** Our classification of `errorCode`, which decides retry versus operator. */
	readonly errorClass: ErrorClass | null;
	/** Provider's shipment or waybill reference, once issued. */
	readonly trackingNumber: string | null;
	/** When this reading was taken. Drives polling intervals and staleness alerts. */
	readonly syncedAt: Date;
};

/**
 * Per-provider translation from raw provider vocabulary to canonical status.
 *
 * One implementation per provider account. `capabilities` is explicit rather than
 * assumed, because the providers differ and none of the differences is verified yet:
 * §3 of the owner brief is emphatic that an adapter must not pretend to support a
 * method it does not.
 */
export interface StatusMapper {
	readonly provider: string;

	/**
	 * Translates one raw provider status.
	 *
	 * Must return `unknown` rather than throwing, and must never return a guess. The
	 * caller pairs `unknown` with the `unmapped_status` error class and raises an
	 * operator exception.
	 */
	toCanonical(raw: string): ShipmentStatus;

	/** Translates a provider error code to a canonical class, or `null` if unrecognised. */
	classifyError?(code: string): ErrorClass | null;
}

/**
 * Builds a mapper from a lookup table.
 *
 * Keys are compared case-insensitively and with surrounding whitespace removed,
 * because provider payloads are inconsistent about both and a trailing space is not
 * a different status.
 *
 * Every table is empty until the provider vocabularies are confirmed. A mapper built
 * from an empty table returns `unknown` for everything, which surfaces the gap as a
 * queue of operator exceptions rather than as silently wrong data — the correct
 * behaviour for an integration that is not finished.
 */
export function createStatusMapper(
	provider: string,
	table: Readonly<Record<string, ShipmentStatus>>,
	errorTable: Readonly<Record<string, ErrorClass>> = {},
): StatusMapper {
	const statuses = new Map<string, ShipmentStatus>();
	for (const [raw, canonical] of Object.entries(table)) {
		statuses.set(normalizeKey(raw), canonical);
	}

	const errors = new Map<string, ErrorClass>();
	for (const [code, errorClass] of Object.entries(errorTable)) {
		errors.set(normalizeKey(code), errorClass);
	}

	return {
		provider,
		toCanonical(raw: string): ShipmentStatus {
			return statuses.get(normalizeKey(raw)) ?? 'unknown';
		},
		classifyError(code: string): ErrorClass | null {
			return errors.get(normalizeKey(code)) ?? null;
		},
	};
}

function normalizeKey(value: string): string {
	return value.trim().toLowerCase();
}

/**
 * Applies a mapper and assembles a full reading.
 *
 * The `unknown` case is wired here rather than left to each caller, so that an
 * unmapped status cannot reach the domain without its `unmapped_status` class
 * attached and therefore cannot escape the exception queue.
 */
export function readStatus(
	mapper: StatusMapper,
	input: {
		raw: string;
		errorCode?: string | null;
		errorMessage?: string | null;
		trackingNumber?: string | null;
		syncedAt?: Date;
	},
): ShipmentStatusReading {
	const normalized = mapper.toCanonical(input.raw);
	const errorCode = input.errorCode ?? null;

	let errorClass: ErrorClass | null = null;
	if (normalized === 'unknown') {
		errorClass = 'unmapped_status';
	} else if (errorCode !== null) {
		errorClass = mapper.classifyError?.(errorCode) ?? null;
	}

	return {
		normalized,
		raw: input.raw,
		errorCode,
		errorMessage: input.errorMessage ?? null,
		errorClass,
		trackingNumber: input.trackingNumber ?? null,
		syncedAt: input.syncedAt ?? new Date(),
	};
}

/**
 * The reading for a shipment we have created but not yet sent.
 *
 * `raw` is null here and only here: no provider has spoken yet, and inventing a
 * placeholder string would make the null check meaningless everywhere else.
 */
export function createdReading(syncedAt: Date = new Date()): ShipmentStatusReading {
	return {
		normalized: 'created',
		raw: null,
		errorCode: null,
		errorMessage: null,
		errorClass: null,
		trackingNumber: null,
		syncedAt,
	};
}

/**
 * Settlement state, tracked separately from the shipment.
 *
 * Delivery and money are different timelines and the gap between them is where the
 * business currently loses visibility. A parcel can be `delivered` while its COD is
 * still `collected` and not yet `remitted`, and the owner brief §9 notes the
 * couriers in BA, MK, ME and HR deduct their own costs before remitting — so the
 * amount that arrives is already net, and reconciliation needs both numbers.
 */
export const SETTLEMENT_STATUSES = [
	/** No money expected — a card order, or nothing collected yet. */
	'not_applicable',
	/** COD is expected but not yet reported collected. */
	'pending',
	/** Provider reports the cash was taken from the customer. */
	'collected',
	/** Provider reports it in a remittance batch, not yet in our account. */
	'remitted',
	/** Matched against a bank credit, net of courier fees. */
	'reconciled',
	/** Expected and will not arrive. Requires a decision, never automatic. */
	'written_off',
] as const;

export type SettlementStatus = (typeof SETTLEMENT_STATUSES)[number];
