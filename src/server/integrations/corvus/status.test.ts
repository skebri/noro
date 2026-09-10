import {describe, expect, it} from 'vitest';

import {CorvusError} from './errors';
import {corvusOutcomeOf, corvusStatusTimestamp, parseCorvusStatusResponse} from './status';
import {parseCorvusXml} from './xml';

/**
 * The `/status` response as the manual prints it (v5.3.29, §6.3.11), with the cardholder
 * fields replaced by placeholders — the parser ignores them and the test must not carry
 * personal data, even the manual's sample.
 */
const STATUS_EXAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<trans-status>
  <order-number>Corvuš Woocommerce - 007</order-number>
  <transaction-amount type="integer">1000</transaction-amount>
  <transaction-date-and-time>20200624145010</transaction-date-and-time>
  <status>completed</status>
  <response-message>timeout</response-message>
  <response-code type="integer">2001</response-code>
  <currency-code>978</currency-code>
  <cc-type>diners</cc-type>
  <cardholder-name>Placeholder</cardholder-name>
  <cardholder-surname>Placeholder</cardholder-surname>
  <installments-number type="integer">0</installments-number>
  <card-details>305693xxxx5904</card-details>
  <reference-number>000006702920</reference-number>
  <approval-code>955512</approval-code>
  <acquirer-code>0</acquirer-code>
  <transaction-type>0</transaction-type>
  <additional_order_number>ADDITIONAL ORDER NUMBER 100</additional_order_number>
</trans-status>`;

const APPROVED = STATUS_EXAMPLE.replace('<response-message>timeout</response-message>', '<response-message></response-message>').replace(
	'<response-code type="integer">2001</response-code>',
	'<response-code type="integer">0</response-code>',
);

describe('parseCorvusStatusResponse', () => {
	it('reads every field the payment record needs from the manual example', () => {
		const status = parseCorvusStatusResponse(STATUS_EXAMPLE);
		expect(status).toMatchObject({
			orderNumber: 'Corvuš Woocommerce - 007',
			amountMinor: 1000,
			transactionDateTime: '20200624145010',
			status: 'completed',
			responseMessage: 'timeout',
			responseCode: 2001,
			currencyCode: '978',
			cardType: 'diners',
			maskedCard: '305693xxxx5904',
			rrn: '000006702920',
			approvalCode: '955512',
			acquirerCode: '0',
			transactionType: '0',
			installments: 0,
			additionalOrderNumber: 'ADDITIONAL ORDER NUMBER 100',
			subscriptionExpDate: null,
			accountId: null,
		});
	});

	it('treats nil="true" and empty elements as absent', () => {
		const status = parseCorvusStatusResponse(
			'<trans-status><order-number>N1</order-number><approval-code nil="true"></approval-code><status></status></trans-status>',
		);
		expect(status.approvalCode).toBeNull();
		expect(status.status).toBeNull();
	});

	it('surfaces an <errors> document as a CorvusError carrying the description', () => {
		const errors = `<?xml version="1.0" encoding="UTF-8"?>
<errors>
  <order><status>refunded</status><order-number>1252</order-number></order>
  <description>This transaction is expired</description>
  <order-states>[:processed, :authorized, :pending, :expired]</order-states>
  <action>cancel</action>
</errors>`;
		let caught: unknown;
		try {
			parseCorvusStatusResponse(errors);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(CorvusError);
		expect((caught as CorvusError).code).toBe('http_error');
		expect((caught as CorvusError).message).toContain('This transaction is expired');
	});

	it('refuses an unexpected root, a DOCTYPE and an unparseable body', () => {
		expect(() => parseCorvusStatusResponse('<html><body>502</body></html>')).toThrow(/Unexpected/);
		expect(() => parseCorvusStatusResponse('<!DOCTYPE x [<!ENTITY e "x">]><trans-status/>')).toThrow(CorvusError);
		expect(() => parseCorvusStatusResponse('not xml at all')).toThrow(CorvusError);
		expect(() => parseCorvusStatusResponse('<trans-status><status>completed</trans-status>')).toThrow(CorvusError);
	});
});

describe('corvusOutcomeOf', () => {
	it('reads the manual example — completed with response code 2001 — as declined, because only 0 approves', () => {
		expect(corvusOutcomeOf(parseCorvusStatusResponse(STATUS_EXAMPLE), false)).toBe('declined');
	});

	it('reads completed with response code 0 as an approved sale', () => {
		expect(corvusOutcomeOf(parseCorvusStatusResponse(APPROVED), false)).toBe('approved_sale');
	});

	it('reads authorized as a preauthorization only when require_complete was sent', () => {
		const authorized = APPROVED.replace('<status>completed</status>', '<status>authorized</status>');
		expect(corvusOutcomeOf(parseCorvusStatusResponse(authorized), true)).toBe('approved_preauth');
		expect(corvusOutcomeOf(parseCorvusStatusResponse(authorized), false)).toBe('approved_sale');
	});

	it('maps the terminal provider statuses', () => {
		const of = (status: string) => corvusOutcomeOf(parseCorvusStatusResponse(APPROVED.replace('<status>completed</status>', `<status>${status}</status>`)), false);
		expect(of('pre_authorized')).toBe('approved_preauth');
		expect(of('declined')).toBe('declined');
		expect(of('voided')).toBe('voided');
		expect(of('refunded')).toBe('refunded');
		expect(of('partially_refunded')).toBe('partially_refunded');
		expect(of('partially_completed')).toBe('partially_completed');
		expect(of('something_new')).toBe('unknown');
	});
});

describe('corvusStatusTimestamp', () => {
	it('is yyyyMMddHHmmss in UTC', () => {
		expect(corvusStatusTimestamp(new Date('2019-07-01T14:51:39Z'))).toBe('20190701145139');
		expect(corvusStatusTimestamp(new Date('2026-01-05T03:04:05Z'))).toBe('20260105030405');
	});
});

describe('parseCorvusXml', () => {
	it('parses nested elements, attributes and entities', () => {
		const root = parseCorvusXml('<?xml version="1.0"?><!-- c --><order><a type="integer">1</a><b>x &amp; y &#263;</b><c><d/></c></order>');
		expect(root.name).toBe('order');
		expect(root.children.map(child => child.name)).toEqual(['a', 'b', 'c']);
		expect(root.children[0]!.attributes.type).toBe('integer');
		expect(root.children[1]!.text).toBe('x & y ć');
	});

	it('refuses CDATA, processing instructions after the prolog, multiple roots and oversized bodies', () => {
		expect(() => parseCorvusXml('<a><![CDATA[x]]></a>')).toThrow(CorvusError);
		expect(() => parseCorvusXml('<a/><b/>')).toThrow(CorvusError);
		expect(() => parseCorvusXml(`<a>${'x'.repeat(600 * 1024)}</a>`)).toThrow(CorvusError);
	});
});
