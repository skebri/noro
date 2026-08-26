import {describe, expect, it} from 'vitest';

import {getCommercialMarket} from '@/modules/markets';

import {corvusLanguageForLocale, MERCHANT_ACCOUNTS, merchantAccountFor, resolveMerchantAccount} from './merchant-accounts';

describe('merchant accounts', () => {
	it('charges the EU market through the eu account, Croatian entity, EUR, noro.eu', () => {
		const resolution = resolveMerchantAccount('EU');
		expect(resolution.ok).toBe(true);
		expect(resolution.account).toMatchObject({accountKey: 'eu', legalEntityKey: 'HR', currency: 'EUR', domain: 'noro.eu', enabled: true});
	});

	it('refuses the RS market until the merchant structure is confirmed, and says why', () => {
		const resolution = resolveMerchantAccount('RS');
		expect(resolution.ok).toBe(false);
		if (resolution.ok) return;
		expect(resolution.reason).toBe('market_disabled');
		expect(resolution.account).toMatchObject({accountKey: 'rs', legalEntityKey: 'RS', currency: 'RSD', domain: 'noro.rs', enabled: false});
		expect(resolution.account.disabledReason).toMatch(/Corvus confirms/);
	});

	it('never resolves one market to another market’s account', () => {
		expect(merchantAccountFor('RS').accountKey).not.toBe(merchantAccountFor('EU').accountKey);
		expect(new Set(MERCHANT_ACCOUNTS.map(account => account.accountKey)).size).toBe(MERCHANT_ACCOUNTS.length);
	});

	it('keeps each account’s currency equal to its market’s registry currency', () => {
		for (const account of MERCHANT_ACCOUNTS) {
			expect(getCommercialMarket(account.marketCode).currency, account.marketCode).toBe(account.currency);
		}
	});

	it('maps storefront locales onto the hosted-form languages', () => {
		expect(corvusLanguageForLocale('sr-RS', 'en')).toBe('rs');
		expect(corvusLanguageForLocale('en', 'rs')).toBe('en');
		expect(corvusLanguageForLocale('de-AT', 'en')).toBe('de');
		expect(corvusLanguageForLocale('hr', 'en')).toBe('hr');
		expect(corvusLanguageForLocale('fr-FR', 'en')).toBe('en');
		expect(corvusLanguageForLocale(null, 'en')).toBe('en');
	});
});
