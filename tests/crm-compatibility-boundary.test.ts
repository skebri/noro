import {readdirSync, readFileSync, statSync} from 'node:fs';
import {join, relative, sep} from 'node:path';

import {describe, expect, it} from 'vitest';

import {isKnownCountry, KNOWN_COUNTRIES} from '@/modules/markets';
import {CRM_MARKET_CODES, countryForCrmMarketCode, crmMarketCodeForCountry} from '@/server/integrations/crm';

/**
 * The boundary, asserted rather than documented.
 *
 * Two kinds of check live here and neither fits in a colocated unit test. The first is
 * cross-vocabulary: `market-codes.ts` cannot import `@/modules/**` — ESLint forbids it, so
 * that an adapter never depends on the domain — which means the claim "every CRM code maps to
 * a real country" can only be proved from a file allowed to see both sides. This is that
 * file.
 *
 * The second is architectural: rules about what the *repository* may contain. A hardcoded CRM
 * hostname, an OMS provider adapter, a server module reachable from a component. None of
 * those is visible from inside any single module, and all three are things this migration
 * phase is required to guarantee the absence of.
 */

const ROOT = join(__dirname, '..');
const SRC = join(ROOT, 'src');

function sourceFiles(directory: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(directory)) {
		const path = join(directory, entry);
		if (statSync(path).isDirectory()) {
			found.push(...sourceFiles(path));
			continue;
		}
		if (/\.(ts|tsx|js|jsx|mts|mjs)$/.test(entry)) found.push(path);
	}
	return found;
}

const ALL_SOURCES = sourceFiles(SRC);

function read(path: string): string {
	return readFileSync(path, 'utf8');
}

/**
 * Reads a file with its comments removed.
 *
 * Every check below is about what the code *does*, and this repository documents heavily —
 * `routing.ts` names TOPOMS in prose eleven times while calling it zero times, and
 * `env.public.ts` explains that the previous implementation hardcoded `crm.noro.rs` precisely
 * because this one does not. Matching raw text would turn each of those explanations into a
 * failure and teach the next person to delete the comment rather than fix anything.
 *
 * Deliberately naive: it does not understand a `//` inside a string literal. That is
 * acceptable here because a false negative costs a missed assertion in one file, while the
 * regex needed to be exact would be harder to trust than the checks it serves.
 */
function readCode(path: string): string {
	return read(path)
		.replace(/\/\*[\s\S]*?\*\//g, ' ')
		.replace(/^\s*\/\/.*$/gm, ' ');
}

function within(prefix: string): string[] {
	return ALL_SOURCES.filter(path => relative(SRC, path).startsWith(prefix + sep));
}

// ── Geography cannot be corrupted by CRM aliases ─────────────────────────────────

describe('CRM market aliases and canonical geography', () => {
	it('maps every CRM market code onto a country the domain recognises', () => {
		for (const code of CRM_MARKET_CODES) {
			const country = countryForCrmMarketCode(code);
			expect(country, `${code} must map to a canonical country`).not.toBeNull();
			expect(isKnownCountry(country), `${code} → ${country} is not a KnownCountry`).toBe(true);
		}
	});

	it('never lets a CRM alias be mistaken for a canonical country', () => {
		// `BIH`, `MNE` and `KS` are the three CRM codes that are not ISO alpha-2. None of them
		// is in `KNOWN_COUNTRIES`, so a leaked alias fails loudly at the next boundary rather
		// than being routed as a country.
		for (const alias of ['BIH', 'MNE', 'KS']) {
			expect(isKnownCountry(alias)).toBe(false);
			expect(CRM_MARKET_CODES).toContain(alias);
		}
	});

	it('resolves the four Balkan COD countries and refuses every EU-only one', () => {
		for (const country of ['RS', 'BA', 'ME', 'MK', 'HR']) {
			expect(crmMarketCodeForCountry(country)).not.toBeNull();
		}
		for (const country of ['DE', 'AT', 'NL', 'BE', 'FR', 'IT', 'ES', 'IE']) {
			expect(crmMarketCodeForCountry(country)).toBeNull();
		}
	});

	it('leaves SI, BG, AL and XK mappable but says nothing about selling there', () => {
		// The CRM seeds nine markets because the previous platform intended nine. Commercial
		// activation is `modules/markets/registry.ts` alone — no market membership exists for
		// these four, so nothing can price them however configured the CRM is.
		for (const country of ['SI', 'BG', 'AL', 'XK']) {
			expect(crmMarketCodeForCountry(country)).not.toBeNull();
			expect(KNOWN_COUNTRIES).toContain(country);
		}
	});
});

// ── No OMS in the storefront ─────────────────────────────────────────────────────

describe('fulfilment stays behind the CRM', () => {
	/**
	 * Naming a provider is allowed; reaching one is not.
	 *
	 * `modules/commerce/routing.ts` holds `provider: 'trackify'` and
	 * `credentialsReference: 'secret:oms/trackify/hr'` for five market participations, and that
	 * is the intended design — the domain knows *which* courier a market routes to, because
	 * routing is a commercial fact. What it must never acquire is a way to *call* one. Two
	 * systems creating shipments for one order is a duplicate parcel, and a provider credential
	 * in a second place is a second thing to rotate and a second thing to leak.
	 *
	 * So the assertions below are about endpoints and secrets, not about the words.
	 */
	const PROVIDER_ENDPOINTS = [
		/topoms\.com/i,
		/trackify\.net/i,
		/ecomsoft\.io/i,
		/add_shipment_txt_addr/i,
		/status-by-brand-order-id/i,
		/webhook\/custom\/orders/i,
		/graph\.facebook\.com/i,
	];

	it('reaches no OMS provider endpoint', () => {
		const offenders = ALL_SOURCES.filter(path => {
			const code = readCode(path);
			return PROVIDER_ENDPOINTS.some(pattern => pattern.test(code));
		}).map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});

	it('has no OMS adapter directory', () => {
		const adapters = within(join('server', 'integrations')).map(path => relative(SRC, path));
		expect(adapters.filter(path => /oms|topoms|trackify|ecomsoft/i.test(path))).toEqual([]);
	});

	it('stores only credential references, never a credential', () => {
		// `oms_routes.api_key` in `storefront.db` holds the real keys in plaintext. Nothing here
		// may mirror one: a reference resolves to a secret at the point of use, in the CRM.
		const references = [...readCode(join(SRC, 'modules', 'commerce', 'routing.ts')).matchAll(/credentialsReference:\s*'([^']*)'/g)].map(
			match => match[1] as string,
		);
		expect(references.length).toBeGreaterThan(0);
		for (const reference of references) {
			expect(reference, `${reference} must be a pointer, not a value`).toMatch(/^(secret|env):/);
		}
	});

	it('holds no OMS provider dependency', () => {
		const manifest = JSON.parse(read(join(ROOT, 'package.json'))) as {
			dependencies?: Record<string, string>;
			devDependencies?: Record<string, string>;
		};
		const names = [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.devDependencies ?? {})];
		expect(names.filter(name => /topoms|trackify|ecomsoft/i.test(name))).toEqual([]);
	});
});

// ── The CRM URL is configuration, not a literal ──────────────────────────────────

describe('CRM location is runtime configuration', () => {
	it('hardcodes no CRM hostname in executable code', () => {
		// The five files that mention `crm.noro.rs` all do so in prose, describing the
		// hardcoding this architecture removed. `shopApi.ts` used to embed it for every
		// non-localhost host, so staging and preview silently talked to production.
		const offenders = ALL_SOURCES.filter(path => /crm\.noro\.[a-z]+/i.test(readCode(path))).map(path =>
			relative(ROOT, path),
		);
		expect(offenders).toEqual([]);
	});

	it('reads the server-side base URL in exactly two places', () => {
		// `env.ts` declares and validates it; `client.ts` builds URLs from it. A third reader
		// would be a second way to reach the CRM without a timeout, a circuit breaker or schema
		// validation — which is what the new pricing adapter deliberately does not become.
		const readers = ALL_SOURCES.filter(path => /(?<!NEXT_PUBLIC_)\bCRM_API_URL\b/.test(readCode(path))).map(path =>
			relative(SRC, path),
		);
		expect(readers.sort()).toEqual([join('server', 'env.ts'), join('server', 'integrations', 'crm', 'client.ts')]);
	});

	it('gives the browser no CRM base URL at all', () => {
		// The browser talks to the storefront's own `/api/v1/shop/*` routes, which forward to
		// the CRM through the server adapter. A `NEXT_PUBLIC_` CRM URL would reintroduce the
		// direct path — unauthenticated, unvalidated and with the CRM origin in the bundle.
		const publicReaders = ALL_SOURCES.filter(path => /NEXT_PUBLIC_CRM_API_URL/.test(readCode(path))).map(path =>
			relative(SRC, path),
		);
		expect(publicReaders).toEqual([]);
	});

	it('reaches the CRM public API paths only from the server adapter and its routes', () => {
		// `/public/storefront/` is the CRM's URL space. Components and browser-side libraries
		// must not know it: the storefront API is what they call.
		const offenders = [...within('components'), ...within('lib'), ...within('pages')]
			.filter(path => !path.endsWith('.test.ts') && !path.endsWith('.test.tsx'))
			.filter(path => /\/public\/storefront\//.test(readCode(path)))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});
});

// ── The adapter cannot reach a browser bundle ────────────────────────────────────

describe('server-only boundary', () => {
	it('keeps the CRM pricing adapter out of the client-safe pricing entry point', () => {
		// `@/modules/pricing` is imported by the checkout and every product page for
		// `formatAmount`. Re-exporting the adapter would drag `src/server` — and with it the
		// env schema and the CRM base URL — into the browser bundle.
		const barrel = read(join(SRC, 'modules', 'pricing', 'index.ts'));
		expect(barrel).not.toMatch(/crm-authority|crm-money/);
	});

	it('marks the CRM pricing adapter and its wiring server-only', () => {
		for (const file of ['crm-authority.ts', 'server.ts']) {
			expect(read(join(SRC, 'modules', 'pricing', file)), file).toMatch(/^import 'server-only';/m);
		}
	});

	it('lets no component or shared library import a server module', () => {
		const offenders = [...within('components'), ...within('lib')]
			.filter(path => /from\s+'@\/server/.test(readCode(path)))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});

	it('lets no adapter import a domain module, so dependencies keep pointing inward', () => {
		const offenders = within('server')
			.filter(path => !path.endsWith('.test.ts'))
			.filter(path => /from\s+'@\/modules\//.test(readCode(path)))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});
});

// ── The payment boundary ─────────────────────────────────────────────────────────

describe('CorvusPay stays on the server', () => {
	const PAYMENT_ROUTES = [
		join('app', 'api', 'v1', 'payments', 'corvus', 'checkout', 'route.ts'),
		join('app', 'api', 'v1', 'payments', 'corvus', 'return', 'success', 'route.ts'),
		join('app', 'api', 'v1', 'payments', 'corvus', 'return', 'cancel', 'route.ts'),
		join('app', 'api', 'v1', 'payments', '[paymentAttemptId]', 'status', 'route.ts'),
		join('app', 'api', 'internal', 'payments', 'reconcile', 'route.ts'),
	];

	it('names no CorvusPay variable in client-side code', () => {
		// Components, shared libraries and Pages Router pages hydrate in the browser. A
		// `CORVUSPAY_` reference there is either a secret in the bundle or a `NEXT_PUBLIC_`
		// twin about to be created for one.
		const offenders = [...within('components'), ...within('lib'), ...within('pages')]
			.filter(path => /CORVUSPAY_|PAYMENTS_ENCRYPTION_KEY/.test(readCode(path)))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});

	it('has no NEXT_PUBLIC_ twin for any CorvusPay or payment-encryption variable', () => {
		const offenders = ALL_SOURCES.filter(path => /NEXT_PUBLIC_(CORVUSPAY|PAYMENTS)/.test(read(path))).map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});

	it('reads CorvusPay variables only through the validated env module', () => {
		// `env.ts` declares them; everything else receives a parsed configuration. A second
		// `process.env.CORVUSPAY_*` reader would bypass validation and the fail-closed rules.
		const readers = ALL_SOURCES.filter(path => /process\.env\.CORVUSPAY_|process\.env\.PAYMENTS_ENCRYPTION_KEY/.test(readCode(path))).map(path =>
			relative(SRC, path),
		);
		expect(readers).toEqual([join('server', 'env.ts')]);
	});

	it('runs every payment route on the Node.js runtime, uncached', () => {
		// The management API authenticates with a client certificate, which the Edge runtime
		// cannot present, and a payment route answer is never a cacheable document.
		for (const route of PAYMENT_ROUTES) {
			const code = readCode(join(SRC, route));
			expect(code, route).toMatch(/export const runtime = 'nodejs'/);
			expect(code, route).toMatch(/export const dynamic = 'force-dynamic'/);
		}
	});

	it('reaches the payment wiring only through a dynamic import, so a build needs no database', () => {
		for (const route of PAYMENT_ROUTES) {
			const code = readCode(join(SRC, route));
			expect(code, route).not.toMatch(/^import .* from '@\/modules\/payments\/server'/m);
			expect(code, route).not.toMatch(/from '@\/server\/db/);
		}
		expect(read(join(SRC, 'modules', 'payments', 'server.ts'))).toMatch(/^import 'server-only';/m);
	});

	it('keeps the payment adapter, the repository and the services out of the client-safe barrel', () => {
		// `readCode`: the barrel's own comment names these modules to say they are absent.
		const barrel = readCode(join(SRC, 'modules', 'payments', 'index.ts'));
		expect(barrel).not.toMatch(/postgres-repository|checkout-service|return-service|status-service|reconciliation|\.\/server'|@\/server/);
	});

	it('lets the CorvusPay adapter import nothing from the domain', () => {
		const offenders = within(join('server', 'integrations', 'corvus'))
			.filter(path => /from\s+'@\/(modules|components|lib|app)\//.test(readCode(path)))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});

	it('carries no CorvusPay credential — not even the manual’s published samples — outside test files', () => {
		// The manual's worked examples use sample keys; they belong in the tests that pin the
		// signature vectors and nowhere else. A real key would be caught by the same net if
		// anyone ever pasted one into a fixture, because real keys share the shape.
		const manualSamples = [/UNV3-i2otJw0rUWzA2lpcNRqTOYRWdAeTw/, /2svQwmRIBhiiA9b26Z6SpaSGuFqZ_sFKyA/, /86dVcb59moSoDbkESnGiHsDK9/];
		const offenders = ALL_SOURCES.filter(path => !/\.test\.tsx?$/.test(path))
			.filter(path => manualSamples.some(sample => sample.test(read(path))))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});

	it('never calls /next_sub_payment', () => {
		// Blocked until CorvusPay confirms which hash formula applies. The string may appear
		// in prose explaining the block; it may not appear as a request path.
		const offenders = ALL_SOURCES.filter(path => !/\.test\.tsx?$/.test(path))
			.filter(path => /['"`]\/next_sub_payment['"`]/.test(readCode(path)))
			.map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});
});

// ── Purchase events are emitted once, by the CRM ─────────────────────────────────

describe('marketing event ownership', () => {
	it('emits no server-side purchase or placed-order event', () => {
		// `processShopOrder` calls `fireKlaviyo` (Placed Order) and `fireMetaCapi` (Purchase)
		// after `createOrder`, with `event_id = internal_order_id`. That id is minted inside
		// `createOrder`, so an event fired from here could not carry it and the two would not
		// deduplicate — the customer would be counted twice.
		const offenders = ALL_SOURCES.filter(path => {
			if (path.endsWith('.test.ts') || path.endsWith('.test.tsx')) return false;
			return /graph\.facebook\.com|a\.klaviyo\.com/.test(readCode(path));
		}).map(path => relative(ROOT, path));
		expect(offenders).toEqual([]);
	});
});
