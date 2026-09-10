import * as RadioGroup from '@radix-ui/react-radio-group';
import Image from 'next/image';
import type {Control, FieldValues, Path} from 'react-hook-form';
import {Controller} from 'react-hook-form';

import {useConfig} from '@/lib/config';
import {defaultTierIndex, useTierSelection} from '@/lib/tierSelection';
import {formatMoney} from '@/lib/utils/money';

import classes from './styles.module.scss';

export type RadioGorupProps<TFormValues extends FieldValues> = {
	name: Path<TFormValues>;
	control: Control<TFormValues>;
	error?: string;
	children?: React.ReactNode;
};

// Badge-identitet po tieru — JEDAN bedž po kartici (B2 "zalihe noći" varijanta)
const TIER_BADGES = ['ZA PROBU', 'NAJPOPULARNIJE', 'NAJVEĆA UŠTEDA'];

// SVG gift ikonica za poklone na tieru 3 (bez emojija)
const GiftIcon = () => (
	<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#7f3f98" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<rect x="3" y="8" width="18" height="4" rx="1" />
		<path d="M12 8v13" />
		<path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
		<path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5" />
	</svg>
);

const RadioGroupDemo = <TFormValues extends Record<string, unknown>>(props: RadioGorupProps<TFormValues>) => {
	const {name, control} = props;
	const cfg = useConfig();
	const {CURRENCY, PRICE_CONFIG, PKG_IMAGE_1, PKG_IMAGE_2, PKG_IMAGE_3} = cfg;
	// Ogledalo izbora za sticky bar (display-only; submit i dalje ide kroz RHF)
	const {setTierIndex} = useTierSelection();

	const priceKeys = Object.keys(PRICE_CONFIG);
	const pkgImages = [PKG_IMAGE_1, PKG_IMAGE_2, PKG_IMAGE_3];
	const money = (n: number) => formatMoney(n, CURRENCY);

	// Ušteda po tieru — iz configa (server-authoritative), nikad hardkodovano
	const calculateSavings = (priceKey: string) => {
		const config = PRICE_CONFIG[priceKey]!;
		return config.noDiscountPrice - Number(priceKey);
	};

	// Naslov kartice: "1 PAKOVANJE" / "2 PAKOVANJA" / "3+1 PAKOVANJE" (uppercase
	// kao na starom LP-u). Ako CRM tier label sadrži "PAKOVANJ" (npr. ponuda
	// "3+1 PAKOVANJE"), label JE naslov; inače se izvodi iz količine.
	const tierName = (qty: number, label?: string) => {
		if (label && /PAKOVANJ/i.test(label)) return label.toUpperCase();
		return `${qty} ${qty === 1 ? 'PAKOVANJE' : 'PAKOVANJA'}`;
	};

	// Default selekcija iz configa (A/B: form.defaultTier) — isti helper kao
	// RHF default u Form/index.tsx i TierSelectionProvider (SSR checked stanje!)
	const defaultIndex = String(defaultTierIndex(cfg));

	return (
		<Controller
			control={control}
			name={name}
			render={({field: {onChange, value}}) => (
				<RadioGroup.Root
					className={classes.RadioGroupRoot}
					value={String(value ?? defaultIndex)}
					aria-label="Izbor ponude"
					onValueChange={(v: string) => {
						onChange(v);
						setTierIndex(Number(v));
					}}
				>
					{priceKeys.map((priceKey, i) => {
						const config = PRICE_CONFIG[priceKey]!;
						const qty = config.quantity || 1;
						const savings = calculateSavings(priceKey);
						const perNight = Number(priceKey) / (qty * 30);
						const isLast = i === priceKeys.length - 1;

						return (
							<div key={priceKey} className={classes.item}>
								{TIER_BADGES[i] ? <div className={classes.tierBadge}>{TIER_BADGES[i]}</div> : null}
								<RadioGroup.Item className={classes.RadioGroupItem} value={String(i)} id={`tier-${i}`}>
									<RadioGroup.Indicator className={classes.RadioGroupIndicator} />
								</RadioGroup.Item>
								<label className={classes.label} htmlFor={`tier-${i}`}>
									{/* Padež: 1 → "pakovanje", 2+ → "pakovanja" (i 5+ je "pakovanja") */}
									<Image src={pkgImages[i] || pkgImages[0]} alt={qty === 1 ? '1 pakovanje Noro trakica' : `${qty} pakovanja Noro trakica`} width={50} height={50} />
									<div className={classes.tierInfo}>
										<div className={classes.naslov}>{tierName(qty, config.description)}</div>
										<div className={classes.discountLabel}>{money(perNight)} po noći</div>
										<div className={classes.discountLabel2}>
											{config.shipping > 0 ? `+${money(config.shipping)} dostava` : 'Besplatna dostava'}
										</div>
									</div>
									<span>
										{/* UŠTEDI bedž uz cenu (kao na starom LP-u), samo tieri 2 i 3 — brend ljubičasta */}
										{i > 0 && savings > 0 && (
											<span className={classes.saveBadge}>UŠTEDI {money(savings)}</span>
										)}
										<span className={classes.salePrice}>{money(config.noDiscountPrice)}</span>
										<div style={{fontSize: '18px'}} className="price">
											{money(Number(priceKey))}
										</div>
									</span>
								</label>

								{isLast && priceKeys.length >= 3 && (
									<>
										{/* Poklon kartica: bela podloga, jedan okvir, BESPLATNO header,
										    2 poklona kao thumbnail + naziv (redizajn 2026-07-12) */}
										<label className={classes.label} htmlFor={`tier-${i}`}>
											<div className={classes.pokloni}>
												<div className={classes.pokloniHeader}><GiftIcon /> BESPLATNO</div>
												<div className={classes.pokloniGrid}>
													<div className={classes.poklonItem}>
														<Image className={classes.pokloniImage} src="/images/poklon-noro.jpg" alt="Poklon #1" width={44} height={44} />
														<span>Poklon #1</span>
													</div>
													<div className={classes.poklonItem}>
														<Image className={classes.pokloniImage} src="/images/poklon-noro.jpg" alt="Poklon #2" width={44} height={44} />
														<span>Poklon #2</span>
													</div>
												</div>
											</div>
										</label>
										<div className={classes.giftsNote}>Pokloni u vrednosti od oko 1.000 RSD — otkrivaš ih u paketu.</div>
									</>
								)}
							</div>
						);
					})}
				</RadioGroup.Root>
			)}
		/>
	);
};

export default RadioGroupDemo;
