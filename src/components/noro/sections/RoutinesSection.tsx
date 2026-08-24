'use client';

import Link from 'next/link';
import {useState} from 'react';
import {useCart} from '@/lib/cart';
import {trackAddedToCart} from '@/lib/shopTrack';

const ROUTINES = [
	{
		id: 'sleep',
		badge: '01. NOĆNI RITUAL',
		title: 'Duboki San & Regeneracija',
		desc: 'Otvoreni disajni putevi i zatvorena usta tokom noći omogućavaju telu da uđe u duboku REM fazu, eliminišu jutarnji umor i prirodno zaustavljaju hrkanje.',
		image: '/images/shop/pdp-sleep-bundle/sleep-bundle-hero.jpg',
		products: [
			{handle: 'noro-trakice-za-disanje', name: 'Noro Trakice za Nos', img: '/images/shop/home/noro-trakice-product-image.jpg', price: 1990},
			{handle: 'noro-mouth-tape', name: 'Noro Mouth Tape', img: '/images/shop/home/noro-mouth-tape-product-image.jpg', price: 1990},
		],
		bundle: {
			handle: 'noro-sleep-bundle',
			name: 'Noro Sleep Bundle',
			price: 2690,
			compareAt: 5000,
			saving: 'UŠTEDI 46%',
			img: '/images/shop/home/sleep-bundle.jpg',
		},
	},
	{
		id: 'focus',
		badge: '02. DNEVNI RITUAL',
		title: 'Instant Fokus & Produktivnost',
		desc: 'Kombinacija nazalnog protoka kiseonika i biljnih ekstrakata japanske mente u kapima donosi trenutnu svežinu i bistrinu uma u roku od 3 sekunde.',
		image: '/images/shop/pdp-fokus-bundle/noro-fokus-bundle.jpg',
		products: [
			{handle: 'noro-drops', name: 'Noro Drops Kapi', img: '/images/shop/home/noro-drops-slika_38b23d96-33ae-42de-8043-fc0183cbeea9.jpg', price: 1990},
			{handle: 'noro-trakice-za-disanje', name: 'Noro Trakice', img: '/images/shop/home/noro-trakice-product-image.jpg', price: 1990},
		],
		bundle: {
			handle: 'noro-fokus-bundle',
			name: 'Noro Fokus Bundle',
			price: 3490,
			compareAt: 5500,
			saving: 'UŠTEDI 36%',
			img: '/images/shop/home/noro-fokus.jpg',
		},
	},
	{
		id: 'performance',
		badge: '03. SPORT & TRENING',
		title: 'Kiseonik & Maksimalne Performanse',
		desc: 'Kada nos funkcioniše punim kapacitetom, telo dobija do 80% više kiseonika. Smanjuje se puls pod naporom i ubrzava oporavak mišića između serija.',
		image: '/images/shop/home/noro-hero-final.jpg',
		products: [
			{handle: 'noro-trakice-za-disanje', name: 'Noro Trakice za Nos', img: '/images/shop/home/noro-trakice-product-image.jpg', price: 1990},
		],
		bundle: {
			handle: 'noro-ultimate-focus-bundle',
			name: 'Ultra Focus Bundle',
			price: 4590,
			compareAt: null,
			saving: 'KOMPLETAN SET',
			img: '/images/shop/home/bundle1.jpg',
		},
	},
];

export default function RoutinesSection() {
	const [activeIdx, setActiveIdx] = useState(0);
	const active = ROUTINES[activeIdx];
	const cart = useCart();

	const addBundle = (b: any) => {
		const added = {
			handle: b.handle,
			title: b.name,
			image: b.img,
			variantId: null,
			variantName: null,
			qty: 1,
			quoted: b.price,
			compareAt: b.compareAt,
			type: 'bundle',
		};
		cart.add(added);
		trackAddedToCart(added, {lines: [...cart.lines, added], subtotal: cart.subtotal + b.price});
	};

	return (
		<section className="nn-routines" id="rutine">
			<div className="nn-routines__container">
				<div className="nn-routines__header">
					<span className="nn-routines__eyebrow">EKOSISTEM RITUALA</span>
					<h2 className="nn-routines__title">Izaberi ritual prema svojim potrebama</h2>
					<p className="nn-routines__sub">
						Noro proizvodi nisu samo pojedinačni artikli — oni su pažljivo usklađeni elementi tvog svakodnevnog funkcionisanja.
					</p>
				</div>

				{/* Routine Selector Tabs */}
				<div className="nn-routines__tabs">
					{ROUTINES.map((r, idx) => (
						<button
							key={r.id}
							className={`nn-routines__tab ${idx === activeIdx ? 'nn-routines__tab--active' : ''}`}
							onClick={() => setActiveIdx(idx)}
						>
							<span className="nn-routines__tab-badge">{r.badge}</span>
							<span className="nn-routines__tab-title">{r.title}</span>
						</button>
					))}
				</div>

				{/* Active Routine Showcase */}
				<div className="nn-routines__showcase">
					<div className="nn-routines__media">
						<img src={active.image} alt={active.title} className="nn-routines__img" loading="lazy" />
						<div className="nn-routines__media-overlay">
							<span className="nn-routines__media-badge">{active.badge}</span>
						</div>
					</div>

					<div className="nn-routines__details">
						<h3 className="nn-routines__active-title">{active.title}</h3>
						<p className="nn-routines__active-desc">{active.desc}</p>

						<div className="nn-routines__products-box">
							<span className="nn-routines__box-label">SADRŽANI PROIZVODI U OVOM RITUALU</span>
							<div className="nn-routines__mini-grid">
								{active.products.map(p => (
									<Link key={p.handle} href={`/collections/shop/products/${p.handle}`} className="nn-routines__mini-card">
										<img src={p.img} alt={p.name} />
										<div>
											<strong>{p.name}</strong>
											<span>{p.price.toLocaleString('sr-RS')} RSD</span>
										</div>
									</Link>
								))}
							</div>
						</div>

						{/* Recommended Bundle Box */}
						<div className="nn-routines__bundle-offer">
							<div className="nn-routines__bundle-info">
								<div className="nn-routines__bundle-badge">{active.bundle.saving}</div>
								<h4>{active.bundle.name}</h4>
								<div className="nn-routines__bundle-price">
									<span className="nn-routines__price-now">{active.bundle.price.toLocaleString('sr-RS')} RSD</span>
									{active.bundle.compareAt && (
										<span className="nn-routines__price-was">{active.bundle.compareAt.toLocaleString('sr-RS')} RSD</span>
									)}
								</div>
							</div>
							<div className="nn-routines__bundle-actions">
								<button className="nn-routines__btn-add" onClick={() => addBundle(active.bundle)}>
									Dodaj Paket u Korpu
								</button>
								<Link href={`/collections/shop/products/${active.bundle.handle}`} className="nn-routines__link-view">
									Pogledaj detalje →
								</Link>
							</div>
						</div>
					</div>
				</div>
			</div>

			<style jsx>{`
				.nn-routines {
					background: var(--nn-surface-dark);
					color: #ffffff;
					padding: var(--nn-space-20) var(--nn-gutter-desktop);
					position: relative;
					overflow: hidden;
				}

				.nn-routines__container {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
				}

				.nn-routines__header {
					text-align: center;
					max-width: 680px;
					margin: 0 auto var(--nn-space-12);
				}

				.nn-routines__eyebrow {
					font-size: 0.8125rem;
					font-weight: 800;
					letter-spacing: 0.1em;
					text-transform: uppercase;
					color: var(--nn-brand-primary);
					display: block;
					margin-bottom: 8px;
				}

				.nn-routines__title {
					font-family: var(--nn-font-display);
					font-size: 2.75rem;
					font-weight: 800;
					letter-spacing: -0.03em;
					line-height: 1.1;
					color: #ffffff;
					margin: 0 0 14px;
				}

				.nn-routines__sub {
					font-size: 1.0625rem;
					line-height: 1.6;
					color: rgba(255, 255, 255, 0.75);
					margin: 0;
				}

				.nn-routines__tabs {
					display: grid;
					grid-template-columns: repeat(3, 1fr);
					gap: 16px;
					margin-bottom: var(--nn-space-10);
				}

				.nn-routines__tab {
					background: rgba(255, 255, 255, 0.05);
					border: 1px solid rgba(255, 255, 255, 0.1);
					border-radius: var(--nn-radius-lg);
					padding: 20px 24px;
					text-align: left;
					cursor: pointer;
					display: flex;
					flex-direction: column;
					gap: 6px;
					transition: all var(--nn-transition-fast);

					&:hover {
						background: rgba(255, 255, 255, 0.08);
						border-color: rgba(255, 255, 255, 0.25);
					}

					&--active {
						background: rgba(255, 255, 255, 0.12);
						border-color: var(--nn-brand-primary);
						box-shadow: 0 0 0 1px var(--nn-brand-primary);
					}
				}

				.nn-routines__tab-badge {
					font-size: 0.75rem;
					font-weight: 700;
					letter-spacing: 0.06em;
					color: var(--nn-brand-primary);
					text-transform: uppercase;
				}

				.nn-routines__tab-title {
					font-family: var(--nn-font-display);
					font-size: 1.125rem;
					font-weight: 700;
					color: #ffffff;
				}

				.nn-routines__showcase {
					display: grid;
					grid-template-columns: 1.1fr 1fr;
					gap: 48px;
					background: rgba(255, 255, 255, 0.03);
					border: 1px solid rgba(255, 255, 255, 0.08);
					border-radius: var(--nn-radius-2xl);
					padding: 40px;
					align-items: center;
				}

				.nn-routines__media {
					position: relative;
					aspect-ratio: 16 / 11;
					border-radius: var(--nn-radius-xl);
					overflow: hidden;
					background: #1a1d24;
				}

				.nn-routines__img {
					width: 100%;
					height: 100%;
					object-fit: cover;
				}

				.nn-routines__media-overlay {
					position: absolute;
					top: 16px;
					left: 16px;
				}

				.nn-routines__media-badge {
					padding: 6px 14px;
					background: rgba(0, 0, 0, 0.7);
					backdrop-filter: blur(8px);
					border-radius: var(--nn-radius-full);
					font-size: 0.75rem;
					font-weight: 700;
					letter-spacing: 0.06em;
					color: #ffffff;
				}

				.nn-routines__details {
					display: flex;
					flex-direction: column;
					gap: 20px;
				}

				.nn-routines__active-title {
					font-family: var(--nn-font-display);
					font-size: 2rem;
					font-weight: 800;
					letter-spacing: -0.02em;
					color: #ffffff;
					margin: 0;
				}

				.nn-routines__active-desc {
					font-size: 1rem;
					line-height: 1.6;
					color: rgba(255, 255, 255, 0.8);
					margin: 0;
				}

				.nn-routines__products-box {
					background: rgba(255, 255, 255, 0.04);
					border: 1px solid rgba(255, 255, 255, 0.08);
					border-radius: var(--nn-radius-lg);
					padding: 16px 20px;
				}

				.nn-routines__box-label {
					font-size: 0.6875rem;
					font-weight: 700;
					letter-spacing: 0.06em;
					color: rgba(255, 255, 255, 0.6);
					display: block;
					margin-bottom: 12px;
				}

				.nn-routines__mini-grid {
					display: flex;
					gap: 16px;
					flex-wrap: wrap;
				}

				.nn-routines__mini-card {
					display: flex;
					align-items: center;
					gap: 12px;
					background: rgba(255, 255, 255, 0.06);
					padding: 8px 14px 8px 8px;
					border-radius: var(--nn-radius-md);
					text-decoration: none;
					transition: background 0.15s;

					&:hover {
						background: rgba(255, 255, 255, 0.12);
					}

					img {
						width: 44px;
						height: 44px;
						border-radius: var(--nn-radius-sm);
						object-fit: cover;
					}

					div {
						display: flex;
						flex-direction: column;
					}

					strong {
						font-size: 0.875rem;
						color: #ffffff;
					}

					span {
						font-size: 0.75rem;
						color: rgba(255, 255, 255, 0.6);
					}
				}

				.nn-routines__bundle-offer {
					background: linear-gradient(135deg, rgba(0, 98, 154, 0.2) 0%, rgba(127, 63, 152, 0.2) 100%);
					border: 1px solid rgba(255, 255, 255, 0.15);
					border-radius: var(--nn-radius-xl);
					padding: 24px;
					display: flex;
					align-items: center;
					justify-content: space-between;
					gap: 20px;
				}

				.nn-routines__bundle-badge {
					display: inline-block;
					padding: 3px 10px;
					background: var(--nn-brand-purple);
					color: #ffffff;
					font-size: 0.6875rem;
					font-weight: 800;
					border-radius: var(--nn-radius-full);
					margin-bottom: 6px;
				}

				.nn-routines__bundle-info h4 {
					font-family: var(--nn-font-display);
					font-size: 1.25rem;
					font-weight: 700;
					color: #ffffff;
					margin: 0 0 6px;
				}

				.nn-routines__bundle-price {
					display: flex;
					align-items: baseline;
					gap: 8px;
				}

				.nn-routines__price-now {
					font-size: 1.125rem;
					font-weight: 800;
					color: #ffffff;
				}

				.nn-routines__price-was {
					font-size: 0.875rem;
					color: rgba(255, 255, 255, 0.5);
					text-decoration: line-through;
				}

				.nn-routines__bundle-actions {
					display: flex;
					flex-direction: column;
					align-items: flex-end;
					gap: 8px;
				}

				.nn-routines__btn-add {
					padding: 12px 24px;
					background: #ffffff;
					color: #0f1115;
					border: none;
					border-radius: var(--nn-radius-full);
					font-weight: 700;
					font-size: 0.875rem;
					cursor: pointer;
					white-space: nowrap;
					transition: transform 0.15s, filter 0.15s;

					&:hover {
						transform: translateY(-1px);
						filter: brightness(0.95);
					}
				}

				.nn-routines__link-view {
					font-size: 0.8125rem;
					color: rgba(255, 255, 255, 0.8);
					text-decoration: underline;

					&:hover {
						color: #ffffff;
					}
				}

				@media (max-width: 1024px) {
					.nn-routines__showcase {
						grid-template-columns: 1fr;
						gap: 32px;
						padding: 24px;
					}
					.nn-routines__tabs {
						grid-template-columns: 1fr;
					}
				}

				@media (max-width: 768px) {
					.nn-routines {
						padding: var(--nn-space-12) var(--nn-gutter-mobile);
					}
					.nn-routines__title {
						font-size: 1.875rem;
					}
					.nn-routines__showcase {
						padding: 16px;
					}
					.nn-routines__bundle-offer {
						flex-direction: column;
						align-items: flex-start;
					}
					.nn-routines__bundle-actions {
						width: 100%;
						align-items: stretch;
					}
					.nn-routines__btn-add {
						width: 100%;
						text-align: center;
					}
					.nn-routines__link-view {
						text-align: center;
					}
				}
			`}</style>
		</section>
	);
}
