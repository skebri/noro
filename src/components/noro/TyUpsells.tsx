// Thank-you upsell kartice (LP audit §4.9/§4.11 + BUILD redizajn) — kompaktne
// horizontalne kartice: slika levo, naziv + kratak hook + precrtana/aktuelna
// cena + ljubičasto dugme. Ponude i svi iznosi dolaze isključivo sa CRM-a
// (server-side obračun; prozor važi dok porudžbina ne krene ka OMS-u). Prazna
// lista → komponenta ne renderuje ništa (shop porudžbine / istekao prozor).
// Posle prihvatanja: order summary se zamenjuje SERVERSKIM odgovorom (nikad
// lokalna računica) + sessionStorage se sinhronizuje da refresh ostane tačan.
//
// Stanje živi u useTyUpsells hook-u (poziva ga ThankYouOrder JEDNOM) — ista
// lista se renderuje na dva mesta (desktop sidebar / mobilni glavni tok) bez
// duplog fetch-a i bez duplog POST-a.
import {useEffect, useRef, useState} from 'react';
import {useConfig} from '@/lib/config';
import {formatMoney} from '@/lib/utils/money';
import {type TyOrder, type TyUpsellOffer, fetchTyUpsellOffers, applyTyUpsell, saveTyOrder} from '@/lib/tyOrder';

type Note = {key: number; kind: 'ok' | 'err'; text: string};

// Prihvaćene ponude se pamte po porudžbini (sessionStorage) i filtriraju
// klijentski: server extra_pack ponudu posle prihvatanja NUDI PONOVO za
// sledeći tier (npr. 2→3), a UX zahtev je da prihvaćena kartica nestane i
// da se posle refresha ne nudi opet.
const doneKey = (oid: string) => `noro_ty_upsell_done:${oid}`;
const loadDone = (oid: string): number[] => {
	try {
		const a = JSON.parse(sessionStorage.getItem(doneKey(oid)) || '[]');
		return Array.isArray(a) ? a : [];
	} catch { return []; }
};
const saveDone = (oid: string, ids: number[]) => {
	try { sessionStorage.setItem(doneKey(oid), JSON.stringify(ids)); } catch {}
};

// Naziv + jedan sitan hook red po ponudi (skraćeni §4.11 naslovi — BUILD runda).
// MT/Drops se prepoznaju po handle-u iz CRM products tabele; stariji server bez
// handle polja pada nazad na name-match.
function cardFor(o: TyUpsellOffer): {title: string; hook: string} {
	const n = (o.name || '').toLowerCase();
	if (o.offer_type === 'extra_pack') {
		return {
			title: n.includes('trakice') ? '+1 pakovanje Noro trakica' : `+1 pakovanje — ${o.name}`,
			hook: 'Ide u istu pošiljku — bez nove dostave.',
		};
	}
	const isMouthTape = o.handle ? o.handle === 'noro-mouth-tape' : n.includes('mouth tape');
	const isDrops = o.handle ? o.handle === 'noro-drops' : n.includes('drops');
	if (isMouthTape) return {title: o.name, hook: 'Trakice otvaraju nos — ovo drži usta zatvorena.'};
	if (isDrops) return {title: o.name, hook: 'Za fokus i energiju preko dana.'};
	// Generički fallback za ostale product ponude iz CRM kataloga.
	return {title: o.name, hook: 'Ide u istu pošiljku — bez nove dostave.'};
}

export type TyUpsellsController = {
	notes: Note[];
	busy: number | null;
	visible: TyUpsellOffer[];
	accept: (offer: TyUpsellOffer) => Promise<void>;
	dismiss: (offerId: number) => void;
};

export function useTyUpsells(oid: string, onOrderUpdate: (o: TyOrder) => void): TyUpsellsController {
	const [offers, setOffers] = useState<TyUpsellOffer[] | null>(null);
	const [accepted, setAccepted] = useState<number[]>([]);
	const [dismissed, setDismissed] = useState<number[]>([]);
	const [busy, setBusy] = useState<number | null>(null);
	const [notes, setNotes] = useState<Note[]>([]);
	const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

	useEffect(() => {
		let alive = true;
		if (!oid) return;
		setAccepted(loadDone(oid));
		fetchTyUpsellOffers(oid).then(list => { if (alive) setOffers(list); });
		return () => { alive = false; };
	}, [oid]);

	useEffect(() => () => { timersRef.current.forEach(clearTimeout); }, []);

	// Kratka potvrda/poruka — nestaje sama posle par sekundi.
	const pushNote = (kind: Note['kind'], text: string) => {
		const key = Date.now() + Math.random();
		setNotes(ns => [...ns, {key, kind, text}]);
		timersRef.current.push(setTimeout(() => setNotes(ns => ns.filter(n => n.key !== key)), 5000));
	};

	const accept = async (offer: TyUpsellOffer) => {
		if (busy != null) return;
		setBusy(offer.offer_id);
		// Stable per order+offer: a double click or a retry after a timeout cannot apply it twice.
		const r = await applyTyUpsell(oid, offer.offer_id, `upsell:${oid}:${offer.offer_id}`);
		setBusy(null);
		if (r.ok) {
			if (r.order) { saveTyOrder(r.order); onOrderUpdate(r.order); }
			setOffers(r.offers);
			setAccepted(a => { const next = [...a, offer.offer_id]; saveDone(oid, next); return next; });
			pushNote('ok', 'Dodato u porudžbinu ✓');
		} else {
			// 409 (već dodato / prozor istekao) ili mrežna greška — ponuda se sklanja.
			setDismissed(d => [...d, offer.offer_id]);
			pushNote('err', 'Ponuda više nije dostupna.');
		}
	};

	const dismiss = (offerId: number) => setDismissed(d => [...d, offerId]);

	const visible = (offers || []).filter(o => !dismissed.includes(o.offer_id) && !accepted.includes(o.offer_id));
	return {notes, busy, visible, accept, dismiss};
}

export default function TyUpsells({ctrl}: {ctrl: TyUpsellsController}) {
	const {notes, busy, visible, accept, dismiss} = ctrl;
	// PKG thumbnail za extra_pack (server šalje image=null); default = /images/1kom.png
	const {PKG_IMAGE_1} = useConfig();
	if (visible.length === 0 && notes.length === 0) return null;

	return (
		<div className="tu">
			{notes.map(n => (
				<div className={`tu-note ${n.kind === 'ok' ? 'tu-note-ok' : 'tu-note-err'}`} key={n.key}>{n.text}</div>
			))}
			{visible.map(offer => {
				const {title, hook} = cardFor(offer);
				const img = offer.image || (offer.offer_type === 'extra_pack' ? PKG_IMAGE_1 : null);
				const price = offer.price || 0;
				const compare = offer.compare_price != null ? Number(offer.compare_price) : null;
				return (
					<section className="tu-card" key={offer.offer_id}>
						<span className="tu-thumb">
							{img ? <img src={img} alt="" loading="lazy" width={72} height={72} /> : <span className="tu-ph" />}
						</span>
						<div className="tu-body">
							<h2 className="tu-name">{title}</h2>
							<p className="tu-hook">{hook}</p>
							<p className="tu-prices">
								{compare != null && compare > price ? <s>{formatMoney(compare, offer.currency)}</s> : null}
								<b>{formatMoney(price, offer.currency)}</b>
							</p>
							<button className="tu-btn" onClick={() => accept(offer)} disabled={busy != null}>
								{busy === offer.offer_id ? 'DODAJEM…' : 'DODAJ U PORUDŽBINU'}
							</button>
							<button className="tu-no" onClick={() => dismiss(offer.offer_id)} disabled={busy != null}>
								Ne, hvala
							</button>
						</div>
					</section>
				);
			})}
			<style jsx>{`
				.tu-note{border-radius:12px;padding:13px 16px;font-size:.92rem;font-weight:600;margin-bottom:14px}
				.tu-note-ok{background:#eef8ef;border:1px solid #bfe3c3;color:#1e7d32}
				.tu-note-err{background:#f6f6f6;border:1px solid #e0e0e0;color:#555}

				.tu-card{display:flex;align-items:flex-start;gap:14px;border:1px solid #e6dcee;border-radius:14px;padding:14px;margin-bottom:14px;background:#fff;box-shadow:0 4px 14px rgba(38,16,50,.07)}
				.tu-thumb{flex:none;width:72px;height:72px;border-radius:12px;background:#f5f1f8;border:1px solid #ece4f1;display:flex;align-items:center;justify-content:center;overflow:hidden}
				.tu-thumb img{width:100%;height:100%;object-fit:cover;display:block}
				.tu-ph{width:100%;height:100%;background:#efe9f3}
				.tu-body{flex:1;min-width:0}
				.tu-name{font-size:.95rem;font-weight:700;margin:0 0 2px;color:#121212;line-height:1.35}
				.tu-hook{margin:0 0 6px;color:#666;font-size:.8rem;line-height:1.45}
				.tu-prices{display:flex;align-items:baseline;gap:9px;margin:0 0 10px}
				.tu-prices s{color:#999;font-size:.85rem}
				.tu-prices b{font-size:1.02rem;font-weight:700;color:#121212}

				.tu-btn{display:block;width:100%;background:#7f4099;color:#fff;border:0;border-radius:9px;font-family:inherit;font-weight:700;font-size:.82rem;letter-spacing:.4px;padding:11px 14px;cursor:pointer;box-shadow:0 3px 0 #5b2b6f;transition:transform .08s ease,box-shadow .08s ease}
				.tu-btn:hover:not(:disabled){filter:brightness(1.06);transform:translateY(1px);box-shadow:0 2px 0 #5b2b6f}
				.tu-btn:active:not(:disabled){filter:brightness(.97);transform:translateY(3px);box-shadow:0 0 0 #5b2b6f}
				.tu-btn:disabled{opacity:.6;cursor:default}

				.tu-no{display:block;margin:8px auto 0;background:none;border:0;font-family:inherit;font-size:.8rem;color:#666;text-decoration:underline;cursor:pointer;padding:2px 4px}
				.tu-no:hover:not(:disabled){color:#121212}
				.tu-no:disabled{opacity:.6;cursor:default}
			`}</style>
		</div>
	);
}
