/**
 * Runtime assertion that a module is executing on the server.
 *
 * **Why this exists instead of `import 'server-only'`.** The `server-only` package is the
 * right tool and it is used wherever it can be — `modules/content/server.ts`,
 * `modules/catalog/server.ts`, `server/db/client.ts`. But Next.js rejects it anywhere in a
 * Pages Router page's import graph, including inside `getServerSideProps` and including behind
 * a dynamic import, because the page component itself hydrates in the browser and the compiler
 * will not reason about which imports survive that split.
 *
 * The landing-page funnel at `/[slug]` is a Pages Router route, it is the highest-traffic
 * surface in the business, and it loads its configuration from the CRM server-side. Until it
 * moves to the App Router in Phase 5, the shared CRM adapter cannot carry the marker.
 *
 * So the guarantee is enforced at runtime instead. `server-only` fails the build; this fails
 * the first render, loudly, with the module named. That is weaker — a build error beats a
 * runtime error — but it is not nothing, and it beats the alternative, which was two divergent
 * copies of the CRM client, one of which had hardcoded the production URL. The
 * `import/no-restricted-paths` rule in `eslint.config.mjs` covers the case that actually
 * happens: a Client Component importing `@/server/**`.
 *
 * Next.js does strip `getServerSideProps` and the imports used only by it from the client
 * bundle, so the funnel's adapter code is not shipped to the browser today. This assertion is
 * what catches the day that changes.
 */
export function assertServerRuntime(moduleName: string): void {
	if (typeof window === 'undefined') return;

	throw new Error(
		`${moduleName} is server-only and was loaded in the browser. ` +
			'It reads server configuration and talks to the CRM directly, so in a browser it would ' +
			'either fail with undefined configuration or expose an internal endpoint. Move the call ' +
			'into a Server Component, a Server Action, a Route Handler, or getServerSideProps.',
	);
}
