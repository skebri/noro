import 'server-only';

import type {PricingAuthority} from './authority';
import {createCrmShopPricingAuthority} from './crm-authority';

/**
 * Server-side pricing access. The Phase 3 swap point, matching `modules/catalog/server`.
 *
 * ## Nothing calls this yet, on purpose
 *
 * The adapter below is complete and dark. Connecting it to checkout would move pricing
 * authority for live carts from the browser's copy of `PRICE_CONFIG` to a server round-trip,
 * and that is a customer-visible cutover with its own parity run — not a side effect of an
 * audit. Until then this entry point exists so the wiring is written down and reviewed once,
 * rather than improvised at the moment of cutover.
 *
 * ## Shop only
 *
 * `shopPricingAuthority()` is named for what it prices. The CRM has a second, unrelated
 * pricing implementation for landing pages — `processOrder` reading
 * `lp_content.price_tiers_json` — and no function here returns it. An LP authority needs a
 * selection type that can express `orderedQuantity ≠ fulfilmentQuantity` for the 3+1 offer,
 * which `PricingSelection` deliberately cannot, so it is a separate piece of work rather than
 * a second `if` in this file.
 */
export function shopPricingAuthority(options: {requestId?: string | undefined} = {}): PricingAuthority {
	return createCrmShopPricingAuthority({requestId: options.requestId});
}
