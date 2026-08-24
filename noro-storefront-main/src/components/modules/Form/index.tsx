import {zodResolver} from '@hookform/resolvers/zod';
import Image from 'next/image';
import {useRouter} from 'next/router';
import {type LegacyRef, useEffect, useState} from 'react';
import {type FieldErrors, useForm} from 'react-hook-form';

import {Button} from '@/components/elements/Button';
import RadioGroupDemo from '@/components/elements/RadioGroup';
import {TextInput} from '@/components/elements/TextInput';
import {useConfig} from '@/lib/config';
import {submitOrder} from '@/lib/crmPublic';
import * as fbq from '@/lib/fpixel';
import {defaultTierIndex, OFFER_ANCHOR_ID} from '@/lib/tierSelection';
import * as ttq from '@/lib/tpixel';
import logger from '@/lib/utils/logger';
import {formatMoney} from '@/lib/utils/money';

import {formSchema} from './schema';
import classes from './styles.module.scss';



type FormData = {
	fullName: string;
	phoneNumber: string;
	address: string;
	city: string;
	price: string;
	upSell: boolean;
	zipCode: string;
	email?: string;
	couponCode?: string;
	companyName: string;
	// shippingPrice: string;
};

type Props = {
	id?: LegacyRef<HTMLFormElement>;
};

// Ikonice poverenja ispod dugmeta (medalja-garancija, novčanica-pouzeće, kamion)
const BADGE_ICONS = [
	<svg key="b0" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="#7f3f98" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8.5" r="5.5" /><path d="M9.4 12.9 7.8 21l4.2-2.4L16.2 21l-1.6-8.1" /><path d="M9.9 8.6l1.5 1.5 2.8-2.9" /></svg>,
	<svg key="b1" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="#7f3f98" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="6.5" width="20" height="11.5" rx="2.2" /><circle cx="12" cy="12.25" r="2.7" /><path d="M5.6 9.6v.01M18.4 14.9v.01" /></svg>,
	<svg key="b2" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="#7f3f98" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 5.8h12.2v10.4H2.5z" /><path d="M14.7 9.3h3.6l3.2 3.4v3.5h-6.8z" /><circle cx="6.6" cy="18.4" r="1.9" /><circle cx="17.7" cy="18.4" r="1.9" /></svg>,
];

export default function Form({id}: Props) {
	const router = useRouter();
	const cfg = useConfig();
	const {COUPON_CODES, CURRENCY, PRICE_CONFIG, PRICES, SITE_CONFIG, PRODUCT_NAME} = cfg;
	const meta = cfg.__meta || {};

	// Default selekcija iz configa (A/B: form.defaultTier po LP-u; fallback =
	// tier 2, clamp na broj tiera) — isti helper kao provider/RadioGroup (SSR!).
	const DEFAULT_TIER_INDEX = defaultTierIndex(cfg);
	const [displayPrice, setDisplayPrice] = useState<string>(PRICES[DEFAULT_TIER_INDEX] ?? PRICES[0]!);
	const [loading, setLoading] = useState<boolean>(false);
	const [couponApplied, setCouponApplied] = useState<boolean>(false);
	// Kupon polje sklopljeno iza tekst-linka "Imaš promo kod?" (anti coupon-hunting)
	const [showCoupon, setShowCoupon] = useState<boolean>(false);
	const [couponError, setCouponError] = useState<string>('');
	const [couponInput, setCouponInput] = useState<string>('');
	const [appliedCouponCode, setAppliedCouponCode] = useState<string>('');
	const [couponDiscount, setCouponDiscount] = useState<number>(0);
	const [couponType, setCouponType] = useState<'fixed' | 'percentage'>('fixed');
	const [couponPercentage, setCouponPercentage] = useState<number>(0);
	
	// Track if auto-coupon has been applied to prevent re-applying
	// const autoCouponAppliedRef = useRef<boolean>(false);

	// Capture marketing parameters from URL
	const [marketingParams, setMarketingParams] = useState({
		medium: '',
		campaign_id: '',
		adset_id: '',
		ad_id: '',
		aff_id: ''
	});

	// const expiryTimestamp = new Date(Date.now() + 12050 * 1000);

	// const {seconds, minutes, hours, isRunning} = useTimer({
	// 	expiryTimestamp,
	// 	onExpire() {
	// 		console.warn('onExpire called');
	// 	},
	// });

	const {
		register,
		handleSubmit,
		formState: {errors},
		control,
		watch,
	} = useForm<FormData>({
		resolver: zodResolver(formSchema),
		defaultValues: {
			fullName: '',
			phoneNumber: '',
			address: '',
			city: '',
			upSell: false,
			zipCode: '',
			price: String(DEFAULT_TIER_INDEX), // tier index (default = srednji tier)
			email: '',
			couponCode: '',
			companyName: '', // Anti-bot field - should remain empty
			// shippingPrice: SHIPPING_PRICE[0]!,
		},
	});

	// Funkcija za detekciju attribution source-a
	const getAttributionSource = () => {
		const { query } = router;
		
		// Koristimo vaše postojeće medium parametre
		if (query.medium === 'fb') {
			return 'facebook';
		}
		
		if (query.medium === 'tt') {
			return 'tiktok';
		}
		
		// Direktan traffic nema medium parametar
		return 'direct';
	};

	const onSubmit = async (data: FormData) => {
		setLoading(true);

		// price for the pixel is display-only; the CRM computes the authoritative total.
		const selectedIndex = Number(data.price || '0');
		const priceKey = PRICES[selectedIndex] || PRICES[0]!;
		const discount = couponApplied ? couponDiscount : 0;
		const displayTotal = Number(priceKey) - discount + (PRICE_CONFIG[priceKey]?.shipping || 0);
		const currency = meta.currency || CURRENCY;

		const [first_name, ...rest] = (data.fullName || '').trim().split(' ');
		// Lightweight payload — the CRM resolves prices/coupons/bundles server-side.
		const payload = {
			lp_id: meta.lp_id,
			market_code: meta.market_code,
			tier_index: selectedIndex,
			coupon_code: couponApplied ? appliedCouponCode : null,
			landing_page_url: meta.landing_page_url,
			companyName: data.companyName, // honeypot
			customer: {
				first_name, last_name: rest.join(' '),
				phone: data.phoneNumber, email: data.email,
				address: data.address, city: data.city, zip: data.zipCode,
			},
			attribution: {
				utm: marketingParams.medium, campaign_id: marketingParams.campaign_id,
				adset_id: marketingParams.adset_id, ad_id: marketingParams.ad_id,
			},
		};

		let result;
		try {
			result = await submitOrder(payload);
		} catch (err) {
			setLoading(false);
			logger.error('Order failed:', err);
			alert('Došlo je do greške prilikom kreiranja porudžbine.');
			return;
		}

		const attributionSource = getAttributionSource();
		if (attributionSource === 'facebook' || attributionSource === 'direct') {
			fbq.event('Purchase', {currency, value: displayTotal});
		}
		if (attributionSource === 'tiktok' || attributionSource === 'direct') {
			ttq.event('PlaceAnOrder', {currency, value: displayTotal});
		}

		// Puni podaci za Shopify-style thank-you prikaz (adresa, stavka, iznosi).
		try {
			const tier = PRICE_CONFIG[priceKey] || {};
			const marketCode = meta.market_code || 'RS';
			sessionStorage.setItem('noro_ty_order', JSON.stringify({
				oid: result.internal_order_id || '',
				firstName: first_name || '', lastName: rest.join(' '),
				email: data.email || '', phone: data.phoneNumber,
				address: data.address, city: data.city, zip: data.zipCode,
				country: marketCode === 'RS' ? 'Serbia' : marketCode,
				currency,
				items: [{title: PRODUCT_NAME || 'Noro', qty: tier.quantity || 1, lineTotal: Number(priceKey) - discount, image: null}],
				subtotal: Number(priceKey), shipping: tier.shipping || 0, discount, total: displayTotal,
			}));
		} catch {}

		await router.push(`/thank-you?oid=${encodeURIComponent(result.internal_order_id || '')}`);
		setLoading(false);
	};

	// Na submit sa greškama: skrol na prvo neispravno polje (fiksan redosled
	// polja, ne redosled ključeva u errors objektu) — umesto alert()
	const FIELD_ORDER: (keyof FormData)[] = ['fullName', 'phoneNumber', 'address', 'city', 'zipCode', 'email'];
	const onInvalid = (errs: FieldErrors<FormData>) => {
		const first = FIELD_ORDER.find(f => errs[f]);
		if (!first) return;
		const el = document.getElementById(first);
		if (el) {
			el.scrollIntoView({behavior: 'smooth', block: 'center'});
			try {
				(el as HTMLInputElement).focus({preventScroll: true});
			} catch {}
		}
	};

	const applyCoupon = () => {
		const upperCouponCode = couponInput.trim().toUpperCase();
		const discountValue = COUPON_CODES[upperCouponCode];

		if (discountValue) {
			setCouponError('');
			setCouponApplied(true);
			setAppliedCouponCode(upperCouponCode);
			
			// Check if it's a percentage discount
			if (typeof discountValue === 'string' && discountValue.endsWith('%')) {
				const percentage = parseFloat(discountValue.replace('%', ''));
				setCouponType('percentage');
				setCouponPercentage(percentage);
				
				// Calculate discount based on current price
				const currentPrice = Number(displayPrice);
				const calculatedDiscount = Math.round((currentPrice * percentage) / 100);
				setCouponDiscount(calculatedDiscount);
			} else {
				// Fixed amount discount
				setCouponType('fixed');
				setCouponPercentage(0);
				setCouponDiscount(Number(discountValue));
			}
			
			setCouponInput('');
		} else {
			// Inline poruka umesto alert()
			setCouponError('Neispravan promo kod.');
		}
	};

	const removeCoupon = () => {
		setCouponApplied(false);
		setAppliedCouponCode('');
		setCouponDiscount(0);
		setCouponType('fixed');
		setCouponPercentage(0);
	};

	// Capture marketing parameters from URL on component mount
	useEffect(() => {
		if (router.isReady) {
			const { query } = router;
			
			logger.log('🔍 URL query parameters:', query);
			
			const marketingData = {
				medium: (query.medium as string) || (query.utm_medium as string) || '',
				campaign_id: (query.campaign_id as string) || (query.utm_campaign as string) || '',
				adset_id: (query.adset_id as string) || (query.utm_adset as string) || '',
				ad_id: (query.ad_id as string) || (query.utm_ad as string) || '',
				aff_id: (query.aff_id as string) || (query.affiliate_id as string) || ''
			};
			
			setMarketingParams(marketingData);
			
			logger.log('🎯 Marketing parameters captured:', marketingData);
		}
	}, [router.isReady, router.query]);

	// Watch form values
	const priceValue = watch('price');
	const upSellValue = watch('upSell');

	useEffect(() => {
		const selectedIndex = Number(priceValue || "0");
		const selectedPrice = PRICES[selectedIndex] || PRICES[0]!;
		setDisplayPrice(selectedPrice);
		
		// Automatically apply coupon code on first load if configured (only once)
		// const autoCoupon = SITE_CONFIG.autoApplyCoupon;
		// if (autoCoupon && !autoCouponAppliedRef.current && !couponApplied && selectedPrice) {
		// 	const autoCouponCode = autoCoupon.trim().toUpperCase();
		// 	const discountValue = COUPON_CODES[autoCouponCode];
		// 	
		// 	if (discountValue) {
		// 		autoCouponAppliedRef.current = true;
		// 		setCouponApplied(true);
		// 		setAppliedCouponCode(autoCouponCode);
		// 		
		// 		// Check if it's a percentage discount
		// 		if (typeof discountValue === 'string' && discountValue.endsWith('%')) {
		// 			const percentage = parseFloat(discountValue.replace('%', ''));
		// 			setCouponType('percentage');
		// 			setCouponPercentage(percentage);
		// 			
		// 			// Calculate discount based on current price
		// 			const currentPrice = Number(selectedPrice);
		// 			const calculatedDiscount = Math.round((currentPrice * percentage) / 100);
		// 			setCouponDiscount(calculatedDiscount);
		// 		} else {
		// 			// Fixed amount discount
		// 			setCouponType('fixed');
		// 			setCouponPercentage(0);
		// 			setCouponDiscount(Number(discountValue));
		// 		}
		// 		
		// 		logger.log('🎟️ Auto-applied coupon code:', autoCouponCode);
		// 	}
		// }
		
		// Recalculate percentage discount when price changes
		if (couponApplied && couponType === 'percentage') {
			const currentPrice = Number(selectedPrice);
			const calculatedDiscount = Math.round((currentPrice * couponPercentage) / 100);
			setCouponDiscount(calculatedDiscount);
		}
	}, [priceValue, upSellValue, couponApplied, couponType, couponPercentage]);

	return (
		<section className={classes.form} data-form-section>
			<div className={classes.infoChips}>
				<div className={classes.infoChip}>
					<Image src="/images/germany.webp" alt="Nemačka zastava" width={26} height={26} />
					<span>Proizvedeno u Nemačkoj</span>
				</div>
				<div className={classes.infoChip}>
					<Image src="/images/eu.png" alt="EU sertifikat" width={26} height={26} />
					<span>EU sertifikat</span>
				</div>
				<div className={classes.infoChip}>
					<Image src="/images/safe.png" alt="100% bezbedno" width={26} height={26} />
					<span>100% Bezbedno</span>
				</div>
			</div>
			<div className={classes.wrapper}>
				<div className={classes.price}>
					{/* <div className={classes.pointer_big}>
						{price} {CURRENCY}
					</div> */}
					{/* <div className={classes.discount}>{FORMA_PRVI}</div> */}
					{/* <div className={classes.pointer_small}>{FORMA_DRUGI}</div> */}
				</div>
				<div className={classes.container}>
					<form ref={id} onSubmit={handleSubmit(onSubmit, onInvalid)}>
						{/* 2 kolone na desktopu (≥901px): levo ponuda, desno podaci.
						    Na mobilnom wrapperi imaju display:contents → identičan
						    jednokolonski redosled kao pre (ponuda → podaci → total → dugme). */}
						<div className={classes.colOffer}>
							{/* Ponuda PRVO (LP audit runda 2): tieri iznad polja */}
							<div className={classes.options} id={OFFER_ANCHOR_ID}>
								<h2>Izaberi ponudu:</h2>
								<RadioGroupDemo name="price" control={control} />
							</div>

							<div className={classes.ratingRow}>
								<span className={classes.ratingStar}>★</span> 4,97 · 100.000+ kupaca
							</div>
						</div>

						<div className={classes.colDetails}>
						{/* h2 (ne h1) — jedini h1 na LP-u je Hero naslov (SEO higijena) */}
						<h2 className={classes.deliveryTitle}>PODACI ZA ISPORUKU</h2>

						<TextInput<FormData>
							isFullWidth
							placeholder="Ime i Prezime"
							name="fullName"
							type="text"
							autoComplete="name"
							errorMessage={errors.fullName?.message}
							register={register}
						/>
						<TextInput<FormData>
							isFullWidth
							placeholder="Broj Telefona"
							name="phoneNumber"
							type="tel"
							inputMode="tel"
							autoComplete="tel"
							errorMessage={errors.phoneNumber?.message}
							register={register}
						/>
						<TextInput<FormData>
							isFullWidth
							placeholder="Adresa, ulica i broj"
							name="address"
							type="text"
							autoComplete="street-address"
							errorMessage={errors.address?.message}
							register={register}
						/>
						<TextInput<FormData>
							isFullWidth
							placeholder="Mesto, grad, selo"
							name="city"
							type="text"
							errorMessage={errors.city?.message}
							register={register}
						/>
						<TextInput<FormData>
							isFullWidth
							placeholder="Poštanski broj"
							name="zipCode"
							type="text"
							inputMode="numeric"
							errorMessage={errors.zipCode?.message}
							register={register}
						/>
						<TextInput<FormData>
							isFullWidth
							placeholder="Email Adresa (opciono)"
							name="email"
							type="email"
							errorMessage={errors.email?.message}
							register={register}
						/>

						{/* Anti-bot (honeypot) polje — vizuelno sakriveno (offscreen wrapper),
						    OSTAJE u DOM-u i u submit payloadu; registrovano da bi bot-unos
						    stigao do servera */}
						<div
							aria-hidden="true"
							style={{position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden'}}
						>
							<input
								type="text"
								placeholder="Company Name"
								tabIndex={-1}
								autoComplete="off"
								{...register('companyName')}
							/>
						</div>

						{SITE_CONFIG.showCouponField && (
							<div className={classes.couponSection}>
								{!couponApplied && !showCoupon && (
									<button
										type="button"
										className={classes.couponToggle}
										onClick={() => setShowCoupon(true)}
									>
										Imaš promo kod?
									</button>
								)}
								{!couponApplied && showCoupon && (
									<>
										<div className={classes.couponInput}>
											<input
												type="text"
												placeholder="Promo kod (opciono)"
												value={couponInput}
												onChange={(e) => setCouponInput(e.target.value)}
												className={classes.couponField}
											/>
											<button
												type="button"
												onClick={applyCoupon}
												className={classes.couponButton}
											>
												Primeni
											</button>
										</div>
										{couponError && <p className={classes.couponError}>{couponError}</p>}
									</>
								)}
								{couponApplied && (
									<div className={classes.couponApplied}>
										<div className={classes.couponMessage}>
											<span>
												Promo kod „{appliedCouponCode}“ je primenjen.
											</span>
										</div>
										<button
											type="button"
											onClick={removeCoupon}
											className={classes.removeCoupon}
										>
											Ukloni
										</button>
									</div>
								)}
							</div>
						)}

						{/* <div className={classes.upsell}>
							<label htmlFor="upSell">
								<span>{UPSELL_NASLOV}</span>

								<Image src="/images/upsell.webp" alt="Slika Dodatne Ponude" width={30} height={30} />
								<div className={classes.product}>
									{UPSELL_NAME}{' '}
									<span>
										+ {UPSELL_PRICE} {CURRENCY}
									</span>
								</div>
								<Checkbox name="upSell" control={control} />
							</label>
						</div> */}

						{/* TODO: This is shipping prices component */}

						{/* Total: JEDAN red sa dostavom + mikrored o dostavi (bez duplog
						    totala). „uključen PDV" IZBAČEN (MIKRO runda, dopuna) —
						    mikrored uvek ima sadržaj (dostava/besplatna dostava). */}
						{(() => {
							const selectedIndex = Number(priceValue || String(DEFAULT_TIER_INDEX));
							const selectedKey = PRICES[selectedIndex] || PRICES[0]!;
							const shipping = PRICE_CONFIG[selectedKey]?.shipping || 0;
							const total = Number(displayPrice) - (couponApplied ? couponDiscount : 0) + shipping;
							return (
								<div className={classes.totalZone}>
									<p className={classes.totalRow}>
										Ukupno sa dostavom: <strong>{formatMoney(total, CURRENCY)}</strong>
									</p>
									<p className={classes.totalMicro}>
										{shipping > 0 ? `dostava ${formatMoney(shipping, CURRENCY)}` : 'besplatna dostava'}
									</p>
								</div>
							);
						})()}

						{/* Redosled (BUILD 2): total → dugme → COD bedževi. Refund red i
						    COD mikrocopy IZBAČENI (BUILD 2, stavka 4) — bedževi
						    (Garancija/Pouzeće/Dostava) ostaju. Ista DOM sekvenca i na
						    mobilnom (colDetails je display:contents na <901px). */}

						{/* Wrapper nosi data-submit-btn: sticky bar se sakriva tek kad je
						    SAMO ovo dugme u viewportu (IntersectionObserver) */}
						<div className={classes.submitWrap} data-submit-btn>
							<Button isFullWidth isLoading={loading}>
								{loading ? 'Obrađujemo porudžbinu, sačekaj…' : 'ZAVRŠI PORUDŽBINU'}
							</Button>
						</div>

						{/* COD bedževi ISPOD dugmeta */}
						<div className={classes.formBadges}>
							{(Array.isArray(cfg.FORM_BADGES) ? cfg.FORM_BADGES : []).map((text: string, i: number) => (
								<div key={i} className={classes.formBadge}>
									<span className={classes.formBadgeIcon}>{BADGE_ICONS[i % BADGE_ICONS.length]}</span>
									<span>{text}</span>
								</div>
							))}
						</div>
						</div>
					</form>
				</div>
				{/* <div className={classes.image}>
					{isRunning && hours !== 0 && (
						<>
							<div className={classes.timer}>Popust ističe za:</div>
							<h1>
								{hours}:{minutes}:{seconds}
							</h1>
						</>
					)}
				</div> */}
			</div>
		</section>
	);
}
