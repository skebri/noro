/**
 * Browser-exposed configuration.
 *
 * Everything here is inlined into the JavaScript bundle at build time and is
 * readable by anyone. Never add a credential to this file — server-only values
 * belong in `src/server/env.ts`.
 *
 * Validation is deliberately hand-rolled rather than using zod. This module is
 * reachable from Client Components, so importing zod here adds ~13 kB gzipped to
 * every storefront route to check a single URL. `src/server/env.ts` uses zod
 * because server bundles carry no such cost.
 *
 * Validation runs at module scope on purpose. `NEXT_PUBLIC_*` values are
 * substituted during `next build`, so a missing variable fails the build rather
 * than shipping a storefront that silently points at the wrong backend. That is
 * exactly the failure mode this module exists to prevent: the previous
 * implementation hardcoded `https://crm.noro.rs/api` whenever the hostname was
 * not localhost, so environment configuration was ignored in every deployed
 * environment, including staging and preview.
 */

// Development-only convenience default. Production must be configured explicitly.
const DEV_CRM_API_URL = 'http://localhost:3001/api';

const isDevelopment = process.env.NODE_ENV !== 'production';

function requireBaseUrl(name: string, value: string | undefined): string {
	if (!value) {
		throw new Error(
			`Missing required environment variable ${name}. ` +
				'It must be set at build time because NEXT_PUBLIC_* values are inlined into the bundle. ' +
				'See .env.example.',
		);
	}

	let parsed: URL;
	try {
		parsed = new URL(value);
	} catch {
		throw new Error(`${name} must be an absolute URL, e.g. https://crm.example.com/api (got ${JSON.stringify(value)}).`);
	}

	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		throw new Error(`${name} must use http or https (got ${parsed.protocol}).`);
	}

	// A trailing slash would produce `…/api//public/storefront/…`.
	if (value.endsWith('/')) {
		throw new Error(`${name} must not end with a slash (got ${JSON.stringify(value)}).`);
	}

	return value;
}

// Referenced statically so Next.js can inline the value. A dynamic
// `process.env[name]` lookup would not be replaced at build time and would be
// `undefined` in the browser.
export const CRM_PUBLIC_BASE = requireBaseUrl(
	'NEXT_PUBLIC_CRM_API_URL',
	process.env.NEXT_PUBLIC_CRM_API_URL || (isDevelopment ? DEV_CRM_API_URL : undefined),
);

export const publicEnv = Object.freeze({NEXT_PUBLIC_CRM_API_URL: CRM_PUBLIC_BASE});
