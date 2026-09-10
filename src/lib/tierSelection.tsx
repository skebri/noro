// Deljeno stanje izabranog cenovnog tiera (Form RadioGroup ⇄ sticky bar ⇄ mini
// blok ponude) — čist React context oko IndexTemplate-a. NE dira submit logiku:
// react-hook-form ostaje izvor istine za submit, ovo je display-only ogledalo.
import {createContext, useContext, useState, type ReactNode} from 'react';

// Anchor blok "Izaberi ponudu:" u formi — meta za sticky bar i mini blok ponude
export const OFFER_ANCHOR_ID = 'izaberi-ponudu';

export function scrollToOffer() {
	const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	document.getElementById(OFFER_ANCHOR_ID)?.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'});
}

// Podrazumevani tier INDEX (0-based) iz configa: FORM_DEFAULT_TIER je 1-based
// (A/B podesivo po LP-u kroz CRM), clamp-ovan na broj dostupnih tiera — market
// sa jednim tierom uvek dobija 0. JEDINI izvor default indeksa (SSR i klijent
// moraju računati isto: Form RHF default, RadioGroup fallback, provider).
export function defaultTierIndex(cfg: {FORM_DEFAULT_TIER?: unknown; PRICES?: string[]}): number {
	const tier = Number(cfg.FORM_DEFAULT_TIER) || 2;
	const maxIndex = Math.max((cfg.PRICES?.length || 1) - 1, 0);
	return Math.min(Math.max(tier - 1, 0), maxIndex);
}

type TierSelection = {
	tierIndex: number;
	setTierIndex: (i: number) => void;
};

const TierSelectionContext = createContext<TierSelection>({tierIndex: 0, setTierIndex: () => {}});

export function TierSelectionProvider({defaultIndex = 0, children}: {defaultIndex?: number; children: ReactNode}) {
	const [tierIndex, setTierIndex] = useState(defaultIndex);
	return (
		<TierSelectionContext.Provider value={{tierIndex, setTierIndex}}>
			{children}
		</TierSelectionContext.Provider>
	);
}

export const useTierSelection = () => useContext(TierSelectionContext);
