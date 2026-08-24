/**
 * Structured-data serialization.
 *
 * Kept separate from `sanitize.ts` on purpose: this is pure string manipulation
 * with no dependencies, while `sanitize.ts` pulls in DOMPurify (~11 kB gzipped).
 * The landing-page funnel at `/[slug]` needs only this function, and it is the
 * highest-traffic conversion route in the application.
 */

/**
 * Serialize a value for embedding in `<script type="application/ld+json">`.
 *
 * `JSON.stringify` does not escape `<`, so a string containing `</script>`
 * closes the tag early and everything after it is parsed as markup. Structured
 * data on the landing pages is built from CRM-editable fields (`FAQ_ITEMS`,
 * `PRODUCT_NAME`), which puts this within reach of a content editor.
 *
 * Escaping as `\uXXXX` keeps the output valid JSON — these characters only ever
 * occur inside JSON string values, never as structural syntax.
 */
export function serializeJsonLd(data: unknown): string {
	return JSON.stringify(data)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		// U+2028/U+2029 are legal in JSON strings but terminate a JavaScript line.
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');
}
