import * as Sentry from '@sentry/nextjs';

import {redact} from '@/server/logging';

/**
 * Sentry, server runtime.
 *
 * Loaded by `src/instrumentation.ts` before anything else runs, which is why it reads
 * `process.env` directly instead of `src/server/env.ts`: that module validates the
 * whole configuration and imports `server-only`, and a validation failure here would
 * take out error reporting exactly when it is most needed.
 *
 * With no `SENTRY_DSN` the SDK initialises inert — no network calls, no overhead — so
 * this file is safe to load in development and in CI without a project configured.
 *
 * **PII.** `sendDefaultPii` stays false, which keeps headers, cookies and request
 * bodies out of events. That is not sufficient on its own: an exception message
 * routinely carries the value that caused it, and for this application that value is
 * often an email or a phone number. So every event passes through the same `redact`
 * used for logging before it leaves the process. Sentry is a third-party processor and
 * a customer's address has no reason to be in it.
 */

const dsn = process.env.SENTRY_DSN;

Sentry.init({
	dsn,
	// Vercel sets this to `production`, `preview` or `development`.
	environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
	release: process.env.VERCEL_GIT_COMMIT_SHA,

	// Tracing is off until there is a reason to pay for it. Error reporting is the
	// requirement; performance sampling on every request is a separate decision with
	// its own cost, and turning it on later is one value.
	tracesSampleRate: 0,

	// Local variables in stack frames are the single richest source of accidental PII
	// leakage — an order object in scope puts the whole customer in the event.
	includeLocalVariables: false,

	sendDefaultPii: false,

	beforeSend(event) {
		if (event.request) {
			// Query strings carry `?email=` on the abandoned-cart links, and Sentry
			// records the URL even with `sendDefaultPii` off.
			delete event.request.cookies;
			delete event.request.headers;
			delete event.request.data;
			if (event.request.query_string) event.request.query_string = '[redacted]';
		}

		if (event.user) {
			// An opaque id is useful for grouping; everything else about the user is not
			// ours to send.
			event.user = event.user.id ? {id: String(event.user.id)} : {};
		}

		return redact(event) as typeof event;
	},
});
