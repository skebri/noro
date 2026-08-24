import {describe, expect, it} from 'vitest';

import {
	CREDENTIALS_REFERENCE_SCHEMES,
	isCredentialsReference,
	isDispatchable,
	OMS_ROUTE_SEED,
	requireCredentialsReference,
	selectOMSRoute,
} from './routing';
import type {OMSRouteCandidate} from './routing';

const route = (patch: Partial<OMSRouteCandidate> = {}): OMSRouteCandidate => ({
	provider: 'trackify',
	providerAccount: 'trackify_hr',
	fulfilmentType: 'cod_delivery',
	priority: 0,
	enabled: true,
	integrationStatus: 'manual',
	credentialsReference: 'secret:oms/trackify/hr',
	capabilities: {},
	configuration: {},
	...patch,
});

describe('credentials references', () => {
	it('accepts every scheme, because each names a different owner of the secret', () => {
		for (const scheme of CREDENTIALS_REFERENCE_SCHEMES) {
			expect(isCredentialsReference(`${scheme}:oms/topoms/rs`)).toBe(true);
		}
	});

	it('accepts an environment variable name', () => {
		expect(isCredentialsReference('env:OMS_TOPOMS_RS_TOKEN')).toBe(true);
	});

	it('rejects a bare value, which is what a pasted API key looks like', () => {
		// The failure this exists to prevent: a real credential in a table that reports join
		// against. Without the scheme prefix there is nothing to distinguish the two.
		expect(isCredentialsReference('sk_live_51H8vQ2eZvKYlo2C')).toBe(false);
		expect(isCredentialsReference('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9')).toBe(false);
	});

	it('rejects an unknown scheme', () => {
		expect(isCredentialsReference('http://vault.internal/oms/topoms')).toBe(false);
		expect(isCredentialsReference('plaintext:hunter2')).toBe(false);
	});

	it('rejects an empty path', () => {
		expect(isCredentialsReference('secret:')).toBe(false);
	});

	it('rejects a non-string', () => {
		expect(isCredentialsReference(undefined)).toBe(false);
		expect(isCredentialsReference(42)).toBe(false);
	});

	it('names the field it rejected without quoting the value', () => {
		let message = '';
		try {
			requireCredentialsReference('sk_live_51H8vQ2eZvKYlo2C', 'OMS route RS/RS');
		} catch (error) {
			message = (error as Error).message;
		}

		expect(message).toContain('OMS route RS/RS');
		// Never interpolated: this message reaches logs, and interpolating would copy a real
		// credential into them.
		expect(message).not.toContain('sk_live');
	});

	it('returns the reference when it is one', () => {
		expect(requireCredentialsReference('secret:oms/topoms/rs', 'route')).toBe('secret:oms/topoms/rs');
	});
});

describe('route selection', () => {
	it('takes the lowest priority among enabled routes', () => {
		const selected = selectOMSRoute([
			route({providerAccount: 'fallback', priority: 10}),
			route({providerAccount: 'primary', priority: 0}),
		]);

		expect(selected?.providerAccount).toBe('primary');
	});

	it('ignores disabled routes even when they would win on priority', () => {
		const selected = selectOMSRoute([
			route({providerAccount: 'retired', priority: 0, enabled: false}),
			route({providerAccount: 'current', priority: 5}),
		]);

		expect(selected?.providerAccount).toBe('current');
	});

	it('returns null rather than guessing when nothing is routable', () => {
		// Null is a routing decision. The caller raises an operator exception, the same way an
		// unrecognised country does — the order is held, never sent to whichever provider
		// happened to be configured for a neighbouring country.
		expect(selectOMSRoute([])).toBeNull();
		expect(selectOMSRoute([route({enabled: false})])).toBeNull();
	});

	it('selects a manual route, because a person still ships it', () => {
		const selected = selectOMSRoute([route({integrationStatus: 'manual'})]);
		expect(selected?.providerAccount).toBe('trackify_hr');
	});
});

describe('dispatchability', () => {
	it('allows code to dispatch only to an automated, enabled route', () => {
		expect(isDispatchable(route({integrationStatus: 'automated'}))).toBe(true);
		// Four of the five current routes are a person re-typing rows from a spreadsheet.
		// Selecting one is right; posting to it is not.
		expect(isDispatchable(route({integrationStatus: 'manual'}))).toBe(false);
		expect(isDispatchable(route({integrationStatus: 'planned'}))).toBe(false);
		expect(isDispatchable(route({integrationStatus: 'automated', enabled: false}))).toBe(false);
	});
});

describe('the seeded routes', () => {
	it('references credentials rather than carrying them', () => {
		for (const seeded of OMS_ROUTE_SEED) {
			expect(isCredentialsReference(seeded.credentialsReference)).toBe(true);
		}
	});

	it('claims no provider capabilities', () => {
		// Sixty capability cells across five providers are UNKNOWN in the audit, and no
		// provider documentation exists in this repository. A guess would be indistinguishable
		// from a verified fact within a month.
		for (const seeded of OMS_ROUTE_SEED) {
			expect(seeded.capabilities ?? {}).toEqual({});
		}
	});

	it('marks only TOPOMS automated', () => {
		const automated = OMS_ROUTE_SEED.filter(r => r.integrationStatus === 'automated');
		expect(automated.map(r => r.providerAccount)).toEqual(['topoms_rs']);
	});

	it('routes Croatia inside the Balkan market only', () => {
		const croatian = OMS_ROUTE_SEED.filter(r => r.country === 'HR');
		expect(croatian).toEqual([expect.objectContaining({market: 'BALKAN_COD', providerAccount: 'trackify_hr'})]);
	});
});
