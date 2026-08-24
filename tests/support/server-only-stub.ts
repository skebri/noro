/**
 * Stands in for the `server-only` package under Vitest.
 *
 * That package is a deliberate landmine: its default export throws, so a Client Component
 * importing a server module fails the build instead of shipping secrets to the browser.
 * It only stays silent under the `react-server` module condition, which the bundler sets
 * and a test process does not.
 *
 * Aliased here rather than by adding `react-server` to Vitest's resolve conditions,
 * because that condition also changes which build of React and of Next.js internals get
 * loaded — a much larger change to what is under test, in exchange for the same thing.
 *
 * The protection is not weakened by this: it is enforced at build time by
 * `next build`, and independently by the ESLint boundary rules, both of which run in CI.
 */

export {};
