// Temporary placeholder for routes scaffolded but not yet built as custom code.
export default function NoroPlaceholder({title, route, source}: {title: string; route: string; source?: string}) {
	return (
		<div style={{maxWidth: 760, margin: '0 auto', padding: '80px 24px', textAlign: 'center'}}>
			<h1 style={{fontSize: '1.8rem', fontWeight: 800, color: '#121212', margin: '0 0 12px'}}>{title}</h1>
			<p style={{color: '#7a7a7a', margin: '0 0 6px'}}>Ova stranica je u izradi (custom Next.js kod).</p>
			<p style={{color: '#b0b0b0', fontSize: '.85rem', fontFamily: 'monospace'}}>{route}{source ? ` · izvor: ${source}` : ''}</p>
		</div>
	);
}
