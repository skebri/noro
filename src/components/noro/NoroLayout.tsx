'use client';

// Shared Noro storefront frame (custom code, independent of Shopify/GemPages).
// Header (announcement + nav + cart) and purple footer, 1:1 with noro.rs.
// Announce/nav/footer texts come from CRM resolve (`content_global`, shop_content
// 'global' JSON) via useShop(); the constants below are static fallbacks (= seed
// values) so a CRM outage never takes the frame down.
// Marketing pixels (per-market CRM config) + UTM capture mount here so every
// shop page tracks without per-page wiring.
import Link from 'next/link';
import {useState} from 'react';
import {useCart} from '@/lib/cart';
import {useShop} from '@/lib/useShop';
import ShopTracking from '@/components/shop/ShopTracking';
import ShopFonts from '@/components/shop/ShopFonts';
import NoroCartDrawer from './NoroCartDrawer';

// Served locally rather than hotlinked from the Shopify CDN: the header must not depend on
// the platform this storefront replaces staying online.
const LOGO = '/images/shop/global/noro-logo-boje.svg';

/**
 * CRM-supplied navigation and footer links are rendered as `href`s. A link is content an
 * operator edits, not code, so it gets the same treatment as CMS HTML: only same-site paths
 * and http(s)/mailto/tel destinations pass; anything else (a `javascript:` URL, a `data:` URL)
 * falls back to the homepage rather than becoming click-to-execute markup in the site chrome.
 */
export function safeHref(href: unknown, fallback = '/'): string {
	if (typeof href !== 'string') return fallback;
	const v = href.trim();
	if (!v) return fallback;
	if (v.startsWith('/') && !v.startsWith('//')) return v;
	if (v.startsWith('#')) return v;
	return /^(https?:\/\/|mailto:|tel:)/i.test(v) ? v : fallback;
}
const FOOT_LOGO = '/images/shop/global/noro-logo-beli.svg';
const PAYMENTS_IMG = '/images/shop/global/payments.svg';
const ANNOUNCE = 'NAUČNO DOKAZANO | #1 PO KVALITETU';

const NAV = [
	{label: 'Proizvodi', href: '/collections/shop'},
	{label: 'Naša Priča', href: '/pages/nasa-prica-noro'},
	{label: 'Lokacije', href: '/pages/noro-lokacije'},
	{label: 'Prati Pošiljku', href: '/pages/prati-svoju-noro-posiljku'},
	{label: 'Kontakt', href: '/pages/kontakt'},
];

type FootLink = {label: string; href: string; mobileOnly?: boolean};
type FootCol = {title: string; links: FootLink[]};

const FOOT_COLS: FootCol[] = [
	{
		title: 'Shop',
		links: [
			{label: 'Shop stranica', href: '/collections/shop'},
			{label: 'Trakice za nos', href: '/collections/shop/products/noro-trakice-za-disanje'},
			{label: 'Trakice za usta', href: '/collections/shop/products/noro-mouth-tape'},
			{label: 'Noro drops', href: '/collections/shop/products/noro-drops', mobileOnly: true},
			{label: 'Earplugs čepići za uši', href: '/collections/shop/products/noro-earplugs'},
		],
	},
	{
		title: 'Bitni Linkovi',
		links: [
			{label: 'Početna stranica', href: '/'},
			{label: 'Kontakt - Podrška', href: '/pages/kontakt'},
			{label: 'Noro priča', href: '/pages/nasa-prica-noro'},
			{label: 'Prati svoju pošiljku', href: '/pages/prati-svoju-noro-posiljku'},
			{label: 'Maloprodajni objekti', href: '/pages/noro-lokacije'},
			{label: 'Blog', href: '/blogs/noro-blog'},
		],
	},
	{
		title: 'Legal Stranice',
		links: [
			{label: 'Uslovi poslovanja', href: '/pages/uslovi-poslovanja'},
			{label: 'Politika dostave', href: '/pages/politika-dostave'},
			{label: 'Politika privatnosti', href: '/pages/politika-privatnosti'},
			{label: 'Politika otkazivanja porudžbine', href: '/pages/politika-otkazivanja-porudzbine'},
			{label: 'Povrat i refundacije', href: '/pages/povrat-i-refundacije'},
			{label: 'Politika pretplate', href: '/pages/politika-pretplate'},
		],
	},
];

const SOCIAL_ICONS: Record<string, string> = {
	instagram: 'M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.26.07 1.64.07 4.83s0 3.57-.07 4.83c-.05 1.17-.25 1.8-.41 2.23a3.7 3.7 0 0 1-.9 1.38 3.7 3.7 0 0 1-1.38.9c-.42.16-1.06.36-2.23.41-1.26.06-1.64.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.2 15.57 2.2 15.19 2.2 12s0-3.57.07-4.83c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.44 2.2 8.82 2.2 12 2.2Zm0 1.62c-3.14 0-3.5.01-4.74.07-.9.04-1.38.19-1.7.32-.43.16-.74.36-1.06.68-.32.32-.52.63-.68 1.06-.13.32-.28.8-.32 1.7-.06 1.24-.07 1.6-.07 4.74s.01 3.5.07 4.74c.04.9.19 1.38.32 1.7.16.43.36.74.68 1.06.32.32.63.52 1.06.68.32.13.8.28 1.7.32 1.24.06 1.6.07 4.74.07s3.5-.01 4.74-.07c.9-.04 1.38-.19 1.7-.32.43-.16.74-.36 1.06-.68.32-.32.52-.63.68-1.06.13-.32.28-.8.32-1.7.06-1.24.07-1.6.07-4.74s-.01-3.5-.07-4.74c-.04-.9-.19-1.38-.32-1.7a2.85 2.85 0 0 0-.68-1.06 2.85 2.85 0 0 0-1.06-.68c-.32-.13-.8-.28-1.7-.32-1.24-.06-1.6-.07-4.74-.07Zm0 2.76a5.42 5.42 0 1 1 0 10.84 5.42 5.42 0 0 1 0-10.84Zm0 1.62a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Zm5.6-2.9a1.27 1.27 0 1 1 0 2.54 1.27 1.27 0 0 1 0-2.54Z',
	tiktok: 'M16.5 2h-2.7v13.1a2.6 2.6 0 1 1-2.6-2.6c.2 0 .4 0 .6.06V9.8a5.5 5.5 0 1 0 4.7 5.45V8.3a6.3 6.3 0 0 0 3.7 1.18V6.78a3.6 3.6 0 0 1-3.7-3.5V2Z',
	youtube: 'M21.6 7.2a2.5 2.5 0 0 0-1.76-1.77C18.27 5 12 5 12 5s-6.27 0-7.84.43A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.76 1.77C5.73 19 12 19 12 19s6.27 0 7.84-.43a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8ZM10 15V9l5.2 3-5.2 3Z',
};
const SOCIALS = [
	{network: 'Instagram', href: 'https://www.instagram.com/noro.rs'},
	{network: 'TikTok', href: 'https://www.tiktok.com/@noro.rs'},
	{network: 'YouTube', href: 'https://www.youtube.com/@Noro.trakice'},
];

export default function NoroLayout({children}: {children: React.ReactNode}) {
	const [menu, setMenu] = useState(false);
	const [acc, setAcc] = useState<string | null>(null);
	const cart = useCart();
	const shop = useShop();
	const count = cart.count;

	const g = shop?.content_global;
	const announce = g?.announce || ANNOUNCE;
	const nav = g?.nav?.length ? g.nav : NAV;
	const foot = g?.footer;
	const cols: FootCol[] = foot?.columns?.length ? foot.columns : FOOT_COLS;
	const socials = foot?.socials?.length ? foot.socials : SOCIALS;
	const footLogo = foot?.logo || FOOT_LOGO;
	const payImg = foot?.payments_img || PAYMENTS_IMG;
	const emailLabel = foot?.email_label || 'Email za Podršku i Pomoć:';
	const email = foot?.email || 'podrska@noro.rs';
	const pib = foot?.pib || 'PIB: 114925416';
	const hoursLabel = foot?.hours_label || 'Radno vreme:';
	const hours = foot?.hours || 'Ponedeljak do Petka od 09 do 18h';
	const companyDesktop = foot?.company_desktop || 'Noro d.o.o';
	const companyMobile = foot?.company_mobile || 'Noro d.o.o. Beograd';
	const copyright = foot?.copyright || '© 2026 Noro.';

	return (
		<div className="noro">
			<a className="noro-skip" href="#main">Pređi na sadržaj</a>
			<ShopFonts />
			<ShopTracking tracking={shop?.tracking} />

			{/* Announcement Bar */}
			<div className="noro-announce">
				<div className="noro-announce__inner">
					<span>{announce}</span>
				</div>
			</div>

			{/* Sticky Header */}
			<header className="noro-header">
				<button type="button" className="noro-burger" aria-label="Otvori meni" aria-expanded={menu} aria-controls="noro-mobile-menu" onClick={() => setMenu(true)}>
					<span /><span />
				</button>
				<Link href="/" className="noro-logo">
					<img src={LOGO} alt="Noro Srbija" />
				</Link>
				<nav className="noro-nav">
					{nav.map(n => (
						<Link key={n.href + n.label} href={safeHref(n.href)} className="noro-nav__item">
							{n.label}
						</Link>
					))}
				</nav>
				<button type="button" className="noro-cart" aria-label={count > 0 ? `Korpa, ${count} ${count === 1 ? 'proizvod' : 'proizvoda'}` : 'Korpa, prazna'} onClick={() => cart.setOpen(true)}>
					<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
						<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
						<path d="M3 6h18" />
						<path d="M16 10a4 4 0 0 1-8 0" />
					</svg>
					{count > 0 && <span className="noro-cart-badge" aria-hidden="true">{count}</span>}
				</button>
			</header>

			{/* Mobile Drawer */}
			<div id="noro-mobile-menu" className={`noro-drawer ${menu ? 'on' : ''}`} aria-hidden={!menu} inert={!menu} role="dialog" aria-modal={menu} aria-label="Meni">
				<div className="noro-drawer__head">
					<span className="noro-drawer__logo">NORO</span>
					<button type="button" className="noro-drawer-x" aria-label="Zatvori meni" onClick={() => setMenu(false)}>✕</button>
				</div>
				<nav className="noro-drawer__nav">
					{nav.map(n => (
						<Link key={n.href + n.label} href={safeHref(n.href)} onClick={() => setMenu(false)}>
							{n.label}
						</Link>
					))}
				</nav>
			</div>
			{menu && <div className="noro-ov" onClick={() => setMenu(false)} />}

			<main className="noro-main" id="main">{children}</main>

			{/* Footer */}
			<footer className="noro-footer">
				<div className="noro-footer-grid">
					<div className="noro-foot-brand">
						<img src={footLogo} alt="Noro" className="noro-foot-logo" />
						<div className="noro-socials">
							{socials.map(s => {
								const d = SOCIAL_ICONS[(s.network || '').toLowerCase()];
								return (
									<a key={s.network + s.href} href={safeHref(s.href)} target="_blank" rel="noreferrer" aria-label={s.network}>
										{d ? <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d={d}/></svg> : <span>{(s.network || '?').slice(0, 1)}</span>}
									</a>
								);
							})}
						</div>
						<p className="noro-foot-strong">{emailLabel}</p>
						<a className="noro-foot-mail" href={`mailto:${email}`}>{email}</a>
						<p className="noro-foot-meta">
							<span className="only-desktop">{companyDesktop}</span>
							<span className="only-mobile">{companyMobile}</span>
							<br/>{pib}
						</p>
						<p className="noro-foot-meta">{hoursLabel}<br/>{hours}</p>
					</div>
					{cols.map(col => (
						<div key={col.title} className={`noro-foot-col ${acc === col.title ? 'open' : ''}`}>
							<h4>
								<button type="button" className="noro-acc-btn" aria-expanded={acc === col.title} aria-controls={`foot-${col.title.replace(/\W+/g, '-')}`} onClick={() => setAcc(acc === col.title ? null : col.title)}>
									{col.title}
									<span className="noro-acc-ic" aria-hidden="true">{acc === col.title ? '−' : '+'}</span>
								</button>
							</h4>
							<div className="noro-foot-links" id={`foot-${col.title.replace(/\W+/g, '-')}`}>
								{col.links.map(i => (
									<Link key={i.href + i.label} href={safeHref(i.href)} className={i.mobileOnly ? 'only-mobile' : ''}>
										{i.label}
									</Link>
								))}
							</div>
						</div>
					))}
				</div>
				<div className="noro-pay"><img src={payImg} alt="Načini plaćanja" /></div>
				<div className="noro-footer-bottom">{copyright}</div>
			</footer>

			<NoroCartDrawer />

			<style jsx global>{`
				.noro {
					font-family: var(--nn-font-body);
					color: var(--nn-text-primary);
					background: var(--nn-surface-light);
				}
				.noro button, .noro input, .noro select, .noro textarea {
					font-family: inherit;
				}
				.noro a {
					color: inherit;
					text-decoration: none;
				}
				.noro .sr-only {
					position: absolute;
					width: 1px;
					height: 1px;
					padding: 0;
					margin: -1px;
					overflow: hidden;
					clip: rect(0, 0, 0, 0);
					white-space: nowrap;
					border: 0;
				}
				.noro .only-mobile { display: none; }

				.noro-skip {
					position: absolute;
					left: 10px;
					top: 10px;
					z-index: 100;
					background: #ffffff;
					color: #121212;
					font-weight: 700;
					padding: 10px 16px;
					border-radius: 8px;
					box-shadow: 0 4px 12px rgba(0,0,0,0.15);
					transform: translateY(-300%);
					transition: transform 0.2s;
				}
				.noro-skip:focus { transform: translateY(0); }

				.noro-announce {
					background: var(--nn-brand-primary);
					color: #ffffff;
					text-align: center;
					font-size: 0.8125rem;
					font-weight: 700;
					letter-spacing: 0.08em;
					padding: 10px 20px;
				}

				.noro-header {
					position: sticky;
					top: 0;
					z-index: 50;
					display: flex;
					align-items: center;
					justify-content: space-between;
					padding: 0 var(--nn-gutter-desktop);
					background: rgba(255, 255, 255, 0.95);
					backdrop-filter: blur(12px);
					border-bottom: 1px solid var(--nn-border-subtle);
					height: 68px;
					transition: box-shadow var(--nn-transition-fast);
				}

				.noro-logo img {
					width: 108px;
					height: 28px;
					display: block;
				}

				.noro-nav {
					display: flex;
					align-items: center;
					gap: 32px;
				}

				.noro-nav__item {
					font-size: 0.875rem;
					font-weight: 600;
					letter-spacing: 0.01em;
					color: var(--nn-text-secondary);
					transition: color var(--nn-transition-fast);
					position: relative;
					padding: 8px 0;

					&:hover {
						color: var(--nn-brand-primary);
					}
				}

				.noro-cart {
					position: relative;
					color: var(--nn-text-primary);
					display: flex;
					align-items: center;
					justify-content: center;
					width: 44px;
					height: 44px;
					border-radius: 50%;
					background: none;
					border: 0;
					cursor: pointer;
					transition: background-color var(--nn-transition-fast);

					&:hover {
						background-color: var(--nn-surface-muted);
					}
				}

				.noro-cart-badge {
					position: absolute;
					top: 4px;
					right: 4px;
					background: var(--nn-brand-primary);
					color: #ffffff;
					border-radius: var(--nn-radius-full);
					min-width: 18px;
					height: 18px;
					font-size: 0.6875rem;
					font-weight: 700;
					display: flex;
					align-items: center;
					justify-content: center;
					padding: 0 4px;
				}

				.noro-burger {
					display: none;
					flex-direction: column;
					gap: 6px;
					background: none;
					border: 0;
					cursor: pointer;
					padding: 6px;
				}
				.noro-burger span {
					width: 22px;
					height: 2px;
					background: var(--nn-text-primary);
					border-radius: 2px;
				}

				.noro-ov {
					position: fixed;
					inset: 0;
					background: rgba(15, 17, 21, 0.4);
					backdrop-filter: blur(4px);
					z-index: 60;
				}

				.noro-drawer {
					position: fixed;
					top: 0;
					left: 0;
					height: 100%;
					width: 320px;
					max-width: 85vw;
					background: #ffffff;
					z-index: 61;
					transform: translateX(-100%);
					transition: transform 0.28s cubic-bezier(0.16, 1, 0.3, 1);
					padding: 24px 20px;
					display: flex;
					flex-direction: column;
					box-shadow: 4px 0 24px rgba(0, 0, 0, 0.1);
				}
				.noro-drawer.on { transform: translateX(0); }

				.noro-drawer__head {
					display: flex;
					justify-content: space-between;
					align-items: center;
					padding-bottom: 20px;
					border-bottom: 1px solid var(--nn-border);
				}
				.noro-drawer__logo {
					font-family: var(--nn-font-display);
					font-size: 1.25rem;
					font-weight: 800;
					letter-spacing: -0.02em;
				}
				.noro-drawer-x {
					background: none;
					border: none;
					font-size: 1.25rem;
					cursor: pointer;
					color: var(--nn-text-primary);
				}
				.noro-drawer__nav {
					display: flex;
					flex-direction: column;
					margin-top: 16px;
				}
				.noro-drawer__nav a {
					padding: 16px 0;
					font-family: var(--nn-font-display);
					font-weight: 700;
					font-size: 1.25rem;
					border-bottom: 1px solid var(--nn-border-subtle);
					color: var(--nn-text-primary);
				}

				.noro-main { min-height: 40vh; }

				.noro-footer {
					position: relative;
					background: var(--nn-surface-dark);
					color: #ffffff;
					padding: var(--nn-space-16) var(--nn-gutter-desktop) var(--nn-space-8);
				}
				.noro-footer-grid {
					max-width: var(--nn-content-width-wide);
					margin: 0 auto;
					display: grid;
					grid-template-columns: 1.4fr 1fr 1fr 1fr;
					gap: 48px;
				}
				.noro-foot-logo {
					height: 36px;
					width: auto;
					margin-bottom: 24px;
					display: block;
				}
				.noro-socials {
					display: flex;
					gap: 16px;
					margin-bottom: 24px;
				}
				.noro-socials a {
					width: 36px;
					height: 36px;
					border-radius: 50%;
					background: rgba(255, 255, 255, 0.1);
					color: #ffffff;
					display: flex;
					align-items: center;
					justify-content: center;
					transition: background 0.15s;

					&:hover {
						background: var(--nn-brand-primary);
					}
				}
				.noro-foot-strong, .noro-foot-mail, .noro-foot-meta {
					font-size: 0.875rem;
					line-height: 1.6;
					color: rgba(255, 255, 255, 0.75);
				}
				.noro-foot-strong {
					font-weight: 700;
					color: #ffffff;
					margin: 8px 0 2px;
				}
				.noro a.noro-foot-mail {
					color: var(--nn-brand-primary);
					font-weight: 600;
					text-decoration: underline;
				}
				.noro-foot-col h4 {
					font-family: var(--nn-font-display);
					font-size: 1.0625rem;
					font-weight: 700;
					margin: 0 0 20px;
					color: #ffffff;
				}
				.noro-acc-ic { display: none; }
				.noro-acc-btn {
					all: unset;
					display: flex;
					justify-content: space-between;
					align-items: center;
					width: 100%;
					font: inherit;
					color: inherit;
					cursor: default;
				}
				.noro-acc-btn:focus-visible { outline: 2px solid #fff; outline-offset: 4px; border-radius: 4px; }
				.noro-foot-links {
					display: flex;
					flex-direction: column;
					gap: 12px;
				}
				.noro-foot-col a {
					color: rgba(255, 255, 255, 0.7);
					font-size: 0.875rem;
					transition: color 0.15s;

					&:hover {
						color: #ffffff;
					}
				}
				.noro-pay {
					max-width: var(--nn-content-width-wide);
					margin: 40px auto 0;
					display: flex;
					justify-content: flex-end;
				}
				.noro-pay img {
					height: 28px;
					opacity: 0.85;
				}
				.noro-footer-bottom {
					max-width: var(--nn-content-width-wide);
					margin: 32px auto 0;
					padding-top: 24px;
					border-top: 1px solid rgba(255, 255, 255, 0.1);
					text-align: center;
					font-size: 0.8125rem;
					color: rgba(255, 255, 255, 0.5);
				}

				@media (max-width: 900px) {
					.noro-header {
						padding: 0 var(--nn-gutter-mobile);
						height: 60px;
					}
					.noro-nav { display: none; }
					.noro-burger { display: flex; }
					.noro .only-desktop { display: none; }
					.noro .only-mobile { display: inline; }
					.noro-footer {
						padding: var(--nn-space-10) var(--nn-gutter-mobile) var(--nn-space-6);
					}
					.noro-footer-grid {
						grid-template-columns: 1fr;
						gap: 0;
					}
					.noro-foot-col {
						border-top: 1px solid rgba(255, 255, 255, 0.12);
					}
					.noro-foot-col h4 {
						padding: 0;
						margin: 0;
					}
					.noro-acc-btn { padding: 16px 0; cursor: pointer; }
					.noro-acc-ic { display: inline; }
					.noro-foot-links {
						display: none;
						padding-bottom: 16px;
					}
					.noro-foot-col.open .noro-foot-links {
						display: flex;
					}
					.noro-pay {
						justify-content: center;
						margin-top: 24px;
					}
				}
			`}</style>
		</div>
	);
}
