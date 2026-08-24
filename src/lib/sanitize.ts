import DOMPurify from 'isomorphic-dompurify';

/**
 * Sanitization for CMS HTML that originates outside this application.
 *
 * The storefront renders `body_html` and `product.description` straight from the
 * CRM through `dangerouslySetInnerHTML`. Without sanitization, anyone who can
 * edit CRM content — or anyone who compromises the CRM — gets script execution
 * on the storefront origin. That origin holds the cart, the customer's contact
 * details and, once card payments ship, the payment surface. CRM HTML is
 * untrusted input, because the trust boundary is the browser origin rather than
 * the organisation.
 *
 * `isomorphic-dompurify` applies the same allowlist on the server (via jsdom)
 * and in the browser, so content loaded in `getServerSideProps` and content
 * loaded from a `useEffect` are filtered identically.
 *
 * Every rule below is covered by `sanitize.test.ts`. Three of them are
 * non-obvious enough that the first draft of this file got them wrong; see the
 * notes on `#text`, `USE_PROFILES` and `URI_SAFE_ATTR`.
 */

/**
 * Tags a content editor legitimately needs for prose. Everything else —
 * `<script>`, `<style>`, `<iframe>`, `<object>`, `<form>`, `<input>`, `<svg>`,
 * `<math>` — is dropped.
 *
 * `#text` must be listed explicitly. With `KEEP_CONTENT: false`, DOMPurify drops
 * text nodes unless `#text` is allowed, which silently empties every element and
 * would have rendered the legal pages as bare headings.
 */
const ALLOWED_TAGS = [
	'#text',
	'p', 'br', 'hr', 'div', 'span',
	'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
	'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'small', 'mark',
	'ul', 'ol', 'li', 'dl', 'dt', 'dd',
	'blockquote', 'q', 'cite', 'pre', 'code',
	'a', 'img', 'figure', 'figcaption',
	'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
];

/**
 * `style` is deliberately absent: a CMS-supplied
 * `style="position:fixed;inset:0"` is a full-viewport overlay, which is
 * clickjacking on a page that takes payment details.
 *
 * `target` is also absent. CMS prose has no need to open new tabs, and omitting
 * it avoids reverse-tabnabbing considerations entirely.
 */
const ALLOWED_ATTR = [
	'href', 'title',
	'src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding',
	'rel', 'colspan', 'rowspan', 'scope',
	'id', 'class',
	'dir', 'lang',
];

/**
 * Attributes whose values must not be URI-tested.
 *
 * DOMPurify validates the *value* of every allowed attribute that is not known
 * to be inert against `ALLOWED_URI_REGEXP`. Without this list, a strict URI
 * pattern silently strips `width="600"`, `rel="noopener"` and `colspan="2"`,
 * because `600` is not a URL. Only `href`, `src` and `srcset` should be
 * URI-checked; the rest are presentational and inert.
 */
const URI_SAFE_ATTR = [
	'width', 'height', 'loading', 'decoding', 'sizes',
	'rel', 'colspan', 'rowspan', 'scope',
	'dir', 'lang',
];

const CONFIG = {
	ALLOWED_TAGS,
	ALLOWED_ATTR,
	ADD_URI_SAFE_ATTR: URI_SAFE_ATTR,
	// Schemes permitted in href/src/srcset. Excludes `javascript:` and `data:`,
	// the latter because `data:text/html` executes script.
	ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|[/.#?])/i,
	// Drop the contents of removed elements: a stripped <script> must not leave
	// its source code behind as visible page text.
	KEEP_CONTENT: false,
	// USE_PROFILES is deliberately NOT set. It does not narrow the allowlist, it
	// *replaces* it (purify.cjs.js:803-826), which re-admitted <form>, <input>
	// and the style attribute — a phishing form and a clickjacking overlay — in
	// the first version of this config.
} as const;

/**
 * Sanitize CMS HTML for rendering through `dangerouslySetInnerHTML`.
 *
 * Returns `''` for empty input so callers can use the result in a truthiness
 * check without a separate null guard.
 */
export function sanitizeCmsHtml(html: string | null | undefined): string {
	if (!html) return '';
	return DOMPurify.sanitize(html, CONFIG);
}

// JSON-LD serialization lives in `./jsonLd` so routes that need only structured
// data do not pay for DOMPurify (~11 kB gzipped).
