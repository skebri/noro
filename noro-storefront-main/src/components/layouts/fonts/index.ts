import {Bricolage_Grotesque, Work_Sans} from 'next/font/google';

// Brend font LP šablona (odluka 2026-07: Poppins → Work Sans, kao Grüns).
// 500 dodat jer ga LP moduli koriste (Poppins ga nije imao u setu).
export const workSans = Work_Sans({
	weight: ['400', '500', '600', '700', '800', '900'],
	subsets: ['latin', 'latin-ext'],
	variable: '--work-sans',
});

// Display font SAMO za hero H1 (demo runda 2026-07): besplatna bliska
// alternativa komercijalnom "Retail Display" koji Grüns koristi za velike
// naslove (debeo, zbijen, blago zaobljen). Ne koristiti van hero H1.
export const bricolage = Bricolage_Grotesque({
	weight: ['700', '800'],
	subsets: ['latin', 'latin-ext'],
	variable: '--bricolage',
});

export const FontVariables = [workSans.variable, bricolage.variable].join(' ').trim();
