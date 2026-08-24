import type {SQL} from 'drizzle-orm';
import {sql} from 'drizzle-orm';
import {afterAll, beforeAll, beforeEach, describe, expect, it} from 'vitest';

import type {AuthenticatedIntakeContext} from '@/modules/commerce/ingress';
import {
	environmentSecretResolver,
	firstPartyIntakeContext,
	hmacIntegrationStrategy,
	inMemoryIntakeCredentialRegistry,
	INTAKE_KEY_ID_HEADER,
	INTAKE_SIGNATURE_HEADER,
	INTAKE_TIMESTAMP_HEADER,
	signIntakeRequest,
} from '@/modules/commerce/ingress';
import type {OrderIntakeDependencies, OrderIntakeResult} from '@/modules/commerce/intake-service';
import {processOrderSubmission} from '@/modules/commerce/intake-service';
import {postgresCommercialConfigRepository} from '@/modules/commerce/postgres-repository';
import {postgresOrderSubmissionRepository} from '@/modules/commerce/postgres-submission-repository';
import type {OrderSubmissionDraft} from '@/modules/commerce/submission-repository';
import {RESOLUTION_FAILURE_CODES} from '@/modules/commerce';
import {INTAKE_FAILURE_CODES} from '@/modules/commerce/submissions';
import {INTAKE_CHANNELS} from '@/modules/commerce';
import {ORDER_SOURCES} from '@/modules/commerce';
import {SUBMISSION_STATES} from '@/modules/commerce';

import {seedMarkets} from '../scripts/seed-markets';
import {createTestDatabase, migrationNames, rejection, type TestDatabase, truncateAll} from './support/database';

/**
 * `order_submissions` against real Postgres, and the intake service on top of it.
 *
 * PGlite is Postgres compiled to WebAssembly, so the check constraints, the partial index,
 * the enum types, `on conflict do nothing` and the CTE in `claim` all behave exactly as they
 * will in production. That matters most for the two things a fake cannot prove:
 *
 * - **the uniqueness invariant**, which is what stops one customer order becoming two
 *   parcels, and
 * - **the state constraints**, which are what stop a row claiming a commercial commitment it
 *   does not have.
 *
 * The suite also runs the intake service over the real seed, so the fixtures in
 * `src/modules/commerce/intake-service.test.ts` cannot drift into describing a
 * configuration that does not exist. Every live membership in that seed has a null price
 * list; the tests here assert the consequence rather than working around it.
 */

let db: TestDatabase;

/**
 * Rows from a raw statement, typed by the caller.
 *
 * node-postgres returns `{rows}` and PGlite returns an array, so unwrapping happens once
 * here rather than at every assertion. The cast goes through `unknown` deliberately: the
 * shape is whatever the statement selected, and pretending the driver's generic knows that
 * would be a type that lies.
 */
async function query<T>(statement: SQL): Promise<T[]> {
	const result: unknown = await db.execute(statement);
	if (Array.isArray(result)) return result as T[];
	return ((result as {rows?: T[]}).rows ?? []) as T[];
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

// ── Fixtures ─────────────────────────────────────────────────────────────────────

const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);

function draft(overrides: Partial<OrderSubmissionDraft> = {}): OrderSubmissionDraft {
	const source = overrides.source ?? 'landing_page';
	const sourceReference = overrides.sourceReference ?? 'lp-2026-0001';

	return {
		contentHash: HASH_A,
		ingressType: 'server_integration',
		trustedChannel: 'custom_lp',
		credentialIdentity: 'lp_drops_01',
		trustedDomain: null,
		trustedMarketScope: null,
		reportedDomainOrigin: 'drops.noro.rs',
		payloadVersion: 'v1',
		receivedPayload: {source, sourceReference},
		normalizedSubmission: {source, sourceReference},
		initialFailure: null,
		...overrides,
		// Last, and derived: the database checks the key against the identity, so a fixture
		// that let an override set them independently could only ever produce a rejected row.
		source,
		sourceReference,
		idempotencyKey: `${source}:${sourceReference}`,
	};
}

function repository() {
	return postgresOrderSubmissionRepository(db);
}

const secrets = environmentSecretResolver(name => (name === 'LP_SECRET' ? 'shared' : undefined));

async function integrationContext(
	overrides: {channel?: 'custom_lp' | 'shopify_rs' | 'shopify_eu'; scope?: readonly ('RS' | 'BALKAN_COD' | 'EU')[] | null} = {},
): Promise<AuthenticatedIntakeContext> {
	const keyId = 'lp_drops_01';
	const now = () => 1_786_800_000_000;
	const timestamp = String(Math.trunc(now() / 1000));

	const outcome = await hmacIntegrationStrategy({
		credentials: inMemoryIntakeCredentialRegistry([
			{
				keyId,
				channel: overrides.channel ?? 'custom_lp',
				trustedMarketScope: overrides.scope ?? null,
				enabled: true,
				secretReference: 'env:LP_SECRET',
			},
		]),
		secrets,
		now,
	}).authenticate({
		method: 'POST',
		path: '/api/v1/commerce/orders',
		host: 'noro.rs',
		headers: new Headers({
			[INTAKE_KEY_ID_HEADER]: keyId,
			[INTAKE_TIMESTAMP_HEADER]: timestamp,
			[INTAKE_SIGNATURE_HEADER]: signIntakeRequest('shared', {
				method: 'POST',
				path: '/api/v1/commerce/orders',
				timestamp,
				keyId,
				rawBody: '{}',
			}),
		}),
		rawBody: '{}',
		clientIp: null,
	});

	if (outcome.outcome !== 'authenticated') throw new Error(`Fixture failed to authenticate: ${outcome.code}`);
	return outcome.context;
}

function deps(): OrderIntakeDependencies {
	return {
		submissions: repository(),
		commercialConfig: postgresCommercialConfigRepository(db),
	};
}

function orderBody(overrides: Record<string, unknown> = {}, country = 'Srbija'): Record<string, unknown> {
	return {
		source: 'landing_page',
		sourceReference: 'lp-2026-0001',
		customer: {
			firstName: 'Ana',
			lastName: 'Marić',
			phone: '+381601234567',
			email: 'ana.maric@example.com',
			address: 'Ulica Kneza Miloša 12',
			city: 'Beograd',
			postalCode: '11000',
			country,
		},
		attribution: {domainOrigin: 'drops.noro.rs'},
		items: [{handle: 'noro-tape', quantity: 2}],
		...overrides,
	};
}

function recorded(result: OrderIntakeResult) {
	if (result.outcome !== 'recorded') throw new Error(`Expected a recorded submission, got ${result.outcome}`);
	return result;
}

async function rowCount(): Promise<number> {
	const rows = await query<{n: number}>(sql`select count(*)::int as n from order_submissions`);
	return rows[0]!.n;
}

// ── Migration ────────────────────────────────────────────────────────────────────

describe('the migration', () => {
	it('is committed rather than pushed, and applies from the current schema', async () => {
		const names = await migrationNames();
		expect(names).toContain('0003_order_submissions.sql');

		// The database in `db` was built by replaying every committed migration in order. Its
		// existence is the assertion; this confirms the table arrived through that path.
		const rows = await query<{present: boolean}>(
			sql`select to_regclass('public.order_submissions') is not null as present`,
		);
		expect(rows[0]!.present).toBe(true);
	});

	it('keeps the database enums in step with the domain vocabularies', async () => {
		async function values(enumName: string): Promise<string[]> {
			const rows = await query<{label: string}>(
				sql`select e.enumlabel as label from pg_enum e
				    join pg_type t on t.oid = e.enumtypid
				    where t.typname = ${enumName}
				    order by e.enumsortorder`,
			);
			return rows.map(row => row.label);
		}

		// `src/server/**` may not import `@/modules/**`, so these lists are written twice on
		// purpose. This is what stops the duplication drifting.
		expect(await values('order_source')).toEqual([...ORDER_SOURCES]);
		expect(await values('intake_channel')).toEqual([...INTAKE_CHANNELS]);
		expect(await values('order_submission_state')).toEqual([...SUBMISSION_STATES]);
	});

	it('does not create a canonical orders table', async () => {
		const rows = await query<{table_name: string}>(
			sql`select table_name from information_schema.tables where table_schema = 'public'`,
		);
		const names = rows.map(row => row.table_name);

		expect(names).toContain('order_submissions');
		expect(names).not.toContain('orders');
		expect(names).not.toContain('noro_orders');
		expect(names).not.toContain('order_items');
	});

	it('leaves the canonical order link unbound, because its target is unknown', async () => {
		const rows = await query<{n: number}>(
			sql`select count(*)::int as n
			    from information_schema.table_constraints tc
			    join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name
			    where tc.table_name = 'order_submissions'
			      and tc.constraint_type = 'FOREIGN KEY'`,
		);

		// No foreign key at all: a submission is an audit fact, and configuration must not be
		// able to cascade-delete or rewrite one.
		expect(rows[0]!.n).toBe(0);
	});
});

// ── Constraints ──────────────────────────────────────────────────────────────────

describe('the database enforces the lifecycle invariants', () => {
	async function insert(values: Record<string, unknown>): Promise<unknown> {
		const v = {
			source: 'landing_page',
			source_reference: 'lp-1',
			idempotency_key: 'landing_page:lp-1',
			content_hash: HASH_A,
			ingress_type: 'server_integration',
			trusted_channel: 'custom_lp',
			payload_version: 'v1',
			received_payload: '{}',
			normalized_submission: '{}',
			state: 'submission_received',
			failure_code: null,
			failure_origin: null,
			commercial_commitment: false,
			resolved_at: null,
			...values,
		};

		return db.execute(sql`
			insert into order_submissions (
				source, source_reference, idempotency_key, content_hash,
				ingress_type, trusted_channel, payload_version,
				received_payload, normalized_submission,
				state, failure_code, failure_origin, commercial_commitment, resolved_at
			) values (
				${v.source}::order_source, ${v.source_reference}, ${v.idempotency_key}, ${v.content_hash},
				${v.ingress_type}::order_submission_ingress, ${v.trusted_channel}::intake_channel, ${v.payload_version},
				${v.received_payload}::jsonb, ${v.normalized_submission}::jsonb,
				${v.state}::order_submission_state, ${v.failure_code},
				${v.failure_origin}::submission_failure_origin, ${v.commercial_commitment},
				${v.resolved_at === null ? sql`null` : sql`now()`}
			)
		`);
	}

	it('refuses a second row for the same source and reference', async () => {
		await insert({});
		const message = await rejection(insert({content_hash: HASH_B}));

		expect(message).toContain('order_submissions_source_reference_unique');
	});

	it('refuses an idempotency key that disagrees with the identity it claims', async () => {
		const message = await rejection(insert({idempotency_key: 'shopify_rs:lp-1'}));

		expect(message).toContain('order_submissions_idempotency_key_derived');
	});

	it('refuses a commercial commitment on anything but an accepted order', async () => {
		for (const state of ['submission_received', 'needs_operator', 'submission_rejected']) {
			const message = await rejection(
				insert({
					source_reference: `lp-${state}`,
					idempotency_key: `landing_page:lp-${state}`,
					state,
					commercial_commitment: true,
					failure_code: state === 'submission_received' ? null : 'price_list_unavailable',
					failure_origin: state === 'submission_received' ? null : 'configuration',
					resolved_at: state === 'submission_received' ? null : 'now',
				}),
			);

			expect(message, state).toContain('order_submissions_commitment_only_when_accepted');
		}
	});

	it('refuses an accepted order that does not record its commitment', async () => {
		const message = await rejection(
			insert({state: 'order_accepted', commercial_commitment: false, resolved_at: 'now'}),
		);

		expect(message).toContain('order_submissions_commitment_only_when_accepted');
	});

	it('refuses a held or rejected submission with no reason', async () => {
		for (const state of ['needs_operator', 'submission_rejected']) {
			const message = await rejection(
				insert({source_reference: `lp-${state}`, idempotency_key: `landing_page:lp-${state}`, state, resolved_at: 'now'}),
			);
			expect(message, state).toContain('order_submissions_failure_code_matches_state');
		}
	});

	it('refuses a reason on a submission that has not failed', async () => {
		const message = await rejection(insert({failure_code: 'unknown_country', failure_origin: 'customer_input'}));

		expect(message).toContain('order_submissions_failure_code_matches_state');
	});

	it('refuses a failure code with no owner', async () => {
		const message = await rejection(
			insert({state: 'needs_operator', failure_code: 'price_list_unavailable', failure_origin: null, resolved_at: 'now'}),
		);

		expect(message).toContain('order_submissions_failure_origin_pairs_with_code');
	});

	it('refuses a received submission that claims to have been resolved', async () => {
		const message = await rejection(insert({resolved_at: 'now'}));

		expect(message).toContain('order_submissions_resolved_at_matches_state');
	});

	it('refuses a fingerprint that is not a sha256', async () => {
		const message = await rejection(insert({content_hash: 'not-a-hash'}));

		expect(message).toContain('order_submissions_content_hash_is_sha256');
	});

	it('refuses a blank source reference, which would not survive a retry', async () => {
		const message = await rejection(insert({source_reference: '   ', idempotency_key: 'landing_page:   '}));

		expect(message).toContain('order_submissions_source_reference_not_blank');
	});

	it('refuses a missing normalised submission unless the schema was what failed', async () => {
		const message = await rejection(
			insert({
				state: 'submission_rejected',
				failure_code: 'unknown_country',
				failure_origin: 'customer_input',
				normalized_submission: null,
				resolved_at: 'now',
			}),
		);

		expect(message).toContain('order_submissions_normalized_present_unless_unparsable');
	});

	it('refuses a received submission with no normalised form, even though its failure code is null', async () => {
		// The null-comparison hole: `failure_code = '…'` against a null code evaluates to NULL,
		// and a check constraint passes on NULL. `coalesce` is what closes it.
		const message = await rejection(insert({normalized_submission: null}));

		expect(message).toContain('order_submissions_normalized_present_unless_unparsable');
	});

	it('allows a schema refusal to have no normalised form, because there was nothing valid to store', async () => {
		await expect(
			insert({
				state: 'submission_rejected',
				failure_code: 'invalid_submission_schema',
				failure_origin: 'customer_input',
				normalized_submission: null,
				resolved_at: 'now',
			}),
		).resolves.toBeDefined();
	});

	it('accepts every failure code the domain can produce', async () => {
		const codes = [...Object.entries(RESOLUTION_FAILURE_CODES), ...Object.entries(INTAKE_FAILURE_CODES)];

		for (const [code, origin] of codes) {
			await expect(
				insert({
					source_reference: `lp-${code}`,
					idempotency_key: `landing_page:lp-${code}`,
					state: origin === 'configuration' ? 'needs_operator' : 'submission_rejected',
					failure_code: code,
					failure_origin: origin,
					resolved_at: 'now',
				}),
				code,
			).resolves.toBeDefined();
		}
	});
});

// ── Idempotency, for real ────────────────────────────────────────────────────────

describe('durable idempotency', () => {
	it('creates one row and reports who created it', async () => {
		const repo = repository();

		const first = await repo.claim(draft());
		const second = await repo.claim(draft());

		expect(first.created).toBe(true);
		expect(second.created).toBe(false);
		expect(second.record.id).toBe(first.record.id);
		expect(await rowCount()).toBe(1);
	});

	it('returns the stored fingerprint, so the caller can tell a replay from a conflict', async () => {
		const repo = repository();

		await repo.claim(draft());
		const conflicting = await repo.claim(draft({contentHash: HASH_B}));

		expect(conflicting.created).toBe(false);
		expect(conflicting.record.contentHash).toBe(HASH_A);
		expect(await rowCount()).toBe(1);
	});

	it('produces exactly one row from simultaneous attempts', async () => {
		const repo = repository();

		const attempts = await Promise.all([
			repo.claim(draft()),
			repo.claim(draft()),
			repo.claim(draft()),
			repo.claim(draft()),
			repo.claim(draft()),
		]);

		expect(await rowCount()).toBe(1);
		expect(attempts.filter(attempt => attempt.created)).toHaveLength(1);

		// Every loser gets the winner's identity rather than nothing, so no caller has to poll.
		const ids = new Set(attempts.map(attempt => attempt.record.id));
		expect(ids.size).toBe(1);
	});

	it('keeps the same reference from different sources apart', async () => {
		const repo = repository();

		await repo.claim(draft({source: 'landing_page', sourceReference: '1001'}));
		await repo.claim(draft({source: 'shopify_rs', sourceReference: '1001'}));

		expect(await rowCount()).toBe(2);
	});

	it('keeps different references from one source apart', async () => {
		const repo = repository();

		await repo.claim(draft({sourceReference: 'lp-1'}));
		await repo.claim(draft({sourceReference: 'lp-2'}));

		expect(await rowCount()).toBe(2);
	});

	it('records a resolution once, and refuses to record a second opinion', async () => {
		const repo = repository();
		const {record} = await repo.claim(draft());

		const first = await repo.recordResolution({
			id: record.id,
			state: 'needs_operator',
			failureCode: 'price_list_unavailable',
			commercialCommitment: false,
			countryIso2: 'RS',
			marketId: null,
			marketCountryId: null,
			marketCode: 'RS',
			currency: null,
			paymentMethod: null,
			commercialResolutionSnapshot: {resolved: null},
		});

		const second = await repo.recordResolution({
			id: record.id,
			state: 'order_accepted',
			failureCode: null,
			commercialCommitment: true,
			countryIso2: 'RS',
			marketId: null,
			marketCountryId: null,
			marketCode: 'RS',
			currency: 'RSD',
			paymentMethod: 'cod',
			commercialResolutionSnapshot: {resolved: {}},
		});

		expect(first?.state).toBe('needs_operator');
		expect(second).toBeNull();

		const stored = await repo.findByIdempotencyKey(record.idempotencyKey);
		expect(stored?.state).toBe('needs_operator');
		expect(stored?.commercialCommitment).toBe(false);
	});

	it('stores a trusted market scope as an array and reads it back as one', async () => {
		const repo = repository();
		const {record} = await repo.claim(draft({trustedMarketScope: ['RS', 'BALKAN_COD']}));

		expect(record.trustedMarketScope).toEqual(['RS', 'BALKAN_COD']);
		expect((await repo.findByIdempotencyKey(record.idempotencyKey))?.trustedMarketScope).toEqual([
			'RS',
			'BALKAN_COD',
		]);
	});

	it('refuses to build an array literal from anything that is not an identifier', async () => {
		await expect(repository().claim(draft({trustedMarketScope: ["RS','EU"]}))).rejects.toThrow(/identifier/);
	});
});

// ── The service, over the real seed ──────────────────────────────────────────────

describe('the intake service against the seeded configuration', () => {
	it('holds a Serbian landing-page order because no price list is configured', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: orderBody()}));

		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureCode).toBe('price_list_unavailable');
		expect(result.record.marketCode).toBe('RS');
		expect(result.record.commercialCommitment).toBe(false);
	});

	it('sends a Croatian order from the noro.eu store to the Balkan operation', async () => {
		const context = await integrationContext({channel: 'shopify_eu'});
		const result = recorded(
			await processOrderSubmission(deps(), {
				context,
				body: orderBody({source: 'shopify_eu', sourceReference: 'shopify-1'}, 'Hrvatska'),
			}),
		);

		expect(result.record.marketCode).toBe('BALKAN_COD');
		expect(result.record.trustedChannel).toBe('shopify_eu');
	});

	it('holds a storefront order whose deployment has no commercial scope', async () => {
		const context = firstPartyIntakeContext({host: 'noro-preview.vercel.app'});
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: orderBody({source: 'shop'})}),
		);

		expect(result.record.state).toBe('needs_operator');
		expect(result.record.failureCode).toBe('market_scope_not_established');
	});

	it('rejects an unreadable country and still stores the attempt', async () => {
		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(), {context, body: orderBody({}, 'Atlantida')}),
		);

		expect(result.record.state).toBe('submission_rejected');
		expect(result.record.failureCode).toBe('unknown_country');
		expect(await rowCount()).toBe(1);
	});

	it('stores a refused schema rather than dropping it', async () => {
		const context = await integrationContext();
		const result = recorded(
			await processOrderSubmission(deps(), {
				context,
				body: orderBody({items: [{handle: 'noro-tape', quantity: 1, unit_price: 2990}]}),
			}),
		);

		expect(result.record.state).toBe('submission_rejected');
		expect(result.record.failureCode).toBe('invalid_submission_schema');
		expect(await rowCount()).toBe(1);
	});

	it('creates one row for concurrent duplicate submissions of one order', async () => {
		const context = await integrationContext();
		const body = orderBody();

		const results = await Promise.all([
			processOrderSubmission(deps(), {context, body}),
			processOrderSubmission(deps(), {context, body}),
			processOrderSubmission(deps(), {context, body}),
		]);

		expect(await rowCount()).toBe(1);

		const ids = new Set(results.map(result => (result.outcome === 'recorded' ? result.record.id : result.outcome)));
		expect(ids.size).toBe(1);

		// Whatever the interleaving, no attempt reported a commercial commitment that the row
		// does not carry — which is what makes a duplicate OMS dispatch unreachable from here.
		for (const result of results) {
			expect(result.outcome).toBe('recorded');
			if (result.outcome === 'recorded') expect(result.record.commercialCommitment).toBe(false);
		}
	});

	it('conflicts on a reused reference carrying a different order, and keeps the original', async () => {
		const context = await integrationContext();

		const original = recorded(await processOrderSubmission(deps(), {context, body: orderBody()}));
		const conflict = await processOrderSubmission(deps(), {
			context,
			body: orderBody({items: [{handle: 'noro-tape', quantity: 9}]}),
		});

		expect(conflict.outcome).toBe('idempotency_conflict');
		expect(await rowCount()).toBe(1);

		const stored = await repository().findByIdempotencyKey(original.record.idempotencyKey);
		expect(stored?.contentHash).toBe(original.record.contentHash);
	});

	it('persists the audit trail an operator needs without reading a log', async () => {
		const context = await integrationContext();
		await processOrderSubmission(deps(), {context, body: orderBody()});

		const rows = await query<Record<string, unknown>>(sql`
			select trusted_channel, ingress_type, credential_identity, reported_domain_origin,
			       country_iso2, market_code, state, failure_code, failure_origin,
			       received_at is not null as has_received_at,
			       resolved_at is not null as has_resolved_at,
			       received_payload -> 'customer' ->> 'country' as submitted_country,
			       commercial_resolution_snapshot -> 'diagnostics' ->> 'marketSource' as market_source
			from order_submissions
		`);
		const row = rows[0]!;

		expect(row.trusted_channel).toBe('custom_lp');
		expect(row.ingress_type).toBe('server_integration');
		expect(row.credential_identity).toBe('lp_drops_01');
		expect(row.reported_domain_origin).toBe('drops.noro.rs');
		expect(row.submitted_country).toBe('Srbija');
		expect(row.country_iso2).toBe('RS');
		expect(row.market_code).toBe('RS');
		expect(row.failure_code).toBe('price_list_unavailable');
		expect(row.failure_origin).toBe('configuration');
		expect(row.has_received_at).toBe(true);
		expect(row.has_resolved_at).toBe(true);
		expect(row.market_source).toBeTruthy();
	});

	it('stores no credentials pointer in the resolution snapshot', async () => {
		const context = await integrationContext();
		await processOrderSubmission(deps(), {context, body: orderBody()});

		const rows = await query<{snapshot: string}>(
			sql`select commercial_resolution_snapshot::text as snapshot from order_submissions`,
		);
		const snapshot = rows[0]!.snapshot.toLowerCase();

		expect(snapshot).not.toContain('credentialsreference');
		expect(snapshot).not.toContain('secret:');
		expect(snapshot).not.toContain('env:');
		expect(snapshot).not.toContain('vault:');
	});

	it('leaves the canonical order link null, because no canonical order was created', async () => {
		const context = await integrationContext();
		const result = recorded(await processOrderSubmission(deps(), {context, body: orderBody()}));

		expect(result.record.canonicalOrderId).toBeNull();
	});

	it('never records a null VAT rate as zero', async () => {
		const context = await integrationContext({channel: 'shopify_eu'});
		await processOrderSubmission(deps(), {
			context,
			body: orderBody({source: 'shopify_eu', sourceReference: 'shopify-hr'}, 'Hrvatska'),
		});

		const rows = await query<{resolved: unknown; failure: string}>(
			sql`select commercial_resolution_snapshot -> 'resolved' as resolved,
			           commercial_resolution_snapshot -> 'failure' ->> 'code' as failure
			    from order_submissions`,
		);
		const row = rows[0]!;

		// Held rather than resolved, so no rate of any kind was recorded — and certainly not a
		// zero standing in for "nobody has established one".
		expect(row.resolved).toBeNull();
		expect(row.failure).toBe('price_list_unavailable');
	});
});
