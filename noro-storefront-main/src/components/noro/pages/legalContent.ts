/**
 * Legal page titles and section outlines.
 *
 * The CRM's `cms_pages` rows hold the prose, scraped clean from live noro.rs. This is the
 * offline fallback and the source of each page's title, and it exists because a legal page
 * is the one kind of page that must never render empty: an unreachable terms page is a
 * consumer-protection problem, not a broken layout.
 *
 * Data only, no React — imported by both the Server Component that renders the page and the
 * `generateMetadata` that titles it, and neither should pull a component tree in to read a
 * string.
 */

export type LegalPageDefinition = {
	title: string;
	/** Rendered as headings when the CRM body is missing or a stub. */
	sections: string[];
};

export const LEGAL_PAGES: Record<string, LegalPageDefinition> = {
	'uslovi-poslovanja': {
		title: 'Uslovi poslovanja',
		sections: [
			'Uslovi korišćenja i kupovine',
			'Opis proizvoda i dostupnost',
			'Dostupnost proizvoda',
			'Korišćenje proizvoda i odgovornost',
			'Zaštita podataka o ličnosti',
			'Kupovina',
			'Poručivanje',
			'Načini plaćanja',
			'Isporuka',
			'Troškovi upotrebe sredstava komunikacije na daljinu',
			'Odustanak od ugovora',
			'Procedura za povraćaj sredstava',
			'Zaštita potrošača',
			'Reklamacije',
		],
	},
	'politika-dostave': {
		title: 'Politika dostave',
		sections: ['Politika dostave', 'Praćenje pošiljke', 'Odgovornost za isporuku', 'Neuspešna isporuka'],
	},
	'politika-privatnosti': {
		title: 'Politika privatnosti',
		sections: [
			'Identitet i kontakt podaci rukovaoca',
			'Koje podatke o ličnosti Noro obrađuje',
			'Upotreba kolačića',
			'Vrste kolačića koje koristimo',
			'Pristanak na korišćenje kolačića',
			'Deljenje i prenos podataka',
			'Vaša prava u pogledu podataka o ličnosti',
			'Zaštita privatnosti korisnika',
		],
	},
	'politika-otkazivanja-porudzbine': {
		title: 'Politika otkazivanja porudžbine',
		sections: ['Otkazivanje porudžbine'],
	},
	'politika-pretplate': {
		title: 'Politika pretplate',
		sections: [
			'Kako funkcioniše pretplata',
			'Izmene i otkazivanje pretplate',
			'Obaveze korisnika',
			'Cena i pogodnosti',
			'Izmene politike',
		],
	},
	'povrat-i-refundacije': {
		title: 'Povrat i refundacije',
		sections: ['Uslovi povraćaja', 'Izuzeci od povraćaja', 'Postupak povraćaja', 'Refundacija', 'Kontakt'],
	},
};

/** Shown under the page title. Static, matching live noro.rs. */
export const LEGAL_EFFECTIVE_FROM = 'Važi od Mart 2026.';

export const LEGAL_HANDLES = Object.keys(LEGAL_PAGES);

export function isLegalHandle(handle: string): boolean {
	return Object.prototype.hasOwnProperty.call(LEGAL_PAGES, handle);
}
