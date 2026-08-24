// Client-side cart for the shop (localStorage). Holds line items and the amount each line was
// quoted at; pricing is re-validated server-side on every reprice and at order time. Bundles
// are single line items here and explode into components in the order intake.
'use client';

import {createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';

import {compareFor, type OfferTier, quoteFor, round2, stepQty} from './offers';

export type CartLine = {
	handle: string;
	title: string;
	image: string | null;
	variantId?: number | null;
	variantName?: string | null;
	/** Units the CRM will price. For a "3 PAKOVANJA" offer this is 3. */
	qty: number;
	/**
	 * The amount quoted to the customer for `qty` units — the pack price, exactly as the product
	 * page showed it. This is what the cart displays until the server reprices, and it is never
	 * reconstructed from a per-unit figure: 4790 for three Drops is not 3 × 1596.67.
	 */
	quoted: number;
	/**
	 * Per-unit display fallback, kept for carts written before `quoted` existed. Not used in
	 * any sum. `quoted / qty` where it needs to exist at all.
	 */
	unitPrice: number;
	/** Regular per-unit price, for the strike-through. */
	compareAt?: number | null;
	type?: string;            // simple | bundle
	/** The pack offers known when the line was added (the product page's tier table, CRM overrides included). */
	offer?: {pack: number; tiers?: OfferTier[]} | null;
};

/** What a product page or card hands the cart. `quoted` is the pack price for `qty` units. */
export type CartAdd = Omit<CartLine, 'unitPrice'> & {unitPrice?: number};

export type CartChange = {kind: 'add' | 'remove' | 'update'; line: CartLine; delta: number};

type CartCtx = {
	lines: CartLine[];
	open: boolean;
	token: string;
	setOpen: (v: boolean) => void;
	add: (line: CartAdd) => void;
	/** Step a line's quantity to the previous/next offered quantity. No-op when there is none. */
	step: (i: number, direction: 1 | -1) => void;
	canStep: (i: number, direction: 1 | -1) => boolean;
	remove: (i: number) => void;
	clear: () => void;
	count: number;
	subtotal: number;
	savings: number;
	/** Called with every mutation, for analytics. Never influences what is charged. */
	onChange: (listener: (change: CartChange) => void) => () => void;
};

const Ctx = createContext<CartCtx | null>(null);
const KEY = 'noro_shop_cart';

const TKEY = 'noro_cart_token';

/** Brings a stored line up to the current shape; older carts have `unitPrice` but no `quoted`. */
export function normalizeLine(raw: any): CartLine | null {
	if (!raw || typeof raw.handle !== 'string' || !raw.handle) return null;
	const qty = Math.max(1, Math.trunc(Number(raw.qty) || 1));
	const unitPrice = Number(raw.unitPrice) || 0;
	const quoted = Number.isFinite(Number(raw.quoted)) && raw.quoted != null ? round2(Number(raw.quoted)) : round2(unitPrice * qty);
	return {
		handle: raw.handle,
		title: String(raw.title ?? raw.handle),
		image: raw.image ?? null,
		variantId: raw.variantId ?? null,
		variantName: raw.variantName ?? null,
		qty,
		quoted,
		unitPrice: qty > 0 ? quoted / qty : unitPrice,
		compareAt: raw.compareAt ?? null,
		type: raw.type ?? 'simple',
		offer: raw.offer ?? null,
	};
}

function sameProduct(a: Pick<CartLine, 'handle' | 'variantId'>, b: Pick<CartLine, 'handle' | 'variantId'>): boolean {
	return a.handle === b.handle && (a.variantId ?? null) === (b.variantId ?? null);
}

/**
 * Adds a line, merging into an existing line for the same product only when the combined
 * quantity is one the storefront has a price for. Two single packs become the two-pack offer;
 * a three-pack added twice stays two lines, because six is a quantity no tier prices and the
 * CRM would charge it at full rate.
 */
export function mergeAdd(lines: CartLine[], incoming: CartLine): {lines: CartLine[]; line: CartLine} {
	const i = lines.findIndex(l => sameProduct(l, incoming));
	if (i >= 0) {
		const existing = lines[i]!;
		const qty = existing.qty + incoming.qty;
		const merged: CartLine = {...existing, qty, offer: incoming.offer ?? existing.offer, image: existing.image ?? incoming.image};
		const quoted = quoteFor(merged, qty);
		if (quoted != null) {
			const line: CartLine = {...merged, quoted, unitPrice: quoted / qty, variantName: incoming.variantName ?? existing.variantName ?? null};
			const next = [...lines];
			next[i] = line;
			return {lines: next, line};
		}
	}
	return {lines: [...lines, incoming], line: incoming};
}

export function CartProvider({children}: {children: ReactNode}) {
	const [lines, setLines] = useState<CartLine[]>([]);
	const [open, setOpen] = useState(false);
	const [token, setToken] = useState('');
	const listeners = useRef(new Set<(change: CartChange) => void>());
	const hydrated = useRef(false);

	useEffect(() => {
		try {
			const raw = localStorage.getItem(KEY);
			if (raw) {
				const parsed = JSON.parse(raw);
				if (Array.isArray(parsed)) setLines(parsed.map(normalizeLine).filter((l): l is CartLine => l !== null));
			}
		} catch {}
		try {
			let t = localStorage.getItem(TKEY);
			if (!t) {t = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); localStorage.setItem(TKEY, t);}
			setToken(t);
		} catch {}
	}, []);
	useEffect(() => {
		// The first run is the empty initial state, before the stored cart has been read back;
		// persisting it would wipe the customer's cart on every page load.
		if (!hydrated.current) { hydrated.current = true; return; }
		try {localStorage.setItem(KEY, JSON.stringify(lines));} catch {}
	}, [lines]);

	const emit = (change: CartChange) => {
		for (const listener of listeners.current) {
			try { listener(change); } catch {}
		}
	};

	const add = (input: CartAdd) => {
		const incoming = normalizeLine({...input, unitPrice: input.unitPrice ?? (input.qty > 0 ? input.quoted / input.qty : input.quoted)});
		if (!incoming) return;
		// Listeners are notified outside the updater: React may run an updater twice in
		// development, and an analytics event is a side effect.
		setLines(prev => mergeAdd(prev, incoming).lines);
		emit({kind: 'add', line: incoming, delta: incoming.qty});
		setOpen(true);
	};
	const step = (i: number, direction: 1 | -1) => {
		const line = lines[i];
		if (!line) return;
		const qty = stepQty(line, direction);
		if (qty == null) return;
		const quoted = quoteFor(line, qty);
		if (quoted == null) return;
		const compareUnit = compareFor(line, qty);
		const updated: CartLine = {...line, qty, quoted, unitPrice: quoted / qty, compareAt: compareUnit != null ? compareUnit / qty : line.compareAt};
		setLines(prev => prev.map((l, idx) => (idx === i ? updated : l)));
		emit({kind: 'update', line: updated, delta: qty - line.qty});
	};
	const canStep = (i: number, direction: 1 | -1) => {
		const line = lines[i];
		return !!line && stepQty(line, direction) != null;
	};
	const remove = (i: number) => {
		const line = lines[i];
		setLines(prev => prev.filter((_, idx) => idx !== i));
		if (line) emit({kind: 'remove', line, delta: -line.qty});
	};
	const clear = () => setLines([]);
	const onChange = (listener: (change: CartChange) => void) => {
		listeners.current.add(listener);
		return () => { listeners.current.delete(listener); };
	};

	const value = useMemo<CartCtx>(() => {
		const count = lines.reduce((n, l) => n + l.qty, 0);
		const subtotal = round2(lines.reduce((n, l) => n + l.quoted, 0));
		const savings = round2(lines.reduce((n, l) => {
			const compare = compareFor(l, l.qty);
			return n + (compare != null && compare > l.quoted ? compare - l.quoted : 0);
		}, 0));
		return {lines, open, token, setOpen, add, step, canStep, remove, clear, count, subtotal, savings, onChange};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [lines, open, token]);

	return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useCart = () => {
	const c = useContext(Ctx);
	if (!c) throw new Error('useCart outside CartProvider');
	return c;
};
