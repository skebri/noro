/**
 * The CRM failure taxonomy.
 *
 * Callers need to distinguish these because the correct response differs sharply. A
 * product page that gets `NotFound` should render a 404; one that gets `Unavailable`
 * should serve stale cache and stay up. Today every failure is `null`, so every caller
 * treats a CRM outage as "this product does not exist" — which is how an outage becomes
 * a site full of 404s that Google then recrawls.
 */

export type CrmErrorKind =
	/** 404 from the CRM. The thing genuinely is not there. */
	| 'not_found'
	/** 4xx other than 404 and 429: our request was wrong. Retrying will not help. */
	| 'bad_request'
	/** 401 or 403. Almost always misconfiguration. */
	| 'unauthorized'
	/** 5xx, 429, a network failure, or a timeout. Transient by assumption. */
	| 'unavailable'
	/** The response arrived but did not match its schema. */
	| 'invalid_response';

export class CrmError extends Error {
	readonly kind: CrmErrorKind;
	readonly endpoint: string;
	readonly status: number | undefined;
	/** How many attempts were made in total, including the first. */
	readonly attempts: number;
	/**
	 * How long the CRM asked us to wait, from `Retry-After`.
	 *
	 * Present only when the server sent one. Obeying it matters: guessing a backoff when
	 * the dependency has explicitly said when to come back is how a 429 becomes a storm.
	 */
	readonly retryAfterMs: number | undefined;

	constructor(
		kind: CrmErrorKind,
		message: string,
		context: {
			endpoint: string;
			status?: number | undefined;
			attempts?: number;
			retryAfterMs?: number | undefined;
			cause?: unknown;
		},
	) {
		super(message, context.cause === undefined ? undefined : {cause: context.cause});
		this.name = 'CrmError';
		this.kind = kind;
		this.endpoint = context.endpoint;
		this.status = context.status;
		this.attempts = context.attempts ?? 1;
		this.retryAfterMs = context.retryAfterMs;
	}

	/**
	 * Whether serving stale or degraded content is the right response.
	 *
	 * True exactly when the CRM is at fault and the data may well be fine next time. A
	 * `not_found` is excluded deliberately: falling back to cached content for a deleted
	 * product keeps it purchasable.
	 */
	get isTransient(): boolean {
		return this.kind === 'unavailable';
	}

	/**
	 * Whether another attempt could plausibly succeed.
	 *
	 * Identical to `isTransient` by construction, and kept as a separate name because the
	 * two questions are asked by different code for different reasons — the retry loop asks
	 * this, a route handler asks the other — and they will diverge the first time a kind is
	 * added that is worth retrying but not worth serving stale content for.
	 */
	get isRetryable(): boolean {
		return this.isTransient;
	}
}

export function isCrmError(error: unknown): error is CrmError {
	return error instanceof CrmError;
}

export function isCrmNotFound(error: unknown): boolean {
	return isCrmError(error) && error.kind === 'not_found';
}
