// LP thank-you — Shopify-style potvrda (deljena komponenta). Podaci: sessionStorage
// (upisuje LP forma pre redirecta), fallback fetch po ?oid= za direktno otvaranje
// linka; bez ijednog — generička potvrda. LP Purchase pikseli se pucaju u formi
// PRE redirecta (Form/index.tsx) — ovde se ništa ne duplira.
import {useEffect, useState} from 'react';
import Head from 'next/head';
import {useRouter} from 'next/router';
import ThankYouOrder from '@/components/noro/ThankYouOrder';
import ShopFonts from '@/components/shop/ShopFonts';
import {type TyOrder, loadTyOrder, fetchTyOrder} from '@/lib/tyOrder';

export default function ThankYouPage() {
	const router = useRouter();
	const [order, setOrder] = useState<TyOrder | null>(null);

	useEffect(() => {
		if (!router.isReady) return;
		const oid = String(router.query.oid || '');
		const stored = loadTyOrder();
		if (stored && (!oid || stored.oid === oid)) { setOrder(stored); return; }
		if (oid) fetchTyOrder(oid).then(o => { if (o) setOrder(o); });
	}, [router.isReady]); // eslint-disable-line react-hooks/exhaustive-deps

	return (
		<>
			<Head><title>Porudžbina potvrđena — Noro</title><meta name="robots" content="noindex" /></Head>
			<ShopFonts />
			<ThankYouOrder order={order} />
		</>
	);
}
