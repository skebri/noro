import Head from 'next/head';
import {useRouter} from 'next/router';
import NoroLayout from '@/components/noro/NoroLayout';
import NoroPlaceholder from '@/components/noro/NoroPlaceholder';
import PdpTrakice from '@/components/noro/pdp/PdpTrakice';
import PdpProduct from '@/components/noro/pdp/PdpProduct';
import {PRODUCTS} from '@/lib/products';

// PDP title pattern kao živo: „{naslov} – Noro Srbija" (EN DASH sa razmacima).
const PdpTitle = ({name}: {name: string}) => <Head><title>{`${name} – Noro Srbija`}</title></Head>;

export default function ProductPage() {
	const {handle} = useRouter().query;
	const h = String(handle || '');

	if (h === 'noro-trakice-za-disanje') return <><PdpTitle name="Noro Trakice" /><PdpTrakice /></>;
	if (PRODUCTS[h]) return <><PdpTitle name={PRODUCTS[h].name} /><PdpProduct cfg={PRODUCTS[h]} /></>;

	return (
		<NoroLayout>
			<NoroPlaceholder title={`Proizvod: ${h}`} route={`/collections/shop/products/${h}`} source={`rendered/products/${h}.html`} />
		</NoroLayout>
	);
}
