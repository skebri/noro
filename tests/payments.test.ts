import type {SQL} from 'drizzle-orm';
import {sql} from 'drizzle-orm';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';

import {postgresCommercialConfigRepository} from '@/modules/commerce/postgres-repository';
import type {PaymentDependencies} from '@/modules/payments/dependencies';
import {blockedCrmHandoff, CRM_HANDOFF_BLOCKED_REASON, recordingHandoff} from '@/modules/payments/handoff';
import {postgresPaymentRepository} from '@/modules/payments/postgres-repository';
import {reconcileDuePayments, requeueParkedPayments} from '@/modules/payments/reconciliation';
import {handleCancelReturn, handleSuccessReturn} from '@/modules/payments/return-service';
import {confirmAttempt, publicPaymentStatus} from '@/modules/payments/status-service';
import {checkoutContentHash, createCardCheckout, type CardCheckoutInput} from '@/modules/payments/checkout-service';
import type {CardCheckoutRequest} from '@/modules/payments';
import {cardCheckoutRequestSchema} from '@/modules/payments';
import type {PricingAuthority, PricingResult} from '@/modules/pricing';
import {money, priced, pricingFailed, pricingFailure} from '@/modules/pricing';
import type {CorvusManagementClient, CorvusTransport, CorvusTransportRequest} from '@/server/integrations/corvus';
import {corvusSignature, createCorvusManagementClient, parseCorvusConfiguration} from '@/server/integrations/corvus';
import type {Logger} from '@/server/logging';
import {redact} from '@/server/logging';
import {createSecretBox} from '@/server/secret-box';

import {seedMarkets} from '../scripts/seed-markets';
import {createTestDatabase, type TestDatabase, truncateAll} from './support/database';

/**
 * The payment boundary against real Postgres, end to end, with the provider stubbed at the
 * transport seam.
 *
 * What a fake repository could not prove and this suite does: the idempotency CTE, the
 * conditional transitions, the lease query, the check constraints, and the fact that a
 * paid checkout is offered to the order of record exactly once — all of it running the SQL
 * that will run in production, against PGlite.
 *
 * Every credential below is a fixture. The manual's sample key is not used here either.
 */

// ── Fixtures ─────────────────────────────────────────────────────────────────────

const EU_STORE_ID = '2029';
const EU_SECRET = 'fixture-eu-secret-key-not-a-real-credential';
const CERTIFICATE = {
	CORVUSPAY_CLIENT_CERT_PEM: '-----BEGIN CERTIFICATE-----\\nFIXTURE\\n-----END CERTIFICATE-----',
	CORVUSPAY_CLIENT_KEY_PEM: '-----BEGIN PRIVATE KEY-----\\nFIXTURE\\n-----END PRIVATE KEY-----',
};
const ENCRYPTION_KEY = Buffer.alloc(32, 7);

const BASE_ENV = {
	CORVUSPAY_ENV: 'test',
	CORVUSPAY_RETURN_BASE_URL: 'https://noro.eu',
	CORVUSPAY_EU_ENABLED: 'true',
	CORVUSPAY_EU_STORE_ID: EU_STORE_ID,
	CORVUSPAY_EU_SECRET_KEY: EU_SECRET,
	CORVUSPAY_RECONCILE_MAX_ATTEMPTS: '3',
	CORVUSPAY_RECONCILE_INTERVAL_SECONDS: '300',
	CORVUSPAY_PENDING_TIMEOUT_SECONDS: '3600',
};

const REQUEST: CardCheckoutRequest = cardCheckoutRequestSchema.parse({
	items: [{handle: 'noro-drops', variant_id: null, qty: 3}],
	customer: {
		first_name: 'Ana',
		last_name: 'Horvat',
		email: 'ana@example.com',
		phone: '+385911234567',
		address: 'Ilica 1',
		city: 'Zagreb',
		zip: '10000',
		country: 'HR',
	},
});

/** A consistent EUR price for three packs: list 15.00 each, a tier takes 5.00 off, shipping 3.90 → 43.90. */
function pricedCart(currency = 'EUR'): PricingResult {
	const line = {
		productRef: 'noro-drops',
		variantRef: null,
		quantity: 3,
		baseUnitAmount: money(1500, currency),
		effectiveUnitAmount: money(1333, currency),
		lineSubtotal: money(4000, currency),
		adjustments: [{kind: 'quantity_tier' as const, ref: 'tier:3', label: null, amount: money(-500, currency)}],
	};
	return {
		currency,
		currencyExponent: 2,
		lines: [line],
		subtotal: money(4000, currency),
		orderAdjustments: [],
		discountTotal: money(0, currency),
		shippingAmount: money(390, currency),
		taxAmount: null,
		orderTotal: money(4390, currency),
		authority: 'test.fixture',
		priceListRef: null,
		pricingVersion: null,
		appliedOffer: null,
		appliedCoupon: null,
		pricedAt: '2026-08-26T12:00:00.000Z',
	};
}

const fixturePricing = (result: () => PricingResult = () => pricedCart()): PricingAuthority => ({
	id: 'test.fixture',
	async price() {
		return priced(result());
	},
});

const failingPricing: PricingAuthority = {
	id: 'test.failing',
	async price() {
		return pricingFailed(pricingFailure('price_list_not_resolved', 'no CRM market for this country'));
	},
};

type LogEntry = {level: string; message: string; fields: unknown; context: unknown};

function recordingLogger(entries: LogEntry[], context: Record<string, unknown> = {}): Logger {
	const record = (level: string) => (message: string, fields?: Record<string, unknown>) => {
		entries.push({level, message, fields: fields ?? null, context});
	};
	return {
		debug: record('debug'),
		info: record('info'),
		warn: record('warn'),
		error: record('error'),
		child: extra => recordingLogger(entries, {...context, ...extra}),
	};
}

function transportQueue(responses: Array<{status: number; body: string} | Error>): {transport: CorvusTransport; calls: CorvusTransportRequest[]} {
	const calls: CorvusTransportRequest[] = [];
	const queue = [...responses];
	return {
		calls,
		transport: async request => {
			calls.push(request);
			const next = queue.shift();
			if (next === undefined) throw new Error(`unexpected provider call to ${request.url}`);
			if (next instanceof Error) throw next;
			return next;
		},
	};
}

function statusXml(overrides: Partial<Record<'orderNumber' | 'amount' | 'status' | 'code' | 'currency' | 'accountId', string>> = {}): string {
	return `<?xml version="1.0" encoding="UTF-8"?>
<trans-status>
  <order-number>${overrides.orderNumber ?? ''}</order-number>
  <transaction-amount type="integer">${overrides.amount ?? '4390'}</transaction-amount>
  <status>${overrides.status ?? 'completed'}</status>
  <response-code type="integer">${overrides.code ?? '0'}</response-code>
  <currency-code>${overrides.currency ?? '978'}</currency-code>
  <cc-type>visa</cc-type>
  <card-details>411111xxxx1111</card-details>
  <reference-number>000006702920</reference-number>
  <approval-code>955512</approval-code>
  <transaction-type>0</transaction-type>${overrides.accountId ? `\n  <account-id>${overrides.accountId}</account-id>` : ''}
</trans-status>`;
}

type Harness = {
	deps: PaymentDependencies;
	logs: LogEntry[];
	handoff: ReturnType<typeof recordingHandoff>;
	clock: {now: Date};
	transport: ReturnType<typeof transportQueue> | null;
};

function harness(options: {env?: Record<string, string>; pricing?: PricingAuthority; certificate?: boolean; responses?: Array<{status: number; body: string} | Error>; secretBox?: boolean; blockedHandoff?: boolean} = {}): Harness {
	const logs: LogEntry[] = [];
	const clock = {now: new Date('2026-08-26T12:00:00Z')};
	const config = parseCorvusConfiguration({...BASE_ENV, ...(options.certificate ? CERTIFICATE : {}), ...(options.env ?? {})});
	const transport = options.certificate ? transportQueue(options.responses ?? []) : null;
	const handoff = recordingHandoff(checkoutId => `ORD-${checkoutId.slice(0, 8)}`);
	const clients = new Map<string, CorvusManagementClient>();
	const deps: PaymentDependencies = {
		repository: postgresPaymentRepository(db),
		commercialConfig: postgresCommercialConfigRepository(db),
		pricing: options.pricing ?? fixturePricing(),
		config,
		managementClientFor: accountKey => {
			const account = config.accounts[accountKey];
			if (!account) return null;
			let client = clients.get(accountKey);
			if (!client) {
				client = createCorvusManagementClient({
					baseUrl: config.apiBaseUrl,
					storeId: account.storeId,
					secretKey: account.secretKey,
					apiVersion: config.apiVersion,
					certificate: config.certificate,
					transport: transport?.transport,
					now: () => clock.now,
				});
				clients.set(accountKey, client);
			}
			return client;
		},
		handoff: options.blockedHandoff ? blockedCrmHandoff() : handoff,
		secretBox: options.secretBox ? createSecretBox(ENCRYPTION_KEY) : null,
		now: () => clock.now,
		logger: recordingLogger(logs),
	};
	return {deps, logs, handoff, clock, transport};
}

function checkoutInput(overrides: Partial<CardCheckoutInput> = {}): CardCheckoutInput {
	return {
		idempotencyKey: 'chk-0001-aaaa',
		request: REQUEST,
		market: {code: 'EU', locale: 'en', host: 'noro.eu'},
		requestId: 'req-1',
		...overrides,
	};
}

function signedSuccessReturn(orderNumber: string, extra: Record<string, string> = {}, key = EU_SECRET): Record<string, string> {
	const fields = {order_number: orderNumber, language: 'en', approval_code: '955512', ...extra};
	return {...fields, signature: corvusSignature(fields, key)};
}

// ── Database ─────────────────────────────────────────────────────────────────────

let db: TestDatabase;

async function query<T>(statement: SQL): Promise<T[]> {
	const result: unknown = await db.execute(statement);
	if (Array.isArray(result)) return result as T[];
	return ((result as {rows?: T[]}).rows ?? []) as T[];
}

async function count(table: 'payment_checkouts' | 'payment_attempts' | 'payment_events' | 'payment_subscriptions'): Promise<number> {
	const rows = await query<{n: number | string}>(sql`select count(*)::int as n from ${sql.raw(table)}`);
	return Number(rows[0]?.n ?? 0);
}

beforeAll(async () => {
	db = await createTestDatabase();
});

beforeEach(async () => {
	await truncateAll(db);
	await seedMarkets(db);
});

afterAll(async () => {
	await db.$close();
});

// ── Checkout ─────────────────────────────────────────────────────────────────────

describe('createCardCheckout', () => {
	it('prices the cart on the server, persists the intent and the attempt, and issues a signed form', async () => {
		const {deps, logs} = harness();
		const result = await createCardCheckout(checkoutInput(), deps);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.created).toBe(true);
		expect(result.body.status).toBe('pending_redirect');
		expect(result.body.form.action).toBe('https://wallet.test.corvuspay.com/checkout/');
		expect(result.body.form.method).toBe('POST');

		const {fields} = result.body.form;
		expect(fields.version).toBe('1.6');
		expect(fields.store_id).toBe(EU_STORE_ID);
		expect(fields.amount).toBe('43.90');
		expect(fields.currency).toBe('EUR');
		expect(fields.cardholder_country_code).toBe('HR');
		expect(fields.language).toBe('en');
		expect(fields.require_complete).toBe('false');
		expect(fields.success_url).toBe('https://noro.eu/api/v1/payments/corvus/return/success');
		expect(fields.cancel_url).toBe('https://noro.eu/api/v1/payments/corvus/return/cancel');
		expect(fields.order_number).toMatch(/^[A-Za-z0-9]{1,36}$/);
		expect(fields.best_before).toBe(String(Math.floor(new Date('2026-08-26T12:15:00Z').getTime() / 1000)));
		const {signature, ...signed} = fields;
		expect(signature).toBe(corvusSignature(signed, EU_SECRET));

		// The secret key is nowhere: not in the response, not in a log line, not in the form.
		const serialised = JSON.stringify(result);
		expect(serialised).not.toContain(EU_SECRET);
		expect(JSON.stringify(logs)).not.toContain(EU_SECRET);

		const attempt = await deps.repository.findAttempt(result.body.paymentAttemptId);
		expect(attempt).toMatchObject({status: 'pending_redirect', amountMinor: 4390, currency: 'EUR', merchantAccountKey: 'eu', marketCode: 'EU', environment: 'test'});
		expect(attempt!.corvusOrderNumber).toBe(fields.order_number);
		expect(attempt!.nextCheckAt?.toISOString()).toBe('2026-08-26T12:16:00.000Z');

		const checkout = await deps.repository.findCheckout(attempt!.checkoutId);
		expect(checkout).toMatchObject({status: 'open', handoffStatus: 'not_started', amountMinor: 4390, countryIso2: 'HR', legalEntityKey: 'HR', domain: 'noro.eu'});

		const events = await deps.repository.eventsFor(attempt!.id);
		expect(events.map(event => [event.fromStatus, event.toStatus, event.source])).toEqual([
			[null, 'created', 'checkout'],
			['created', 'pending_redirect', 'checkout'],
		]);
	});

	it('takes the amount from the pricing snapshot, never from anything the browser sent', async () => {
		const {deps} = harness({pricing: fixturePricing(() => ({...pricedCart(), orderTotal: money(9990, 'EUR'), shippingAmount: money(5990, 'EUR')}))});
		const result = await createCardCheckout(checkoutInput(), deps);
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.body.form.fields.amount).toBe('99.90');
	});

	it('refuses an inconsistent pricing result rather than charging it', async () => {
		const {deps} = harness({pricing: fixturePricing(() => ({...pricedCart(), orderTotal: money(1, 'EUR')}))});
		const result = await createCardCheckout(checkoutInput(), deps);
		expect(result).toMatchObject({ok: false, status: 500, error: 'pricing_invalid', detail: {code: 'order_total_mismatch'}});
		expect(await count('payment_checkouts')).toBe(0);
	});

	it('refuses a price in the wrong currency for the market', async () => {
		const {deps} = harness({pricing: fixturePricing(() => pricedCart('RSD'))});
		const result = await createCardCheckout(checkoutInput(), deps);
		expect(result).toMatchObject({ok: false, error: 'pricing_invalid'});
		expect(await count('payment_checkouts')).toBe(0);
	});

	it('replays the same form for the same key and content, creating nothing new', async () => {
		const {deps} = harness();
		const first = await createCardCheckout(checkoutInput(), deps);
		const second = await createCardCheckout(checkoutInput({requestId: 'req-2'}), deps);
		expect(first.ok && second.ok).toBe(true);
		if (!first.ok || !second.ok) return;
		expect(second.created).toBe(false);
		expect(second.body.paymentAttemptId).toBe(first.body.paymentAttemptId);
		expect(second.body.form.fields).toEqual(first.body.form.fields);
		expect(await count('payment_checkouts')).toBe(1);
		expect(await count('payment_attempts')).toBe(1);
	});

	it('refuses the same key with different content as a conflict', async () => {
		const {deps} = harness();
		await createCardCheckout(checkoutInput(), deps);
		const changed = cardCheckoutRequestSchema.parse({...REQUEST, items: [{handle: 'noro-drops', variant_id: null, qty: 4}]});
		const result = await createCardCheckout(checkoutInput({request: changed}), deps);
		expect(result).toMatchObject({ok: false, status: 409, error: 'idempotency_conflict'});
		expect(await count('payment_attempts')).toBe(1);
	});

	it('refuses a replay whose price has changed since the intent was created', async () => {
		const first = harness();
		await createCardCheckout(checkoutInput(), first.deps);
		const repriced = harness({pricing: fixturePricing(() => ({...pricedCart(), orderTotal: money(4490, 'EUR'), shippingAmount: money(490, 'EUR')}))});
		const result = await createCardCheckout(checkoutInput({requestId: 'req-2'}), repriced.deps);
		expect(result).toMatchObject({ok: false, status: 409, error: 'idempotency_conflict', detail: {reason: 'price_changed'}});
		expect(await count('payment_attempts')).toBe(1);
	});

	it('fingerprints the purchase, not the attribution', () => {
		const a = checkoutContentHash({market: 'EU', request: REQUEST});
		const b = checkoutContentHash({market: 'EU', request: {...REQUEST, landing_page_url: 'https://noro.eu/x', cart_token: 't'}});
		const c = checkoutContentHash({market: 'EU', request: {...REQUEST, coupon_code: 'X'}});
		expect(a).toBe(b);
		expect(a).not.toBe(c);
		expect(a).toMatch(/^[a-f0-9]{64}$/);
	});

	it('refuses the RS market (disabled until the merchant structure is confirmed) and writes nothing', async () => {
		const {deps, logs} = harness({env: {CORVUSPAY_RS_ENABLED: 'true', CORVUSPAY_RS_STORE_ID: '99', CORVUSPAY_RS_SECRET_KEY: 'fixture-rs-secret'}});
		const request = cardCheckoutRequestSchema.parse({...REQUEST, customer: {...REQUEST.customer, country: 'RS'}});
		const result = await createCardCheckout(checkoutInput({request, market: {code: 'RS', locale: 'sr-RS', host: 'noro.rs'}}), deps);
		expect(result).toMatchObject({ok: false, status: 403, error: 'card_payments_unavailable', detail: {reason: 'market_disabled'}});
		expect(await count('payment_checkouts')).toBe(0);
		expect(logs.some(entry => entry.message.includes('market disabled'))).toBe(true);
	});

	it('fails closed when the market’s account is enabled but incomplete, never routing through another store', async () => {
		const {deps} = harness({env: {CORVUSPAY_EU_SECRET_KEY: ''}});
		const result = await createCardCheckout(checkoutInput(), deps);
		expect(result).toMatchObject({ok: false, status: 503, error: 'payment_provider_unconfigured', detail: {account: 'eu'}});
		expect(await count('payment_checkouts')).toBe(0);
	});

	it('refuses a destination country outside the market', async () => {
		const {deps} = harness();
		for (const country of ['RS', 'US', 'XK']) {
			const request = cardCheckoutRequestSchema.parse({...REQUEST, customer: {...REQUEST.customer, country}});
			const result = await createCardCheckout(checkoutInput({request}), deps);
			expect(result, country).toMatchObject({ok: false, status: 422, error: 'country_not_served'});
		}
		expect(await count('payment_checkouts')).toBe(0);
	});

	it('refuses card payments on a planned market outside the test environment', async () => {
		const {deps} = harness({
			env: {CORVUSPAY_ENV: 'production', CORVUSPAY_CHECKOUT_URL: 'https://wallet.example/checkout/', CORVUSPAY_API_BASE_URL: 'https://cps.example'},
		});
		const result = await createCardCheckout(checkoutInput(), deps);
		expect(result).toMatchObject({ok: false, status: 403, error: 'card_payments_unavailable', detail: {reason: 'market_planned'}});
	});

	it('reports a pricing failure with its code and creates nothing', async () => {
		const {deps} = harness({pricing: failingPricing});
		const result = await createCardCheckout(checkoutInput(), deps);
		expect(result).toMatchObject({ok: false, status: 422, error: 'pricing_failed', detail: {code: 'price_list_not_resolved', origin: 'configuration'}});
		expect(await count('payment_checkouts')).toBe(0);
	});

	it('maps the storefront locale to the hosted-form language', async () => {
		const {deps} = harness();
		const result = await createCardCheckout(checkoutInput({market: {code: 'EU', locale: 'de', host: 'noro.eu'}}), deps);
		expect(result.ok && result.body.form.fields.language).toBe('de');
	});

	it('creates no order anywhere: the handoff is untouched and the checkout stays open', async () => {
		const {deps, handoff} = harness();
		await createCardCheckout(checkoutInput(), deps);
		expect(handoff.calls).toEqual([]);
		const rows = await query<{status: string; handoff_status: string; order_id: string | null}>(sql`select status, handoff_status, order_id from payment_checkouts`);
		expect(rows).toEqual([{status: 'open', handoff_status: 'not_started', order_id: null}]);
	});
});

// ── Returns ──────────────────────────────────────────────────────────────────────

async function startCheckout(h: Harness, overrides: Partial<CardCheckoutInput> = {}) {
	const result = await createCardCheckout(checkoutInput(overrides), h.deps);
	if (!result.ok) throw new Error(`checkout refused: ${result.error}`);
	const attempt = (await h.deps.repository.findAttempt(result.body.paymentAttemptId))!;
	return {attemptId: attempt.id, orderNumber: attempt.corvusOrderNumber, checkoutId: attempt.checkoutId};
}

describe('handleSuccessReturn', () => {
	it('moves a verified return to pending_confirmation and no further when the provider cannot be asked', async () => {
		const h = harness();
		const {attemptId, orderNumber, checkoutId} = await startCheckout(h);

		const outcome = await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);
		expect(outcome).toEqual({outcome: 'received', attemptId, status: 'pending_confirmation'});

		const attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_confirmation');
		expect(attempt.approvalCode).toBe('955512');
		expect(attempt.returnReceivedAt?.toISOString()).toBe('2026-08-26T12:00:00.000Z');
		expect(attempt.nextCheckAt?.toISOString()).toBe('2026-08-26T12:00:00.000Z');
		expect(attempt.paidAt).toBeNull();

		// Not paid, not handed off, checkout still open.
		expect(h.handoff.calls).toEqual([]);
		expect((await h.deps.repository.findCheckout(checkoutId))!.status).toBe('open');

		const status = await publicPaymentStatus(attemptId, h.deps);
		expect(status).toEqual({paymentAttemptId: attemptId, status: 'pending_confirmation', terminal: false, orderId: null, messageCode: 'awaiting_confirmation'});
	});

	it('records a replayed return as an event without touching the state', async () => {
		const h = harness();
		const {attemptId, orderNumber} = await startCheckout(h);
		const params = signedSuccessReturn(orderNumber);
		await handleSuccessReturn(params, h.deps);
		const replay = await handleSuccessReturn(params, h.deps);
		expect(replay).toEqual({outcome: 'replayed', attemptId, status: 'pending_confirmation'});

		const events = await h.deps.repository.eventsFor(attemptId);
		expect(events.filter(event => event.source === 'success_return').map(event => event.detail.outcome)).toEqual(['verified', 'replay']);
		expect((await h.deps.repository.findAttempt(attemptId))!.status).toBe('pending_confirmation');
	});

	it('rejects a tampered, unsigned or foreign-key return and leaves the attempt in pending_redirect', async () => {
		const h = harness();
		const {attemptId, orderNumber} = await startCheckout(h);
		const good = signedSuccessReturn(orderNumber);

		expect(await handleSuccessReturn({...good, approval_code: '000000'}, h.deps)).toEqual({outcome: 'rejected', attemptId, reason: 'signature_mismatch'});
		expect(await handleSuccessReturn({...good, amount: '1.00'}, h.deps)).toEqual({outcome: 'rejected', attemptId, reason: 'signature_mismatch'});
		expect(await handleSuccessReturn({order_number: orderNumber, language: 'en'}, h.deps)).toEqual({outcome: 'rejected', attemptId, reason: 'missing_signature'});
		expect(await handleSuccessReturn(signedSuccessReturn(orderNumber, {}, 'another-store-key'), h.deps)).toEqual({outcome: 'rejected', attemptId, reason: 'signature_mismatch'});

		expect((await h.deps.repository.findAttempt(attemptId))!.status).toBe('pending_redirect');
		const events = await h.deps.repository.eventsFor(attemptId);
		expect(events.filter(event => event.detail.outcome === 'rejected')).toHaveLength(4);
		// The rejected parameters are named, never valued.
		expect(JSON.stringify(events)).not.toContain('000000');
	});

	it('answers unknown_order for an order number that was never issued', async () => {
		const h = harness();
		expect(await handleSuccessReturn(signedSuccessReturn('N0NEVERISSUED'), h.deps)).toEqual({outcome: 'unknown_order'});
		expect(await handleSuccessReturn({language: 'en'}, h.deps)).toEqual({outcome: 'unknown_order'});
	});
});

describe('handleCancelReturn', () => {
	it('records the signal, changes no state, and lets the next checkout with the same key mint a new attempt', async () => {
		const h = harness();
		const {attemptId, orderNumber} = await startCheckout(h);

		expect(await handleCancelReturn({order_number: orderNumber, language: 'en'}, h.deps)).toEqual({outcome: 'signalled', attemptId});
		const attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_redirect');
		expect(attempt.cancelSignalledAt).not.toBeNull();
		expect((await publicPaymentStatus(attemptId, h.deps))!.messageCode).toBe('cancelled_by_customer');

		const retry = await createCardCheckout(checkoutInput({requestId: 'req-retry'}), h.deps);
		expect(retry.ok).toBe(true);
		if (!retry.ok) return;
		expect(retry.body.paymentAttemptId).not.toBe(attemptId);
		expect(retry.body.form.fields.order_number).not.toBe(orderNumber);
		expect(await count('payment_checkouts')).toBe(1);
		expect(await count('payment_attempts')).toBe(2);
	});

	it('ignores an unknown order number', async () => {
		const h = harness();
		expect(await handleCancelReturn({order_number: 'N0NEVERISSUED'}, h.deps)).toEqual({outcome: 'unknown_order'});
	});
});

// ── Confirmation ─────────────────────────────────────────────────────────────────

describe('confirmAttempt', () => {
	it('is unavailable without a certificate, asks nothing, and leaves the attempt pending', async () => {
		const h = harness();
		const {attemptId, orderNumber} = await startCheckout(h);
		await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);
		const attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(await confirmAttempt(attempt, 'reconciliation', h.deps)).toEqual({kind: 'unavailable', reason: 'certificate_unavailable'});
		expect((await h.deps.repository.findAttempt(attemptId))!.status).toBe('pending_confirmation');
		expect(h.handoff.calls).toEqual([]);
	});

	it('marks the attempt paid only when /status approves the same order, currency and amount — then hands off once', async () => {
		const {attemptId, orderNumber, checkoutId} = await startCheckout(harness());
		// The provider's answer is queued on a harness that holds the certificate.
		const settled = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber})}]});

		const outcome = await handleSuccessReturn(signedSuccessReturn(orderNumber), settled.deps);
		expect(outcome).toEqual({outcome: 'received', attemptId, status: 'paid'});

		const attempt = (await settled.deps.repository.findAttempt(attemptId))!;
		expect(attempt).toMatchObject({
			status: 'paid',
			providerStatus: 'completed',
			responseCode: 0,
			approvalCode: '955512',
			providerReference: '000006702920',
			cardType: 'visa',
			maskedCard: '411111xxxx1111',
			transactionType: 'regular',
			leaseUntil: null,
			nextCheckAt: null,
		});
		expect(attempt.paidAt).not.toBeNull();
		expect(attempt.providerMetadata).toMatchObject({reportedAmountMinor: 4390, currencyCode: '978'});

		const checkout = (await settled.deps.repository.findCheckout(checkoutId))!;
		expect(checkout.status).toBe('paid');
		expect(checkout.handoffStatus).toBe('done');
		expect(checkout.orderId).toBe(`ORD-${checkoutId.slice(0, 8)}`);
		expect(settled.handoff.calls).toEqual([{checkoutId, attemptId}]);

		// The request to the provider carried the certificate and the SHA-1 hash, not the key.
		const call = settled.transport!.calls[0]!;
		expect(call.url).toBe('https://testcps.corvus.hr/status');
		expect(call.body).not.toContain(EU_SECRET);
		expect(JSON.stringify(settled.logs)).not.toContain(EU_SECRET);
		expect(JSON.stringify(settled.logs)).not.toContain('FIXTURE');

		const status = await publicPaymentStatus(attemptId, settled.deps);
		expect(status).toEqual({paymentAttemptId: attemptId, status: 'paid', terminal: true, orderId: `ORD-${checkoutId.slice(0, 8)}`, messageCode: 'payment_confirmed'});

		// A second confirmation and a replayed return change nothing and hand off nothing.
		expect((await confirmAttempt(attempt, 'reconciliation', settled.deps)).kind).toBe('noop');
		expect(await handleSuccessReturn(signedSuccessReturn(orderNumber), settled.deps)).toEqual({outcome: 'replayed', attemptId, status: 'paid'});
		expect(settled.handoff.calls).toHaveLength(1);
	});

	it('records the CRM handoff as blocked with the exact missing contract when the real handoff is wired', async () => {
		const {orderNumber, checkoutId} = await startCheckout(harness());
		const h = harness({certificate: true, blockedHandoff: true, responses: [{status: 200, body: statusXml({orderNumber})}]});
		await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);
		const checkout = (await h.deps.repository.findCheckout(checkoutId))!;
		expect(checkout.status).toBe('paid');
		expect(checkout.handoffStatus).toBe('blocked');
		expect(checkout.handoffReason).toBe(CRM_HANDOFF_BLOCKED_REASON);
		expect(checkout.orderId).toBeNull();
	});

	it('fails the attempt — never paid — when /status reports a different amount', async () => {
		const {attemptId, orderNumber, checkoutId} = await startCheckout(harness());
		const h = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber, amount: '4380'})}]});
		expect(await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps)).toEqual({outcome: 'received', attemptId, status: 'failed'});
		const attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('failed');
		expect(attempt.failureReason).toBe('amount_mismatch');
		expect(attempt.paidAt).toBeNull();
		expect((await h.deps.repository.findCheckout(checkoutId))!.status).toBe('open');
		expect(h.handoff.calls).toEqual([]);
		expect(h.logs.some(entry => entry.level === 'error' && entry.message.includes('different amount'))).toBe(true);
	});

	it('fails the attempt when /status answers about another order or another currency', async () => {
		const first = await startCheckout(harness());
		const h = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber: 'N0OTHERORDER'})}]});
		await handleSuccessReturn(signedSuccessReturn(first.orderNumber), h.deps);
		expect((await h.deps.repository.findAttempt(first.attemptId))!).toMatchObject({status: 'failed', failureReason: 'order_number_mismatch'});

		const second = await startCheckout(harness(), {idempotencyKey: 'chk-0002-bbbb'});
		const g = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber: second.orderNumber, currency: '941'})}]});
		await handleSuccessReturn(signedSuccessReturn(second.orderNumber), g.deps);
		expect((await g.deps.repository.findAttempt(second.attemptId))!).toMatchObject({status: 'failed', failureReason: 'currency_mismatch'});
		expect(g.handoff.calls).toEqual([]);
	});

	it('marks a declined answer declined and a non-zero response code declined even when the status says completed', async () => {
		const a = await startCheckout(harness());
		const h = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber: a.orderNumber, status: 'declined', code: '2010'})}]});
		await handleSuccessReturn(signedSuccessReturn(a.orderNumber), h.deps);
		expect((await h.deps.repository.findAttempt(a.attemptId))!).toMatchObject({status: 'declined', responseCode: 2010});

		const b = await startCheckout(harness(), {idempotencyKey: 'chk-0002-bbbb'});
		const g = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber: b.orderNumber, status: 'completed', code: '2001'})}]});
		await handleSuccessReturn(signedSuccessReturn(b.orderNumber), g.deps);
		expect((await g.deps.repository.findAttempt(b.attemptId))!.status).toBe('declined');
		expect(g.handoff.calls).toEqual([]);
	});

	it('records a preauthorization as authorized, not paid, when require_complete was sent', async () => {
		const start = harness({env: {CORVUSPAY_REQUIRE_COMPLETE: 'true'}});
		const {attemptId, orderNumber, checkoutId} = await startCheckout(start);
		const h = harness({certificate: true, env: {CORVUSPAY_REQUIRE_COMPLETE: 'true'}, responses: [{status: 200, body: statusXml({orderNumber, status: 'pre_authorized'})}]});
		await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);
		const attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('authorized');
		expect(attempt.authorizedAt).not.toBeNull();
		expect(attempt.paidAt).toBeNull();
		expect((await h.deps.repository.findCheckout(checkoutId))!.status).toBe('open');
		expect(h.handoff.calls).toEqual([]);
		expect((await publicPaymentStatus(attemptId, h.deps))!.messageCode).toBe('payment_authorized');
	});

	it('leaves the attempt pending on a transport failure or an unknown provider status, recording the event', async () => {
		const {attemptId, orderNumber} = await startCheckout(harness());
		const h = harness({
			certificate: true,
			responses: [new Error('socket hang up'), {status: 200, body: statusXml({orderNumber, status: 'in_progress'})}],
		});
		await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);
		let attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_confirmation');

		const outcome = await confirmAttempt(attempt, 'reconciliation', h.deps);
		expect(outcome).toMatchObject({kind: 'pending', reason: 'provider_status_in_progress'});
		attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_confirmation');
		const events = await h.deps.repository.eventsFor(attemptId);
		expect(events.map(event => event.detail.outcome)).toContain('error');
		expect(events.map(event => event.detail.outcome)).toContain('unknown');
	});
});

// ── Reconciliation ───────────────────────────────────────────────────────────────

describe('reconcileDuePayments', () => {
	it('expires a never-returned attempt after the pending window when the provider cannot be asked', async () => {
		const h = harness();
		const {attemptId} = await startCheckout(h);

		// Before the form expires: nothing is due.
		expect((await reconcileDuePayments(h.deps, {owner: 'w1'})).claimed).toBe(0);

		// After the form expired but inside the pending window: rescheduled to the window end.
		h.clock.now = new Date('2026-08-26T12:20:00Z');
		let report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, rescheduled: 1, expired: 0, unavailable: 1});
		let attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_redirect');
		expect(attempt.nextCheckAt?.toISOString()).toBe('2026-08-26T13:00:00.000Z');
		expect(attempt.leaseUntil).toBeNull();

		// After the window: expired, and the checkout may be retried.
		h.clock.now = new Date('2026-08-26T13:00:01Z');
		report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, expired: 1});
		attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('expired');
		expect(attempt.nextCheckAt).toBeNull();
		expect((await publicPaymentStatus(attemptId, h.deps))).toMatchObject({status: 'expired', terminal: true, messageCode: 'payment_expired'});

		const retry = await createCardCheckout(checkoutInput({requestId: 'req-retry'}), h.deps);
		expect(retry.ok && retry.body.paymentAttemptId !== attemptId).toBe(true);
	});

	it('settles a never-returned attempt from /status when the provider can be asked', async () => {
		const start = harness();
		const {attemptId, orderNumber, checkoutId} = await startCheckout(start);
		const h = harness({certificate: true, responses: [{status: 200, body: statusXml({orderNumber})}]});
		h.clock.now = new Date('2026-08-26T12:20:00Z');
		const report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, settled: 1});
		expect((await h.deps.repository.findAttempt(attemptId))!.status).toBe('paid');
		expect((await h.deps.repository.findCheckout(checkoutId))!.status).toBe('paid');
		expect(h.handoff.calls).toEqual([{checkoutId, attemptId}]);
	});

	it('leases claimed attempts so a concurrent worker skips them, and releases the lease afterwards', async () => {
		const h = harness();
		await startCheckout(h);
		h.clock.now = new Date('2026-08-26T12:20:00Z');

		const claimed = await h.deps.repository.claimDue({now: h.clock.now, limit: 10, leaseSeconds: 120, owner: 'w1', statuses: ['pending_redirect', 'pending_confirmation']});
		expect(claimed).toHaveLength(1);
		expect(claimed[0]!.leaseOwner).toBe('w1');
		const again = await h.deps.repository.claimDue({now: h.clock.now, limit: 10, leaseSeconds: 120, owner: 'w2', statuses: ['pending_redirect', 'pending_confirmation']});
		expect(again).toHaveLength(0);

		// The lease expires on its own if the worker dies.
		const later = new Date(h.clock.now.getTime() + 121_000);
		const afterLease = await h.deps.repository.claimDue({now: later, limit: 10, leaseSeconds: 120, owner: 'w3', statuses: ['pending_redirect', 'pending_confirmation']});
		expect(afterLease).toHaveLength(1);
		expect(afterLease[0]!.leaseOwner).toBe('w3');
	});

	it('bounds retries of a pending confirmation and parks it for a person, then requeues on demand', async () => {
		const {attemptId, orderNumber} = await startCheckout(harness());
		const h = harness({certificate: true, responses: Array.from({length: 12}, () => new Error('socket hang up'))});
		await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);

		// maxAttempts is 3 in this suite; one check happened inline at the return.
		let report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, rescheduled: 1});
		let attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.reconciliationAttempts).toBe(1);
		expect(attempt.nextCheckAt?.toISOString()).toBe('2026-08-26T12:05:00.000Z');
		expect((await publicPaymentStatus(attemptId, h.deps))!.messageCode).toBe('confirmation_delayed');

		h.clock.now = new Date('2026-08-26T12:05:00Z');
		report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, rescheduled: 1});

		h.clock.now = new Date('2026-08-26T12:10:00Z');
		report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, parked: 1});
		attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_confirmation');
		expect(attempt.failureReason).toBe('reconciliation_exhausted');
		expect(attempt.nextCheckAt).toBeNull();
		expect(attempt.reconciliationAttempts).toBe(3);

		// Nothing is due any more…
		h.clock.now = new Date('2026-08-26T12:15:00Z');
		expect((await reconcileDuePayments(h.deps, {owner: 'w1'})).claimed).toBe(0);
		// …until an operator requeues, which resets the budget.
		expect(await requeueParkedPayments(h.deps)).toBe(1);
		attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.failureReason).toBeNull();
		expect(attempt.reconciliationAttempts).toBe(0);
		expect(attempt.nextCheckAt?.toISOString()).toBe('2026-08-26T12:15:00.000Z');
	});

	it('parks a pending confirmation that could not be asked for the whole pending window, without spending the budget', async () => {
		const h = harness();
		const {attemptId, orderNumber} = await startCheckout(h);
		await handleSuccessReturn(signedSuccessReturn(orderNumber), h.deps);

		let report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, rescheduled: 1, unavailable: 1});
		expect((await h.deps.repository.findAttempt(attemptId))!.reconciliationAttempts).toBe(0);

		h.clock.now = new Date('2026-08-26T13:00:01Z');
		report = await reconcileDuePayments(h.deps, {owner: 'w1'});
		expect(report).toMatchObject({claimed: 1, parked: 1});
		const attempt = (await h.deps.repository.findAttempt(attemptId))!;
		expect(attempt.status).toBe('pending_confirmation');
		expect(attempt.failureReason).toBe('reconciliation_exhausted');
	});
});

// ── The database itself ──────────────────────────────────────────────────────────

describe('constraints', () => {
	it('refuses a paid attempt without a capture timestamp or provider evidence, and a malformed order number', async () => {
		const h = harness();
		const {attemptId} = await startCheckout(h);
		await expect(db.execute(sql`update payment_attempts set status = 'paid' where id = ${attemptId}::uuid`)).rejects.toThrow();
		await expect(db.execute(sql`update payment_attempts set status = 'paid', paid_at = now() where id = ${attemptId}::uuid`)).rejects.toThrow();
		await expect(db.execute(sql`update payment_attempts set corvus_order_number = 'has-hyphen' where id = ${attemptId}::uuid`)).rejects.toThrow();
		await expect(db.execute(sql`update payment_attempts set amount_minor = 0 where id = ${attemptId}::uuid`)).rejects.toThrow();
	});

	it('refuses an illegal transition before any SQL runs', async () => {
		const h = harness();
		const {attemptId} = await startCheckout(h);
		await expect(
			h.deps.repository.transition({attemptId, from: 'pending_redirect', to: 'refunded', source: 'system', at: h.clock.now}),
		).rejects.toThrow(/Illegal payment transition/);
		expect((await h.deps.repository.findAttempt(attemptId))!.status).toBe('pending_redirect');
	});

	it('returns null from a transition whose precondition no longer holds', async () => {
		const h = harness();
		const {attemptId} = await startCheckout(h);
		const moved = await h.deps.repository.transition({attemptId, from: 'created', to: 'pending_redirect', source: 'system', at: h.clock.now});
		expect(moved).toBeNull();
		expect(await count('payment_events')).toBe(2);
	});
});

// ── Subscriptions ────────────────────────────────────────────────────────────────

describe('subscriptions', () => {
	const subscriptionRequest = cardCheckoutRequestSchema.parse({...REQUEST, payment_type: 'subscription', subscription_consent: {accepted: true, version: '2026-08'}});

	it('are refused unless enabled, keyed and consented', async () => {
		expect(await createCardCheckout(checkoutInput({request: subscriptionRequest}), harness().deps)).toMatchObject({ok: false, status: 409, error: 'subscriptions_unavailable', detail: {reason: 'subscriptions_disabled'}});
		expect(await createCardCheckout(checkoutInput({request: subscriptionRequest}), harness({env: {CORVUSPAY_SUBSCRIPTIONS_ENABLED: 'true'}}).deps)).toMatchObject({ok: false, error: 'subscriptions_unavailable', detail: {reason: 'encryption_key_missing'}});
		const noConsent = cardCheckoutRequestSchema.parse({...REQUEST, payment_type: 'subscription'});
		expect(await createCardCheckout(checkoutInput({request: noConsent}), harness({env: {CORVUSPAY_SUBSCRIPTIONS_ENABLED: 'true'}, secretBox: true}).deps)).toMatchObject({ok: false, status: 422, error: 'subscription_consent_required'});
		expect(await count('payment_checkouts')).toBe(0);
	});

	it('send subscription=true, store the credential encrypted, and activate only once the initial payment is paid', async () => {
		const env = {CORVUSPAY_SUBSCRIPTIONS_ENABLED: 'true'};
		const start = harness({env, secretBox: true});
		const result = await createCardCheckout(checkoutInput({request: subscriptionRequest}), start.deps);
		expect(result.ok && result.body.form.fields.subscription).toBe('true');
		if (!result.ok) return;
		const attempt = (await start.deps.repository.findAttempt(result.body.paymentAttemptId))!;
		let subscription = (await start.deps.repository.findSubscriptionByCheckout(attempt.checkoutId))!;
		expect(subscription).toMatchObject({status: 'pending_initial', hasAccountId: false, consentVersion: '2026-08', amountMinor: 4390, currency: 'EUR'});

		const accountId = '1234567890123456789012';
		const h = harness({env, secretBox: true, certificate: true, responses: [{status: 200, body: statusXml({orderNumber: attempt.corvusOrderNumber})}]});
		await handleSuccessReturn(signedSuccessReturn(attempt.corvusOrderNumber, {account_id: accountId, subscription_exp_date: '31122027'}), h.deps);

		subscription = (await h.deps.repository.findSubscriptionByCheckout(attempt.checkoutId))!;
		expect(subscription.status).toBe('active');
		expect(subscription.hasAccountId).toBe(true);
		expect(subscription.subscriptionExpDate).toBe('2027-12-31');
		expect(subscription.nextChargeAt?.toISOString()).toBe('2026-09-26T12:00:00.000Z');

		// The credential is stored only as ciphertext, and it never reached a log line.
		const rows = await query<{account_id_ciphertext: string}>(sql`select account_id_ciphertext from payment_subscriptions`);
		expect(rows[0]!.account_id_ciphertext).toMatch(/^v1\./);
		expect(rows[0]!.account_id_ciphertext).not.toContain(accountId);
		expect(JSON.stringify(h.logs)).not.toContain(accountId);
		expect(JSON.stringify(await h.deps.repository.eventsFor(attempt.id))).not.toContain(accountId);
		expect(h.deps.secretBox!.open(rows[0]!.account_id_ciphertext, subscription.id)).toBe(accountId);
	});
});

// ── What leaves the server ───────────────────────────────────────────────────────

describe('what the browser can learn', () => {
	it('gets a status with no amount, customer, order number or provider text', async () => {
		const h = harness();
		const {attemptId} = await startCheckout(h);
		const status = (await publicPaymentStatus(attemptId, h.deps))!;
		expect(Object.keys(status).sort()).toEqual(['messageCode', 'orderId', 'paymentAttemptId', 'status', 'terminal']);
		expect(JSON.stringify(status)).not.toMatch(/4390|43\.90|Ana|Horvat|ana@example|N[A-Z0-9]{20,}/);
		expect(await publicPaymentStatus('00000000-0000-4000-8000-000000000000', h.deps)).toBeNull();
	});

	it('is protected by the logger’s redaction for every CorvusPay-specific key', () => {
		const redacted = redact({
			secretKey: 'x',
			hash: 'x',
			approvalCode: 'x',
			approval_code: 'x',
			accountId: 'x',
			account_id: 'x',
			storeId: 'x',
			signature: 'x',
			certPem: 'x',
			keyPem: 'x',
			passphrase: 'x',
			formFields: {store_id: '1'},
			maskedCard: 'x',
			cardholder_email: 'x',
			status: 'paid',
		}) as Record<string, unknown>;
		for (const key of Object.keys(redacted)) {
			if (key === 'status') expect(redacted[key]).toBe('paid');
			else expect(redacted[key], key).toBe('[redacted]');
		}
	});
});
