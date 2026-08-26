import type {MarketCode} from '@/modules/markets';

import type {MerchantAccountKey} from './types';

/**
 * Which provider account a market is charged through.
 *
 * Corvus knows *stores* — a `store_id` with a secret key, opened by one legal entity in one
 * settlement currency. Noro knows *markets*. This table is the only place the two meet,
 * and it is the domain's table, not the adapter's: `src/server/integrations/corvus/config.ts`
 * resolves credentials for an account key and has no idea which market uses it.
 *
 * ## Why two accounts and not one
 *
 * The test store issued so far belongs to the Croatian company. Whether that same store may
 * also take Serbian (RSD) orders — a different legal entity, a different currency, a
 * different domain — is a question put to Corvus and not yet answered. Until it is, RS is
 * `enabled: false` here regardless of what environment variables say: `CORVUSPAY_RS_ENABLED`
 * can only *complete* an account this table allows, never open one this table refuses.
 * Flipping RS on is one line in this file plus the credentials, and it is a commercial
 * decision recorded in a commit rather than a runtime flag someone sets by accident.
 *
 * ## Development note
 *
 * For development the existing test store is treated as the EU/EUR configuration. That is
 * a working assumption for building the integration, not a statement about production
 * merchant structure, which is still pending on the Corvus side.
 */

export type MerchantAccount = {
	readonly marketCode: MarketCode;
	/** Whether card payments may be offered on this market at all. */
	readonly enabled: boolean;
	/** The provider account key resolved by the Corvus configuration. */
	readonly accountKey: MerchantAccountKey;
	/** The legal entity that contracts with the provider for this market. */
	readonly legalEntityKey: string;
	/** The hostname the market sells on; recorded on every attempt for the portal side. */
	readonly domain: string;
	/** Settlement currency the store is opened in. Must equal the market currency. */
	readonly currency: string;
	/** The hosted-form language when the visitor's locale has no mapping. */
	readonly defaultLanguage: string;
	/** Why the market is disabled, for the health endpoint and the log line. */
	readonly disabledReason: string | null;
};

const ACCOUNTS: Readonly<Record<MarketCode, MerchantAccount>> = {
	EU: {
		marketCode: 'EU',
		enabled: true,
		accountKey: 'eu',
		legalEntityKey: 'HR',
		domain: 'noro.eu',
		currency: 'EUR',
		defaultLanguage: 'en',
		disabledReason: null,
	},
	RS: {
		marketCode: 'RS',
		enabled: false,
		accountKey: 'rs',
		legalEntityKey: 'RS',
		domain: 'noro.rs',
		currency: 'RSD',
		defaultLanguage: 'rs',
		disabledReason: 'RS card payments are not enabled until Corvus confirms the merchant structure for the Serbian entity and currency.',
	},
};

export type MerchantAccountResolution =
	| {readonly ok: true; readonly account: MerchantAccount}
	| {readonly ok: false; readonly reason: 'market_disabled'; readonly account: MerchantAccount};

/** The account for a market, or the reason none may be used. Never a fallback to another market's account. */
export function resolveMerchantAccount(marketCode: MarketCode): MerchantAccountResolution {
	const account = ACCOUNTS[marketCode];
	if (!account.enabled) return {ok: false, reason: 'market_disabled', account};
	return {ok: true, account};
}

export function merchantAccountFor(marketCode: MarketCode): MerchantAccount {
	return ACCOUNTS[marketCode];
}

export const MERCHANT_ACCOUNTS: readonly MerchantAccount[] = Object.values(ACCOUNTS);

/**
 * The hosted-form language for a storefront locale.
 *
 * Corvus offers hr, en, it, de, rs, sl, mk and sq (manual v5.3.29, §3.1). The storefront's
 * `sr-RS` maps to `rs`; anything unmapped falls back to the account default rather than
 * being sent through and refused by the form.
 */
export function corvusLanguageForLocale(locale: string | null | undefined, fallback: string): string {
	const language = (locale ?? '').toLowerCase().split(/[-_]/)[0] ?? '';
	switch (language) {
		case 'sr':
			return 'rs';
		case 'hr':
		case 'en':
		case 'it':
		case 'de':
		case 'sl':
		case 'mk':
		case 'sq':
			return language;
		default:
			return fallback;
	}
}
