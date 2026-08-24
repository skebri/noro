import {z} from 'zod';

import {assertServerRuntime} from './runtime';

/**
 * Server-only configuration.
 *
 * Credentials added here must never reach the browser bundle. `assertServerRuntime`
 * makes that a loud failure rather than a silent one; see the note in
 * `./runtime.ts` for why it is an assertion instead of `import 'server-only'`.
 *
 * Validation runs at module scope so a misconfigured deployment fails on the
 * first request rather than surfacing later as a confusing fetch error against
 * `http://localhost:3001`.
 */

assertServerRuntime('src/server/env.ts');

const isProduction = process.env.NODE_ENV === 'production';

const urlNoTrailingSlash = z
	.string()
	.url()
	.refine(value => !value.endsWith('/'), 'must not end with a slash');

const schema = z.object({
	NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),

	/** CRM public API base used by server-side fetches. */
	CRM_API_URL: urlNoTrailingSlash,

	/**
	 * Postgres connection string. Optional until the commerce database lands in
	 * Phase 1.6; required in production from that point on. Use the **pooled**
	 * endpoint — a direct connection per serverless invocation exhausts Postgres
	 * connection limits under load.
	 */
	DATABASE_URL: z.string().url().optional(),

	/** Direct (unpooled) connection, for drizzle-kit migrations only. */
	DATABASE_URL_UNPOOLED: z.string().url().optional(),

	/** Shared secret for `/api/internal/*` endpoints such as the outbox drain. */
	INTERNAL_API_SECRET: z.string().min(32).optional(),

	// ── Payments (Phase 6). Card payments are EU-only: Stripe does not onboard
	// Serbian merchants, so RS is COD and RS cards need a separate adapter.
	STRIPE_SECRET_KEY: z.string().startsWith('sk_').optional(),
	STRIPE_WEBHOOK_SECRET: z.string().startsWith('whsec_').optional(),

	// ── Integrations (Phase 8). Server-only: a Klaviyo key in the browser bundle
	// would let anyone write to the mailing lists.
	KLAVIYO_PRIVATE_KEY: z.string().optional(),
	N8N_WEBHOOK_URL: z.string().url().optional(),
	N8N_WEBHOOK_SECRET: z.string().min(16).optional(),

	SENTRY_DSN: z.string().url().optional(),
});

const raw = {
	NODE_ENV: process.env.NODE_ENV,
	CRM_API_URL: process.env.CRM_API_URL || (isProduction ? undefined : 'http://localhost:3001/api'),
	DATABASE_URL: process.env.DATABASE_URL || undefined,
	DATABASE_URL_UNPOOLED: process.env.DATABASE_URL_UNPOOLED || undefined,
	INTERNAL_API_SECRET: process.env.INTERNAL_API_SECRET || undefined,
	STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY || undefined,
	STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET || undefined,
	KLAVIYO_PRIVATE_KEY: process.env.KLAVIYO_PRIVATE_KEY || undefined,
	N8N_WEBHOOK_URL: process.env.N8N_WEBHOOK_URL || undefined,
	N8N_WEBHOOK_SECRET: process.env.N8N_WEBHOOK_SECRET || undefined,
	SENTRY_DSN: process.env.SENTRY_DSN || undefined,
};

const parsed = schema.safeParse(raw);

if (!parsed.success) {
	const detail = parsed.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`).join('\n');
	throw new Error(
		`Invalid server environment configuration:\n${detail}\n\n` +
			'See .env.example for the expected variables.',
	);
}

export const env = Object.freeze(parsed.data);

/** CRM public API base for server-side fetches, without a trailing slash. */
export const CRM_SERVER_BASE = env.CRM_API_URL;
