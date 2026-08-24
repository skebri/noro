import {describe, expect, it} from 'vitest';

import {
	type CommercialResolutionOutcome,
	failureOriginOf,
	inMemoryCommercialConfigRepository,
	isCommercialAcceptance,
	RESOLUTION_FAILURE_CODES,
	resolveCommercialContext,
	submissionDispositionFor,
	SUBMISSION_STATES,
} from './index';
import type {CountryCommercialSnapshot} from './repository';
import type {ResolutionFailureCode} from './resolution';

/**
 * Submission lifecycle semantics.
 *
 * One question: can Noro tell a customer their order is accepted? The answer is yes in
 * exactly one case, and these tests are what keep it that way.
 *
 * The failure mode being guarded against is the silent one. A configuration gap at Noro —
 * no price list, no verified tax position, no courier — must not produce an acceptance,
 * because an accepted order that nothing downstream can honour looks correct in every
 * report and is never shipped. It must equally not produce a discarded submission, because
 * the customer's data was fine and only Noro had a decision to make.
 */

const HR: CountryCommercialSnapshot = {
	countryId: '30000000-0000-0000-0000-000000000001',
	countryIso2: 'HR',
	countryIsActive: true,
	memberships: [
		{
			marketCountryId: '20000000-0000-0000-0000-000000000024',
			marketId: '10000000-0000-0000-0000-000000000002',
			marketCode: 'BALKAN_COD',
			marketCommercialStatus: 'live',
			marketDefaultPriceListRef: null,
			isEnabled: true,
			isDefault: false,
			currency: 'EUR',
			currencyExponent: 2,
			vatRateBp: null,
			priceListRef: null,
			availabilityPolicy: 'accept_without_stock',
			commercialStatus: 'live',
			paymentMethods: [{method: 'cod', isDefault: true, displayOrder: 0}],
			routes: [],
		},
	],
};

const repository = inMemoryCommercialConfigRepository({HR});

function outcomeFor(input: Parameters<typeof resolveCommercialContext>[1]): Promise<CommercialResolutionOutcome> {
	return resolveCommercialContext(repository, input);
}

describe('receipt is not acceptance', () => {
	it('names the four states and only one of them a commercial commitment', () => {
		expect(SUBMISSION_STATES).toEqual([
			'submission_received',
			'order_accepted',
			'needs_operator',
			'submission_rejected',
		]);

		const accepting = SUBMISSION_STATES.filter(isCommercialAcceptance);
		// `submission_received` in particular is not one. Holding a customer's data is a fact
		// about storage; accepting their order is a claim about commerce.
		expect(accepting).toEqual(['order_accepted']);
	});

	it('accepts an order only when commercial resolution produced one', async () => {
		const accepted = submissionDispositionFor(await outcomeFor({channel: 'custom_lp', countryInput: 'Hrvatska'}));

		expect(accepted).toEqual({
			state: 'order_accepted',
			commercialCommitment: true,
			actionOwner: 'none',
			failureCode: null,
		});
	});

	it('retains the submission for an operator when the gap is Noro\u2019s', async () => {
		// A perfectly good Croatian order that Noro cannot price, because no price list exists
		// for the membership. Nothing the customer can do about it.
		const held = submissionDispositionFor(
			await outcomeFor({channel: 'custom_lp', countryInput: 'HR', requires: {pricing: true}}),
		);

		expect(held.state).toBe('needs_operator');
		expect(held.actionOwner).toBe('noro');
		expect(held.failureCode).toBe('price_list_unavailable');
		// The point of the whole file: no acceptance was claimed, and nothing was thrown away.
		expect(held.commercialCommitment).toBe(false);
	});

	it.each([
		['price_list_unavailable', {requires: {pricing: true}}],
		['tax_configuration_unverified', {requires: {tax: true}}],
		['oms_route_not_found', {requires: {omsRoute: true}}],
	] as const)('holds a submission for an operator on %s', async (expected, extra) => {
		const held = submissionDispositionFor(await outcomeFor({channel: 'custom_lp', countryInput: 'HR', ...extra}));

		expect(held.failureCode).toBe(expected);
		expect(held.state).toBe('needs_operator');
		expect(held.commercialCommitment).toBe(false);
	});

	it('holds a submission when the entry point has no commercial configuration', async () => {
		// The failure this phase added. An unconfigured storefront deployment is a Noro
		// problem, so the order waits for an operator rather than being refused to a customer
		// who did nothing wrong.
		const held = submissionDispositionFor(await outcomeFor({channel: 'global_store', countryInput: 'HR'}));

		expect(held.failureCode).toBe('market_scope_not_established');
		expect(held.state).toBe('needs_operator');
		expect(held.actionOwner).toBe('noro');
	});

	it('asks the customer to correct their own data, and only their own data', async () => {
		const rejected = submissionDispositionFor(await outcomeFor({channel: 'custom_lp', countryInput: 'Narnia'}));

		expect(rejected.state).toBe('submission_rejected');
		expect(rejected.actionOwner).toBe('customer');
		expect(rejected.failureCode).toBe('unknown_country');
		expect(rejected.commercialCommitment).toBe(false);
	});

	it('routes every failure code to the owner the resolver assigned it', () => {
		// Total over the taxonomy rather than over the cases that were easy to construct: a
		// code added to the resolver cannot arrive here without a lifecycle answer.
		const codes = Object.keys(RESOLUTION_FAILURE_CODES) as ResolutionFailureCode[];
		expect(codes.length).toBeGreaterThan(0);

		for (const code of codes) {
			const outcome: CommercialResolutionOutcome = {
				outcome: 'failed',
				failure: {code, origin: failureOriginOf(code), detail: 'fixture'},
				diagnostics: {
					channel: 'custom_lp',
					resolutionResult: 'failed',
					failureCode: code,
					countryIso2: 'HR',
					marketCode: null,
					marketCountryId: null,
					paymentMethod: null,
					omsProvider: null,
					omsProviderAccount: null,
					marketSource: null,
					marketScope: [],
					candidateMarketCodes: [],
					domainOriginTrusted: false,
					domainOriginHonoured: false,
					marketHintMismatch: false,
				},
			};

			const result = submissionDispositionFor(outcome);

			expect(result.commercialCommitment).toBe(false);
			expect(result.failureCode).toBe(code);
			if (failureOriginOf(code) === 'configuration') {
				expect(result.state).toBe('needs_operator');
				expect(result.actionOwner).toBe('noro');
			} else {
				expect(result.state).toBe('submission_rejected');
				expect(result.actionOwner).toBe('customer');
			}
		}
	});
});
