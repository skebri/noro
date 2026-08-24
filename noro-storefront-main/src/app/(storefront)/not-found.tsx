import type {Metadata} from 'next';

import styles from '@/app/error-pages.module.scss';

/**
 * 404 for the storefront tree, rendered whenever a page calls `notFound()`.
 *
 * Marked `noindex`. Next.js returns a real 404 status here, but a status alone does not stop a
 * URL that was linked from somewhere being kept in the index, and a 404 that competes with real
 * pages for crawl budget is worth closing off explicitly.
 *
 * The links out are plain `<a>` elements: both targets are still Pages Router routes, which
 * `next/link` cannot soft-navigate to from here anyway.
 */

export const metadata: Metadata = {
	title: 'Stranica nije pronađena',
	robots: {index: false, follow: false},
};

export default function StorefrontNotFound() {
	return (
		<div className={styles.shell}>
			<div className={styles.card}>
				<p className={styles.code}>404</p>
				<h1 className={styles.title}>Ova stranica ne postoji</h1>
				<p className={styles.body}>
					Možda je link zastareo ili je adresa pogrešno napisana. Pogledajte ponudu ili se vratite na
					početnu.
				</p>
				<div className={styles.actions}>
					<a className={styles.button} href="/collections/shop">
						Pogledaj proizvode
					</a>
					<a className={`${styles.button} ${styles.buttonQuiet}`} href="/">
						Početna
					</a>
				</div>
			</div>
		</div>
	);
}
