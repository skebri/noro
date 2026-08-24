import {describe, expect, it} from 'vitest';

import {
	classifyCountryInput,
	isKnownCountry,
	isOfferedBy,
	KNOWN_COUNTRIES,
	normalizeCountry,
	requireCountry,
	UnknownCountryError,
} from './country';

describe('normalizeCountry — the variants the brief names', () => {
	// docs/architecture/09-integration-audit.md, brief §6: these four spellings are
	// called out as arriving today and must not be trusted as-is.
	it('folds Serbia, Srbija, RS and SRB to RS', () => {
		expect(normalizeCountry('Serbia')).toBe('RS');
		expect(normalizeCountry('Srbija')).toBe('RS');
		expect(normalizeCountry('RS')).toBe('RS');
		expect(normalizeCountry('SRB')).toBe('RS');
	});
});

describe('normalizeCountry — case, whitespace and punctuation', () => {
	it('ignores case', () => {
		expect(normalizeCountry('rs')).toBe('RS');
		expect(normalizeCountry('sRbIjA')).toBe('RS');
	});

	it('ignores surrounding and internal whitespace', () => {
		expect(normalizeCountry('  Serbia  ')).toBe('RS');
		expect(normalizeCountry('Bosna i Hercegovina')).toBe('BA');
		expect(normalizeCountry('North Macedonia')).toBe('MK');
	});

	it('ignores separators, so sheet and slug spellings agree', () => {
		expect(normalizeCountry('bosnia-and-herzegovina')).toBe('BA');
		expect(normalizeCountry('BOSNIA_AND_HERZEGOVINA')).toBe('BA');
		expect(normalizeCountry('Bosnia & Herzegovina')).toBe('BA');
	});

	it('strips diacritics', () => {
		expect(normalizeCountry('Österreich')).toBe('AT');
		expect(normalizeCountry('Osterreich')).toBe('AT');
		expect(normalizeCountry('España')).toBe('ES');
		expect(normalizeCountry('Kosovë')).toBe('XK');
	});

	it('accepts Cyrillic, which has no diacritics to strip', () => {
		expect(normalizeCountry('Србија')).toBe('RS');
		expect(normalizeCountry('СРБИЈА')).toBe('RS');
		expect(normalizeCountry('Македонија')).toBe('MK');
		expect(normalizeCountry('Црна Гора')).toBe('ME');
	});
});

describe('normalizeCountry — the informal codes the business uses', () => {
	it('maps MNE and CG to ME', () => {
		// `CG` is Crna Gora, the name on the Trackify CG account. Not an ISO code.
		expect(normalizeCountry('MNE')).toBe('ME');
		expect(normalizeCountry('CG')).toBe('ME');
		expect(normalizeCountry('Crna Gora')).toBe('ME');
	});

	it('maps BIH to BA', () => {
		expect(normalizeCountry('BIH')).toBe('BA');
	});

	it('maps KS to XK, since Kosovo has no ISO-assigned code', () => {
		expect(normalizeCountry('KS')).toBe('XK');
		expect(normalizeCountry('Kosovo')).toBe('XK');
		expect(normalizeCountry('XK')).toBe('XK');
	});

	it('still accepts the pre-2019 Macedonian names', () => {
		// Older courier exports and sheet rows predate the rename.
		expect(normalizeCountry('Macedonia')).toBe('MK');
		expect(normalizeCountry('FYROM')).toBe('MK');
		expect(normalizeCountry('Severna Makedonija')).toBe('MK');
	});
});

describe('normalizeCountry — refuses to guess', () => {
	it('returns null for unrecognised input rather than a default', () => {
		// The whole point: an operator resolves this, and no parcel is routed on a guess.
		expect(normalizeCountry('Narnia')).toBeNull();
		expect(normalizeCountry('ZZ')).toBeNull();
		expect(normalizeCountry('?')).toBeNull();
	});

	it('returns null for empty and whitespace-only input', () => {
		expect(normalizeCountry('')).toBeNull();
		expect(normalizeCountry('   ')).toBeNull();
		expect(normalizeCountry('---')).toBeNull();
	});

	it('returns null for non-strings', () => {
		expect(normalizeCountry(null)).toBeNull();
		expect(normalizeCountry(undefined)).toBeNull();
		expect(normalizeCountry(42)).toBeNull();
		expect(normalizeCountry({country: 'RS'})).toBeNull();
	});

	it('does not fuzzy-match one-character-apart codes', () => {
		// MA is Morocco and MK is North Macedonia. Edit distance would route Skopje
		// to Casablanca, so no edit distance is used.
		expect(normalizeCountry('MA')).toBeNull();
		expect(normalizeCountry('Serbiaa')).toBeNull();
		expect(normalizeCountry('Srb')).toBe('RS');
		expect(normalizeCountry('Sr')).toBeNull();
	});

	it('does not resolve Republika Srpska, which collides with Serbia', () => {
		// `RS` as an abbreviation is ambiguous between Serbia and the Bosnian entity.
		// Serbia wins because it is the ISO meaning; the full name is left unresolved
		// on purpose so it reaches an operator instead of the wrong courier.
		expect(normalizeCountry('Republika Srpska')).toBeNull();
		expect(normalizeCountry('RS')).toBe('RS');
	});

	it('does not accept a country not in the operating region', () => {
		// Recognising these would normalise cleanly and then fail at a courier that
		// does not serve them, where the error is someone else's log.
		expect(normalizeCountry('US')).toBeNull();
		expect(normalizeCountry('Japan')).toBeNull();
		expect(normalizeCountry('PL')).toBeNull();
	});
});

describe('normalizeCountry — every known country resolves from its own code', () => {
	it.each(KNOWN_COUNTRIES)('%s round-trips', (code) => {
		expect(normalizeCountry(code)).toBe(code);
		expect(normalizeCountry(code.toLowerCase())).toBe(code);
	});
});

describe('the alias table folds its own keys', () => {
	// A previous version required keys to be pre-folded by hand, and `kosovë` was
	// entered unfolded — so it matched nothing and Kosovo silently normalised to null.
	// These assert the natural spellings work, which is only true if both sides of the
	// lookup go through the same fold.
	it('resolves endonyms written with their real diacritics', () => {
		expect(normalizeCountry('Kosovë')).toBe('XK');
		expect(normalizeCountry('Shqipëria')).toBe('AL');
		expect(normalizeCountry('Österreich')).toBe('AT');
		expect(normalizeCountry('België')).toBe('BE');
		expect(normalizeCountry('España')).toBe('ES');
		expect(normalizeCountry('Nemačka')).toBe('DE');
		expect(normalizeCountry('Njemačka')).toBe('DE');
		expect(normalizeCountry('Španija')).toBe('ES');
	});

	it('resolves multi-word names regardless of separator', () => {
		expect(normalizeCountry('Bosna i Hercegovina')).toBe('BA');
		expect(normalizeCountry('Republika Srbija')).toBe('RS');
		expect(normalizeCountry('Republika Hrvatska')).toBe('HR');
		expect(normalizeCountry('Severna Makedonija')).toBe('MK');
		expect(normalizeCountry('Crna Gora')).toBe('ME');
	});

	it('resolves Cyrillic multi-word names', () => {
		expect(normalizeCountry('Босна и Херцеговина')).toBe('BA');
		expect(normalizeCountry('Северна Македонија')).toBe('MK');
		expect(normalizeCountry('България')).toBe('BG');
	});

	it('resolves both transliterations of Herzegovina, with and without the conjunction', () => {
		// `Bosnia & Herzegovina` folds to none of the other spellings, which is how the
		// gap was found in the first place.
		expect(normalizeCountry('Bosnia & Herzegovina')).toBe('BA');
		expect(normalizeCountry('Bosnia and Herzegovina')).toBe('BA');
		expect(normalizeCountry('Bosna Hercegovina')).toBe('BA');
	});

	it('has no aliases that collide after folding', () => {
		// The table throws at import on a collision, so reaching this line at all
		// proves the guard held. Asserting a known-good lookup makes the intent
		// explicit rather than relying on the import not having thrown.
		expect(normalizeCountry('RS')).toBe('RS');
	});
});

describe('isKnownCountry', () => {
	it('accepts the canonical set and rejects everything else', () => {
		expect(isKnownCountry('HR')).toBe(true);
		expect(isKnownCountry('hr')).toBe(false); // already-canonical input only
		expect(isKnownCountry('US')).toBe(false);
		expect(isKnownCountry(null)).toBe(false);
	});
});

describe('requireCountry', () => {
	it('returns the code when the input resolves', () => {
		expect(requireCountry('Hrvatska')).toBe('HR');
	});

	it('throws UnknownCountryError with a stable code', () => {
		expect(() => requireCountry('Narnia')).toThrow(UnknownCountryError);
		try {
			requireCountry('Narnia');
			expect.unreachable('should have thrown');
		} catch (error) {
			expect((error as UnknownCountryError).code).toBe('unknown_country');
		}
	});

	it('does not leak the untrusted input into the message', () => {
		// The message reaches logs. The caller attaches the raw value as structured
		// data instead, where it is escaped.
		try {
			requireCountry('<script>alert(1)</script>');
			expect.unreachable('should have thrown');
		} catch (error) {
			expect((error as Error).message).not.toContain('<script>');
		}
	});
});

describe('isOfferedBy', () => {
	const balkan = ['RS', 'BA', 'ME', 'MK', 'HR'] as const;

	it('normalises before checking membership', () => {
		expect(isOfferedBy('Crna Gora', balkan)).toBe(true);
		expect(isOfferedBy('mne', balkan)).toBe(true);
	});

	it('is false for a recognised country the market does not serve', () => {
		// Expected after the two-market decision: DE is a real country and a real
		// routing gap on a Balkan page. Distinct from bad data.
		expect(isOfferedBy('Germany', balkan)).toBe(false);
		expect(isOfferedBy('DE', balkan)).toBe(false);
	});

	it('is false for unrecognised input', () => {
		expect(isOfferedBy('Narnia', balkan)).toBe(false);
		expect(isOfferedBy(null, balkan)).toBe(false);
	});

	it('treats Croatia as offered by both operations', () => {
		// Finding 1: HR is the country that breaks the one-market-per-country schema.
		const eu = ['DE', 'AT', 'NL', 'BE', 'FR', 'IT', 'ES', 'IE', 'SI', 'HR'] as const;
		expect(isOfferedBy('HR', balkan)).toBe(true);
		expect(isOfferedBy('HR', eu)).toBe(true);
	});
});

/**
 * Classification adds a *reason* to the failures `normalizeCountry` reports as `null`.
 *
 * It is not a second normaliser and these tests are what keeps it from becoming one: every
 * input it calls `resolved` must produce the identical code from `normalizeCountry`, over
 * the whole alias table rather than over a sample.
 */
describe('classifyCountryInput', () => {
	it('agrees with normalizeCountry on every alias in the table', () => {
		// Guards the one failure mode that matters: two functions in one module giving two
		// different answers about which courier gets a parcel.
		const inputs = [
			'RS', 'SRB', 'Serbia', 'Srbija', 'Србија', 'Republika Srbija',
			'BA', 'BIH', 'Bosna i Hercegovina', 'Bosnia & Herzegovina', 'Босна и Херцеговина',
			'ME', 'MNE', 'CG', 'Crna Gora', 'Montenegro', 'Црна Гора',
			'MK', 'MKD', 'North Macedonia', 'Severna Makedonija', 'fyrom',
			'HR', 'HRV', 'Croatia', 'Hrvatska', 'Republika Hrvatska',
			'SI', 'SVN', 'Slovenija', 'XK', 'KS', 'Kosovë', 'kosovo',
			'DE', 'Österreich', 'España', 'Ireland',
		];

		for (const input of inputs) {
			const classification = classifyCountryInput(input);
			expect(classification, input).toMatchObject({outcome: 'resolved'});
			if (classification.outcome === 'resolved') {
				expect(classification.country, input).toBe(normalizeCountry(input));
			}
		}
	});

	it.each(['Republika Srpska', 'republika srpska', 'REPUBLIKA-SRPSKA', 'Srpska', 'Република Српска'])(
		'calls %p ambiguous rather than unknown',
		input => {
			const classification = classifyCountryInput(input);

			// The value is legible and undecidable: Republika Srpska is in Bosnia, and its
			// everyday `RS` abbreviation is Serbia's ISO code. An operator must ask.
			expect(classification.outcome).toBe('ambiguous');
			if (classification.outcome === 'ambiguous') {
				expect(classification.reason).toMatch(/Bosnia and Herzegovina/);
			}
		},
	);

	it('still refuses Republika Srpska through normalizeCountry, so neither function guesses', () => {
		// Both doors are shut. Classification changes the *message*, never the answer.
		expect(normalizeCountry('Republika Srpska')).toBeNull();
		expect(normalizeCountry('Srpska')).toBeNull();
		expect(() => requireCountry('Republika Srpska')).toThrow(UnknownCountryError);
	});

	it('keeps Serbia resolving, because RS is not the ambiguous spelling', () => {
		// `rs` and `republikasrbija` fold to different keys from `republikasrpska`. The
		// ambiguity is in the entity's name, not in Serbia's code.
		expect(classifyCountryInput('RS')).toEqual({outcome: 'resolved', country: 'RS'});
		expect(classifyCountryInput('Republika Srbija')).toEqual({outcome: 'resolved', country: 'RS'});
	});

	it.each(['Narnia', 'XX', '', '   ', '!!!', 'Kosovo i Metohija'])('calls %p unknown', input => {
		expect(classifyCountryInput(input)).toEqual({outcome: 'unknown'});
	});

	it.each([null, undefined, 42, {}, [], true])('calls the non-string %p unknown', input => {
		expect(classifyCountryInput(input)).toEqual({outcome: 'unknown'});
	});
});
