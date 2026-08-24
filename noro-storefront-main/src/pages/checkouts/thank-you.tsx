// Shop order confirmation — Shopify-style dizajn (deljena ThankYouOrder komponenta).
// Purchase event se puca tačno jednom po porudžbini (guard noro_purchase_fired),
// dedupovan sa server-side Meta CAPI preko event_id = internal order id.
import {useEffect, useState} from 'react';
import Head from 'next/head';
import {useRouter} from 'next/router';
import {useShop} from '@/lib/useShop';
import {track} from '@/lib/shopTrack';
import ShopTracking from '@/components/shop/ShopTracking';
import ThankYouOrder from '@/components/noro/ThankYouOrder';
import {type TyOrder, loadTyOrder, fetchTyOrder} from '@/lib/tyOrder';

export default function ShopThankYou() {
	const shop = useShop();
	const router = useRouter();
	const [order, setOrder] = useState<TyOrder | null>(null);

	useEffect(() => {
		// Purchase event iz noro_last_order (nepromenjeno — isti guard i dedup).
		try {
			const raw = sessionStorage.getItem('noro_last_order');
			if (raw) {
				const o = JSON.parse(raw);
				const fired = sessionStorage.getItem('noro_purchase_fired');
				if (o?.id && fired !== String(o.id)) {
					track('purchase', {value: o.total, currency: o.currency || 'RSD', items: (o.items || []).map((i: any) => ({id: i.id, name: i.name, price: i.price, quantity: i.quantity}))}, String(o.id));
					sessionStorage.setItem('noro_purchase_fired', String(o.id));
				}
			}
		} catch {}
	}, []);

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
			<ShopTracking tracking={shop?.tracking} />
			<ThankYouOrder order={order} />
		</>
	);
}
