// Jedinstven format iznosa u tier/form zoni: tačka za hiljade + veliko "RSD"
// (npr. "1.890 RSD", "+280 RSD dostava", "63 RSD po noći"). Decimalne valute
// (EUR/BAM/BGN) zadržavaju 2 decimale kad iznos nije ceo broj, sa ZAREZOM kao
// decimalnim separatorom ("14,90 €" stil).
export const CUR_LABEL: Record<string, string> = {
	RSD: 'RSD',
	BAM: 'KM',
	EUR: '€',
	MKD: 'ден',
	BGN: 'лв',
	ALL: 'L',
};

const thousands = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function formatMoney(n: number, currency: string): string {
	const whole = currency === 'RSD' || currency === 'MKD';
	const m = whole ? Math.round(n) : Math.round(n * 100) / 100;
	if (Number.isInteger(m)) return `${thousands(String(m))} ${CUR_LABEL[currency] || currency}`;
	// Decimalne valute: zarez kao decimalni separator ("14,90 €"), tačka za hiljade
	const fixed = m.toFixed(2);
	const dot = fixed.indexOf('.');
	return `${thousands(fixed.slice(0, dot))},${fixed.slice(dot + 1)} ${CUR_LABEL[currency] || currency}`;
}
