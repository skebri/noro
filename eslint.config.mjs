import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import nextPlugin from '@next/eslint-plugin-next';
import reactPlugin from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import simpleImportSort from 'eslint-plugin-simple-import-sort';

/**
 * Flat config.
 *
 * Next.js 16 removed the `next lint` command and the `eslint` key in
 * next.config.js, so linting runs as its own CI job via `npm run lint` rather
 * than as part of `next build`.
 *
 * Rules that would currently fail on hundreds of pre-existing lines are set to
 * `warn` so this gate can be blocking from day one and tightened as the
 * migration removes the underlying debt. Rules protecting a P0 invariant are
 * always `error`.
 *
 * The warning count is a ratchet, not a suggestion: `npm run lint` runs with
 * `--max-warnings 199`, the count measured when this gate went in. Warnings are
 * therefore blocking in aggregate — a change that adds one fails CI — while the
 * existing debt stays visible instead of being switched off and forgotten. Lower
 * the number when you remove debt; never raise it.
 */
export default tseslint.config(
	{
		ignores: [
			'.next/**',
			'node_modules/**',
			'out/**',
			'build/**',
			'public/**',
			'_source/**',
			'.tools/**',
			'next-env.d.ts',
			'.eslint-report.json',
		],
	},

	js.configs.recommended,
	...tseslint.configs.recommended,
	reactPlugin.configs.flat.recommended,
	reactPlugin.configs.flat['jsx-runtime'],
	// `configs['recommended-latest']` is still eslintrc-shaped; the flat variants
	// live under `configs.flat`.
	reactHooks.configs.flat.recommended,
	nextPlugin.configs['core-web-vitals'],

	{
		plugins: { 'simple-import-sort': simpleImportSort },
		languageOptions: {
			ecmaVersion: 'latest',
			sourceType: 'module',
			globals: { ...globals.browser, ...globals.node },
		},
		settings: { react: { version: 'detect' } },
		linterOptions: { reportUnusedDisableDirectives: 'warn' },
		rules: {
			// Tracked debt, not yet clean. See docs/architecture/01-audit-and-debt.md.
			'@typescript-eslint/no-explicit-any': 'warn',
			'@typescript-eslint/no-unused-vars': [
				'warn',
				{ argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' },
			],
			'@typescript-eslint/no-empty-object-type': 'warn',
			'@next/next/no-img-element': 'warn',
			'react/no-unescaped-entities': 'warn',
			'simple-import-sort/imports': 'off',

			// styled-jsx is used in 27 components; `<style jsx global>` is valid there.
			'react/no-unknown-property': ['error', { ignore: ['jsx', 'global'] }],
			'react/display-name': 'warn',

			// React-Compiler-era correctness rules. These fire on the localStorage
			// hydration effects and the render-defined Summary component in checkout,
			// all of which the server-cart and checkout rewrites remove. Warn until
			// then so the gate stays blocking without freezing the migration.
			'react-hooks/set-state-in-effect': 'warn',
			'react-hooks/static-components': 'warn',
			'react-hooks/use-memo': 'warn',
			'react-hooks/incompatible-library': 'warn',

			// `try { localStorage… } catch {}` is a deliberate, pervasive pattern for
			// storage access in private-mode browsers. Empty blocks elsewhere are bugs.
			'no-empty': ['error', { allowEmptyCatch: true }],

			// Real correctness signals.
			eqeqeq: ['error', 'smart'],
			'no-console': ['warn', { allow: ['warn', 'error'] }],
			'no-var': 'error',
			'prefer-const': 'error',
			'@typescript-eslint/no-non-null-asserted-optional-chain': 'error',

			// Suppressing a type error hides exactly the class of bug that
			// `typescript.ignoreBuildErrors` hid for the life of this project.
			'@typescript-eslint/ban-ts-comment': [
				'error',
				{ 'ts-ignore': true, 'ts-expect-error': 'allow-with-description', 'ts-nocheck': true },
			],
		},
	},

	// Server-authoritative money: client code must never assert a price.
	// Guards P0-1 against regression.
	{
		files: ['src/**/*.{ts,tsx}'],
		ignores: ['src/server/**', 'src/modules/pricing/**'],
		rules: {
			'no-restricted-syntax': [
				'error',
				{
					selector: "Property[key.name='unit_price'], Property[key.value='unit_price']",
					message:
						'Client code must not send prices. Send {variantId, quantity} and let the server price the cart. See docs/architecture/04-commerce-lifecycles.md.',
				},
			],
		},
	},

	// Server-only modules may read secrets and must never be imported by client code.
	{
		files: ['src/server/**/*.ts'],
		rules: { 'no-restricted-syntax': 'off' },
	},

	// ── Module boundaries ────────────────────────────────────────────────────────
	//
	// These rules are the primary enforcement, not a convenience. `import 'server-only'`
	// would be better — it fails the build — but Next.js rejects that marker anywhere in a
	// Pages Router page's import graph, and `pages/[slug].tsx` loads CRM data server-side.
	// So the shared CRM adapter carries a runtime assertion instead (see
	// src/server/runtime.ts) and these rules catch the case that actually happens: a
	// component importing something that only runs on a server. They fail immediately, in
	// the editor, naming the boundary that was crossed.
	{
		files: ['src/components/**/*.{ts,tsx}', 'src/lib/**/*.{ts,tsx}'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['@/server', '@/server/**', '**/server/**'],
							message:
								'src/server/** reads secrets and talks to the database; importing it here would pull those into a client bundle. Presentation and shared code should call a module in src/modules/**, which owns the server boundary.',
						},
						{
							group: ['@/modules/*/**'],
							message:
								'Import a module through its public entry point (@/modules/<name>), not its internals. The whole point of the module split is that internals can be rewritten — Postgres replacing the CRM, for one — without touching callers.',
						},
					],
				},
			],
		},
	},
	{
		// Pages Router routes hydrate in the browser, so they get the same treatment as a
		// component — with one difference: `getServerSideProps` is stripped from the client
		// bundle, so a route may reach server code through a module's `/server` entry point.
		// It still may not reach an adapter directly, because that is how a page ends up with
		// its own copy of the CRM's base URL.
		files: ['src/pages/**/*.{ts,tsx}'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['@/server', '@/server/**'],
							message:
								'A route must not import an adapter directly. Go through @/modules/<name>/server, which owns the server boundary — and import it inside getServerSideProps, since a static import would pull the adapter into the client graph.',
						},
					],
				},
			],
		},
	},
	{
		// Domain modules own the server boundary, so they may reach into src/server.
		// They may not reach into each other's internals or depend on the UI.
		files: ['src/modules/**/*.{ts,tsx}'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['@/components/**'],
							message:
								'A domain module must not depend on presentation. Invert it: the component imports the module.',
						},
					],
				},
			],
		},
	},
	{
		files: ['src/server/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					patterns: [
						{
							group: ['@/components/**', '@/modules/**'],
							message:
								'src/server/** is the outermost infrastructure layer: adapters, database, logging. Dependencies point inward, so a module imports an adapter and never the reverse.',
						},
					],
				},
			],
		},
	},

	// Error and 404 boundaries navigate with a plain `<a>` deliberately, for two
	// reasons. An error boundary renders precisely when client-side routing may be
	// the thing that broke, so a full document load is the only reliable escape. And
	// every link out of these pages currently targets a Pages Router route, which
	// `next/link` cannot soft-navigate to from the App Router anyway — it would
	// prefetch a route it then has to hard-navigate to.
	{
		files: ['src/app/**/error.tsx', 'src/app/**/global-error.tsx', 'src/app/**/not-found.tsx'],
		rules: {'@next/next/no-html-link-for-pages': 'off'},
	},

	// Config and script files run in Node.
	{
		files: ['*.{js,mjs,cjs}'],
		languageOptions: { globals: globals.node },
		rules: { '@typescript-eslint/no-require-imports': 'off' },
	},

	// Command-line scripts and test harnesses. `no-console` exists to stop debugging
	// output reaching a server log, where structured logging belongs instead; for a
	// script invoked by a human or a deploy step, and for the stub CRM whose request
	// log Playwright pipes into the test report, stdout is the output.
	{
		files: ['scripts/**/*.{ts,mts,js,mjs}', 'tests/e2e/support/**/*.{ts,mjs}'],
		languageOptions: { globals: globals.node },
		rules: { 'no-console': 'off' },
	},
);
