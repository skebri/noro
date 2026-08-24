import type {IntakeRequestEnvelope} from '@/modules/commerce/ingress';
import {authenticateIntakeRequest, intakeRateLimitKey} from '@/modules/commerce/ingress';
import type {IntakeHttpResponse} from '@/modules/commerce/intake-http';
import {
	authenticationFailureResponse,
	BODY_TOO_LARGE_RESPONSE,
	intakeContentLengthExceeded,
	intakeResponseFor,
	MALFORMED_BODY_RESPONSE,
	METHOD_NOT_ALLOWED_RESPONSE,
	parseIntakeBody,
	rateLimitedResponse,
} from '@/modules/commerce/intake-http';
import {processOrderSubmission} from '@/modules/commerce/intake-service';
import {REQUEST_ID_HEADER} from '@/modules/markets';
import {logger} from '@/server/logging';

/**
 * `POST /api/v1/commerce/orders` — the versioned unified order intake boundary.
 *
 * **Dark.** Nothing routes traffic here. The browser checkout still posts to
 * `crm.noro.rs`, Shopify's production webhooks are unchanged, the Google Sheet flows are
 * unchanged, and no shop or integration credential is provisioned — so every signed request
 * this endpoint receives today is refused for want of a credential. It exists so that the
 * boundary is built, tested and reviewable before anything depends on it.
 *
 * **Not production-complete.** Pricing authority is not connected: every live membership has
 * a null price list, so a submission that reaches commercial resolution is retained as
 * `needs_operator` with `price_list_unavailable`. That is the honest answer, and it is why
 * this endpoint cannot replace the current order path yet. See
 * docs/architecture/12-order-intake-boundary.md.
 *
 * ## What this file does, and what it refuses to do
 *
 * Transport only: size, raw body, authentication, rate limiting, parse, serialise. Every
 * decision about what happens to a customer's order is in `processOrderSubmission`, so a
 * Shopify webhook, an internal call and an admin action reach identical behaviour without
 * this file being involved.
 *
 * The order of the steps is load-bearing:
 *
 * 1. **Size, from `Content-Length`** — before the body is read, so an oversized payload is
 *    refused without being buffered.
 * 2. **Raw body as text** — not parsed. Re-serialising JSON changes key order and
 *    whitespace, and a signature computed over the result stops matching.
 * 3. **Authenticate** — before validation. An unauthenticated caller learns nothing about
 *    Noro's schema, and signature verification needs the raw bytes anyway.
 * 4. **Rate limit** — after authentication, so the key can be the credential rather than an
 *    IP address shared by a partner's whole platform.
 * 5. **Parse, then hand over.**
 */

export const runtime = 'nodejs';
/**
 * Never cached, never prerendered. An order submission is a write, and a build-time
 * evaluation of this route would be a build that tries to reach the database.
 */
export const dynamic = 'force-dynamic';

/**
 * Production wiring, loaded on first request rather than at module load.
 *
 * `@/modules/commerce/intake-server` reaches `@/server/db/client`, which opens a connection
 * pool the moment it is evaluated and throws when `DATABASE_URL` is unset. Next.js evaluates
 * route modules while collecting page data during `next build`, so a static import would
 * make every build require a database — and a deployment with no database configured should
 * fail the *request* with a `503`, loudly and per call, rather than fail to build.
 *
 * The same reasoning the ESLint boundary rules already apply to `getServerSideProps`: an
 * adapter is reached where the work happens, not at the top of a module.
 */
async function intakeRuntime() {
	return import('@/modules/commerce/intake-server');
}

/**
 * The client address, for rate limiting **only**.
 *
 * It is a header, so it is a claim. Nothing authenticates on it and nothing grants scope
 * from it; treating it as identity would be the same mistake as treating `Origin` as
 * authentication.
 */
function clientIp(headers: Headers): string | null {
	const forwarded = headers.get('x-forwarded-for');
	if (forwarded) return forwarded.split(',')[0]!.trim() || null;
	return headers.get('x-real-ip');
}

function respond(response: IntakeHttpResponse, requestId: string): Response {
	return Response.json(response.body, {
		status: response.status,
		headers: {
			...response.headers,
			[REQUEST_ID_HEADER]: requestId,
			// This endpoint's answers are per-request facts about one submission.
			'cache-control': 'no-store',
		},
	});
}

export async function POST(request: Request): Promise<Response> {
	const requestId = request.headers.get(REQUEST_ID_HEADER) || crypto.randomUUID();
	const log = logger.child({scope: 'order-intake', requestId});

	if (intakeContentLengthExceeded(request.headers.get('content-length'))) {
		return respond(BODY_TOO_LARGE_RESPONSE, requestId);
	}

	let rawBody: string;
	try {
		rawBody = await request.text();
	} catch {
		return respond(MALFORMED_BODY_RESPONSE, requestId);
	}

	const url = new URL(request.url);
	const envelope: IntakeRequestEnvelope = {
		method: request.method,
		// The path as this server sees it, which is the path a signature must cover. `proxy.ts`
		// deliberately excludes `/api/`, so nothing rewrites it between the client and here.
		path: url.pathname,
		host: request.headers.get('host'),
		headers: request.headers,
		rawBody,
		clientIp: clientIp(request.headers),
	};

	// A deployment with no database configured fails here, on every request, with the same
	// answer intake gives for any storage it cannot reach: nothing was retained, please
	// retry. Letting the import throw would produce an opaque framework 500 instead, which a
	// caller cannot distinguish from a bug in their own request.
	let runtime: Awaited<ReturnType<typeof intakeRuntime>>;
	try {
		runtime = await intakeRuntime();
	} catch (error) {
		log.error('order intake runtime unavailable', {err: error});
		return respond(intakeResponseFor({outcome: 'persistence_unavailable'}), requestId);
	}

	const authentication = await authenticateIntakeRequest(envelope, runtime.intakeAuthenticationStrategies());
	if (authentication.outcome === 'rejected') {
		// The detail names configuration and is for Noro. The caller gets the code only.
		log.warn('order intake authentication refused', {
			code: authentication.code,
			detail: authentication.detail,
		});
		return respond(authenticationFailureResponse(authentication.code), requestId);
	}

	const limit = await runtime.intakeRateLimiter().check(intakeRateLimitKey(authentication.context, envelope));
	if (!limit.allowed) {
		log.warn('order intake rate limited', {
			channel: authentication.context.channel,
			ingressType: authentication.context.ingressType,
		});
		return respond(rateLimitedResponse(limit.retryAfterSeconds), requestId);
	}

	const parsed = parseIntakeBody(rawBody);
	if (parsed.outcome === 'too_large') return respond(BODY_TOO_LARGE_RESPONSE, requestId);
	if (parsed.outcome === 'unparseable') return respond(MALFORMED_BODY_RESPONSE, requestId);

	const result = await processOrderSubmission(runtime.orderIntakeDependencies(), {
		context: authentication.context,
		body: parsed.body,
	});

	return respond(intakeResponseFor(result), requestId);
}

/**
 * Everything else.
 *
 * Defined so an unsupported method gets the same JSON error envelope as every other refusal,
 * rather than the framework's empty 405 body.
 */
export function GET(): Response {
	return Response.json(METHOD_NOT_ALLOWED_RESPONSE.body, {
		status: METHOD_NOT_ALLOWED_RESPONSE.status,
		headers: {allow: 'POST', 'cache-control': 'no-store'},
	});
}
