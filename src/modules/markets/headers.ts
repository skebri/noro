/**
 * The names of the request headers `src/proxy.ts` writes and the render side reads.
 *
 * They live in the market module rather than in the proxy because they are the contract
 * between the two, and the dependency has to point this way: the proxy is transport and may
 * depend on the domain, while the domain must not depend on the transport that happens to
 * carry it. A Server Component asking "which market is this request in?" should not have to
 * import the proxy to find out.
 *
 * Prefixed to avoid colliding with anything the platform sets.
 */

export const MARKET_HEADER = 'x-noro-market';
export const COUNTRY_HEADER = 'x-noro-country';
export const LOCALE_HEADER = 'x-noro-locale';
export const REQUEST_ID_HEADER = 'x-request-id';

/**
 * Geo, carried as a *suggestion* only.
 *
 * Never an input to resolution — see the note in `./resolve`. It is forwarded so the UI can
 * offer "Shipping to Germany?" as a dismissible banner, which is a fundamentally different
 * thing from switching a visitor's currency without asking.
 */
export const GEO_SUGGESTION_HEADER = 'x-noro-geo-country';
