import NextDocument, {Head, Html, Main, NextScript} from 'next/document';
import React from 'react';

import {APP_DESCRIPTION, APP_NAME, APP_URL} from '@/lib/constants';

class Document extends NextDocument {
	override render() {
		return (
			<Html lang="sr">
				<Head>
					<meta name="author" content={APP_NAME} />

					{/* General */}
					<meta name="theme-color" content="#0b0b0b" media="(prefers-color-scheme: light)" />
					<meta name="theme-color" content="#0b0b0b" media="(prefers-color-scheme: dark)" />

					{/* iOS */}
					<meta name="apple-mobile-web-app-title" content={APP_NAME} />
					<meta name="apple-mobile-web-app-capable" content="yes" />
					<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />

					{/* No <link rel="manifest">: public/manifest.webmanifest does not exist,
					    so every page load 404'd on it. This is not an installable PWA — there
					    is no service worker, and the only icon assets are favicon.ico and a
					    JPEG logo, neither of which satisfies the 192/512 px PNG requirement.
					    Add a real manifest together with those icons if installability is
					    wanted; the theme-color and apple-mobile-web-app tags above already
					    cover the mobile browser chrome. */}

					{/* OG + description su per-page (config-driven) u _app/[slug] — ovde ih
					    nema da se ne dupliraju (next/head ne može da pregazi _document tagove) */}

					{/* Twitter */}
					<meta name="twitter:card" content="summary_large_image" />
					<meta property="twitter:domain" content={APP_URL} />
					<meta property="twitter:url" content={APP_URL} />
					<meta name="twitter:creator" content={`@${APP_NAME}`} />
					<meta name="twitter:title" content={APP_NAME} />
					<meta name="twitter:description" content={APP_DESCRIPTION} />
					{/* <meta name="twitter:image" content={`${APP_URL}/api/og`} /> */}
					{/* Tracking (FB/TT/GA4) is injected per-LP from config in _app.tsx */}
					{/* Shop fontovi (Archivo/Inter) su premešteni u ShopFonts (samo shop
					    rute) — LP koristi Work Sans kroz next/font, bez blokirajućeg CSS-a */}
				</Head>
				<body>
					<Main />
					<NextScript />
				</body>
			</Html>
		);
	}
}

export default Document;
