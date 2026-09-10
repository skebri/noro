import Image from 'next/image';
import Link from 'next/link';

import classes from './styles.module.scss';

export default function Header() {
	return (
		<header className={classes.header}>
			<Link href="/" className={classes.logoLink}>
				<Image src="/images/noro-logo-linear.svg" alt="Noro" width={200} height={35} priority />
			</Link>
		</header>
	);
}
