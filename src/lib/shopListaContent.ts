// Shop lista (/collections/shop) content — 1:1 sa živim noro.rs (copy transkript,
// specs/shop-parity/shop-lista-copy.md). Ovo je STATIČKI FALLBACK; stranica čita
// `useShop()?.content_shoplista` (CRM resolve, shop_content('shop-lista')) i pada
// na ove konstante. Struktura je JSON-serijabilna i identična onoj koju CRM
// seed-uje (seed-shop-content.cjs → SHOPLISTA_RS).
//
// Hero naslov je u DVA reda: title (red 1) + titleLine2 (red 2). Separator u red 1
// je OBIČAN hyphen sa razmacima ("SHOP - SVI PROIZVODI"), NE en-dash — 1:1 živo.
// Title tag koristi en-dash ("Noro Shop – Noro Srbija") — to je iz živog <title>.
export const SHOPLISTA_CONTENT = {
	seo: {
		// Živo NEMA meta description na ovoj strani — namerno prazno.
		title: 'Noro Shop – Noro Srbija',
		description: '',
	},
	hero: {
		title: 'SHOP - SVI PROIZVODI',
		titleLine2: 'DO 40% POPUSTA',
		subtitle: 'Diši Bolje, Spavaj Bolje, Živi Bolje.',
	},
};

export type ShopListaContent = typeof SHOPLISTA_CONTENT;
