// @vitest-environment jsdom
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {configureKlaviyo} from './klaviyo';
import {flushTracking, track, trackAddedToCart, trackStartedCheckout, trackViewedProduct} from './shopTrack';

type Call = unknown[];

function install() {
	const fb: Call[] = [];
	const tt: Call[] = [];
	const ga: Call[] = [];
	window.fbq = (...args: unknown[]) => { fb.push(args); };
	window.ttq = {track: (...args: unknown[]) => { tt.push(['track', ...args]); }, page: () => { tt.push(['page']); }};
	window.gtag = (...args: unknown[]) => { ga.push(args); };
	return {fb, tt, ga};
}

beforeEach(() => {
	vi.useFakeTimers();
	delete window.fbq;
	delete window.ttq;
	delete window.gtag;
	delete window.dataLayer;
	delete window._klOnsite;
	configureKlaviyo(null);
});
afterEach(() => { vi.useRealTimers(); });

describe('tracking dispatch', () => {
	it('sends standard events with contents to every pixel that exists', () => {
		const {fb, tt, ga} = install();
		track('add_to_cart', {value: 4790, currency: 'RSD', content_name: 'Noro Drops', items: [{id: 'noro-drops', name: 'Noro Drops', price: 1596.67, quantity: 3}]});
		expect(fb[0]).toEqual(['track', 'AddToCart', expect.objectContaining({value: 4790, currency: 'RSD', content_ids: ['noro-drops'], num_items: 3}), undefined]);
		expect(tt[0]).toEqual(['track', 'AddToCart', expect.objectContaining({value: 4790}), undefined]);
		expect(ga[0]).toEqual(['event', 'add_to_cart', expect.objectContaining({value: 4790, items: [expect.objectContaining({item_id: 'noro-drops', quantity: 3})]})]);
	});

	it('buffers an event fired before the pixels exist and flushes it when they appear', () => {
		track('view_product', {value: 1990, items: [{id: 'noro-drops', name: 'Noro Drops', price: 1990, quantity: 1}]});
		const {fb, ga} = install();
		expect(fb).toHaveLength(0);
		flushTracking();
		expect(fb[0]?.[1]).toBe('ViewContent');
		expect(ga[0]?.[1]).toBe('view_item');
	});

	it('polls for late pixels and stops once everything drained', () => {
		track('begin_checkout', {value: 4790});
		vi.advanceTimersByTime(600);
		const {fb} = install();
		vi.advanceTimersByTime(400);
		expect(fb.map(c => c[1])).toEqual(['InitiateCheckout']);
	});

	it('pushes gtag commands onto dataLayer as Arguments objects before gtag.js has loaded', () => {
		window.dataLayer = [];
		track('purchase', {value: 4311, currency: 'RSD'}, 'WEB-1');
		const queued = window.dataLayer as unknown[];
		expect(queued.length).toBeGreaterThan(0);
		expect(Object.prototype.toString.call(queued[0])).toBe('[object Arguments]');
		expect(Array.from(queued[0] as ArrayLike<unknown>)).toEqual(['event', 'purchase', expect.objectContaining({transaction_id: 'WEB-1', value: 4311})]);
	});

	it('carries the order id as the dedup key for Meta and TikTok on purchase', () => {
		const {fb, tt} = install();
		track('purchase', {value: 4311, currency: 'RSD', items: [{id: 'noro-drops', quantity: 3, price: 1596.67}]}, 'WEB-42');
		expect(fb[0]?.[3]).toEqual({eventID: 'WEB-42'});
		expect(tt[0]?.[1]).toBe('CompletePayment');
		expect(tt[0]?.[3]).toEqual({event_id: 'WEB-42'});
	});

	it('uses a custom Meta event where no standard one exists', () => {
		const {fb} = install();
		track('remove_from_cart', {value: 1990, items: [{id: 'noro-drops', quantity: 1, price: 1990}]});
		expect(fb[0]?.slice(0, 2)).toEqual(['trackCustom', 'RemoveFromCart']);
	});

	it('drops an identical event repeated within the double-mount window', () => {
		const {fb} = install();
		track('view_product', {items: [{id: 'a'}]});
		track('view_product', {items: [{id: 'a'}]});
		expect(fb).toHaveLength(1);
	});
});

describe('Klaviyo bridge', () => {
	it('holds calls until the site id is known, then replays them in order', () => {
		install();
		trackViewedProduct({handle: 'noro-drops', name: 'Noro Drops', price: 1990});
		expect(window._klOnsite).toBeUndefined();
		configureKlaviyo('AbC123');
		expect((window._klOnsite ?? []).map(c => (c[0] === 'track' ? c[1] : c[0]))).toEqual(['Viewed Product', 'trackViewedItem']);
	});

	it('emits Viewed Product, Added to Cart and Started Checkout in Klaviyo shapes', () => {
		install();
		configureKlaviyo('AbC123');
		trackViewedProduct({handle: 'noro-drops', name: 'Noro Drops', price: 1990, compareAt: 3000, image: '/i.jpg'});
		const line = {handle: 'noro-drops', title: 'Noro Drops', qty: 3, quoted: 4790, image: '/i.jpg', type: 'simple'};
		trackAddedToCart(line, {lines: [line], subtotal: 4790});
		trackStartedCheckout({token: 'c_1', lines: [line], subtotal: 4790});
		const names = (window._klOnsite ?? []).map(c => (c[0] === 'track' ? c[1] : c[0]));
		expect(names).toEqual(['Viewed Product', 'trackViewedItem', 'Added to Cart', 'Started Checkout']);
		const added = (window._klOnsite ?? []).find(c => c[1] === 'Added to Cart')?.[2] as Record<string, unknown>;
		expect(added).toMatchObject({$value: 4790, AddedItemProductID: 'noro-drops', AddedItemQuantity: 3, AddedItemPrice: 1596.67, ItemNames: ['Noro Drops']});
		const started = (window._klOnsite ?? []).find(c => c[1] === 'Started Checkout')?.[2] as Record<string, unknown>;
		expect(started).toMatchObject({$event_id: 'c_1:noro-dropsx3', $value: 4790, Currency: 'RSD'});
	});
});
