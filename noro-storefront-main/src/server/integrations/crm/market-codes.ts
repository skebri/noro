/**
 * CRM market codes.
 *
 * The CRM keys every market on `markets.country_code`, and three of its nine values are not
 * ISO-3166-1 alpha-2:
 *
 * ```text
 * CRM    canonical   country
 * BIH →  BA          Bosnia and Herzegovina   (alpha-3, truncated)
 * MNE →  ME          Montenegro               (alpha-3)
 * KS  →  XK          Kosovo                   (informal; XK is the EU/IMF user-assigned code)
 * ```
 *
 * The other six — RS, MK, HR, SI, BG, AL — happen to coincide with the alpha-2 code. That
 * coincidence is the danger: six of nine working by accident is exactly the ratio that lets
 * an alias spread through a codebase unnoticed until a Montenegrin order is priced as a
 * Serbian one. `modules/markets/country.ts` already refuses to guess for this reason, and
 * this table is the same refusal applied to the other direction.
 *
 * This file is the *only* place the two vocabularies meet. Nothing above the adapter layer
 * may hold a CRM code, and nothing here may hold a canonical `KnownCountry` — see the type
 * note below.
 *
 * ## Codes are not activations
 *
 * The CRM seeds nine markets and nine OMS routes because the previous platform intended to
 * sell in all nine. It says nothing about whether Noro sells there today: the seed inserts
 * no prices at all (`config-db.js` seeds `product_markets` with a SKU and no `sell_price`),
 * and the OMS routes are seeded with an empty `api_key`. Commercial activation is decided by
 * `modules/markets/registry.ts` and nothing else. A code appearing in the table below means
 * "the CRM can be asked about this country", never "this country is open".
 *
 * ## Why these are plain strings
 *
 * `src/server/**` is the outermost infrastructure layer and must not import `@/modules/**`
 * — the same constraint `shops.ts` documents and for the same reason. Callers pass a
 * normalised alpha-2 they already hold; this file only needs to look it up. The guarantee
 * that every code produced here is a real `KnownCountry` is enforced by a test that imports
 * both sides, which is where the two vocabularies are allowed to meet.
 */

/**
 * The nine `markets.country_code` values in `storefront.db`, with the currency each is
 * seeded with.
 *
 * Currency is carried because it is a cheap, independent cross-check: the CRM echoes a
 * currency on every priced cart, and a response that disagrees with both this table and the
 * caller's market membership is a configuration change nobody told us about rather than a
 * price to charge. It is a *seed* value and deliberately not authoritative — the market
 * membership decides what an order sells in.
 */
const CRM_MARKETS = {
	RS: {country: 'RS', seededCurrency: 'RSD'},
	BIH: {country: 'BA', seededCurrency: 'BAM'},
	MNE: {country: 'ME', seededCurrency: 'EUR'},
	MK: {country: 'MK', seededCurrency: 'MKD'},
	HR: {country: 'HR', seededCurrency: 'EUR'},
	SI: {country: 'SI', seededCurrency: 'EUR'},
	BG: {country: 'BG', seededCurrency: 'BGN'},
	AL: {country: 'AL', seededCurrency: 'ALL'},
	KS: {country: 'XK', seededCurrency: 'EUR'},
} as const satisfies Record<string, {country: string; seededCurrency: string}>;

export type CrmMarketCode = keyof typeof CRM_MARKETS;

export const CRM_MARKET_CODES = Object.keys(CRM_MARKETS) as readonly CrmMarketCode[];

const BY_COUNTRY: ReadonlyMap<string, CrmMarketCode> = new Map(
	Object.entries(CRM_MARKETS).map(([code, {country}]) => [country, code as CrmMarketCode]),
);

export function isCrmMarketCode(value: unknown): value is CrmMarketCode {
	return typeof value === 'string' && value in CRM_MARKETS;
}

/**
 * Canonical alpha-2 → CRM market code, or `null` when the CRM has no market for it.
 *
 * `null` is the answer for every EU country the CRM was never configured with (`DE`, `AT`,
 * `NL`, …). The caller turns it into a configuration failure. It must never fall back to
 * `RS`, which is what `shopSlugForMarket` does for *content* — a Serbian blog post rendered
 * in Germany is a cosmetic defect, and a Serbian price charged in Germany is not.
 *
 * The input is uppercased but not otherwise normalised. Free text belongs in
 * `normalizeCountry`; by the time a country reaches an adapter it is already alpha-2.
 */
export function crmMarketCodeForCountry(countryIso2: string): CrmMarketCode | null {
	return BY_COUNTRY.get(countryIso2.trim().toUpperCase()) ?? null;
}

/**
 * CRM market code → canonical alpha-2, or `null` for a code the CRM has invented since.
 *
 * Used when reading a CRM record back — an order's `market_code`, a customer's — where the
 * value is whatever was written at the time and a tenth market added in the admin UI would
 * otherwise arrive as a country code nothing recognises.
 */
export function countryForCrmMarketCode(code: string): string | null {
	const market = CRM_MARKETS[code.trim().toUpperCase() as CrmMarketCode];
	return market ? market.country : null;
}

/** The currency `storefront.db` seeds for a CRM market, for cross-checking a response. */
export function seededCurrencyForCrmMarket(code: CrmMarketCode): string {
	return CRM_MARKETS[code].seededCurrency;
}
