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

	// ── CorvusPay (card payments, hosted checkout). Everything below is server-only;
	// none of it may ever gain a NEXT_PUBLIC_ twin. The per-market account variables are
	// validated as a set by src/server/integrations/corvus/config.ts, which refuses to
	// enable a market whose store id or secret key is missing. Declared optional here so a
	// deployment without card payments still boots.
	CORVUSPAY_ENV: z.enum(['test', 'production']).optional(),
	CORVUSPAY_API_VERSION: z.string().regex(/^\d+\.\d+$/).optional(),
	CORVUSPAY_CHECKOUT_URL: z.string().url().optional(),
	CORVUSPAY_API_BASE_URL: urlNoTrailingSlash.optional(),
	/** Origin (and optional base path) this deployment receives Corvus returns on. */
	CORVUSPAY_RETURN_BASE_URL: urlNoTrailingSlash.optional(),
	/** Same-origin path the return routes redirect the browser to, e.g. `/checkouts/payment-result`. */
	CORVUSPAY_RESULT_PATH: z.string().regex(/^\/[A-Za-z0-9_\-/]*$/).optional(),
	CORVUSPAY_EU_ENABLED: z.enum(['true', 'false']).optional(),
	CORVUSPAY_EU_STORE_ID: z.string().regex(/^\d+$/).optional(),
	CORVUSPAY_EU_SECRET_KEY: z.string().min(8).optional(),
	CORVUSPAY_RS_ENABLED: z.enum(['true', 'false']).optional(),
	CORVUSPAY_RS_STORE_ID: z.string().regex(/^\d+$/).optional(),
	CORVUSPAY_RS_SECRET_KEY: z.string().min(8).optional(),
	/** PEM text (newlines may be escaped as `\n`). Never committed; never NEXT_PUBLIC_. */
	CORVUSPAY_CLIENT_CERT_PEM: z.string().optional(),
	CORVUSPAY_CLIENT_KEY_PEM: z.string().optional(),
	CORVUSPAY_CLIENT_KEY_PASSPHRASE: z.string().optional(),
	CORVUSPAY_SUBSCRIPTIONS_ENABLED: z.enum(['true', 'false']).optional(),
	/** `true` = preauthorization (`require_complete=true`), `false` = sale. Defaults to sale. */
	CORVUSPAY_REQUIRE_COMPLETE: z.enum(['true', 'false']).optional(),
	/** Seconds a buyer has on the hosted form; the manual caps it at 900. */
	CORVUSPAY_BEST_BEFORE_SECONDS: z.coerce.number().int().min(60).max(900).optional(),
	/** Reconciliation tuning. Corvus has published no recommended values; these are ours. */
	CORVUSPAY_RECONCILE_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(100).optional(),
	CORVUSPAY_RECONCILE_INTERVAL_SECONDS: z.coerce.number().int().min(30).max(86_400).optional(),
	CORVUSPAY_PENDING_TIMEOUT_SECONDS: z.coerce.number().int().min(900).max(30 * 86_400).optional(),
	/**
	 * 32-byte key (base64 or hex) that encrypts stored payment credentials — the CorvusPay
	 * subscription `account_id`. Required for subscriptions; without it none can start.
	 */
	PAYMENTS_ENCRYPTION_KEY: z.string().min(32).optional(),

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
	CORVUSPAY_ENV: process.env.CORVUSPAY_ENV || undefined,
	CORVUSPAY_API_VERSION: process.env.CORVUSPAY_API_VERSION || undefined,
	CORVUSPAY_CHECKOUT_URL: process.env.CORVUSPAY_CHECKOUT_URL || undefined,
	CORVUSPAY_API_BASE_URL: process.env.CORVUSPAY_API_BASE_URL || undefined,
	CORVUSPAY_RETURN_BASE_URL: process.env.CORVUSPAY_RETURN_BASE_URL || undefined,
	CORVUSPAY_RESULT_PATH: process.env.CORVUSPAY_RESULT_PATH || undefined,
	CORVUSPAY_EU_ENABLED: process.env.CORVUSPAY_EU_ENABLED || undefined,
	CORVUSPAY_EU_STORE_ID: process.env.CORVUSPAY_EU_STORE_ID || undefined,
	CORVUSPAY_EU_SECRET_KEY: process.env.CORVUSPAY_EU_SECRET_KEY || undefined,
	CORVUSPAY_RS_ENABLED: process.env.CORVUSPAY_RS_ENABLED || undefined,
	CORVUSPAY_RS_STORE_ID: process.env.CORVUSPAY_RS_STORE_ID || undefined,
	CORVUSPAY_RS_SECRET_KEY: process.env.CORVUSPAY_RS_SECRET_KEY || undefined,
	CORVUSPAY_CLIENT_CERT_PEM: process.env.CORVUSPAY_CLIENT_CERT_PEM || undefined,
	CORVUSPAY_CLIENT_KEY_PEM: process.env.CORVUSPAY_CLIENT_KEY_PEM || undefined,
	CORVUSPAY_CLIENT_KEY_PASSPHRASE: process.env.CORVUSPAY_CLIENT_KEY_PASSPHRASE || undefined,
	CORVUSPAY_SUBSCRIPTIONS_ENABLED: process.env.CORVUSPAY_SUBSCRIPTIONS_ENABLED || undefined,
	CORVUSPAY_REQUIRE_COMPLETE: process.env.CORVUSPAY_REQUIRE_COMPLETE || undefined,
	CORVUSPAY_BEST_BEFORE_SECONDS: process.env.CORVUSPAY_BEST_BEFORE_SECONDS || undefined,
	CORVUSPAY_RECONCILE_MAX_ATTEMPTS: process.env.CORVUSPAY_RECONCILE_MAX_ATTEMPTS || undefined,
	CORVUSPAY_RECONCILE_INTERVAL_SECONDS: process.env.CORVUSPAY_RECONCILE_INTERVAL_SECONDS || undefined,
	CORVUSPAY_PENDING_TIMEOUT_SECONDS: process.env.CORVUSPAY_PENDING_TIMEOUT_SECONDS || undefined,
	PAYMENTS_ENCRYPTION_KEY: process.env.PAYMENTS_ENCRYPTION_KEY || undefined,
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
