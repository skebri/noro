/**
 * A stand-in for the CRM's public API, for end-to-end tests.
 *
 * The suite needs a CRM because most of what it asserts is about what the storefront does with
 * CRM data: that prose is in the server-rendered HTML, that a handle the CRM does not have
 * returns a real 404, that the browser never talks to the CRM itself. Pointing the tests at the
 * live CRM would make them fail on someone else's deploy and would let a test edit production
 * content, so they get this instead.
 *
 * It answers only what the pilot route reads. Every other endpoint returns 404, which is
 * deliberate: a test that quietly depends on an endpoint nobody stubbed should fail rather than
 * receive an empty object and carry on.
 *
 *   node tests/e2e/support/crm-stub.mjs --port 4310
 */

import {createServer} from 'node:http';

const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 4310);

/**
 * Content keyed by handle.
 *
 * Bodies are over 100 characters deliberately. `hasSubstantiveBody` treats anything shorter as
 * one of the CRM's placeholder rows and renders the local fallback instead — a threshold that has
 * been deciding which of the two renders in production for the life of the project. Short
 * fixtures here would have made the suite assert the fallback while appearing to assert the CRM
 * path, which is how the first version of this file wasted an afternoon.
 *
 * Each body carries a marker phrase no local fallback contains, so "the CRM body rendered" and
 * "the fallback rendered" can be told apart.
 */
const PAGES = {
	'uslovi-poslovanja': {
		title: 'Uslovi poslovanja',
		body_html:
			'<h2>Predmet ugovora</h2><p>Ovim uslovima uređuje se prodaja Noro proizvoda preko ovog sajta, ' +
			'prava i obaveze kupca i prodavca, kao i postupak reklamacije. Tekst dolazi iz CRM-a.</p>',
		seo_title: null,
		seo_desc: 'Uslovi poslovanja Noro Srbija.',
	},
	'politika-dostave': {
		title: 'Politika dostave',
		body_html:
			'<h2>Rokovi dostave</h2><p>Porudžbine poslate radnim danima do 14 časova šaljemo isti dan, ' +
			'a kurirska služba isporučuje u roku od dva do četiri radna dana. Tekst dolazi iz CRM-a.</p>',
		seo_title: null,
		seo_desc: null,
	},
	// A handle with CRM content but no component in the application — the case the old route
	// answered with a hardcoded placeholder and this one renders generically.
	garancija: {
		title: 'Garancija',
		body_html:
			'<h2>Garancija na trideset dana</h2><p>Ako Noro trakice ne rade za vas, vraćamo ceo novac u ' +
			'roku od trideset dana, bez pitanja i bez slanja proizvoda nazad. Tekst dolazi iz CRM-a.</p>',
		seo_title: 'Garancija – 30 dana',
		seo_desc: null,
	},
	/**
	 * A placeholder row: it exists, but its body is under the threshold.
	 *
	 * This is not a hypothetical — the CRM's `cms_pages` table holds rows like it. The correct
	 * answer is to treat the page as having no content, which for a handle with no component
	 * means a 404 rather than a page with a heading and nothing under it.
	 */
	prazna: {title: 'Prazna', body_html: '<h2>Uskoro</h2>', seo_title: null, seo_desc: null},
};

function json(response, status, body) {
	const payload = JSON.stringify(body);
	response.writeHead(status, {
		'content-type': 'application/json; charset=utf-8',
		'content-length': Buffer.byteLength(payload),
	});
	response.end(payload);
}

const server = createServer((request, response) => {
	const url = new URL(request.url, `http://127.0.0.1:${port}`);

	if (url.pathname === '/__stub/health') return json(response, 200, {ok: true});

	// Logged because the absence of a call is as significant as its presence here. "Did the page
	// read the CRM at all?" and "did the browser reach the CRM?" are both answered by this line,
	// and both were questions during the pilot.
	console.log(`${request.method} ${url.pathname}${url.search} origin=${request.headers.origin ?? 'server'}`);

	if (url.pathname === '/public/storefront/shop/page') {
		const handle = url.searchParams.get('handle') ?? '';
		const page = PAGES[handle];
		// A 404 here is a normal answer, not an outage, and the adapter is expected to turn it
		// into `null` rather than an error. That distinction is the reason the stub returns a
		// real status code instead of `{page: null}`.
		return page ? json(response, 200, {page}) : json(response, 404, {error: 'not_found'});
	}

	json(response, 404, {error: 'no_stub_for_this_endpoint', path: url.pathname});
});

server.listen(port, '127.0.0.1', () => {
	console.log(`crm-stub listening on http://127.0.0.1:${port}`);
});
