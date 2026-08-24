import type {LandingBundle, LandingConfig} from './types';

/**
 * Maps a CRM landing bundle onto the flat configuration the funnel templates read.
 *
 * Moved here from `lib/crmApi.ts` unchanged in behaviour. Every branch is deliberate and
 * several encode a specific A/B decision, so this is a relocation and a typing pass, not a
 * rewrite — the funnel is the revenue path, and "while I was in here" is how it breaks.
 *
 * The governing rule: only set a key the CRM actually provided. Anything absent falls
 * through to the identical default in `src/lib/constants`, which is what lets one template
 * serve every landing page.
 */

/** `content` is a passthrough record by design; see the note on `LandingBundle`. */
type ContentTree = Record<string, any>;

export function buildConfig(bundle: LandingBundle, host: string): LandingConfig {
	const config: LandingConfig = {};
	const content: ContentTree = (bundle.content as ContentTree | null) ?? {};

	const set = (key: string, value: unknown) => {
		if (value != null && value !== '') config[key] = value;
	};

	set('PRODUCT_NAME', bundle.product?.name);
	set('CURRENCY', bundle.market?.currency);

	// Price tiers. `PRICES` is keyed by the price itself because the form's radio group is
	// keyed by price string — a CRM tier and a hardcoded default are then interchangeable.
	const tiers = bundle.priceTiers ?? [];
	if (tiers.length) {
		const priceConfig: Record<string, unknown> = {};
		for (const tier of tiers) {
			priceConfig[String(tier.price)] = {
				quantity: tier.qty || 1,
				shipping: tier.shipping ?? 0,
				noDiscountPrice: tier.noDiscountPrice ?? tier.compareAt ?? tier.price,
				description: tier.label || (tier.shipping ? `Dostava +${tier.shipping}` : 'BESPLATNA DOSTAVA'),
			};
		}
		config.PRICE_CONFIG = priceConfig;
		config.PRICES = Object.keys(priceConfig);
		config.PRICES_NO_DISCOUNT = Object.values(priceConfig).map((entry: any) => String(entry.noDiscountPrice));
	}

	// Percentage coupons carry their `%`; fixed amounts stay numeric. The form distinguishes
	// them by that suffix.
	if (bundle.coupons?.length) {
		const codes: Record<string, number | string> = {};
		for (const coupon of bundle.coupons) {
			codes[coupon.code] = coupon.type === 'pct' ? `${coupon.value}%` : coupon.value;
		}
		config.COUPON_CODES = codes;
	}

	const notify: ContentTree = content.notify ?? {};
	set('NOTIFY_PRVI', notify.prvi);
	set('NOTIFY_SALE', notify.sale);
	set('NOTIFY_DRUGI', notify.drugi);

	const hero: ContentTree = content.hero ?? {};
	set('HERO_H1', hero.title);
	set('HERO_SUBTITLE', hero.subtitle);
	set('HERO_P', hero.description);
	set('HERO_BUTTON', hero.button);
	set('HERO_CTA_BADGE', hero.ctaBadge);
	set('HERO_IMAGE', hero.image);

	// SEO: dedicated CRM fields win; hero copy is the fallback, which is what shipped before
	// `content.seo` existed and still covers most pages.
	const seo: ContentTree = content.seo ?? {};
	set('HERO_TITLE', seo.title || (hero.title ? `${hero.title} | Noro` : null));
	const heroFirstLine =
		String(hero.description ?? '')
			.split('\n')
			.map((line: string) => line.trim())
			.filter(Boolean)[0] || null;
	set('SEO_DESCRIPTION', seo.description || heroFirstLine);

	// An explicit list wins. A page with its own description but no list gets an empty one,
	// because the default Serbian checks would contradict its copy.
	if (Array.isArray(hero.checks) && hero.checks.length) config.HERO_CHECKS = hero.checks;
	else if (hero.description) config.HERO_CHECKS = [];

	// Same shape for the hero video: a page that supplies its own image but no video must not
	// inherit the default Serbian one, so the empty string switches it off.
	if (hero.video != null && hero.video !== '') config.HERO_VIDEO = hero.video;
	else if (hero.image) config.HERO_VIDEO = '';

	set('HERO_RATING_LINE2', hero.ratingLine2 || (Array.isArray(hero.icons) && hero.icons[2] ? hero.icons[2] : null));
	if (Array.isArray(hero.icons) && hero.icons.length) config.HERO_ICONS = hero.icons;
	if (Array.isArray(hero.badge) && hero.badge.some((entry: unknown) => entry)) config.HERO_BADGE = hero.badge;

	const power: ContentTree = content.power ?? {};
	set('POWER_TITLE_1', power.title1);
	set('POWER_TITLE_2', power.title2);
	set('POWER_SUBTITLE', power.subtitle);
	set('POWER_IMAGE', power.image);
	if (Array.isArray(power.items) && power.items.length) config.POWER_ITEMS = power.items;

	const look: ContentTree = content.look ?? {};
	set('LOOK_IMAGE_1', look.image1);
	set('LOOK_IMAGE_2', look.image2);
	set('LOOK_IMAGE_3', look.image3);
	set('LOOK_HEADLINE', look.headline);
	set('LOOK_SUBHEADLINE', look.subheadline);
	set('LOOK_SLIDER_TITLE', look.sliderTitle);
	for (const [index, key] of [
		[1, 'b1'],
		[2, 'b2'],
		[3, 'b3'],
	] as const) {
		const block: ContentTree = look[key] ?? {};
		set(`LOOK_B${index}_TITLE`, block.title);
		set(`LOOK_B${index}_TEXT`, block.text);
		set(`LOOK_B${index}_BUTTON`, block.button);
	}
	if (Array.isArray(look.steps) && look.steps.length) config.LOOK_STEPS = look.steps;
	set('LOOK_STEPS_SUB', look.stepsSub);
	if (Array.isArray(look.stepsStats) && look.stepsStats.length) config.LOOK_STEPS_STATS = look.stepsStats;

	const packageImages: unknown[] = Array.isArray(look.pkg) ? look.pkg : [];
	if (packageImages[0]) config.PKG_IMAGE_1 = packageImages[0];
	if (packageImages[1]) config.PKG_IMAGE_2 = packageImages[1];
	if (packageImages[2]) config.PKG_IMAGE_3 = packageImages[2];

	const trust: ContentTree = content.trust ?? {};
	set('TRUST_NASLOV_ZADOVOLJNI_KUPCI', trust.title);
	set('TRUST_IMAGE_1', trust.image1);
	set('TRUST_IMAGE_2', trust.image2);

	const testimonials: ContentTree = content.testi ?? {};
	if (Array.isArray(testimonials.tabs) && testimonials.tabs.length) config.TESTI_TABS = testimonials.tabs;
	if (Array.isArray(testimonials.videos) && testimonials.videos.length) config.TESTI_VIDEOS = testimonials.videos;

	const form: ContentTree = content.form ?? {};
	if (Array.isArray(form.badges) && form.badges.length) config.FORM_BADGES = form.badges;

	// A/B template flags, tunable per landing page without a deploy. `defaultTier` is 1-based
	// and clamped to the three tiers the form renders; out of range falls back to the middle
	// one from constants.
	const defaultTier = Number(form.defaultTier);
	if (Number.isInteger(defaultTier) && defaultTier >= 1 && defaultTier <= 3) config.FORM_DEFAULT_TIER = defaultTier;

	// Only an explicit boolean overrides. An absent flag keeps both sections on, which is the
	// behaviour every existing page was built against.
	const flags: ContentTree = content.flags ?? {};
	if (typeof flags.heroTeaser === 'boolean') config.FLAG_HERO_TEASER = flags.heroTeaser;
	if (typeof flags.offerMini === 'boolean') config.FLAG_OFFER_MINI = flags.offerMini;

	const consequences: ContentTree = content.consequences ?? {};
	set('CONSEQUENCES_TITLE', consequences.title);
	set('CONSEQUENCES_CONCLUSION', consequences.conclusion);
	set('CONSEQUENCES_BUTTON', consequences.button);
	set('CONSEQUENCES_IMAGE', consequences.image);
	set('CONSEQUENCES_IMAGE_CAPTION', consequences.imageCaption);
	if (Array.isArray(consequences.list) && consequences.list.length) config.CONSEQUENCES_LIST = consequences.list;

	const reviews: ContentTree = content.reviews ?? {};
	set('REVIEWS_TITLE', reviews.title);
	set('REVIEWS_IMAGE', reviews.image);

	if (Array.isArray(content.faq) && content.faq.length) config.FAQ_ITEMS = content.faq;
	set('FAQ_TITLE', content.faqTitle);

	// Submission and tracking metadata. Not part of the template config — the form and the
	// tracking layer read it directly, and it is what attributes an order to a landing page
	// and to the correct A/B variant.
	config.__meta = {
		lp_id: bundle.lp?.id ?? null,
		market_code: bundle.market?.code,
		currency: bundle.market?.currency,
		product_id: bundle.product?.id ?? null,
		sku: bundle.product?.sku ?? null,
		product_name: bundle.product?.name ?? null,
		source_name: bundle.lp?.name || host,
		landing_page_url: host,
		shipping_fee: bundle.market?.shipping_fee ?? 0,
		tracking: bundle.tracking ?? {},
	};

	return config;
}
