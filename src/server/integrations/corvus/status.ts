import {parseCorvusMinorAmount} from './amount';
import {CorvusError} from './errors';
import {child, leafValues, parseCorvusXml} from './xml';

/**
 * `/status` — request construction and response parsing (manual v5.3.29, §4.1.10, §6.3.11).
 *
 * The response is the only evidence this application accepts before calling a payment
 * paid: a signed browser return proves the buyer came back, `/status` proves what the
 * acquirer said. Everything the payment record needs is here — status, response code,
 * amount in minor units, numeric currency, RRN, approval code, card brand and mask,
 * transaction type — so that no field is ever taken from the redirect instead.
 */

/** `yyyyMMddHHmmss`, UTC. The manual specifies the format, not the zone; UTC is stated in the request log. */
export function corvusStatusTimestamp(now: Date = new Date()): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return (
		`${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}` +
		`${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}`
	);
}

/** Transaction types listed in §4.1.10. Only the ones this integration can meet are named. */
export const CORVUS_TRANSACTION_TYPES: Readonly<Record<string, string>> = {
	'0': 'regular',
	'1': 'initial_subscription',
	'2': 'next_subscription',
	'3': 'card_storage_save',
	'4': 'card_storage_use',
	'16': 'google_pay',
	'17': 'apple_pay',
};

export type CorvusTransactionStatus = {
	orderNumber: string | null;
	/** Lowercase provider status, e.g. `authorized`, `completed`, `pre_authorized`, `declined`, `voided`, `refunded`. */
	status: string | null;
	responseCode: number | null;
	responseMessage: string | null;
	/** Integer minor units, as Corvus reports it. */
	amountMinor: number | null;
	/** Numeric ISO 4217 code, e.g. `978`. */
	currencyCode: string | null;
	transactionDateTime: string | null;
	cardType: string | null;
	/** Masked PAN as Corvus returns it (never a full PAN). */
	maskedCard: string | null;
	/** Retrieval reference number. */
	rrn: string | null;
	approvalCode: string | null;
	acquirerCode: string | null;
	transactionType: string | null;
	installments: number | null;
	additionalOrderNumber: string | null;
	/** `<subscription-exp-date>` / `<account-id>` when the store returns them. */
	subscriptionExpDate: string | null;
	accountId: string | null;
};

function integer(value: string | null | undefined): number | null {
	if (typeof value !== 'string' || !/^-?\d{1,12}$/.test(value.trim())) return null;
	return Number.parseInt(value.trim(), 10);
}

/**
 * Parses a `/status` body.
 *
 * Accepts `<trans-status>` (the documented shape) and the older `<order>` shape the
 * management examples use, because §6.3 shows both element vocabularies. An `<errors>`
 * document is surfaced as a `CorvusError` carrying the description — that is how Corvus
 * reports an expired preauthorization (§6.2) and an unknown order.
 */
export function parseCorvusStatusResponse(body: string): CorvusTransactionStatus {
	const root = parseCorvusXml(body);

	if (root.name === 'errors') {
		const description = child(root, 'description')?.text ?? 'unspecified error';
		throw new CorvusError('http_error', `CorvusPay reported an error: ${description}`);
	}
	if (root.name !== 'trans-status' && root.name !== 'order') {
		throw new CorvusError('response_unparseable', `Unexpected CorvusPay response root <${root.name}>.`);
	}

	const values = leafValues(root);
	const pick = (...names: string[]): string | null => {
		for (const name of names) {
			const value = values[name];
			if (typeof value === 'string' && value.length > 0) return value;
		}
		return null;
	};

	return {
		orderNumber: pick('order-number'),
		status: pick('status')?.toLowerCase() ?? null,
		responseCode: integer(pick('response-code')),
		responseMessage: pick('response-message'),
		amountMinor: parseCorvusMinorAmount(pick('transaction-amount')),
		currencyCode: pick('currency-code', 'transaction-currency'),
		transactionDateTime: pick('transaction-date-and-time'),
		cardType: pick('cc-type'),
		maskedCard: pick('card-details'),
		rrn: pick('reference-number'),
		approvalCode: pick('approval-code'),
		acquirerCode: pick('acquirer-code'),
		transactionType: pick('transaction-type'),
		installments: integer(pick('installments-number')),
		additionalOrderNumber: pick('additional_order_number', 'additional-order-number'),
		subscriptionExpDate: pick('subscription-exp-date'),
		accountId: pick('account-id'),
	};
}

/**
 * The provider statuses that mean money was captured or reserved.
 *
 * From the management examples (§6.3) and the POS status vocabulary (§4.2.1): a sale that
 * was approved reads `authorized` (older examples) or `completed`; a preauthorization reads
 * `pre_authorized` / `authorized` with `require-complete=true`; `voided`, `refunded`,
 * `partially_refunded`, `declined` are terminal outcomes. Response code `0` is the only
 * approval (§5), so a status is trusted only when the code agrees.
 */
export type CorvusOutcome = 'approved_sale' | 'approved_preauth' | 'partially_completed' | 'declined' | 'voided' | 'refunded' | 'partially_refunded' | 'unknown';

export function corvusOutcomeOf(status: CorvusTransactionStatus, requireComplete: boolean): CorvusOutcome {
	const value = status.status ?? '';
	if (value === 'declined' || (status.responseCode !== null && status.responseCode !== 0 && value === '')) return 'declined';
	if (status.responseCode !== null && status.responseCode !== 0 && ['authorized', 'completed', 'pre_authorized'].includes(value)) {
		// A non-zero response code is a decline (§5) whatever the status text says; the
		// §6.3.11 example pairs `completed` with a `2001` timeout to make exactly this point.
		return 'declined';
	}
	switch (value) {
		case 'completed':
			return 'approved_sale';
		case 'pre_authorized':
			return 'approved_preauth';
		case 'authorized':
			return requireComplete ? 'approved_preauth' : 'approved_sale';
		case 'partially_completed':
			return 'partially_completed';
		case 'voided':
		case 'reversed':
			return 'voided';
		case 'refunded':
			return 'refunded';
		case 'partially_refunded':
			return 'partially_refunded';
		default:
			return 'unknown';
	}
}
