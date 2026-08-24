// Blog data. Slugs match live noro.rs 1:1 (SEO). Listing metadata below is the
// offline fallback; the pages fetch full posts (body_html) from the CRM CMS.
export type BlogPost = {slug: string; title: string; date: string; excerpt: string; author?: string};

// Offline fallback list — mirrors live noro.rs 1:1 (title/date/excerpt). The CRM
// CMS (`/shop/blog`) is the source of truth; this only shows if that fetch fails.
export const BLOG_POSTS: BlogPost[] = [
	{
		slug: 'zasto-alergije-zatvaraju-nos',
		title: 'Zašto alergije “zatvaraju” nos',
		date: 'May 29, 2026',
		excerpt: 'ALERGIJE VAM NE DAJU DA DIŠETE? Svake godine ista priča. Krene proleće i odjednom ne možete da dišete kako treba. Nos je zapušen. Disanje postaje naporno. Udah nikako da bude potpun. I najčešće...',
		author: 'doc. dr Marko Dimitrijević',
	},
	{
		slug: 'zasto-ne-mozete-da-disete-kako-treba',
		title: 'ZAŠTO NE MOŽETE DA DIŠETE KAKO TREBA?',
		date: 'May 13, 2026',
		excerpt: 'Skrivena veza između upale, masnih kiselina i funkcije nosa NE MOŽETE DA DIŠETE NA NOS? NISTE JEDINI U ovom tekstu ćete saznati: zašto dolazi do otežanog disanja kako ishrana utiče...',
		author: 'doc. dr Marko Dimitrijević',
	},
	{
		slug: 'kako-da-za-30-sekundi-proveris-da-li-zapravo-dises-kako-treba',
		title: 'KAKO DA ZA 30 SEKUNDI PROVERIŠ DA LI ZAPRAVO DIŠEŠ KAKO TREBA',
		date: 'April 27, 2026',
		excerpt: 'Postoji velika šansa da nikada nisi proverio/la kako dišeš.Ne zato što te ne zanima. Nego zato što deluje kao nešto što “radi samo od sebe”.Dišeš. Tu si. Sve funkcioniše.',
		author: 'doc. dr Marko Dimitrijević',
	},
	{
		slug: 'zasto-si-stalno-umoran-a',
		title: 'ZAŠTO SI STALNO UMORAN/A?',
		date: 'April 18, 2026',
		excerpt: 'Budiš se umoran/a iako si spavao/la 7–8 sati?Tokom dana ti pada koncentracija bez jasnog razloga?Na treningu brzo ostaješ bez daha? Većina ljudi misli da je problem u stresu, ishrani ili...',
		author: 'doc. dr Marko Dimitrijević',
	},
];

export const getPost = (slug: string) => BLOG_POSTS.find(p => p.slug === slug);

// Live noro.rs renders blog dates in the English long format ("May 29, 2026").
// We transfer that 1:1 (no Serbian localization) — the CRM `published_at` (ISO)
// is the source; format it in en-US so the storefront matches the live site.
export const formatDate = (iso?: string | null) => {
	if (!iso) return '';
	// Accept both YYYY-MM-DD and full ISO; force UTC so the day never shifts.
	const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00Z` : iso);
	if (isNaN(d.getTime())) return iso;
	return d.toLocaleDateString('en-US', {year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'});
};
