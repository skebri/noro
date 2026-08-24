import styles from '@/components/noro/pages/LegalPage.module.scss';

/**
 * A CMS page that has content in the CRM but no component here.
 *
 * The route this replaced rendered a hardcoded placeholder for any handle it did not recognise,
 * so a page the marketing team published in the CRM appeared as an empty shell on the
 * storefront. Rendering the CRM's own prose instead means publishing a page is enough to make it
 * live, and it is what makes the handle list in this route open rather than fixed.
 *
 * Borrows the legal pages' stylesheet on purpose. Both render a title band above a column of
 * prose, and a second near-identical stylesheet would drift from the first.
 *
 * `bodyHtml` is sanitized at the repository boundary, before it reaches any component — see
 * `crmContentRepository`.
 */

type GenericPageProps = {
	title: string | null;
	/** Sanitized CRM prose. Callers check for substance; this renders what it is given. */
	bodyHtml: string;
};

export default function GenericPage({title, bodyHtml}: GenericPageProps) {
	return (
		<div className={styles.legal}>
			{title ? (
				<div className={styles.band}>
					<h1>{title}</h1>
				</div>
			) : null}
			<div className={styles.body}>
				<div className={styles.cms} dangerouslySetInnerHTML={{__html: bodyHtml}} />
			</div>
		</div>
	);
}
