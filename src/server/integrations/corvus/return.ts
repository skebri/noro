import {verifyCorvusSignature} from './signature';

/**
 * The browser return from the Corvus Form Service (manual v5.3.29, §3.4.1).
 *
 * Success returns always carry `order_number`, `signature`, `language` and `approval_code`,
 * and may carry more (`account_id`, `subscription_exp_date`, and "other parameters depending
 * on the payment configuration"). Cancel returns carry `order_number` and `language` and
 * **no signature**. The portal decides whether the browser arrives by POST or GET, so both
 * are read the same way.
 *
 * Nothing here decides that a payment succeeded. A verified success return proves that
 * Corvus produced these parameters for this store; the acquirer's answer is read from
 * `/status`.
 */

export type CorvusReturnParams = Readonly<Record<string, string>>;

const MAX_PARAMS = 64;
const MAX_VALUE_LENGTH = 512;

/** Reduces query or form parameters to a flat string record; repeated names and oversized values are refused. */
export function corvusReturnParamsFrom(entries: Iterable<[string, string]>): CorvusReturnParams | null {
	const out: Record<string, string> = Object.create(null);
	let count = 0;
	for (const [name, value] of entries) {
		count += 1;
		if (count > MAX_PARAMS) return null;
		if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) return null;
		if (typeof value !== 'string' || value.length > MAX_VALUE_LENGTH) return null;
		if (name in out) return null;
		out[name] = value;
	}
	return out;
}

export type VerifiedSuccessReturn = {
	orderNumber: string;
	approvalCode: string | null;
	language: string | null;
	accountId: string | null;
	subscriptionExpDate: string | null;
	/** Every returned parameter except `signature`, for the audit record. */
	parameters: CorvusReturnParams;
};

export type SuccessReturnVerification =
	| {ok: true; result: VerifiedSuccessReturn}
	| {ok: false; reason: 'missing_order_number' | 'missing_signature' | 'signature_mismatch'};

/** Verifies a success return against the store's secret key. */
export function verifyCorvusSuccessReturn(params: CorvusReturnParams, secretKey: string): SuccessReturnVerification {
	const orderNumber = params.order_number;
	if (typeof orderNumber !== 'string' || orderNumber.length === 0) return {ok: false, reason: 'missing_order_number'};
	if (typeof params.signature !== 'string' || params.signature.length === 0) return {ok: false, reason: 'missing_signature'};
	if (!verifyCorvusSignature(params, secretKey)) return {ok: false, reason: 'signature_mismatch'};

	const parameters: Record<string, string> = Object.create(null);
	for (const [name, value] of Object.entries(params)) {
		if (name !== 'signature') parameters[name] = value;
	}

	return {
		ok: true,
		result: {
			orderNumber,
			approvalCode: params.approval_code ?? null,
			language: params.language ?? null,
			accountId: params.account_id ?? null,
			subscriptionExpDate: params.subscription_exp_date ?? null,
			parameters,
		},
	};
}

/** A cancel return names an order and nothing else that can be trusted. */
export function corvusCancelReturnOrderNumber(params: CorvusReturnParams): string | null {
	const orderNumber = params.order_number;
	return typeof orderNumber === 'string' && orderNumber.length > 0 ? orderNumber : null;
}
