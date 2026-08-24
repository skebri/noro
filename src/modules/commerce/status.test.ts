import {describe, expect, it} from 'vitest';

import {
	createdReading,
	createStatusMapper,
	dispositionOf,
	ERROR_CLASSES,
	type ErrorClass,
	isRetryable,
	isRevenueLost,
	readStatus,
	SETTLEMENT_STATUSES,
	SHIPMENT_STATUSES,
	shouldPoll,
	isTerminal,
} from './status';

describe('unmapped provider statuses are never guessed', () => {
	// The central guarantee. Four of five providers have no confirmed status
	// vocabulary, so an empty table is the real starting condition.
	const empty = createStatusMapper('trackify-hr', {});

	it('returns unknown for every input when no mapping is configured', () => {
		expect(empty.toCanonical('DOSTAVLJENO')).toBe('unknown');
		expect(empty.toCanonical('anything at all')).toBe('unknown');
		expect(empty.toCanonical('')).toBe('unknown');
	});

	it('never falls back to a plausible-looking status', () => {
		// The failure mode being prevented: inventing `in_transit` for a status we do
		// not understand, which reads as normal operation until settlement disagrees.
		expect(empty.toCanonical('in transit')).not.toBe('in_transit');
		expect(empty.toCanonical('delivered')).not.toBe('delivered');
	});

	it('attaches unmapped_status so the reading cannot escape the exception queue', () => {
		const reading = readStatus(empty, {raw: 'ISPORUCENO'});
		expect(reading.normalized).toBe('unknown');
		expect(reading.errorClass).toBe('unmapped_status');
		expect(dispositionOf('unmapped_status')).toBe('requires_operator');
	});

	it('preserves the raw value verbatim so it can be re-normalised later', () => {
		const reading = readStatus(empty, {raw: '  Vraćeno Pošiljaocu  '});
		expect(reading.raw).toBe('  Vraćeno Pošiljaocu  ');
	});
});

describe('createStatusMapper', () => {
	// An illustrative table only. These are NOT verified provider statuses — no
	// provider vocabulary exists in this repository. See audit section X.
	const mapper = createStatusMapper(
		'example',
		{
			PREUZETO: 'in_transit',
			URUCENO: 'delivered',
			ODBIJENO: 'refused',
		},
		{E_AUTH: 'authentication_failed', E_TIMEOUT: 'provider_unavailable'},
	);

	it('maps configured statuses', () => {
		expect(mapper.toCanonical('PREUZETO')).toBe('in_transit');
		expect(mapper.toCanonical('URUCENO')).toBe('delivered');
	});

	it('is case-insensitive and tolerates surrounding whitespace', () => {
		// A trailing space is not a different status, but provider payloads disagree.
		expect(mapper.toCanonical('preuzeto')).toBe('in_transit');
		expect(mapper.toCanonical('  URUCENO  ')).toBe('delivered');
		expect(mapper.toCanonical('UrUcEnO')).toBe('delivered');
	});

	it('still returns unknown for statuses outside the table', () => {
		expect(mapper.toCanonical('IZGUBLJENO')).toBe('unknown');
	});

	it('classifies configured error codes and returns null for others', () => {
		expect(mapper.classifyError?.('E_AUTH')).toBe('authentication_failed');
		expect(mapper.classifyError?.('e_timeout')).toBe('provider_unavailable');
		expect(mapper.classifyError?.('E_WHO_KNOWS')).toBeNull();
	});
});

describe('readStatus', () => {
	const mapper = createStatusMapper('example', {URUCENO: 'delivered', GRESKA: 'failed'}, {E_ZIP: 'validation_failed'});

	it('carries the provider error code and message through unmodified', () => {
		const reading = readStatus(mapper, {
			raw: 'GRESKA',
			errorCode: 'E_ZIP',
			errorMessage: 'Poštanski broj nije validan',
		});
		expect(reading.normalized).toBe('failed');
		expect(reading.errorCode).toBe('E_ZIP');
		expect(reading.errorMessage).toBe('Poštanski broj nije validan');
		expect(reading.errorClass).toBe('validation_failed');
	});

	it('leaves errorClass null when the provider reports no error', () => {
		const reading = readStatus(mapper, {raw: 'URUCENO'});
		expect(reading.errorClass).toBeNull();
	});

	it('leaves errorClass null when the code is unrecognised but the status mapped', () => {
		// We understood the status; we just do not know this error code. That is not
		// the same as an unmapped status and must not be conflated with it.
		const reading = readStatus(mapper, {raw: 'GRESKA', errorCode: 'E_NOVEL'});
		expect(reading.normalized).toBe('failed');
		expect(reading.errorClass).toBeNull();
	});

	it('prefers unmapped_status over a provider error code', () => {
		// If we cannot read the status, our mapping is the problem to fix first.
		const reading = readStatus(mapper, {raw: 'MYSTERY', errorCode: 'E_ZIP'});
		expect(reading.errorClass).toBe('unmapped_status');
	});

	it('records the tracking number when one is issued', () => {
		const reading = readStatus(mapper, {raw: 'URUCENO', trackingNumber: 'RS123456789'});
		expect(reading.trackingNumber).toBe('RS123456789');
	});

	it('stamps syncedAt for staleness detection', () => {
		const at = new Date('2026-08-15T06:00:00.000Z');
		expect(readStatus(mapper, {raw: 'URUCENO', syncedAt: at}).syncedAt).toBe(at);
	});
});

describe('createdReading', () => {
	it('is the only reading with a null raw value', () => {
		// No provider has spoken yet. A placeholder string here would make the null
		// check meaningless everywhere else.
		const reading = createdReading();
		expect(reading.normalized).toBe('created');
		expect(reading.raw).toBeNull();
		expect(reading.trackingNumber).toBeNull();
	});
});

describe('terminality drives polling', () => {
	it('treats settled outcomes as terminal', () => {
		expect(isTerminal('delivered')).toBe(true);
		expect(isTerminal('returned')).toBe(true);
		expect(isTerminal('cancelled')).toBe(true);
		expect(isTerminal('lost')).toBe(true);
		expect(isTerminal('failed')).toBe(true);
	});

	it('does not treat unknown as terminal', () => {
		// Our mapping is incomplete, not the shipment. The next raw value may map.
		expect(isTerminal('unknown')).toBe(false);
		expect(shouldPoll('unknown')).toBe(true);
	});

	it('does not treat refused as terminal', () => {
		// The customer declined, but the parcel is still travelling back and will
		// report further states.
		expect(isTerminal('refused')).toBe(false);
		expect(shouldPoll('refused')).toBe(true);
	});

	it('does not poll a shipment that was never sent', () => {
		expect(shouldPoll('created')).toBe(false);
	});

	it('does not poll settled shipments, so quota is not spent on old parcels', () => {
		expect(shouldPoll('delivered')).toBe(false);
		expect(shouldPoll('returned')).toBe(false);
	});

	it('polls everything in flight', () => {
		expect(shouldPoll('submitted')).toBe(true);
		expect(shouldPoll('registered')).toBe(true);
		expect(shouldPoll('in_transit')).toBe(true);
		expect(shouldPoll('out_for_delivery')).toBe(true);
		expect(shouldPoll('delivery_attempted')).toBe(true);
	});
});

describe('isRevenueLost', () => {
	it('separates refusal from delivery', () => {
		// Refusal rate is the number this COD business most needs; collapsing it into
		// `returned` would make it uncomputable.
		expect(isRevenueLost('refused')).toBe(true);
		expect(isRevenueLost('delivered')).toBe(false);
	});

	it('counts every non-delivery outcome', () => {
		expect(isRevenueLost('returned')).toBe(true);
		expect(isRevenueLost('cancelled')).toBe(true);
		expect(isRevenueLost('lost')).toBe(true);
		expect(isRevenueLost('failed')).toBe(true);
	});

	it('does not judge shipments still in flight', () => {
		expect(isRevenueLost('in_transit')).toBe(false);
		expect(isRevenueLost('unknown')).toBe(false);
	});
});

describe('error disposition', () => {
	it('gives every error class exactly one disposition', () => {
		// §11 of the brief: retryable or requires_operator. There is no third option
		// and nothing is logged and dropped.
		for (const errorClass of Object.keys(ERROR_CLASSES) as ErrorClass[]) {
			expect(['retryable', 'requires_operator']).toContain(dispositionOf(errorClass));
		}
	});

	it('retries transport failures', () => {
		expect(isRetryable('provider_unavailable')).toBe(true);
		expect(isRetryable('rate_limited')).toBe(true);
	});

	it('does not retry what a retry cannot fix', () => {
		// Retrying with the same rejected credentials or the same invalid postal code
		// just burns quota and delays the human who has to fix it.
		expect(isRetryable('authentication_failed')).toBe(false);
		expect(isRetryable('validation_failed')).toBe(false);
		expect(isRetryable('unknown_country')).toBe(false);
		expect(isRetryable('no_route')).toBe(false);
		expect(isRetryable('unknown_sku')).toBe(false);
		expect(isRetryable('currency_mismatch')).toBe(false);
		expect(isRetryable('duplicate')).toBe(false);
	});
});

describe('canonical vocabularies', () => {
	it('has no duplicate shipment statuses', () => {
		expect(new Set(SHIPMENT_STATUSES).size).toBe(SHIPMENT_STATUSES.length);
	});

	it('has no duplicate settlement statuses', () => {
		expect(new Set(SETTLEMENT_STATUSES).size).toBe(SETTLEMENT_STATUSES.length);
	});

	it('keeps settlement separate from shipment', () => {
		// Delivery and money are different timelines. A parcel can be delivered while
		// its COD is collected but not yet remitted.
		expect(SHIPMENT_STATUSES).not.toContain('remitted');
		expect(SETTLEMENT_STATUSES).not.toContain('delivered');
	});
});
