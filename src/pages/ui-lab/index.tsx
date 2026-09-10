import Image from 'next/image';
import {useState} from 'react';
import Head from 'next/head';
import Link from 'next/link';
import styles from './UiLab.module.scss';
import ProductCard, {ProductCardData} from '@/components/noro/ProductCard';
import {Button} from '@/components/elements/Button';
import ShopFonts from '@/components/shop/ShopFonts';
import HeroOrbitLab from '@/components/noro/HeroOrbitLab';

// REAL Noro products with actual staged assets from public/images/shop/home/
const REAL_NORO_PRODUCTS: ProductCardData[] = [
	{
		handle: 'noro-trakice-za-disanje',
		title: 'Noro Trakice za Nos',
		image: '/images/shop/home/noro-trakice-product-image.jpg',
		price: 1990,
		compareAt: 2490,
		proposition: 'Instant olakšanje disanja i 80% više kiseonika za bolji san i trening',
		badge: '#1 BESTSELLER',
	},
	{
		handle: 'noro-mouth-tape',
		title: 'Noro Mouth Tape',
		image: '/images/shop/home/noro-mouth-tape-product-image.jpg',
		price: 1990,
		compareAt: 2500,
		proposition: 'Kvalitetan san, duboka REM faza i prirodno eliminisanje hrkanja',
		badge: 'TOP IZBOR ZA SAN',
	},
	{
		handle: 'noro-drops',
		title: 'Noro Drops',
		image: '/images/shop/home/noro-drops-slika_38b23d96-33ae-42de-8043-fc0183cbeea9.jpg',
		price: 1990,
		compareAt: 3000,
		proposition: 'Instant fokus, svežina i bistriji um za samo 3 sekunde bez kofeina',
		badge: 'NOVA FORMULA',
	},
	{
		handle: 'noro-earplugs',
		title: 'Noro Ear Plugs',
		image: '/images/shop/home/noro-earplugs-product.png',
		price: 2190,
		compareAt: 2500,
		proposition: 'Premium zaštita sluha (-25dB) i miran san bez ometanja',
		badge: 'PREMIUM ZAŠTITA',
	},
	{
		handle: 'noro-sleep-bundle',
		title: 'Noro Sleep Bundle',
		image: '/images/shop/home/sleep-bundle.jpg',
		price: 2690,
		compareAt: 5000,
		proposition: 'Trakice za Nos + Mouth Tape za celonoćni miran i dubok san',
		badge: 'UŠTEDI 46%',
		isBundle: true,
	},
	{
		handle: 'noro-fokus-bundle',
		title: 'Noro Fokus Bundle',
		image: '/images/shop/home/noro-fokus.jpg',
		price: 3490,
		compareAt: 5500,
		proposition: 'Trakice za Nos + Noro Drops za rad, učenje i visoke performanse',
		badge: 'UŠTEDI 36%',
		isBundle: true,
	},
	{
		handle: 'noro-deep-sleep-bundle',
		title: 'Deep Sleep Bundle',
		image: '/images/shop/home/bundle2.jpg',
		price: 4690,
		compareAt: null,
		proposition: 'Trakice + Mouth Tape + EarPlugs za potpunu regeneraciju tela',
		badge: 'KOMPLETAN SET',
		isBundle: true,
	},
	{
		handle: 'noro-ultimate-focus-bundle',
		title: 'Ultra Focus Bundle',
		image: '/images/shop/home/bundle1.jpg',
		price: 4590,
		compareAt: null,
		proposition: 'Trakice + Mouth Tape + Drops za dan pun fokusa i svežine',
		badge: 'ULTRA PAKET',
		isBundle: true,
	},
];

export default function UiLab() {
	const [activeTab, setActiveTab] = useState<'orbit' | 'foundations' | 'commerce' | 'products' | 'routines' | 'content'>('orbit');

	return (
		<>
			<Head>
				<title>NORO NEXT — UI Lab Design Environment</title>
				<meta name="viewport" content="width=device-width, initial-scale=1.0" />
				{/* Internal design-system reference; never a search result. */}
				<meta name="robots" content="noindex, nofollow" />
			</Head>
			<ShopFonts />

			<div className={styles.uiLab}>
				{/* Top Navigation */}
				<header className={styles.labNav}>
					<div className={styles.labNavHeader}>
						<div className={styles.labBrandGroup}>
							<span className={styles.labLogo}>NORO NEXT</span>
							<span className={styles.labBadge}>Production UI Lab</span>
						</div>
						<div className={styles.labLinks}>
							<Link href="/" className={styles.labStoreLink}>← Povratak na Storefront</Link>
						</div>
					</div>

					<nav className={styles.labTabs}>
						{[
							{id: 'orbit', label: 'HERO ORBIT'},
							{id: 'products', label: '01. PRODUCT CARDS & VARIANTS'},
							{id: 'foundations', label: '02. TOKENS & TYPOGRAPHY'},
							{id: 'commerce', label: '03. PRIMITIVES & BUTTONS'},
							{id: 'routines', label: '04. ROUTINES & ECOSYSTEM'},
						].map(tab => (
							<button
								key={tab.id}
								className={`${styles.tabBtn} ${activeTab === tab.id ? styles.activeTab : ''}`}
								onClick={() => setActiveTab(tab.id as typeof activeTab)}
							>
								{tab.label}
							</button>
						))}
					</nav>
				</header>

				{/* Content Area */}
				<main className={`${styles.labContent} ${activeTab === 'orbit' ? styles.orbitContent : ''}`}>
					{activeTab === 'orbit' && <HeroOrbitLab />}
					{activeTab === 'products' && <ProductsTab />}
					{activeTab === 'foundations' && <FoundationsTab />}
					{activeTab === 'commerce' && <CommerceTab />}
					{activeTab === 'routines' && <RoutinesTab />}
				</main>
			</div>
		</>
	);
}

function ProductsTab() {
	return (
		<div className={styles.tabSection}>
			<div className={styles.sectionHeader}>
				<div>
					<span className={styles.eyebrow}>REAL PRODUCTION COMPONENTS</span>
					<h1 className={styles.sectionTitle}>ProductCard System</h1>
				</div>
				<p className={styles.sectionSub}>
					Prikaz pravih <code>ProductCard.tsx</code> komponenti sa stvarnim Noro slikama, cenama, bedževima i 4:5 portretnim odnosom.
				</p>
			</div>

			{/* 1. Standard Discovery Grid (4 items) */}
			<div className={styles.block}>
				<div className={styles.blockHeader}>
					<h3>1. Standard Discovery Grid (Individual Products)</h3>
					<span className={styles.blockTag}>variant=&quot;standard&quot; (4:5 Ratio)</span>
				</div>
				<div className={styles.productGrid}>
					{REAL_NORO_PRODUCTS.slice(0, 4).map(product => (
						<ProductCard key={product.handle} p={product} variant="standard" />
					))}
				</div>
			</div>

			{/* 2. Bundles Discovery Grid */}
			<div className={styles.block}>
				<div className={styles.blockHeader}>
					<h3>2. Bundle System (Curated Routine Sets)</h3>
					<span className={styles.blockTag}>variant=&quot;bundle&quot; (Value Stack)</span>
				</div>
				<div className={styles.productGrid}>
					{REAL_NORO_PRODUCTS.slice(4, 8).map(product => (
						<ProductCard key={product.handle} p={product} variant="bundle" />
					))}
				</div>
			</div>

			{/* 3. Featured & Sold Out Variants */}
			<div className={styles.block}>
				<div className={styles.blockHeader}>
					<h3>3. Featured Spotlight &amp; Sold-Out State</h3>
					<span className={styles.blockTag}>Spotlight &amp; Inventory States</span>
				</div>
				<div className={styles.featuredGrid}>
					<div className={styles.featuredItem}>
						<span className={styles.subLabel}>Featured Spotlight Variant</span>
						<ProductCard p={REAL_NORO_PRODUCTS[0]} variant="featured" />
					</div>
					<div className={styles.featuredItem}>
						<span className={styles.subLabel}>Sold Out / Unavailable State</span>
						<ProductCard p={{...REAL_NORO_PRODUCTS[2], soldOut: true}} variant="soldOut" />
					</div>
				</div>
			</div>

			{/* 4. Compact Rail Variant */}
			<div className={styles.block}>
				<div className={styles.blockHeader}>
					<h3>4. Compact Variant (For Horizontal Rails &amp; Drawers)</h3>
					<span className={styles.blockTag}>variant=&quot;compact&quot; (1:1 Ratio)</span>
				</div>
				<div className={styles.compactGrid}>
					{REAL_NORO_PRODUCTS.slice(0, 4).map(product => (
						<div key={product.handle} style={{width: 220, flexShrink: 0}}>
							<ProductCard p={product} variant="compact" />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

function FoundationsTab() {
	return (
		<div className={styles.tabSection}>
			<div className={styles.sectionHeader}>
				<div>
					<span className={styles.eyebrow}>FOUNDATIONS &amp; DESIGN TOKENS</span>
					<h1 className={styles.sectionTitle}>Color &amp; Typography System</h1>
				</div>
				<p className={styles.sectionSub}>
					NORO NEXT paleta boja i hijerarhija tipografije (Bricolage Grotesque + Inter).
				</p>
			</div>

			<div className={styles.block}>
				<h3>Brand &amp; Surface Palette</h3>
				<div className={styles.colorGrid}>
					<div className={styles.colorCard} style={{background: 'var(--nn-brand-primary)', color: '#fff'}}>
						<strong>Brand Primary</strong>
						<span>#00629A</span>
					</div>
					<div className={styles.colorCard} style={{background: 'var(--nn-brand-purple)', color: '#fff'}}>
						<strong>Brand Purple</strong>
						<span>#7F3F98</span>
					</div>
					<div className={styles.colorCard} style={{background: 'var(--nn-surface-dark)', color: '#fff'}}>
						<strong>Surface Dark</strong>
						<span>#0F1115</span>
					</div>
					<div className={styles.colorCard} style={{background: 'var(--nn-surface-elevated)', color: '#121212', border: '1px solid var(--nn-border)'}}>
						<strong>Surface Warm</strong>
						<span>#FBFAF9</span>
					</div>
					<div className={styles.colorCard} style={{background: 'var(--nn-surface-muted)', color: '#121212'}}>
						<strong>Surface Muted</strong>
						<span>#F4F4F6</span>
					</div>
					<div className={styles.colorCard} style={{background: 'var(--nn-text-primary)', color: '#fff'}}>
						<strong>Text Primary</strong>
						<span>#121212</span>
					</div>
				</div>
			</div>

			<div className={styles.block}>
				<h3>Typography Hierarchy (Serbian Latin Test)</h3>
				<div className={styles.typeStack}>
					<div className={styles.typeItem}>
						<span className={styles.typeMeta}>Display XL (88px)</span>
						<h1 className={styles.typeDisplayXl}>Diši bolje. Spavaj dublje. Živi punim plućima.</h1>
					</div>
					<div className={styles.typeItem}>
						<span className={styles.typeMeta}>Display L (64px)</span>
						<h2 className={styles.typeDisplayL}>Otkrij moć pravilnog nazalnog disanja.</h2>
					</div>
					<div className={styles.typeItem}>
						<span className={styles.typeMeta}>H1 (48px)</span>
						<h2 className={styles.typeH1}>Naučno dokazana rešenja za tvoj oporavak.</h2>
					</div>
					<div className={styles.typeItem}>
						<span className={styles.typeMeta}>H2 (36px)</span>
						<h3 className={styles.typeH2}>Revolucija u kvalitetu sna i fokusiranju.</h3>
					</div>
					<div className={styles.typeItem}>
						<span className={styles.typeMeta}>Lead (20px)</span>
						<p className={styles.typeLead}>Preko 75,000 zadovoljnih korisnika širom Balkana već koristi Noro proizvode svakog dana.</p>
					</div>
					<div className={styles.typeItem}>
						<span className={styles.typeMeta}>Body (16px)</span>
						<p className={styles.typeBody}>Napravljeni od pažljivo biranih BreathSkin™ materijala koji su prijatni za kožu, dugotrajni i laboratorijski ispitani.</p>
					</div>
				</div>
			</div>
		</div>
	);
}

function CommerceTab() {
	return (
		<div className={styles.tabSection}>
			<div className={styles.sectionHeader}>
				<div>
					<span className={styles.eyebrow}>COMMERCE PRIMITIVES</span>
					<h1 className={styles.sectionTitle}>Buttons &amp; Actions</h1>
				</div>
			</div>

			<div className={styles.block}>
				<h3>Button Variants (Real Production &lt;Button /&gt;)</h3>
				<div className={styles.btnRow}>
					<Button size="lg" variant="contained">Poruči odmah (Large)</Button>
					<Button size="md" variant="contained">Dodaj u korpu (Medium)</Button>
					<Button size="sm" variant="contained">Saznaj više (Small)</Button>
				</div>
				<div className={styles.btnRow} style={{marginTop: 16}}>
					<Button size="md" variant="outlined">Saznaj više</Button>
					<Button size="md" variant="text">Pogledaj sve recenzije →</Button>
					<Button size="md" variant="contained" isLoading>Učitavanje</Button>
				</div>
			</div>
		</div>
	);
}

function RoutinesTab() {
	return (
		<div className={styles.tabSection}>
			<div className={styles.sectionHeader}>
				<div>
					<span className={styles.eyebrow}>ECOSYSTEM ARCHITECTURE</span>
					<h1 className={styles.sectionTitle}>Shop by Routine &amp; Need</h1>
				</div>
				<p className={styles.sectionSub}>
					Povezivanje proizvoda sa stvarnim dnevnim momentima (San, Fokus, Trening, Oporavak).
				</p>
			</div>

			<div className={styles.routineBanner}>
				<div className={styles.routineContent}>
					<span className={styles.routinePill}>01. NIGHT ROUTINE</span>
					<h2 className={styles.routineTitle}>Duboki san i potpuni oporavak.</h2>
					<p className={styles.routineDesc}>
						Kombinacija Noro Trakica za nos i Mouth Tape-a omogućava kontinuirano nazalno disanje tokom noći, eliminiše hrkanje i produžava REM fazu.
					</p>
					<div className={styles.routineProducts}>
						<div className={styles.routineMiniCard}>
							<Image src="/images/shop/home/noro-trakice-product-image.jpg" alt="" width={60} height={60} />
							<div>
								<strong>Trakice za Nos</strong>
								<span>1.990 RSD</span>
							</div>
						</div>
						<div className={styles.routineMiniCard}>
							<Image src="/images/shop/home/noro-mouth-tape-product-image.jpg" alt="" width={60} height={60} />
							<div>
								<strong>Mouth Tape</strong>
								<span>1.990 RSD</span>
							</div>
						</div>
					</div>
					<Link href="/collections/shop/products/noro-sleep-bundle" className={styles.routineCta}>
						Istraži Sleep Bundle (Uštedi 46%) →
					</Link>
				</div>
			</div>
		</div>
	);
}
