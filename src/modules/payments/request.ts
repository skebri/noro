import {z} from 'zod';

/**
 * What the browser may send to start a card checkout.
 *
 * Identity, quantity, a coupon *code*, the customer's details, the destination country.
 * There is deliberately no field for a price, a total, a currency, an amount or a discount
 * figure; `.strict()` refuses a body that carries one rather than stripping it, so a client
 * that believes it is sending a price finds out. The market is not here either — it is
 * resolved from the host and cookies exactly as every page does, and a body naming one is
 * refused.
 *
 * The line and customer shapes mirror `shopOrderSchema` in `src/app/api/v1/shop/_shared.ts`
 * (the cash-on-delivery path) so that a checkout front end can post the same cart to
 * either, with one addition: `country` is required, because the card market spans ten
 * countries and the COD path hard-codes one.
 */

const handle = z.string().trim().min(1).max(120);
const variantId = z.union([z.string().max(40), z.number().int().nonnegative()]).nullish();

export const paymentCartItemSchema = z
	.object({
		handle,
		variant_id: variantId,
		qty: z.number().int().min(1).max(100),
	})
	.strict();

export const paymentCustomerSchema = z
	.object({
		first_name: z.string().trim().min(1).max(100),
		last_name: z.string().trim().max(100).default(''),
		email: z.string().trim().email().max(320),
		phone: z.string().trim().min(5).max(40),
		address: z.string().trim().min(1).max(300),
		city: z.string().trim().min(1).max(120),
		zip: z.string().trim().max(20).default(''),
		/** ISO-3166-1 alpha-2; validated against the market's country list server-side. */
		country: z
			.string()
			.trim()
			.length(2)
			.regex(/^[A-Za-z]{2}$/)
			.transform(value => value.toUpperCase()),
	})
	.strict();

/**
 * The customer's explicit agreement to recurring charges, required for a subscription.
 *
 * `version` names the consent text shown, so the record can later prove what was agreed.
 * The timestamp is the server's, not the browser's.
 */
export const subscriptionConsentSchema = z
	.object({
		accepted: z.literal(true),
		version: z.string().trim().min(1).max(40),
	})
	.strict();

export const cardCheckoutRequestSchema = z
	.object({
		items: z.array(paymentCartItemSchema).min(1).max(50),
		coupon_code: z.string().trim().max(80).nullish(),
		customer: paymentCustomerSchema,
		payment_type: z.enum(['one_time', 'subscription']).default('one_time'),
		subscription_consent: subscriptionConsentSchema.optional(),
		/** Honeypot, as on the COD path. Non-empty means a bot; answered with success and no checkout. */
		companyName: z.string().max(200).default(''),
		cart_token: z.string().max(80).nullish(),
		landing_page_url: z.string().max(2000).nullish(),
	})
	.strict();

export type CardCheckoutRequest = z.infer<typeof cardCheckoutRequestSchema>;

/** The attempt id as it appears in a URL: a UUID, nothing else. */
export const paymentAttemptIdSchema = z.string().uuid();
