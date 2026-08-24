/**
 * Ad-hoc route prober, for checking what a running server actually answers.
 *
 * Uses `node:http` rather than `fetch` for one reason: `Host` is a forbidden header in fetch, so
 * `fetch(url, {headers: {host}})` silently sends the real host instead. Since `Host` is what
 * decides the market, every probe written with fetch reports the behaviour of whatever host the
 * socket connected to — which looks like a working test and measures nothing. PowerShell's web
 * cmdlets are worse again: they follow redirects and throw on non-2xx.
 *
 *   node scripts/probe.mjs http://127.0.0.1:3111 noro.rs /pages/uslovi-poslovanja /
 *
 * Reports status, redirect target, `<title>`, the canonical URL and whether the response is
 * marked noindex — the things that decide whether a migrated URL still behaves.
 */

import http from 'node:http';

const [origin, host, ...paths] = process.argv.slice(2);

if (!origin || !host || paths.length === 0) {
	console.error('usage: node scripts/probe.mjs <origin> <host> <path...>');
	process.exit(1);
}

const {hostname, port} = new URL(origin);

function request(path) {
	return new Promise((resolve, reject) => {
		const req = http.request({hostname, port, path, method: 'GET', headers: {Host: host}}, response => {
			let body = '';
			response.setEncoding('utf8');
			response.on('data', chunk => (body += chunk));
			response.on('end', () => resolve({status: response.statusCode, headers: response.headers, body}));
		});
		req.on('error', reject);
		req.end();
	});
}

const first = (html, pattern) => (html.match(pattern) ?? [])[1] ?? '';

for (const path of paths) {
	try {
		const {status, headers, body} = await request(path);

		const fields = [
			String(status).padEnd(4),
			path.padEnd(30),
			`title=${first(body, /<title[^>]*>([^<]*)<\/title>/) || '-'}`,
			`canonical=${first(body, /rel="canonical" href="([^"]*)"/) || '-'}`,
		];

		if (headers.location) fields.push(`-> ${headers.location}`);
		if (/<meta name="robots" content="[^"]*noindex/.test(body)) fields.push('meta-noindex');
		if (headers['x-robots-tag']) fields.push(`header-noindex`);

		console.log(fields.join('  '));
	} catch (error) {
		console.log(`ERR  ${path}  ${error instanceof Error ? error.message : String(error)}`);
	}
}
