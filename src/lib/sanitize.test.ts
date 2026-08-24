import {describe, expect, it} from 'vitest';

import {sanitizeCmsHtml} from './sanitize';

/**
 * These are security assertions, not style checks. The first draft of the
 * sanitizer config passed a casual eyeball review while still permitting a
 * phishing form and a clickjacking overlay, and separately destroying all text
 * content. Both classes of mistake are covered below.
 */
describe('sanitizeCmsHtml', () => {
	describe('script execution', () => {
		it('removes script elements', () => {
			expect(sanitizeCmsHtml('<p>ok</p><script>alert(1)</script>')).toBe('<p>ok</p>');
		});

		it('does not leave removed script source as visible text', () => {
			// KEEP_CONTENT: false. Otherwise the page renders "stealCookies()".
			expect(sanitizeCmsHtml('<script>stealCookies()</script>')).not.toContain('stealCookies');
		});

		it.each([
			['<img src=x onerror=alert(1)>', 'onerror'],
			['<div onclick="alert(1)">x</div>', 'onclick'],
			['<a href="/x" onmouseover="alert(1)">x</a>', 'onmouseover'],
			['<body onload=alert(1)>', 'onload'],
		])('strips inline event handlers: %s', (input, handler) => {
			expect(sanitizeCmsHtml(input)).not.toContain(handler);
		});

		it.each([
			['javascript:', '<a href="javascript:alert(1)">x</a>'],
			['data:', '<a href="data:text/html;base64,PHN2Zz4=">x</a>'],
			['vbscript:', '<a href="vbscript:msgbox(1)">x</a>'],
		])('rejects the %s scheme', (scheme, input) => {
			expect(sanitizeCmsHtml(input)).not.toContain(scheme);
		});
	});

	describe('elements that are dangerous on a checkout origin', () => {
		it('removes forms and inputs, which could phish payment details', () => {
			const out = sanitizeCmsHtml('<form action="//evil.test"><input name="cc"></form>');
			expect(out).not.toContain('form');
			expect(out).not.toContain('input');
		});

		it('removes the style attribute, which could overlay the page', () => {
			expect(sanitizeCmsHtml('<p style="position:fixed;inset:0">x</p>')).toBe('<p>x</p>');
		});

		it.each([
			['iframe', '<iframe src="https://evil.test"></iframe>'],
			['iframe srcdoc', '<iframe srcdoc="&lt;script&gt;alert(1)&lt;/script&gt;"></iframe>'],
			['object', '<object data="//evil.test/x.swf"></object>'],
			['embed', '<embed src="//evil.test/x">'],
			['style element', '<style>body{display:none}</style>'],
			['meta refresh', '<meta http-equiv="refresh" content="0;url=//evil.test">'],
			['base', '<base href="//evil.test/">'],
			['svg', '<svg onload=alert(1)></svg>'],
			['math', '<math><mtext><script>alert(1)</script></mtext></math>'],
		])('removes %s entirely', (_label, input) => {
			expect(sanitizeCmsHtml(input)).toBe('');
		});
	});

	describe('legitimate editorial content survives', () => {
		it('keeps text inside allowed elements', () => {
			// Regression: without '#text' in ALLOWED_TAGS this returned '<h2></h2><p></p>'.
			expect(sanitizeCmsHtml('<h2>Title</h2><p>Some <strong>bold</strong> text.</p>')).toBe(
				'<h2>Title</h2><p>Some <strong>bold</strong> text.</p>',
			);
		});

		it('keeps lists', () => {
			expect(sanitizeCmsHtml('<ul><li>One</li><li>Two</li></ul>')).toBe('<ul><li>One</li><li>Two</li></ul>');
		});

		it('keeps relative and absolute links', () => {
			expect(sanitizeCmsHtml('<a href="/uslovi-koriscenja">Uslovi</a>')).toContain('href="/uslovi-koriscenja"');
			expect(sanitizeCmsHtml('<a href="https://noro.rs/x">x</a>')).toContain('href="https://noro.rs/x"');
			expect(sanitizeCmsHtml('<a href="mailto:info@noro.rs">mail</a>')).toContain('mailto:info@noro.rs');
		});

		it('keeps image dimensions', () => {
			// Regression: a strict ALLOWED_URI_REGEXP without ADD_URI_SAFE_ATTR
			// dropped width/height because "600" is not a URL, causing layout shift.
			const out = sanitizeCmsHtml('<img src="https://cdn.test/a.jpg" alt="A" width="600" height="400">');
			expect(out).toContain('width="600"');
			expect(out).toContain('height="400"');
			expect(out).toContain('alt="A"');
		});

		it('keeps table structure including colspan', () => {
			const out = sanitizeCmsHtml('<table><tr><th colspan="2">H</th></tr><tr><td>a</td><td>b</td></tr></table>');
			expect(out).toContain('colspan="2"');
			expect(out).toContain('<td>a</td>');
		});

		it('keeps rel on links', () => {
			expect(sanitizeCmsHtml('<a href="https://x.test" rel="nofollow">x</a>')).toContain('rel="nofollow"');
		});

		it('preserves Serbian Latin and Cyrillic text', () => {
			expect(sanitizeCmsHtml('<p>Trakice za disanje — čćžšđ</p>')).toBe('<p>Trakice za disanje — čćžšđ</p>');
			expect(sanitizeCmsHtml('<p>Тракице за дисање</p>')).toBe('<p>Тракице за дисање</p>');
		});

		it('preserves entities used in prices', () => {
			expect(sanitizeCmsHtml('<p>Cena&nbsp;1.890&nbsp;RSD &amp; dostava</p>')).toContain('1.890');
		});
	});

	describe('empty input', () => {
		it.each([null, undefined, ''])('returns an empty string for %s', input => {
			expect(sanitizeCmsHtml(input)).toBe('');
		});
	});
});
