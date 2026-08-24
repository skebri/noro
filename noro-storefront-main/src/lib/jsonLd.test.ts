import {describe, expect, it} from 'vitest';

import {serializeJsonLd} from './jsonLd';

describe('serializeJsonLd', () => {
	it('escapes a closing script tag so CMS copy cannot break out', () => {
		// Reachable through FAQ_ITEMS, which buildConfig() populates from the CRM.
		const out = serializeJsonLd({text: '</script><script>alert(1)</script>'});
		expect(out).not.toContain('</script>');
		expect(out).toContain('\\u003c');
	});

	it('escapes angle brackets and ampersands', () => {
		const out = serializeJsonLd({a: '<', b: '>', c: '&'});
		expect(out).not.toMatch(/[<>&]/);
	});

	it('escapes the JavaScript line terminators U+2028 and U+2029', () => {
		const out = serializeJsonLd({a: '\u2028', b: '\u2029'});
		expect(out).toContain('\\u2028');
		expect(out).toContain('\\u2029');
		expect(out).not.toContain('\u2028');
	});

	it('still produces valid JSON that round-trips', () => {
		const data = {
			'@context': 'https://schema.org',
			'@type': 'FAQPage',
			mainEntity: [{name: 'Da li <b>radi</b>?', text: 'Da & uvek.'}],
		};
		expect(JSON.parse(serializeJsonLd(data))).toEqual(data);
	});

	it('leaves ordinary content readable after parsing', () => {
		expect(JSON.parse(serializeJsonLd({name: 'Noro Trakice'}))).toEqual({name: 'Noro Trakice'});
	});
});
