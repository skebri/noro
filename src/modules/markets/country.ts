import type {CountryCode} from './types';

/**
 * Country normalisation.
 *
 * The order router picks a courier by country, so the country field decides which
 * OMS receives a shipment. A wrong country is not a display bug — it is a parcel
 * handed to a courier that does not operate in the destination.
 *
 * Today nothing normalises it. `resolve.ts` uppercases a cookie and exact-matches
 * it against the market's offered list, and neither order payload carries a country
 * at all: the shop hardcodes market `RS` and the landing pages rely on
 * `meta.market_code` from CRM config. Once orders arrive from nine sources — two
 * Shopify stores, seven custom pages built by someone else, plus legacy Google
 * Sheets rows typed by hand — the field will arrive as `Serbia`, `Srbija`, `СРБИЈА`,
 * `SRB`, `rs` and worse.
 *
 * Two rules make this safe:
 *
 * 1. **Recognise generously, guess never.** Every alias below is one a human or an
 *    existing system demonstrably writes. Anything unrecognised returns `null` and
 *    becomes an `unknown_country` exception for an operator, because the failure mode
 *    of guessing is a parcel in the wrong country and the failure mode of returning
 *    `null` is a queue entry.
 * 2. **No fuzzy matching.** No Levenshtein, no prefix matching. `MA` is Morocco and
 *    `MK` is North Macedonia; they are one keystroke apart and edit distance would
 *    happily route Skopje to Casablanca.
 */

/**
 * Countries the business names, as ISO-3166-1 alpha-2.
 *
 * Scoped to the operating region plus the EU wave-one list in `registry.ts`. This is
 * deliberately not all ~250 ISO codes: an order for a country nobody ships to should
 * land in the exception queue rather than normalise cleanly and fail later at the
 * courier, where the error is someone else's log.
 *
 * `XK` for Kosovo is not ISO-assigned. It is the user-assigned code the EU, IMF and
 * World Bank all settled on, and the brief's informal `KS` maps onto it.
 */
export const KNOWN_COUNTRIES = [
	// Balkan operation
	'RS',
	'BA',
	'ME',
	'MK',
	'HR',
	'SI',
	'BG',
	'AL',
	'XK',
	// EU wave one, per registry.ts
	'DE',
	'AT',
	'NL',
	'BE',
	'FR',
	'IT',
	'ES',
	'IE',
] as const;

export type KnownCountry = (typeof KNOWN_COUNTRIES)[number];

const KNOWN = new Set<string>(KNOWN_COUNTRIES);

export function isKnownCountry(value: unknown): value is KnownCountry {
	return typeof value === 'string' && KNOWN.has(value);
}

/**
 * Alias → ISO alpha-2.
 *
 * Keys are written in their natural spelling and folded at module load by
 * `buildAliases`, so `Kosovë` and `Црна Гора` can be entered as they are actually
 * written. An earlier version of this table required keys to be pre-folded by hand
 * and `kosovë` was duly entered unfolded, where it matched nothing — the lookup
 * silently returned `null` for a country we thought we supported. Folding both sides
 * with the same function removes the opportunity.
 *
 * Included per country: the alpha-2 itself, alpha-3, the endonym, the English name,
 * Cyrillic where the country writes it, and the informal codes the brief uses
 * (`MNE`, `CG` for Montenegro; `KS` for Kosovo; `BIH` for Bosnia).
 */
const RAW_ALIASES: Readonly<Record<string, KnownCountry>> = {
	// ── Serbia ────────────────────────────────────────────────────────────────────
	rs: 'RS',
	srb: 'RS',
	srbija: 'RS',
	serbia: 'RS',
	Србија: 'RS',
	СРБ: 'RS',
	'Republika Srbija': 'RS',
	'Republic of Serbia': 'RS',

	// ── Bosnia and Herzegovina ───────────────────────────────────────────────────
	// `BIH` is the alpha-3 and also the everyday abbreviation, so it needs no
	// separate entry. `RS` is deliberately absent as an alias for Republika Srpska:
	// it collides with Serbia's alpha-2 and the collision is unresolvable.
	ba: 'BA',
	bih: 'BA',
	bosna: 'BA',
	bosnia: 'BA',
	'Bosna i Hercegovina': 'BA',
	'Bosnia and Herzegovina': 'BA',
	// Both the `c` endonym and the `z` English transliteration, with and without the
	// conjunction, because `Bosnia & Herzegovina` folds to neither of the other two.
	'Bosnia Herzegovina': 'BA',
	'Bosna Hercegovina': 'BA',
	'Босна и Херцеговина': 'BA',

	// ── Montenegro ───────────────────────────────────────────────────────────────
	// `CG` is not an ISO code — it is the local abbreviation for Crna Gora and the
	// name Trackify's Montenegro account uses. `MNE` is the alpha-3.
	me: 'ME',
	mne: 'ME',
	cg: 'ME',
	'Crna Gora': 'ME',
	montenegro: 'ME',
	'Црна Гора': 'ME',

	// ── North Macedonia ──────────────────────────────────────────────────────────
	// Renamed from FYROM in 2019. Older sheet rows and courier exports still carry
	// the old names, so both are recognised.
	mk: 'MK',
	mkd: 'MK',
	makedonija: 'MK',
	macedonia: 'MK',
	'North Macedonia': 'MK',
	'Severna Makedonija': 'MK',
	Македонија: 'MK',
	'Северна Македонија': 'MK',
	fyrom: 'MK',

	// ── Croatia ──────────────────────────────────────────────────────────────────
	hr: 'HR',
	hrv: 'HR',
	hrvatska: 'HR',
	croatia: 'HR',
	'Republika Hrvatska': 'HR',

	// ── Slovenia ─────────────────────────────────────────────────────────────────
	si: 'SI',
	svn: 'SI',
	slovenija: 'SI',
	slovenia: 'SI',

	// ── Bulgaria ─────────────────────────────────────────────────────────────────
	bg: 'BG',
	bgr: 'BG',
	bulgaria: 'BG',
	bugarska: 'BG',
	България: 'BG',

	// ── Albania ──────────────────────────────────────────────────────────────────
	al: 'AL',
	alb: 'AL',
	albania: 'AL',
	albanija: 'AL',
	Shqipëria: 'AL',

	// ── Kosovo ───────────────────────────────────────────────────────────────────
	xk: 'XK',
	ks: 'XK',
	xkx: 'XK',
	kosovo: 'XK',
	kosova: 'XK',
	Kosovë: 'XK',

	// ── EU wave one ──────────────────────────────────────────────────────────────
	de: 'DE',
	deu: 'DE',
	germany: 'DE',
	deutschland: 'DE',
	Nemačka: 'DE',
	Njemačka: 'DE',

	at: 'AT',
	aut: 'AT',
	austria: 'AT',
	Österreich: 'AT',
	austrija: 'AT',

	nl: 'NL',
	nld: 'NL',
	netherlands: 'NL',
	nederland: 'NL',
	holland: 'NL',
	holandija: 'NL',

	be: 'BE',
	bel: 'BE',
	belgium: 'BE',
	België: 'BE',
	belgija: 'BE',

	fr: 'FR',
	fra: 'FR',
	france: 'FR',
	francuska: 'FR',

	it: 'IT',
	ita: 'IT',
	italy: 'IT',
	italia: 'IT',
	italija: 'IT',

	es: 'ES',
	esp: 'ES',
	spain: 'ES',
	España: 'ES',
	Španija: 'ES',

	ie: 'IE',
	irl: 'IE',
	ireland: 'IE',
	irska: 'IE',
};

/**
 * Inputs that name a place two different countries could claim.
 *
 * Distinct from "unrecognised", and the distinction is operational rather than
 * academic. `Republika Srpska` is the Serb entity *within* Bosnia and Herzegovina. Its
 * everyday abbreviation is `RS`, which is also Serbia's ISO alpha-2 — so a row reading
 * `Republika Srpska` might mean a parcel to Banja Luka (`BA`, EcomSoft) or a
 * mis-transcribed Serbian address (`RS`, TOPOMS). Those are different countries, a
 * different currency and a different courier.
 *
 * Both `normalizeCountry` and this table refuse it. What differs is what an operator
 * sees: `unknown_country` reads as a typo to be corrected, while `ambiguous_country`
 * says the value is legible and still not decidable, so someone must ask the customer.
 * Guessing either way is the one unacceptable answer.
 *
 * Deliberately short. An entry here is a claim that a real system emits this string and
 * that it genuinely has two readings; anything merely unrecognised belongs nowhere and
 * falls through to `unknown`.
 */
const RAW_AMBIGUOUS: Readonly<Record<string, string>> = {
	'Republika Srpska': 'Republika Srpska is an entity of Bosnia and Herzegovina (BA); its RS abbreviation collides with Serbia',
	'Republic of Srpska': 'Republika Srpska is an entity of Bosnia and Herzegovina (BA); its RS abbreviation collides with Serbia',
	Srpska: 'Republika Srpska is an entity of Bosnia and Herzegovina (BA); its RS abbreviation collides with Serbia',
	'Република Српска': 'Republika Srpska is an entity of Bosnia and Herzegovina (BA); its RS abbreviation collides with Serbia',
};

/**
 * Folds every key once, at module load.
 *
 * Throws on a collision — two different countries whose spellings fold to the same
 * key. That is a static data error, so failing at import means it fails in CI rather
 * than routing a parcel to whichever entry happened to be written last.
 */
function buildAliases(raw: Readonly<Record<string, KnownCountry>>): ReadonlyMap<string, KnownCountry> {
	const folded = new Map<string, KnownCountry>();
	for (const [alias, country] of Object.entries(raw)) {
		const key = fold(alias);
		const existing = folded.get(key);
		if (existing !== undefined && existing !== country) {
			throw new Error(
				`Country alias collision: "${alias}" folds to "${key}", already mapped to ${existing}, cannot also map to ${country}.`,
			);
		}
		folded.set(key, country);
	}
	return folded;
}

const ALIASES = buildAliases(RAW_ALIASES);

/**
 * Folds the ambiguous table and proves it cannot contradict the alias table.
 *
 * The check is the point. If someone later adds `Republika Srpska` to `RAW_ALIASES`
 * pointing at `RS`, the two tables would disagree and whichever function the caller
 * happened to use would decide a courier. Failing at import makes that a CI failure
 * instead.
 */
function buildAmbiguous(raw: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
	const folded = new Map<string, string>();
	for (const [input, reason] of Object.entries(raw)) {
		const key = fold(input);
		const resolvable = ALIASES.get(key);
		if (resolvable !== undefined) {
			throw new Error(
				`Country input "${input}" folds to "${key}", which is both marked ambiguous and mapped to ${resolvable}. ` +
					'One of the two tables is wrong; an input cannot be undecidable and decided.',
			);
		}
		folded.set(key, reason);
	}
	return folded;
}

const AMBIGUOUS = buildAmbiguous(RAW_AMBIGUOUS);

/**
 * Reduces an input to a comparable key.
 *
 * NFD decomposition splits `ć` into `c` + combining acute, and the following range
 * strip removes the accent — so `Osterreich`, `Österreich` and `OSTERREICH` all fold
 * to `osterreich`. Cyrillic has no decomposition to strip and survives intact, which
 * is why the alias table can hold `србија` directly.
 *
 * Everything that is not a letter or digit is dropped, which handles `Bosna i
 * Hercegovina`, `Bosnia & Herzegovina`, `bosnia-and-herzegovina` and
 * `  BOSNIA_AND_HERZEGOVINA  ` as one key.
 */
function fold(input: string): string {
	return input
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Normalises free-text country input to ISO-3166-1 alpha-2, or `null`.
 *
 * `null` is a routing decision, not an error: the caller raises an
 * `unknown_country` exception so an operator resolves it, rather than the order
 * being dropped or sent to a default courier.
 */
export function normalizeCountry(input: unknown): KnownCountry | null {
	if (typeof input !== 'string') return null;

	const folded = fold(input);
	if (folded === '') return null;

	return ALIASES.get(folded) ?? null;
}

/**
 * Asserting form, for paths where a missing country is a programming error rather
 * than untrusted input — after validation, or inside the router.
 */
export function requireCountry(input: unknown): KnownCountry {
	const country = normalizeCountry(input);
	if (country === null) {
		// The raw value is not interpolated: it is untrusted input and this message
		// reaches logs. The caller has the value and can attach it as structured data.
		throw new UnknownCountryError();
	}
	return country;
}

export class UnknownCountryError extends Error {
	readonly code = 'unknown_country';

	constructor() {
		super('Country could not be normalised to an ISO-3166-1 alpha-2 code');
		this.name = 'UnknownCountryError';
	}
}

/**
 * Why a country input could not be resolved, for a caller that reports the difference.
 *
 * `normalizeCountry` collapses both failures into `null`, which is the right shape for
 * "is this a country I can route" and the wrong shape for the exception queue: an
 * operator handles a typo and an undecidable value differently.
 */
export type CountryClassification =
	| {readonly outcome: 'resolved'; readonly country: KnownCountry}
	| {readonly outcome: 'ambiguous'; readonly reason: string}
	| {readonly outcome: 'unknown'};

/**
 * Classifies a country input into resolved, ambiguous or unknown.
 *
 * The same fold and the same alias table as {@link normalizeCountry} — this adds
 * *classification*, never a second mapping. Anything this returns as `resolved`,
 * `normalizeCountry` returns identically, and a test asserts that over every alias.
 */
export function classifyCountryInput(input: unknown): CountryClassification {
	if (typeof input !== 'string') return {outcome: 'unknown'};

	const folded = fold(input);
	if (folded === '') return {outcome: 'unknown'};

	const country = ALIASES.get(folded);
	if (country !== undefined) return {outcome: 'resolved', country};

	const reason = AMBIGUOUS.get(folded);
	if (reason !== undefined) return {outcome: 'ambiguous', reason};

	return {outcome: 'unknown'};
}

/**
 * True when `country` normalises and is offered by the market.
 *
 * Kept separate from `normalizeCountry` because the two questions have different
 * answers and different remedies. An unrecognised country is bad data; a recognised
 * country the market does not serve is a routing gap, and after the "both markets"
 * decision it is the expected outcome for, say, `DE` arriving on a Balkan landing
 * page. See Finding 1 in docs/architecture/09-integration-audit.md.
 */
export function isOfferedBy(input: unknown, offered: readonly CountryCode[]): boolean {
	const country = normalizeCountry(input);
	return country !== null && offered.includes(country);
}
