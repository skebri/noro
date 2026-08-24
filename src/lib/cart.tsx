// Client-side cart for the shop (localStorage). Holds line items; pricing is
// re-validated server-side at order time. Bundles are single line items here and
// explode into components in the order intake.
import {createContext, useContext, useEffect, useMemo, useState, type ReactNode} from 'react';

export type CartLine = {
	handle: string;
	title: string;
	image: string | null;
	variantId?: number | null;
	variantName?: string | null;
	qty: number;
	unitPrice: number;        // resolved price (incl. qty-tier or variant)
	compareAt?: number | null;
	type?: string;            // simple | bundle
};

type CartCtx = {
	lines: CartLine[];
	open: boolean;
	token: string;
	setOpen: (v: boolean) => void;
	add: (line: CartLine) => void;
	setQty: (i: number, qty: number) => void;
	remove: (i: number) => void;
	clear: () => void;
	count: number;
	subtotal: number;
	savings: number;
};

const Ctx = createContext<CartCtx | null>(null);
const KEY = 'noro_shop_cart';

const TKEY = 'noro_cart_token';

export function CartProvider({children}: {children: ReactNode}) {
	const [lines, setLines] = useState<CartLine[]>([]);
	const [open, setOpen] = useState(false);
	const [token, setToken] = useState('');

	useEffect(() => {
		try {const raw = localStorage.getItem(KEY); if (raw) setLines(JSON.parse(raw));} catch {}
		try {
			let t = localStorage.getItem(TKEY);
			if (!t) {t = 'c_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9); localStorage.setItem(TKEY, t);}
			setToken(t);
		} catch {}
	}, []);
	useEffect(() => {
		try {localStorage.setItem(KEY, JSON.stringify(lines));} catch {}
	}, [lines]);

	const add = (line: CartLine) => {
		setLines(prev => {
			const i = prev.findIndex(l => l.handle === line.handle && l.variantId === line.variantId && l.unitPrice === line.unitPrice);
			if (i >= 0) {const n = [...prev]; n[i] = {...n[i], qty: n[i].qty + line.qty}; return n;}
			return [...prev, line];
		});
		setOpen(true);
	};
	const setQty = (i: number, qty: number) => setLines(prev => prev.map((l, idx) => idx === i ? {...l, qty: Math.max(1, qty)} : l));
	const remove = (i: number) => setLines(prev => prev.filter((_, idx) => idx !== i));
	const clear = () => setLines([]);

	const value = useMemo<CartCtx>(() => {
		const count = lines.reduce((n, l) => n + l.qty, 0);
		const subtotal = lines.reduce((n, l) => n + l.unitPrice * l.qty, 0);
		const savings = lines.reduce((n, l) => n + (l.compareAt && l.compareAt > l.unitPrice ? (l.compareAt - l.unitPrice) * l.qty : 0), 0);
		return {lines, open, token, setOpen, add, setQty, remove, clear, count, subtotal, savings};
	}, [lines, open, token]);

	return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useCart = () => {
	const c = useContext(Ctx);
	if (!c) throw new Error('useCart outside CartProvider');
	return c;
};
