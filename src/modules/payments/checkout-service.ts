import {createHash} from 'node:crypto';

import type {MarketCountrySnapshot} from '@/modules/commerce';
import type {MarketCode} from '@/modules/markets';
import {getCommercialMarket} from '@/modules/markets';
import type {PricingContext, PricingSelection} from '@/modules/pricing';
import {capturePricingSnapshot, checkPricingResult} from '@/modules/pricing';
import {
	buildCorvusCheckoutForm,
	corvusAccount,
	corvusReturnUrl,
	isCorvusError,
	newCorvusOrderNumber,
} from '@/server/integrations/corvus';

import type {PaymentDependencies} from './dependencies';
import {corvusLanguageForLocale, resolveMerchantAccount} from './merchant-accounts';
import type {CardCheckoutRequest} from './request';
import type {CheckoutDraft} from './repository';
import type {CartLine, CheckoutErrorCode, CheckoutFormContract, CustomerSnapshot, PaymentAttemptRecord, PaymentCheckoutRecord} from './types';

/**
 * Starting a card checkout.
 *
 * The one place a card payment begins, and the order of its steps is the security
 * argument for the whole boundary:
 *
 * 1. **Which account.** The market decides the provider account; a disabled market
 *    (RS today) is refused before anything is priced, and an enabled market whose
 *    credentials are incomplete is refused rather than routed through another account.
 * 2. **Which country.** The destination country must be a member of the market. The
 *    market is resolved from the host, never from the body.
 * 3. **What it costs.** The cart is priced by the pricing authority from identity and
 *    quantity alone. The result is checked for internal consistency and frozen. The amount
 *    the provider will be asked for is `orderTotal` of that snapshot and nothing else.
 * 4. **Persist first.** The checkout and the attempt exist in the database before a form
 *    is signed, so a return for an order number that was never issued cannot match a row.
 * 5. **Sign last.** The form is built from the persisted attempt and signed with the
 *    account's secret key. The key is used and dropped; the response carries the signed
 *    fields, which are public by construction, and never the key.
 *
 * ## Idempotency
 *
 * The browser mints an idempotency key per checkout and reuses it on retry. The first
 * request creates the checkout; a repeat with the same content returns the same form as
 * long as it is still open, or a new attempt under the same checkout when the previous
 * one ended without payment. A repeat with *different* content is a conflict — it means
 * the customer changed the cart and the front end forgot to mint a new key — and is
 * refused rather than silently priced twice.
 *
 * ## What the CRM does not get
 *
 * Nothing. No order is created anywhere by this file. See `./handoff.ts`.
 */

export type CardCheckoutInput = {
	readonly idempotencyKey: string;
	readonly request: CardCheckoutRequest;
	readonly market: {
		readonly code: MarketCode;
		readonly locale: string;
		/** Lowercased request host without port; recorded, never trusted for anything else. */
		readonly host: string | null;
	};
	readonly requestId: string;
};

export type CardCheckoutResult =
	| {readonly ok: true; readonly status: 200; readonly body: CheckoutFormContract; readonly created: boolean}
	| {
			readonly ok: false;
			readonly status: 403 | 409 | 422 | 503 | 500;
			readonly error: CheckoutErrorCode;
			/** Stable codes only — a pricing failure code, a configuration reason. Never a value from the request. */
			readonly detail?: Readonly<Record<string, string>>;
			readonly paymentAttemptId?: string;
	  };

const CONTENT_HASH_VERSION = 1;

/**
 * The semantic fingerprint of a checkout request, for idempotency.
 *
 * Explicit field list, explicit order, same reasoning as `canonicalSubmission` in
 * `modules/commerce/submissions.ts`: a generic key sort would silently absorb a field that
 * should not affect equality. Attribution-shaped fields are left out on purpose — a retry
 * that arrives with a different `landing_page_url` is still the same purchase.
 */
export function checkoutContentHash(input: {market: MarketCode; request: CardCheckoutRequest}): string {
	const {request} = input;
	const canonical = [
		CONTENT_HASH_VERSION,
		input.market,
		request.customer.country,
		request.items.map(item => [item.handle, item.variant_id === null || item.variant_id === undefined ? null : String(item.variant_id), item.qty]),
		request.coupon_code ? request.coupon_code.trim().toUpperCase() : null,
		[
			request.customer.first_name,
			request.customer.last_name,
			request.customer.email.toLowerCase(),
			request.customer.phone,
			request.customer.address,
			request.customer.city,
			request.customer.zip,
		],
		request.payment_type,
		request.subscription_consent?.version ?? null,
	];
	return createHash('sha256').update(JSON.stringify(canonical), 'utf8').digest('hex');
}

function cartLinesOf(request: CardCheckoutRequest): CartLine[] {
	return request.items.map(item => ({
		productRef: item.handle,
		variantRef: item.variant_id === null || item.variant_id === undefined ? null : String(item.variant_id),
		quantity: item.qty,
	}));
}

function customerOf(request: CardCheckoutRequest): CustomerSnapshot {
	const {customer} = request;
	return {
		firstName: customer.first_name,
		lastName: customer.last_name,
		email: customer.email,
		phone: customer.phone,
		address: customer.address,
		city: customer.city,
		postalCode: customer.zip,
		countryIso2: customer.country,
	};
}

/** `cart` for the hosted form: handles and quantities, ASCII, no spaces. Never a price. */
function cartDescriptionOf(lines: readonly CartLine[]): string {
	return lines.map(line => `${line.productRef}${line.variantRef ? `/${line.variantRef}` : ''}x${line.quantity}`).join(',');
}

function refuse(
	status: 403 | 409 | 422 | 503 | 500,
	error: CheckoutErrorCode,
	detail?: Readonly<Record<string, string>>,
	paymentAttemptId?: string,
): CardCheckoutResult {
	return {ok: false, status, error, ...(detail ? {detail} : {}), ...(paymentAttemptId ? {paymentAttemptId} : {})};
}

function pricingContextOf(membership: MarketCountrySnapshot, countryIso2: string): PricingContext {
	return {
		marketCode: membership.marketCode,
		countryIso2,
		marketCountryId: membership.marketCountryId,
		currency: membership.currency,
		currencyExponent: membership.currencyExponent,
		vatRateBp: membership.vatRateBp,
		priceList: membership.priceListRef ?? membership.marketDefaultPriceListRef,
	};
}

/**
 * Issues the signed form for an attempt and records it.
 *
 * Split out because it is used twice: for a new checkout and for a new attempt under an
 * existing one. Signing happens after the attempt row exists, never before.
 */
async function issueForm(
	deps: PaymentDependencies,
	checkout: PaymentCheckoutRecord,
	attempt: PaymentAttemptRecord,
	input: {language: string; cart: string; customer: CustomerSnapshot; subscription: boolean},
): Promise<CheckoutFormContract> {
	const {config} = deps;
	const account = corvusAccount(config, checkout.merchantAccountKey);
	const now = deps.now();
	const expiresAt = new Date(now.getTime() + config.bestBeforeSeconds * 1000);
	const allowedOrigins = [new URL(config.returnBaseUrl).origin];

	const form = buildCorvusCheckoutForm(
		{
			checkoutUrl: config.checkoutUrl,
			storeId: account.storeId,
			secretKey: account.secretKey,
			version: config.apiVersion,
			orderNumber: attempt.corvusOrderNumber,
			language: input.language,
			currency: attempt.currency,
			amountMinor: attempt.amountMinor,
			currencyExponent: attempt.currencyExponent,
			cart: input.cart,
			requireComplete: attempt.requireComplete,
			cardholderCountryCode: checkout.countryIso2,
			successUrl: corvusReturnUrl(config, '/success'),
			cancelUrl: corvusReturnUrl(config, '/cancel'),
			bestBefore: Math.floor(expiresAt.getTime() / 1000),
			now,
			subscription: input.subscription,
			cardholder: {name: input.customer.firstName, surname: input.customer.lastName, email: input.customer.email},
		},
		allowedOrigins,
	);

	await deps.repository.storeForm(attempt.id, {fields: form.fields, expiresAt});
	const moved = await deps.repository.transition({
		attemptId: attempt.id,
		from: 'created',
		to: 'pending_redirect',
		source: 'checkout',
		detail: {formExpiresAt: expiresAt.toISOString(), requireComplete: attempt.requireComplete},
		// The first reconciliation look happens once the form can no longer be submitted.
		patch: {nextCheckAt: new Date(expiresAt.getTime() + 60_000)},
		at: now,
	});
	if (moved === null) {
		throw new Error(`Payment attempt ${attempt.id} was not in state created when its form was issued.`);
	}

	return {paymentAttemptId: attempt.id, status: 'pending_redirect', form: {action: form.action, method: 'POST', fields: form.fields}};
}

/** The stored form of an open attempt, as the checkout response. */
async function replayForm(deps: PaymentDependencies, attempt: PaymentAttemptRecord): Promise<CheckoutFormContract | null> {
	const stored = await deps.repository.formOf(attempt.id);
	if (stored === null) return null;
	return {
		paymentAttemptId: attempt.id,
		status: 'pending_redirect',
		form: {action: deps.config.checkoutUrl, method: 'POST', fields: stored.fields},
	};
}

export async function createCardCheckout(input: CardCheckoutInput, deps: PaymentDependencies): Promise<CardCheckoutResult> {
	const log = deps.logger.child({scope: 'payments', requestId: input.requestId, market: input.market.code});
	const {request} = input;
	const now = deps.now();

	// ── 1. The account ───────────────────────────────────────────────────────────
	const resolution = resolveMerchantAccount(input.market.code);
	if (!resolution.ok) {
		log.info('card checkout refused: market disabled', {reason: resolution.reason});
		return refuse(403, 'card_payments_unavailable', {reason: resolution.reason});
	}
	const merchant = resolution.account;

	try {
		corvusAccount(deps.config, merchant.accountKey);
	} catch (error) {
		// Enabled in this file, incomplete in the environment: refused, never rerouted.
		log.warn('card checkout refused: provider account unconfigured', {
			account: merchant.accountKey,
			code: isCorvusError(error) ? error.code : 'unknown',
		});
		return refuse(503, 'payment_provider_unconfigured', {account: merchant.accountKey});
	}

	// ── 2. The country and the membership ────────────────────────────────────────
	const market = getCommercialMarket(input.market.code);
	const countryIso2 = request.customer.country;
	const registryMembership = market.countries.find(entry => entry.country === countryIso2 && entry.enabled !== false);
	if (!registryMembership) {
		return refuse(422, 'country_not_served', {country: countryIso2, market: input.market.code});
	}

	const snapshot = await deps.commercialConfig.loadCountryCommercialConfig(countryIso2);
	const membership = snapshot?.memberships.find(entry => entry.marketCode === input.market.code && entry.isEnabled) ?? null;
	if (!snapshot || !snapshot.countryIsActive || membership === null) {
		log.warn('card checkout refused: membership missing in commerce database', {country: countryIso2});
		return refuse(422, 'country_not_served', {country: countryIso2, market: input.market.code, reason: 'membership_not_seeded'});
	}
	if (!membership.paymentMethods.some(method => method.method === 'card')) {
		return refuse(403, 'card_payments_unavailable', {reason: 'membership_offers_no_card_payment'});
	}
	// A market still `planned` may be exercised against the provider's test environment
	// and nowhere else; production card payments on it are refused until it is `live`.
	const marketIsOpen = membership.commercialStatus === 'live' || membership.commercialStatus === 'pilot';
	if (!marketIsOpen && deps.config.environment !== 'test') {
		return refuse(403, 'card_payments_unavailable', {reason: `market_${membership.commercialStatus}`});
	}
	if (membership.currency.toUpperCase() !== merchant.currency) {
		// The store settles in one currency and the manual is explicit that Corvus does not
		// convert. A membership selling in another currency cannot use this account.
		log.warn('card checkout refused: membership currency differs from the store currency', {
			membership: membership.currency,
			account: merchant.accountKey,
		});
		return refuse(403, 'card_payments_unavailable', {reason: 'currency_mismatch'});
	}

	// ── 3. Subscription prerequisites, before any pricing ────────────────────────
	const subscription = request.payment_type === 'subscription';
	if (subscription) {
		if (!deps.config.subscriptionsEnabled || deps.secretBox === null) {
			return refuse(409, 'subscriptions_unavailable', {
				reason: deps.config.subscriptionsEnabled ? 'encryption_key_missing' : 'subscriptions_disabled',
			});
		}
		if (!request.subscription_consent) return refuse(422, 'subscription_consent_required');
	}

	// ── 4. The price ─────────────────────────────────────────────────────────────
	const context = pricingContextOf(membership, countryIso2);
	const selection: PricingSelection = {
		lines: request.items.map(item => ({
			productRef: item.handle,
			...(item.variant_id === null || item.variant_id === undefined ? {} : {variantRef: String(item.variant_id)}),
			quantity: item.qty,
		})),
		...(request.coupon_code ? {couponCode: request.coupon_code} : {}),
	};

	let outcome;
	try {
		outcome = await deps.pricing.price({context, selection});
	} catch (error) {
		log.warn('pricing authority threw', {error});
		return refuse(503, 'pricing_failed', {code: 'authority_unavailable'});
	}
	if (outcome.outcome === 'failed') {
		log.info('card checkout refused: pricing failed', {code: outcome.failure.code, origin: outcome.failure.origin});
		const status = outcome.failure.origin === 'authority' ? 503 : 422;
		return refuse(status, 'pricing_failed', {code: outcome.failure.code, origin: outcome.failure.origin});
	}

	const problems = checkPricingResult(outcome.result, context);
	if (problems.length > 0) {
		log.error('card checkout refused: pricing result inconsistent', {problems: problems.map(problem => problem.code)});
		return refuse(500, 'pricing_invalid', {code: problems[0]!.code});
	}
	const snapshotOfPrice = capturePricingSnapshot(outcome.result);
	const amountMinor = snapshotOfPrice.pricing.orderTotal.amountMinor;
	if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
		return refuse(500, 'pricing_invalid', {code: 'non_positive_total'});
	}

	// ── 5. Persist the intent ────────────────────────────────────────────────────
	const lines = cartLinesOf(request);
	const customer = customerOf(request);
	const draft: CheckoutDraft = {
		idempotencyKey: input.idempotencyKey,
		contentHash: checkoutContentHash({market: input.market.code, request}),
		merchantAccountKey: merchant.accountKey,
		legalEntityKey: merchant.legalEntityKey,
		marketCode: input.market.code,
		domain: input.market.host ?? merchant.domain,
		countryIso2,
		currency: snapshotOfPrice.pricing.currency.toUpperCase(),
		currencyExponent: snapshotOfPrice.pricing.currencyExponent,
		amountMinor,
		paymentType: subscription ? 'subscription' : 'one_time',
		pricingSnapshot: snapshotOfPrice,
		cartLines: lines,
		customer,
		at: now,
	};

	const claim = await deps.repository.createCheckout(draft);
	const checkout = claim.checkout;
	const language = corvusLanguageForLocale(input.market.locale, merchant.defaultLanguage);
	const cart = cartDescriptionOf(lines);

	if (!claim.created) {
		if (checkout.contentHash !== draft.contentHash) {
			log.info('card checkout refused: idempotency key reused with different content');
			return refuse(409, 'idempotency_conflict');
		}
		if (checkout.amountMinor !== amountMinor || checkout.currency !== draft.currency) {
			// Same cart, different price now — a coupon lapsed, a list changed. Neither the
			// stale figure nor the new one can be charged under the old intent; the front end
			// mints a new key and the customer sees the new price before paying it.
			log.info('card checkout refused: price changed since the checkout was created', {reason: 'price_changed'});
			return refuse(409, 'idempotency_conflict', {reason: 'price_changed'});
		}
		const attempts = await deps.repository.attemptsForCheckout(checkout.id);
		const latest = attempts[0] ?? null;

		if (checkout.status !== 'open') {
			return refuse(409, 'checkout_closed', {checkoutStatus: checkout.status}, latest?.id);
		}
		if (latest !== null) {
			const formStillValid = latest.formExpiresAt === null || latest.formExpiresAt.getTime() > now.getTime();
			// A cancel return means the customer left the hosted form; the provider may refuse
			// that order number again, so a retry gets a fresh attempt rather than the same form.
			if (latest.status === 'pending_redirect' && formStillValid && latest.cancelSignalledAt === null) {
				const replay = await replayForm(deps, latest);
				if (replay !== null) {
					log.info('card checkout replayed', {paymentAttemptId: latest.id});
					return {ok: true, status: 200, body: replay, created: false};
				}
			}
			if (latest.status === 'pending_confirmation' || latest.status === 'paid' || latest.status === 'authorized') {
				// Money may be moving. The front end must ask the status endpoint, not start again.
				return refuse(409, 'checkout_closed', {attemptStatus: latest.status}, latest.id);
			}
			// declined, cancelled, expired, failed, an expired form, a cancelled form: a fresh
			// attempt below. The previous one is left for reconciliation to settle.
		}
	}

	// ── 6. A new attempt, then the signed form ───────────────────────────────────
	const attempt = await deps.repository.createAttempt({
		checkoutId: checkout.id,
		environment: deps.config.environment,
		merchantAccountKey: checkout.merchantAccountKey,
		marketCode: checkout.marketCode,
		domain: checkout.domain,
		corvusOrderNumber: newCorvusOrderNumber(now),
		amountMinor: checkout.amountMinor,
		currency: checkout.currency,
		currencyExponent: checkout.currencyExponent,
		paymentType: checkout.paymentType,
		requireComplete: deps.config.requireComplete,
		at: now,
	});

	if (subscription && request.subscription_consent) {
		const existing = await deps.repository.findSubscriptionByCheckout(checkout.id);
		if (existing === null) {
			await deps.repository.createSubscription({
				checkoutId: checkout.id,
				initialAttemptId: attempt.id,
				merchantAccountKey: checkout.merchantAccountKey,
				marketCode: checkout.marketCode,
				currency: checkout.currency,
				currencyExponent: checkout.currencyExponent,
				amountMinor: checkout.amountMinor,
				consentAt: now,
				consentVersion: request.subscription_consent.version,
			});
		}
	}

	try {
		const body = await issueForm(deps, checkout, attempt, {language, cart, customer, subscription});
		log.info('card checkout form issued', {
			paymentAttemptId: attempt.id,
			checkoutId: checkout.id,
			account: checkout.merchantAccountKey,
			currency: checkout.currency,
			amountMinor: checkout.amountMinor,
			created: claim.created,
		});
		return {ok: true, status: 200, body, created: claim.created};
	} catch (error) {
		// The attempt exists in `created`; it is closed so a later return cannot match it.
		await deps.repository.transition({
			attemptId: attempt.id,
			from: 'created',
			to: 'failed',
			source: 'system',
			detail: {reason: 'form_issue_failed', code: isCorvusError(error) ? error.code : 'unknown'},
			patch: {failureReason: 'form_issue_failed'},
			at: deps.now(),
		});
		log.error('card checkout form could not be issued', {error, paymentAttemptId: attempt.id});
		if (isCorvusError(error) && error.code === 'configuration_invalid') {
			return refuse(503, 'payment_provider_unconfigured', {account: checkout.merchantAccountKey});
		}
		return refuse(500, 'internal_error');
	}
}
