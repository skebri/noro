import {fileURLToPath} from 'node:url';

import {defineConfig} from 'vitest/config';

export default defineConfig({
	resolve: {
		alias: {
			'@': fileURLToPath(new URL('./src', import.meta.url)),
			// See tests/support/server-only-stub.ts for why this is aliased rather than
			// resolved through the `react-server` condition.
			'server-only': fileURLToPath(new URL('./tests/support/server-only-stub.ts', import.meta.url)),
		},
	},
	test: {
		// Node by default. Suites needing a DOM opt in with
		// `// @vitest-environment jsdom` at the top of the file.
		environment: 'node',
		include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/**/*.test.ts'],
		exclude: ['node_modules/**', '.next/**', '_source/**', 'tests/e2e/**'],
	},
});
