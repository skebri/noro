'use client';

import {useEffect} from 'react';

import styles from '@/app/error-pages.module.scss';

/**
 * Error boundary for the storefront tree.
 *
 * The application shipped with no error page at all, so an unhandled render error showed
 * whatever the platform produces — an untranslated stack trace in development, a bare framework
 * page in production. On a storefront that is a lost order.
 *
 * Reachable errors here are CRM outages and bad CRM payloads, which is why `reset()` is offered
 * first: the retry re-runs the failed render, and an intermittent upstream failure usually
 * succeeds the second time.
 *
 * The digest is shown deliberately. It is the only handle a customer can quote that ties their
 * report to a specific Sentry event, and the alternative is asking them to describe a stack
 * trace over the phone.
 */
export default function StorefrontError({error, reset}: {error: Error & {digest?: string}; reset: () => void}) {
	useEffect(() => {
		// Server errors are already reported through `instrumentation.ts`; this covers the
		// client-side half, where nothing else is listening.
		console.error('Storefront render failed', {digest: error.digest, message: error.message});
	}, [error]);

	return (
		<div className={styles.shell}>
			<div className={styles.card}>
				<p className={styles.code}>Greška</p>
				<h1 className={styles.title}>Nešto nije u redu</h1>
				<p className={styles.body}>
					Stranicu trenutno ne možemo da prikažemo. Pokušajte ponovo — ako se ponovi, javite nam se i
					rešavamo odmah.
				</p>
				<div className={styles.actions}>
					<button className={styles.button} onClick={reset} type="button">
						Pokušaj ponovo
					</button>
					<a className={`${styles.button} ${styles.buttonQuiet}`} href="/">
						Početna
					</a>
				</div>
				{error.digest ? <p className={styles.reference}>Referenca: {error.digest}</p> : null}
			</div>
		</div>
	);
}
