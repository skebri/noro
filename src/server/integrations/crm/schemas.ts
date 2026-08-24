import {z} from 'zod';

/**
 * One schema per CRM response.
 *
 * **How strict, and why it varies.** There is no published contract for this API and no
 * captured payloads to check against — the shapes below were reconstructed from what the
 * consuming components actually dereference. Being wrong in the strict direction would
 * take pages down that work today, so strictness is chosen per endpoint by what a wrong
 * value costs:
 *
 * - **Money and identity are strict.** A price, a total, a currency or an order id that
 *   fails to parse raises `invalid_response`. Coercing a malformed price to zero, or
 *   defaulting a missing total, is how a customer gets charged the wrong amount — and a
 *   loud failure at the boundary is recoverable where a silent one is not.
 * - **Content is permissive.** Copy, images and SEO fields are optional and nullable
 *   throughout, because a renamed heading should degrade to a fallback rather than 500 a
 *   product page. The components already have static fallbacks for all of it.
 *
 * Unknown keys are stripped rather than rejected everywhere, which is zod's default and
 * the right choice here: the CRM adding a field must never break this application.
 */

/** Not `z.string().url()`: the CRM stores protocol-relative and root-relative image paths. */
const imageRef = z.string().min(1).nullish();
const copy = z.string().nullish();

/**
 * Money, as the CRM sends it — a major-unit number.
 *
 * Accepted here and converted to integer minor units at the module boundary, in
 * `src/modules/pricing`. Every arithmetic operation downstream is on integers; this is
 * the only place a float representing money is allowed, because it is what arrives on the
 * wire.
 *
 * Finite and non-negative are enforced. `NaN` passes `z.number()` — it is a number — and
 * would otherwise propagate silently through every total on the page.
 */
const money = z.number().finite().nonnegative();
const optionalMoney = money.nullish();

/** ISO-4217, as sent. Length-checked rather than enumerated so a new market needs no deploy. */
const currency = z.string().length(3);

// ── Shop configuration ───────────────────────────────────────────────────────────
//
// `content_*` blobs are passthrough objects on purpose. They mirror large nested
// constants in `src/lib/*Content.ts`, are consumed with optional chaining and a static
// fallback at every level, and restating those trees here would add hundreds of lines
// that can only fail closed on copy that the CRM is free to reshape.

const trackingSchema = z
	.object({
		fb_pixel: z.string().nullish(),
		tiktok_pixel: z.string().nullish(),
		ga4_id: z.string().nullish(),
		gtm_id: z.string().nullish(),
		/** Klaviyo public site id. Not sent by the CRM today; `NEXT_PUBLIC_KLAVIYO_COMPANY_ID` is the fallback. */
		klaviyo_company_id: z.string().nullish(),
	})
	.nullish();

const upsellSchema = z.object({
	trigger_handle: z.string().nullish(),
	position: z.number().nullish(),
	offer: z
		.object({
			handle: z.string().min(1),
			title: copy,
			image: imageRef,
			price: money,
			compareAt: optionalMoney,
		})
		.nullish(),
});

export const shopResolveResponse = z.object({
	shop: z.object({
		id: z.number().nullish(),
		slug: z.string().min(1),
		name: copy,
	}),
	market: z.object({
		code: z.string().min(1),
		currency,
		shipping_fee: optionalMoney,
		free_shipping_threshold: optionalMoney,
		gift_threshold: optionalMoney,
	}),
	tracking: trackingSchema,
	upsells: z.array(upsellSchema).nullish(),
	content_global: z.record(z.unknown()).nullish(),
	content_home: z.record(z.unknown()).nullish(),
	content_shoplista: z.record(z.unknown()).nullish(),
	content_pdp_trakice: z.record(z.unknown()).nullish(),
	content_pdp_mouthtape: z.record(z.unknown()).nullish(),
	content_pdp_drops: z.record(z.unknown()).nullish(),
	content_pdp_earplugs: z.record(z.unknown()).nullish(),
	content_pdp_sleep: z.record(z.unknown()).nullish(),
	content_pdp_fokus: z.record(z.unknown()).nullish(),
	content_pdp_deep: z.record(z.unknown()).nullish(),
	content_pdp_ultra: z.record(z.unknown()).nullish(),
});

// ── Catalog ──────────────────────────────────────────────────────────────────────

/** The card shape: what a grid, a cart line and an upsell all need. */
export const catalogProductSchema = z.object({
	handle: z.string().min(1),
	title: copy,
	image: imageRef,
	price: money,
	compareAt: optionalMoney,
	type: z.string().nullish(),
});

export const catalogResponse = z.object({
	products: z.array(catalogProductSchema).nullish(),
});

const variantSchema = z.object({
	// The CRM sends numeric ids; the cart stores them as strings. Coerced here so the
	// difference stops mattering above this line.
	id: z.union([z.string(), z.number()]).transform(String),
	name: copy,
	price: money,
	compareAt: optionalMoney,
});

/**
 * A quantity break: buy `min_qty` or more, pay `price` each.
 *
 * `min_qty` must be a positive integer. A zero or fractional threshold would match every
 * cart and silently reprice the whole catalog at the bulk rate.
 */
const tierSchema = z.object({
	min_qty: z.number().int().positive(),
	price: money,
	label: copy,
});

export const productDetailSchema = z.object({
	handle: z.string().min(1),
	title: copy,
	price: optionalMoney,
	compareAt: optionalMoney,
	type: z.string().nullish(),
	description: copy,
	image: imageRef,
	images: z.array(z.object({url: z.string().min(1)})).nullish(),
	variants: z.array(variantSchema).nullish(),
	tiers: z.array(tierSchema).nullish(),
	bundle: z.array(z.object({quantity: z.number().int().positive(), name: copy})).nullish(),
});

export const productResponse = z.object({product: productDetailSchema.nullish()});

export const reviewsResponse = z.object({
	reviews: z
		.array(
			z.object({
				// Clamped rather than rejected: a rating outside 1–5 is bad data, not a
				// reason to drop every review on the page.
				rating: z.number().min(0).max(5).catch(5),
				title: copy,
				body: copy,
				author: copy,
			}),
		)
		.nullish(),
});

// ── Content ──────────────────────────────────────────────────────────────────────

export const pageResponse = z.object({
	page: z
		.object({
			title: copy,
			body_html: copy,
			seo_title: copy,
			seo_desc: copy,
		})
		.nullish(),
});

export const blogIndexResponse = z.object({
	posts: z
		.array(
			z.object({
				handle: z.string().min(1),
				title: copy,
				published_at: copy,
				excerpt: copy,
				image_url: imageRef,
			}),
		)
		.nullish(),
});

export const blogPostResponse = z.object({
	post: z
		.object({
			title: copy,
			published_at: copy,
			body_html: copy,
			image_url: imageRef,
			seo_title: copy,
			seo_desc: copy,
		})
		.nullish(),
});

// ── Pricing ──────────────────────────────────────────────────────────────────────

/**
 * The authoritative cart price.
 *
 * Two fields have two names in the wild, and this is the divergence that made a single
 * adapter worth building: the pre-discount subtotal arrives as `base` on the noro.rs
 * checkout and as `subtotal` on the `/shop/[shop]` checkout, and the coupon rejection
 * reason as `couponError` in one place and `coupon_error` in the other. Rather than make
 * every caller know both, both are accepted here and normalised in
 * `src/modules/pricing`, which is also the only place that then needs changing when the
 * CRM settles on one.
 *
 * `total` is required. It is the number the customer is charged, and a cart that cannot
 * produce one must fail rather than fall back to a locally computed guess — which is
 * precisely the client-side pricing this architecture removes.
 */
export const priceCartResponse = z.object({
	currency: currency.nullish(),
	base: optionalMoney,
	subtotal: optionalMoney,
	discount: optionalMoney,
	shipping: optionalMoney,
	total: money,
	free_shipping_threshold: optionalMoney,
	coupon: z.object({code: z.string().min(1)}).nullish(),
	couponError: copy,
	coupon_error: copy,
	lines: z
		.array(
			z.object({
				handle: z.string().min(1),
				variant_id: z.union([z.string(), z.number()]).transform(String).nullish(),
				qty: z.number().int().positive(),
				line_total: money,
			}),
		)
		.nullish(),
});

// ── Orders ───────────────────────────────────────────────────────────────────────

export const orderSummarySchema = z.object({
	internal_order_id: z.string().min(1),
	first_name: copy,
	last_name: copy,
	email: copy,
	phone: copy,
	address: copy,
	city: copy,
	zip: copy,
	market_code: copy,
	currency: currency.nullish(),
	shipping_amount: optionalMoney,
	discount_amount: optionalMoney,
	total_amount: optionalMoney,
	items: z
		.array(
			z.object({
				name: copy,
				quantity: z.number().int().positive().nullish(),
				unit_price: optionalMoney,
			}),
		)
		.nullish(),
});

export const orderResponse = z.object({order: orderSummarySchema.nullish()});

/**
 * Order intake.
 *
 * `ok: false` with a 200 status is a shape this API uses, so success is not implied by
 * the HTTP status alone and the caller has to check the flag. `internal_order_id` is only
 * present on success, which is why it is optional here and asserted by the caller — the
 * alternative is a discriminated union that every consumer then has to narrow.
 */
export const submitOrderResponse = z.object({
	ok: z.boolean(),
	error: copy,
	internal_order_id: z.string().min(1).nullish(),
	total: optionalMoney,
	currency: currency.nullish(),
	items: z
		.array(
			z.object({
				id: z.union([z.string(), z.number()]).transform(String).nullish(),
				name: copy,
				price: optionalMoney,
				quantity: z.number().nullish(),
			}),
		)
		.nullish(),
});

const upsellOfferSchema = z.object({
	offer_id: z.number(),
	offer_type: z.enum(['extra_pack', 'product']),
	name: copy,
	currency: currency.nullish(),
	price: optionalMoney,
	compare_price: optionalMoney,
	image: imageRef,
	handle: z.string().nullish(),
});

export const upsellOffersResponse = z.object({offers: z.array(upsellOfferSchema).nullish()});

export const applyUpsellResponse = z.object({
	ok: z.boolean(),
	error: copy,
	order: orderSummarySchema.nullish(),
	offers: z.array(upsellOfferSchema).nullish(),
});

/** Contact form and other write endpoints that answer only with success or a reason. */
export const acknowledgementResponse = z.object({
	ok: z.boolean(),
	error: copy,
});

// ── Landing pages ────────────────────────────────────────────────────────────────

/**
 * The landing-page bundle.
 *
 * `content` is passthrough for the same reason the shop's `content_*` blobs are:
 * `buildConfig` reads roughly 60 optional copy fields out of it, each with a static
 * fallback, and restating that tree in zod would convert every CRM copy change into a
 * validation failure on the highest-value routes in the business.
 *
 * What is validated is everything that decides money or behaviour — price tiers, coupons,
 * currency, and the A/B split.
 */
export const landingBundleResponse = z.object({
	lp: z.object({id: z.number().nullish(), name: copy}).nullish(),
	product: z
		.object({
			id: z.union([z.string(), z.number()]).transform(String).nullish(),
			sku: z.string().nullish(),
			name: copy,
		})
		.nullish(),
	market: z
		.object({
			code: z.string().nullish(),
			currency: currency.nullish(),
			shipping_fee: optionalMoney,
		})
		.nullish(),
	priceTiers: z
		.array(
			z.object({
				price: money,
				qty: z.number().int().positive().nullish(),
				shipping: optionalMoney,
				noDiscountPrice: optionalMoney,
				compareAt: optionalMoney,
				label: copy,
			}),
		)
		.nullish(),
	coupons: z
		.array(
			z.object({
				code: z.string().min(1),
				type: z.string().nullish(),
				value: z.number().finite(),
			}),
		)
		.nullish(),
	tracking: trackingSchema,
	ab: z
		.object({
			enabled: z.boolean().nullish(),
			variant_slug: z.string().nullish(),
			// A split outside 0–100 would send either everyone or no one to the variant
			// and quietly invalidate the test.
			split: z.number().min(0).max(100).nullish(),
		})
		.nullish(),
	content: z.record(z.unknown()).nullish(),
});

export type ShopResolveResponse = z.infer<typeof shopResolveResponse>;
export type CatalogProduct = z.infer<typeof catalogProductSchema>;
export type ProductDetail = z.infer<typeof productDetailSchema>;
export type PriceCartResponse = z.infer<typeof priceCartResponse>;
export type OrderSummary = z.infer<typeof orderSummarySchema>;
export type LandingBundle = z.infer<typeof landingBundleResponse>;
