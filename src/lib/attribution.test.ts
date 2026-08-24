import {describe, expect, it} from 'vitest';

import {mergeTouch, touchFromSearch} from './attribution';

const at = new Date('2026-08-24T10:00:00Z');

describe('attribution capture', () => {
	it('reads UTM parameters, click ids and the funnel ad ids from a URL', () => {
		const touch = touchFromSearch('?utm_source=facebook&utm_medium=paid_social&utm_campaign=drops&utm_content=v1&utm_term=nos&fbclid=F1&gclid=G1&ttclid=T1&campaign_id=c1&adset_id=a1&ad_id=ad1&aff_id=x&medium=fb', at);
		expect(touch).toMatchObject({
			utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'drops', utm_content: 'v1', utm_term: 'nos',
			fbclid: 'F1', gclid: 'G1', ttclid: 'T1', campaign_id: 'c1', adset_id: 'a1', ad_id: 'ad1', aff_id: 'x', medium: 'fb',
			at: at.toISOString(),
		});
	});

	it('understands the funnel aliases', () => {
		expect(touchFromSearch('?utm_adset=A&utm_ad=B&campaign=C')).toMatchObject({adset_id: 'A', ad_id: 'B', utm_campaign: 'C'});
	});

	it('is null for a URL with no marketing parameters', () => {
		expect(touchFromSearch('?page=2')).toBeNull();
		expect(touchFromSearch('')).toBeNull();
	});

	it('records the first touch once and the last touch every time', () => {
		const first = mergeTouch({}, touchFromSearch('?utm_source=facebook&utm_campaign=one', at), '/collections/shop/products/noro-drops', null, at);
		expect(first.first_touch).toMatchObject({utm_campaign: 'one', landing: '/collections/shop/products/noro-drops'});
		expect(first.last_touch).toMatchObject({utm_campaign: 'one'});
		expect(first).toMatchObject({utm_source: 'facebook', utm_campaign: 'one'});

		const later = new Date('2026-08-25T10:00:00Z');
		const second = mergeTouch(first, touchFromSearch('?utm_source=tiktok&utm_campaign=two&ttclid=T', later), '/', 'https://tiktok.com/', later);
		expect(second.first_touch).toMatchObject({utm_campaign: 'one'});
		expect(second.last_touch).toMatchObject({utm_campaign: 'two', ttclid: 'T', referrer: 'https://tiktok.com/'});
		// The flat keys mirror the last touch and drop keys it does not carry.
		expect(second).toMatchObject({utm_source: 'tiktok', utm_campaign: 'two', ttclid: 'T'});
		expect(second.fbclid).toBeUndefined();
	});

	it('does not overwrite a known campaign on an internal navigation', () => {
		const first = mergeTouch({}, touchFromSearch('?utm_campaign=one', at), '/lp', null, at);
		const next = mergeTouch(first, null, '/collections/shop', null, at);
		expect(next.utm_campaign).toBe('one');
		expect(next.landing).toBe('/lp');
		expect(next.last_touch?.utm_campaign).toBe('one');
	});

	it('records an organic landing with its external referrer as the first touch', () => {
		const organic = mergeTouch({}, null, '/', 'https://www.google.com/', at);
		expect(organic.first_touch).toMatchObject({landing: '/', referrer: 'https://www.google.com/'});
		expect(organic.referrer).toBe('https://www.google.com/');
	});
});
