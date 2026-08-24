/**
 * A circuit breaker.
 *
 * Without one, a CRM that has stopped responding turns every page request into a wait
 * for the full timeout. Ten seconds of dead time per request, multiplied by the
 * concurrency a traffic spike brings, exhausts the function concurrency limit and takes
 * down the routes that do not need the CRM at all. The breaker converts that slow
 * failure into an immediate one, which is both cheaper and easier to serve a fallback
 * for.
 *
 * **The serverless caveat, stated plainly.** State lives in the process, so each warm
 * instance keeps its own breaker and a fleet of cold starts has none. This is therefore
 * not fleet-wide protection: it stops one instance from hammering a dead dependency for
 * the length of its life, which is the failure mode that actually causes the outage
 * above. Fleet-wide breaking would need shared state, and putting that in Postgres
 * means a database round trip on the path that exists to avoid round trips.
 *
 * Three states, standard shape. Closed passes calls through. Open rejects immediately
 * for `resetAfterMs`. Half-open lets a single probe through — one, not a burst, because
 * a burst against a recovering dependency knocks it over again.
 */

export type CircuitState = 'closed' | 'open' | 'half_open';

export type CircuitBreakerOptions = {
	/** Consecutive failures before opening. */
	failureThreshold: number;
	/** How long to stay open before allowing a probe. */
	resetAfterMs: number;
	/** Successful probes needed to close again. */
	successThreshold: number;
};

const DEFAULTS: CircuitBreakerOptions = {
	// Three, not one: a single 502 from a load balancer mid-deploy is normal, and
	// opening on it would make every CRM deploy an outage here.
	failureThreshold: 3,
	// Long enough to ride out a restart, short enough that recovery is not noticed.
	resetAfterMs: 10_000,
	successThreshold: 1,
};

export class CircuitOpenError extends Error {
	readonly openedFor: number;

	constructor(name: string, openedFor: number) {
		super(`Circuit "${name}" is open; not attempting the call.`);
		this.name = 'CircuitOpenError';
		this.openedFor = openedFor;
	}
}

export class CircuitBreaker {
	private state: CircuitState = 'closed';
	private failures = 0;
	private successes = 0;
	private openedAt = 0;
	/** Set while a half-open probe is in flight, so only one is admitted. */
	private probing = false;

	private readonly options: CircuitBreakerOptions;

	constructor(
		readonly name: string,
		options: Partial<CircuitBreakerOptions> = {},
	) {
		this.options = {...DEFAULTS, ...options};
	}

	get currentState(): CircuitState {
		// Recomputed on read rather than by timer: a serverless instance is frozen
		// between invocations, so a `setTimeout` scheduled during one request may fire
		// arbitrarily late or never.
		if (this.state === 'open' && Date.now() - this.openedAt >= this.options.resetAfterMs) {
			this.state = 'half_open';
			this.probing = false;
			this.successes = 0;
		}
		return this.state;
	}

	/**
	 * Runs `operation` if the circuit allows it.
	 *
	 * `isFailure` decides what counts against the circuit. It defaults to counting
	 * everything, which is wrong for this integration: a 404 is a perfectly healthy
	 * response and must not open the circuit, or one request for a deleted product
	 * would take out the catalog.
	 */
	async run<T>(operation: () => Promise<T>, isFailure: (error: unknown) => boolean = () => true): Promise<T> {
		const state = this.currentState;

		if (state === 'open') {
			throw new CircuitOpenError(this.name, Date.now() - this.openedAt);
		}

		if (state === 'half_open') {
			if (this.probing) throw new CircuitOpenError(this.name, Date.now() - this.openedAt);
			this.probing = true;
		}

		try {
			const result = await operation();
			this.onSuccess();
			return result;
		} catch (error) {
			if (isFailure(error)) this.onFailure();
			else this.onSuccess();
			throw error;
		} finally {
			this.probing = false;
		}
	}

	private onSuccess(): void {
		if (this.state === 'half_open') {
			this.successes += 1;
			if (this.successes >= this.options.successThreshold) this.close();
			return;
		}
		this.failures = 0;
	}

	private onFailure(): void {
		// A failed probe returns straight to open; the dependency has not recovered.
		if (this.state === 'half_open') {
			this.open();
			return;
		}

		this.failures += 1;
		if (this.failures >= this.options.failureThreshold) this.open();
	}

	private open(): void {
		this.state = 'open';
		this.openedAt = Date.now();
		this.successes = 0;
	}

	private close(): void {
		this.state = 'closed';
		this.failures = 0;
		this.successes = 0;
	}

	/** Test seam. Never called by application code. */
	reset(): void {
		this.close();
		this.state = 'closed';
		this.openedAt = 0;
		this.probing = false;
	}
}
