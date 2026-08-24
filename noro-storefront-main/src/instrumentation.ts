import * as Sentry from '@sentry/nextjs';

/**
 * Next.js instrumentation hook.
 *
 * `register()` runs once per runtime, before any request is served. The dynamic import
 * is required rather than stylistic: a static import would pull the Node-only Sentry
 * build into every runtime Next compiles, including the proxy bundle.
 *
 * `onRequestError` is the only way to see errors thrown inside a Server Component,
 * Server Action or Route Handler. Next catches those, renders the nearest `error.tsx`
 * and does not re-throw, so an uninstrumented deployment shows the user an error page
 * and records nothing anywhere.
 *
 * There is deliberately no `instrumentation-client.ts` yet. It would statically import
 * the browser SDK and add it to the bundle on every page whether or not a DSN is
 * configured, and no DSN is. Browser error reporting comes with the client work in a
 * later phase, when there is somewhere for the events to go.
 */

export async function register(): Promise<void> {
	if (process.env.NEXT_RUNTIME === 'nodejs') {
		await import('../sentry.server.config');
	}
}

export const onRequestError = Sentry.captureRequestError;
