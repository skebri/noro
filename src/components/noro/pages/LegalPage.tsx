import styles from './LegalPage.module.scss';
import {LEGAL_EFFECTIVE_FROM, type LegalPageDefinition} from './legalContent';

/**
 * A legal page, rendered on the server.
 *
 * This is the pilot's substantive change and it is worth being precise about what moved.
 * The version it replaces was a Client Component that fetched `/shop/page` from the browser
 * inside `useEffect`, so every visit rendered the section outline first, then swapped in the
 * real text once a round trip to `crm.noro.rs` completed. Three consequences, all removed by
 * rendering here instead:
 *
 *   1. Google indexed the outline. The crawler does not wait for a client fetch, so what got
 *      indexed for every legal page was a list of headings with "Učitavanje…" underneath.
 *   2. The CRM's hostname, and the fact that the storefront depends on it, were visible in
 *      every visitor's network tab.
 *   3. The page could not be cached. A per-visit fetch is a per-visit CRM request for content
 *      that changes a few times a year.
 *
 * `bodyHtml` is already sanitized — `ContentPage` cannot hold anything else, because
 * `crmContentRepository` is the only code that constructs one.
 */

type LegalPageProps = {
	definition: LegalPageDefinition;
	/** Sanitized CRM prose, or `null` to render the section outline instead. */
	bodyHtml: string | null;
};

export default function LegalPage({definition, bodyHtml}: LegalPageProps) {
	return (
		<div className={styles.legal}>
			<div className={styles.band}>
				<h1>{definition.title}</h1>
				<p>{LEGAL_EFFECTIVE_FROM}</p>
			</div>
			<div className={styles.body}>
				{bodyHtml ? (
					<div className={styles.cms} dangerouslySetInnerHTML={{__html: bodyHtml}} />
				) : (
					definition.sections.map(section => (
						<section key={section}>
							<h2>{section}</h2>
						</section>
					))
				)}
			</div>
		</div>
	);
}
