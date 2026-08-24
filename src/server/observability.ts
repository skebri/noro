import * as Sentry from '@sentry/nextjs';

import {type LogContext, logger} from './logging';

/**
 * Reporting for failures the application catches and handles.
 *
 * `onRequestError` in `src/instrumentation.ts` already captures anything that escapes a
 * Server Component, Action or Route Handler. This is for the other case, which is the
 * more common one in a commerce system: a failure that is handled — the CRM timed out
 * and the page fell back to cache, an outbox delivery exhausted its retries, a webhook
 * arrived with a signature that did not verify. None of those throw, and all of them
 * need to be visible.
 *
 * Every call goes to both destinations on purpose. The log line keeps the event in the
 * platform's own log stream, correlated by request id and searchable without leaving
 * Vercel; Sentry gives it grouping, a stack and alerting. Sending only to Sentry means
 * losing the event whenever the DSN is unset, which is the current state.
 */

export type ReportContext = LogContext & {
	/** Distinguishes a handled degradation from a genuine fault when triaging. */
	severity?: 'warning' | 'error';
	/** Tags to group by in Sentry, e.g. `{integration: 'crm', endpoint: 'orders'}`. */
	tags?: Record<string, string>;
};

export function reportError(message: string, error: unknown, context: ReportContext = {}): void {
	const {severity = 'error', tags, ...logContext} = context;

	// Redaction happens inside the logger; nothing is pre-scrubbed here, so a caller
	// cannot bypass it by formatting the payload themselves.
	logger.child(logContext)[severity === 'warning' ? 'warn' : 'error'](message, {error});

	Sentry.captureException(error, scope => {
		scope.setLevel(severity);
		// `redact` runs again in `beforeSend`; this only shapes the event.
		scope.setContext('detail', {message, ...logContext});
		if (tags) scope.setTags(tags);
		return scope;
	});
}

/**
 * Records an event that is not an error but should be visible — a fallback taken, a
 * circuit breaker opening, an outbox batch draining slower than its schedule.
 */
export function reportEvent(message: string, context: ReportContext = {}): void {
	const {severity = 'warning', tags, ...logContext} = context;

	logger.child(logContext)[severity === 'warning' ? 'warn' : 'error'](message);

	Sentry.captureMessage(message, scope => {
		scope.setLevel(severity);
		scope.setContext('detail', {...logContext});
		if (tags) scope.setTags(tags);
		return scope;
	});
}
