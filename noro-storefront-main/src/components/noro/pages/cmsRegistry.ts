import type {ReactElement} from 'react';

import {Kontakt, Lokacije, NasaPrica, PratiPosiljku, Utisci} from './CmsPages';

/**
 * Which handles have a hand-built page, and what each is called.
 *
 * Deliberately *not* in `./CmsPages`, even though that is where the components are. That file is
 * a `'use client'` module, and data exported from a client module reaches a Server Component as
 * an opaque client reference rather than as the data — so a lookup like `CMS_PAGES[handle]`
 * evaluates to `undefined` on the server and the route 404s a page that exists.
 *
 * This module has no `'use client'` directive, so it is compiled for the server and the object
 * below is a real object. The component *references* in it are client references, which is
 * exactly what rendering a Client Component from a Server Component requires.
 */

export const CMS_PAGES: Record<string, () => ReactElement> = {
	'nasa-prica-noro': NasaPrica,
	'noro-lokacije': Lokacije,
	'prati-svoju-noro-posiljku': PratiPosiljku,
	kontakt: Kontakt,
	'utisci-kupaca': Utisci,
};

/**
 * Page titles, previously in each component's `<Head>`.
 *
 * Copied verbatim, including "Prati Posiljku" without its diacritics — that is what live noro.rs
 * serves, and matching it is the point of the parity check. Correcting it is a content decision,
 * not something a migration should do quietly.
 */
export const CMS_PAGE_TITLES: Record<string, string> = {
	'nasa-prica-noro': 'Naša Priča – Noro Srbija',
	'noro-lokacije': 'Noro Lokacije – Noro Srbija',
	'prati-svoju-noro-posiljku': 'Prati Posiljku – Noro Srbija',
	kontakt: 'Kontakt – Noro Srbija',
	'utisci-kupaca': 'Utisci – Noro Srbija',
};

export const CMS_HANDLES = Object.keys(CMS_PAGES);
