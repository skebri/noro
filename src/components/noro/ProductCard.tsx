'use client';

import Link from 'next/link';
import {useState} from 'react';
import {useCart} from '@/lib/cart';
import {productHref} from '@/lib/productHref';
import {trackAddedToCart} from '@/lib/shopTrack';
import {formatAmount as money} from '@/modules/pricing';

export type ProductCardVariant = 'standard' | 'featured' | 'compact' | 'bundle' | 'soldOut';

export interface ProductCardData {
	handle: string;
	title: string;
	image?: string | null;
	price: number;
	compareAt?: number | null;
	type?: string | null;
	badge?: string | null;
	proposition?: string | null;
	isBundle?: boolean;
	soldOut?: boolean;
	rating?: number;
	reviewCount?: number;
}

const DEFAULT_PROPOSITIONS: Record<string, string> = {
	'noro-trakice-za-disanje': 'Instant olakšanje disanja i bolji protok vazduha',
	'noro-mouth-tape': 'Kvalitetan san, duboka REM faza i stop hrkanju',
	'noro-drops': 'Instant fokus, bistriji um i svežina za 3 sekunde',
	'noro-earplugs': 'Miran, neprekidan san i premium zaštita sluha',
	'noro-sleep-bundle': 'Trakice za Nos + Mouth Tape za savršen san',
	'noro-fokus-bundle': 'Trakice za Nos + Drops za maksimalnu koncentraciju',
	'noro-deep-sleep-bundle': 'Trakice + Mouth Tape + EarPlugs za duboki oporavak',
	'noro-ultimate-focus-bundle': 'Trakice + Mouth Tape + Drops za vrhunski fokus',
};

const DEFAULT_BADGES: Record<string, string> = {
	'noro-trakice-za-disanje': '#1 BESTSELLER',
	'noro-mouth-tape': 'TOP IZBOR ZA SAN',
	'noro-drops': 'NOVA FORMULA',
	'noro-earplugs': 'PREMIUM ZAŠTITA',
	'noro-sleep-bundle': 'UŠTEDI 46%',
	'noro-fokus-bundle': 'UŠTEDI 36%',
	'noro-deep-sleep-bundle': 'KOMPLETAN SET',
	'noro-ultimate-focus-bundle': 'ULTRA PAKET',
};

export default function ProductCard({
	p,
	variant = 'standard',
	onAdd,
}: {
	p: ProductCardData | any;
	variant?: ProductCardVariant;
	onAdd?: () => void;
}) {
	const cart = useCart();
	const [added, setAdded] = useState(false);

	const isSoldOut = variant === 'soldOut' || p.soldOut;
	const isBundle = variant === 'bundle' || p.isBundle || p.handle?.includes('bundle');
	const isFeatured = variant === 'featured';
	const isCompact = variant === 'compact';

	const proposition = p.proposition || DEFAULT_PROPOSITIONS[p.handle] || '';
	const badge = p.badge || (!isSoldOut ? DEFAULT_BADGES[p.handle] : null);
	const href = productHref(p.handle);

	const handleAddToCart = (e: React.MouseEvent) => {
		e.preventDefault();
		e.stopPropagation();
		if (isSoldOut) return;

		const added = {
			handle: p.handle,
			title: p.title || p.name,
			image: p.image ?? null,
			variantId: null,
			variantName: null,
			qty: 1,
			quoted: p.price,
			compareAt: p.compareAt ?? null,
			type: p.type ?? (isBundle ? 'bundle' : 'simple'),
		};
		cart.add(added);
		trackAddedToCart(added, {lines: [...cart.lines, added], subtotal: cart.subtotal + p.price});

		setAdded(true);
		setTimeout(() => setAdded(false), 1800);
		if (onAdd) onAdd();
	};

	return (
		<div
			className={`nn-card nn-card--${variant} ${isFeatured ? 'nn-card--featured' : ''} ${isCompact ? 'nn-card--compact' : ''} ${isSoldOut ? 'nn-card--sold-out' : ''}`}
		>
			<div className="nn-card__media-wrap">
				<Link href={href} className="nn-card__media-link" tabIndex={-1}>
					{p.image ? (
						<img src={p.image} alt={p.title || p.name} className="nn-card__img" loading="lazy" />
					) : (
						<div className="nn-card__placeholder">
							<span>NORO</span>
						</div>
					)}
				</Link>

				{/* Floating Badges */}
				<div className="nn-card__badges">
					{isSoldOut ? (
						<span className="nn-card__badge nn-card__badge--soldout">Rasprodato</span>
					) : badge ? (
						<span className={`nn-card__badge ${isBundle ? 'nn-card__badge--bundle' : ''}`}>
							{badge}
						</span>
					) : null}
					{p.compareAt && p.compareAt > p.price && !isSoldOut && !badge && (
						<span className="nn-card__badge nn-card__badge--save">
							-{Math.round(((p.compareAt - p.price) / p.compareAt) * 100)}%
						</span>
					)}
				</div>

				{/* Quick Add Actions */}
				{!isSoldOut && (
					<div className="nn-card__quick-actions">
						<button
							className={`nn-card__btn-quick ${added ? 'nn-card__btn-quick--added' : ''}`}
							onClick={handleAddToCart}
							aria-label={`Dodaj ${p.title} u korpu`}
						>
							{added ? (
								<>
									<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
									<span>Dodato</span>
								</>
							) : (
								<>
									<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>
									<span>Dodaj u korpu</span>
								</>
							)}
						</button>
					</div>
				)}

				{/* Mobile Fast Add Floating Pill */}
				{!isSoldOut && (
					<button
						className={`nn-card__mobile-add ${added ? 'nn-card__mobile-add--added' : ''}`}
						onClick={handleAddToCart}
						aria-label={`Dodaj ${p.title} u korpu`}
					>
						{added ? (
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
						) : (
							<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
						)}
					</button>
				)}
			</div>

			<div className="nn-card__content">
				<div className="nn-card__header">
					<Link href={href} className="nn-card__title">
						{p.title || p.name}
					</Link>
					{proposition && !isCompact && (
						<p className="nn-card__proposition">{proposition}</p>
					)}
				</div>

				<div className="nn-card__footer">
					<div className="nn-card__pricing">
						<span className="nn-card__price-current">{money(p.price)}</span>
						{p.compareAt && p.compareAt > p.price && (
							<span className="nn-card__price-compare">{money(p.compareAt)}</span>
						)}
					</div>

					{isFeatured && !isSoldOut && (
						<button className="nn-card__featured-btn" onClick={handleAddToCart}>
							{added ? 'Dodato u korpu' : 'Poruči odmah'}
						</button>
					)}
				</div>
			</div>

			<style jsx>{`
				.nn-card {
					display: flex;
					flex-direction: column;
					position: relative;
					background: var(--nn-surface-card);
					border-radius: var(--nn-radius-lg);
					transition: transform var(--nn-transition-base), box-shadow var(--nn-transition-base);
					height: 100%;
				}

				.nn-card:hover {
					transform: translateY(-3px);
				}

				.nn-card__media-wrap {
					position: relative;
					aspect-ratio: 4 / 5;
					border-radius: var(--nn-radius-lg);
					overflow: hidden;
					background: var(--nn-surface-elevated);
					box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.04);
				}

				.nn-card--compact .nn-card__media-wrap {
					aspect-ratio: 1 / 1;
				}

				.nn-card__media-link {
					display: block;
					width: 100%;
					height: 100%;
					overflow: hidden;
				}

				.nn-card__img {
					width: 100%;
					height: 100%;
					object-fit: cover;
					object-position: center;
					transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1);
				}

				.nn-card:hover .nn-card__img {
					transform: scale(1.04);
				}

				.nn-card__placeholder {
					width: 100%;
					height: 100%;
					display: flex;
					align-items: center;
					justify-content: center;
					color: var(--nn-text-muted);
					font-family: var(--nn-font-display);
					font-size: 1.5rem;
					font-weight: 700;
					letter-spacing: 0.05em;
					background: var(--nn-surface-muted);
				}

				/* Badges */
				.nn-card__badges {
					position: absolute;
					top: 12px;
					left: 12px;
					display: flex;
					flex-direction: column;
					gap: 6px;
					z-index: 2;
					pointer-events: none;
				}

				.nn-card__badge {
					display: inline-flex;
					align-items: center;
					padding: 4px 10px;
					background: rgba(18, 18, 18, 0.85);
					backdrop-filter: blur(8px);
					color: var(--nn-text-inverse);
					font-family: var(--nn-font-body);
					font-size: 0.6875rem;
					font-weight: 700;
					letter-spacing: 0.05em;
					text-transform: uppercase;
					border-radius: var(--nn-radius-full);
				}

				.nn-card__badge--bundle {
					background: var(--nn-brand-purple);
				}

				.nn-card__badge--save {
					background: var(--nn-success);
				}

				.nn-card__badge--soldout {
					background: #64748b;
				}

				/* Desktop Quick Actions */
				.nn-card__quick-actions {
					position: absolute;
					bottom: 12px;
					left: 12px;
					right: 12px;
					z-index: 3;
					opacity: 0;
					transform: translateY(8px);
					transition: opacity 0.25s ease, transform 0.25s ease;
				}

				.nn-card:hover .nn-card__quick-actions {
					opacity: 1;
					transform: translateY(0);
				}

				.nn-card__btn-quick {
					width: 100%;
					display: flex;
					align-items: center;
					justify-content: center;
					gap: 8px;
					padding: 10px 16px;
					background: rgba(18, 18, 18, 0.92);
					backdrop-filter: blur(12px);
					color: #ffffff;
					border: 1px solid rgba(255, 255, 255, 0.15);
					border-radius: var(--nn-radius-full);
					font-family: var(--nn-font-body);
					font-size: 0.8125rem;
					font-weight: 700;
					letter-spacing: 0.02em;
					cursor: pointer;
					box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
					transition: background 0.2s, transform 0.15s;
				}

				.nn-card__btn-quick:hover {
					background: #000000;
					transform: scale(1.02);
				}

				.nn-card__btn-quick--added {
					background: var(--nn-success) !important;
					border-color: var(--nn-success);
				}

				/* Mobile Add Button */
				.nn-card__mobile-add {
					display: none;
					position: absolute;
					bottom: 10px;
					right: 10px;
					width: 36px;
					height: 36px;
					border-radius: 50%;
					background: rgba(18, 18, 18, 0.9);
					backdrop-filter: blur(6px);
					color: #ffffff;
					border: none;
					align-items: center;
					justify-content: center;
					cursor: pointer;
					z-index: 3;
					box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
					transition: transform 0.15s, background 0.2s;
				}

				.nn-card__mobile-add:active {
					transform: scale(0.92);
				}

				.nn-card__mobile-add--added {
					background: var(--nn-success);
				}

				/* Content Section */
				.nn-card__content {
					display: flex;
					flex-direction: column;
					justify-content: space-between;
					flex: 1;
					padding: 14px 4px 6px;
				}

				.nn-card__header {
					display: flex;
					flex-direction: column;
					gap: 4px;
				}

				.nn-card__title {
					font-family: var(--nn-font-display);
					font-size: 1.125rem;
					font-weight: 700;
					letter-spacing: -0.02em;
					line-height: 1.25;
					color: var(--nn-text-primary);
					text-decoration: none;
					transition: color 0.15s;
				}

				.nn-card__title:hover {
					color: var(--nn-brand-primary);
				}

				.nn-card__proposition {
					font-size: 0.8125rem;
					line-height: 1.4;
					color: var(--nn-text-secondary);
					margin: 0;
					display: -webkit-box;
					-webkit-line-clamp: 2;
					-webkit-box-orient: vertical;
					overflow: hidden;
				}

				.nn-card__footer {
					display: flex;
					align-items: baseline;
					justify-content: space-between;
					margin-top: 10px;
					padding-top: 6px;
				}

				.nn-card__pricing {
					display: flex;
					align-items: baseline;
					gap: 8px;
				}

				.nn-card__price-current {
					font-family: var(--nn-font-body);
					font-size: 1rem;
					font-weight: 700;
					letter-spacing: -0.01em;
					color: var(--nn-text-primary);
				}

				.nn-card__price-compare {
					font-size: 0.875rem;
					font-weight: 500;
					color: var(--nn-text-muted);
					text-decoration: line-through;
				}

				.nn-card__featured-btn {
					padding: 8px 16px;
					background: var(--nn-brand-gradient);
					color: #ffffff;
					border: none;
					border-radius: var(--nn-radius-full);
					font-size: 0.8125rem;
					font-weight: 700;
					cursor: pointer;
				}

				/* Sold Out State */
				.nn-card--sold-out .nn-card__img {
					filter: grayscale(0.6) opacity(0.8);
				}
				.nn-card--sold-out .nn-card__price-current {
					color: var(--nn-text-muted);
				}

				/* Responsive */
				@media (max-width: 900px) {
					.nn-card__quick-actions {
						display: none;
					}
					.nn-card__mobile-add {
						display: flex;
					}
					.nn-card__content {
						padding: 10px 2px 4px;
					}
					.nn-card__title {
						font-size: 0.9375rem;
					}
					.nn-card__proposition {
						font-size: 0.75rem;
						-webkit-line-clamp: 1;
					}
					.nn-card__price-current {
						font-size: 0.875rem;
					}
					.nn-card__price-compare {
						font-size: 0.75rem;
					}
				}
			`}</style>
		</div>
	);
}
