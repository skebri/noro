import {defineConfig, devices} from '@playwright/test';

/**
 * End-to-end tests.
 *
 * These exist for the class of assertion a unit test cannot make: that a URL still resolves to
 * the right thing, with the right status, and that the content arrives in the HTML rather than
 * after it. Every other layer of this migration is verified in isolation — market resolution,
 * money arithmetic, the CRM adapter, the content repository — but "does
 * `noro.rs/pages/uslovi-poslovanja` still answer 200 with the same text" is a question about the
 * proxy, the App Router, the CRM adapter and the cache acting together, and only a real request
 * through a real server answers it.
 *
 * The suite is about routing and rendering rather than appearance. Visual regression on eleven
 * pages of prose would fail on a font-rendering difference between a laptop and CI, and would
 * not have caught any of the bugs this migration is fixing.
 */

const PORT = Number(process.env.E2E_PORT ?? 3105);
const CRM_PORT = Number(process.env.E2E_CRM_PORT ?? 4310);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;
const crmURL = `http://127.0.0.1:${CRM_PORT}`;

export default defineConfig({
	testDir: './tests/e2e',
	// A route test that needs a retry is a flaky route test. Better to see it fail.
	retries: 0,
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	reporter: process.env.CI ? [['github'], ['list']] : [['list']],

	use: {
		baseURL,
		trace: 'retain-on-failure',
	},

	projects: [{name: 'chromium', use: {...devices['Desktop Chrome']}}],

	/**
	 * A stub CRM, then a production build pointed at it.
	 *
	 * Against the live CRM these tests would fail on someone else's deploy and could write to
	 * production content; against no CRM at all they would only ever exercise the fallback paths.
	 * See `tests/e2e/support/crm-stub.mjs`.
	 *
	 * The build is a production build, not `next dev`, because the behaviours under test only
	 * exist in one: `use cache` is a different path in development, the proxy runs uncompiled,
	 * and partial prerendering does not apply. A suite that passed against `next dev` would
	 * prove nothing about what ships.
	 */
	webServer: [
		{
			command: `node tests/e2e/support/crm-stub.mjs --port ${CRM_PORT}`,
			url: `${crmURL}/__stub/health`,
			reuseExistingServer: !process.env.CI,
			stdout: 'pipe',
			stderr: 'pipe',
		},
		{
			command: `npm run build && npm run start -- -p ${PORT}`,
			url: baseURL,
			reuseExistingServer: !process.env.CI,
			// A cold production build on a CI runner is slow, and a timeout here reads as a
			// mysterious suite failure rather than as "the build did not finish".
			timeout: 300_000,
			stdout: 'pipe',
			stderr: 'pipe',
			env: {
				CRM_API_URL: crmURL,
				// The browser half of the storefront still talks to the CRM directly on the routes
				// that have not migrated yet. Pointed at the stub too, so a stray call is visible
				// in the stub's log rather than reaching a real host.
				NEXT_PUBLIC_CRM_API_URL: crmURL,
			},
		},
	],
});
