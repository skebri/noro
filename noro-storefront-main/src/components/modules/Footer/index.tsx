import Image from 'next/image';

import classes from './styles.module.scss';

const IcMail = () => (
	<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="m3.5 7 8.5 6 8.5-6" /></svg>
);
const IcSms = () => (
	<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9 9 0 0 1-3.4-.7L3 20.5l1.3-4.6A8.4 8.4 0 1 1 21 11.5z" /></svg>
);
const IcClock = () => (
	<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="12" r="9" /><path d="M12 7.5V12l3 1.8" /></svg>
);
const IcCompany = () => (
	<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 21V5.5A1.5 1.5 0 0 1 5.5 4h7A1.5 1.5 0 0 1 14 5.5V21M14 9h4.5A1.5 1.5 0 0 1 20 10.5V21M2.5 21h19M7.5 8h3M7.5 12h3M7.5 16h3" /></svg>
);
const IcChevron = () => (
	<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
);

// Veće, "bold" social ikonice (inline SVG umesto tankih fajlova)
const IcTikTok = () => (
	<svg width="24" height="24" viewBox="0 0 24 24" fill="#0d2956" aria-hidden><path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48z" /></svg>
);
const IcInstagram = () => (
	<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#0d2956" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="2.6" y="2.6" width="18.8" height="18.8" rx="5.2" /><circle cx="12" cy="12" r="4.3" /><circle cx="17.6" cy="6.4" r="1.15" fill="#0d2956" stroke="none" /></svg>
);

// Mini trust bedževi (medalja / novčanica / kamion)
const IcMedal = () => (
	<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="9" r="5.5" /><path d="m8.6 13.5-1.8 7 5.2-2.8 5.2 2.8-1.8-7M10 9l1.5 1.5L14.2 7.8" /></svg>
);
const IcCash = () => (
	<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="2.5" y="6" width="19" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6 9.5h.01M18 14.5h.01" /></svg>
);
const IcTruck = () => (
	<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.9)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.5 6.5h11v10h-11zM13.5 10h4.2l3 3v3.5h-3" /><circle cx="7" cy="17.5" r="1.9" /><circle cx="16.7" cy="17.5" r="1.9" /></svg>
);

const Footer = () => (
	<footer className={classes.footer}>
		<div className={classes.wrapper}>
			<div className={classes.topSection}>
				<div className={classes.brandCol}>
					<span className={classes.logoWhite} aria-label="noro" />
					<p className={classes.tagline}>Otključaj Nos — Zalepi Slobodu.</p>
					<div className={classes.socials}>
						<a href="https://www.tiktok.com/@noro.rs" aria-label="TikTok" className={classes.socialIcon}>
							<IcTikTok />
						</a>
						<a href="https://www.instagram.com/noro.rs/" aria-label="Instagram" className={classes.socialIcon}>
							<IcInstagram />
						</a>
					</div>
				</div>

				<div className={classes.contact}>
					<h3 className={classes.linksLabel}>Kontakt</h3>
					<span className={classes.linkItem}><IcCompany />Noro d.o.o. — PIB: 114925416</span>
					<a href="mailto:podrska@noro.rs" className={classes.linkItem}>
						<IcMail />podrska@noro.rs
					</a>
					<span className={classes.linkItem}><IcSms />SMS: 066/519/0277</span>
					<span className={classes.linkItem}><IcClock />Radnim danima 8–17 h</span>
				</div>

				<div className={classes.contact}>
					<h3 className={classes.linksLabel}>Podrška</h3>
					<a href="#faq" className={classes.linkItem}><IcChevron />Česta pitanja</a>
					<span className={classes.linkItem}><IcMedal />Garancija 30 Dana</span>
					<span className={classes.linkItem}><IcCash />Plaćanje Pouzećem</span>
					<span className={classes.linkItem}><IcTruck />Dostava 1–3 Dana</span>
				</div>
			</div>

			<div className={classes.bottomSection}>
				<div className={classes.copyright}>COPYRIGHT ©2026 NORO DOO.</div>
			</div>
		</div>

		{/* Džinovska tipografija na dnu (à la Grüns "The Bear Necessities") */}
		<div className={classes.giant} aria-hidden="true">
			<span className={classes.giantLine}>OTKLJUČAJ NOS</span>
			<span className={classes.giantLine}>ZALEPI SLOBODU</span>
			<Image src="/images/footer-maskota.webp" alt="" width={1000} height={479} className={classes.giantImg} />
		</div>
	</footer>
);

export default Footer;
