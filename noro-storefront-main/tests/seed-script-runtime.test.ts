import {execFile} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

import {describe, expect, it} from 'vitest';

/**
 * That `npm run db:seed` can actually start.
 *
 * Every other suite imports `seedMarkets` through Vitest, which transforms TypeScript with
 * esbuild. `npm run db:seed` runs it through **plain `node`**, whose type stripping only
 * erases annotations and refuses any syntax that would emit code. The two accept different
 * languages, so a module can typecheck, pass every test, and still fail on the deploy step
 * that seeds market configuration.
 *
 * This is not hypothetical: a `constructor(readonly scope: string)` in
 * `src/modules/commerce/routing.ts` did exactly that, and nothing else in the pipeline
 * noticed. The two rules that graph has to keep obeying are the ones the seed script's own
 * comment describes — erasable syntax only, and no value import of an unresolvable
 * specifier such as `@/*` or an extensionless relative path.
 *
 * The script is expected to fail here, on the missing connection string. Reaching that
 * error is the assertion: it means the whole import graph loaded.
 */

const run = promisify(execFile);

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('the seed script under plain Node', () => {
	it(
		'loads its whole import graph and stops only for want of a database',
		async () => {
			const result = await run(
				process.execPath,
				['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', path.join('scripts', 'seed-markets.ts')],
				{
					cwd: repoRoot,
					// Blanked so the script reaches its own guard rather than trying to connect to
					// whatever a developer happens to have in `.env`.
					env: {...process.env, DATABASE_URL: '', DATABASE_URL_UNPOOLED: ''},
				},
			).catch((error: {stdout?: string; stderr?: string}) => error);

			const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;

			expect(output).not.toMatch(/ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX/);
			expect(output).not.toMatch(/ERR_MODULE_NOT_FOUND/);
			expect(output).not.toMatch(/SyntaxError/);
			expect(output).toMatch(/DATABASE_URL_UNPOOLED or DATABASE_URL must be set/);
		},
		30_000,
	);
});
