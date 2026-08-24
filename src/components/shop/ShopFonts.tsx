import Head from 'next/head';

// Inter — Google Fonts SAMO za shop rute (živi noro.rs je ceo na Interu,
// Archivo NE postoji na živom — uklonjen u Rundi 0 shop parity projekta).
// Namerno NIJE u _document.tsx: LP rute koriste Work Sans kroz next/font i ne
// smeju da vuku render-blokirajući fonts CSS (mobilni paid traffic → LCP).
// key atributi dedupuju tagove ako se komponenta nađe više puta na stranici.
export default function ShopFonts() {
	return (
		<Head>
			<link rel="preconnect" href="https://fonts.googleapis.com" key="gf-preconnect" />
			<link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" key="gf-preconnect-static" />
			<link
				href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Inter:wght@400;500;600;700;800&display=swap"
				rel="stylesheet"
				key="gf-shop-css"
			/>
		</Head>
	);
}
