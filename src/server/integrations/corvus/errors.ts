/**
 * Errors the CorvusPay adapter raises.
 *
 * Every class carries a stable `code` so callers branch on it rather than on message text,
 * and every message is safe to log: none interpolates a secret, a certificate, an approval
 * code or a cardholder field.
 */

export type CorvusErrorCode =
	| 'configuration_invalid'
	| 'certificate_unavailable'
	| 'request_invalid'
	| 'transport_failure'
	| 'timeout'
	| 'http_error'
	| 'response_unparseable'
	| 'declined'
	| 'not_implemented';

export class CorvusError extends Error {
	readonly code: CorvusErrorCode;
	/** Whether repeating the same call could plausibly succeed. */
	readonly retryable: boolean;

	constructor(code: CorvusErrorCode, message: string, options: {retryable?: boolean; cause?: unknown} = {}) {
		super(message, options.cause === undefined ? undefined : {cause: options.cause});
		this.name = 'CorvusError';
		this.code = code;
		this.retryable = options.retryable ?? false;
	}
}

export function isCorvusError(error: unknown): error is CorvusError {
	return error instanceof CorvusError;
}

/** The management API cannot be called: no client certificate is configured. */
export class CorvusCertificateUnavailableError extends CorvusError {
	constructor() {
		super(
			'certificate_unavailable',
			'No CorvusPay client certificate is configured; the management API (status, complete, refund, next_sub_payment) is blocked until CORVUSPAY_CLIENT_CERT_PEM and CORVUSPAY_CLIENT_KEY_PEM are set.',
		);
		this.name = 'CorvusCertificateUnavailableError';
	}
}
