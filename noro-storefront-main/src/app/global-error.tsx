'use client';

import {useEffect} from 'react';

import styles from '@/app/error-pages.module.scss';

/**
 * Last resort: an error thrown by the root layout itself.
 *
 * When this renders, the root layout did not, so this component owns the whole
 * document — `<html>` and `<body>` are required here and are not a mistake. That
 * also means no globals.scss, no fonts and no CSS custom properties, which is why
 * `error-pages.module.scss` carries a literal fallback for every colour it uses.
 *
 * It sits at the top of `src/app/` rather than inside `(storefront)/` on purpose: a failure to
 * resolve the market is exactly the class of error that prevents the storefront layout from
 * rendering at all.
 */
export default function GlobalError({error, reset}: {error: Error & {digest?: string}; reset: () => void}) {
	useEffect(() => {
		console.error('Root layout failed to render', {digest: error.digest, message: error.message});
	}, [error]);

	return (
		<html lang="sr">
			<body>
				<div className={`${styles.shell} ${styles.shellStandalone}`}>
					<div className={styles.card}>
						<p className={styles.code}>Greška</p>
						<h1 className={styles.title}>Sajt trenutno nije dostupan</h1>
						<p className={styles.body}>Radimo na tome. Osvežite stranicu za nekoliko trenutaka.</p>
						<div className={styles.actions}>
							<button className={styles.button} onClick={reset} type="button">
								Osveži
							</button>
						</div>
						{error.digest ? <p className={styles.reference}>Referenca: {error.digest}</p> : null}
					</div>
				</div>
			</body>
		</html>
	);
}
