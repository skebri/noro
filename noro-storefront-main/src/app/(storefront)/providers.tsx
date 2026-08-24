'use client';

import type {ReactNode} from 'react';

import {CartProvider} from '@/lib/cart';

/**
 * Client contexts for the App Router tree, mirroring what `src/pages/_app.tsx` provides to the
 * Pages Router.
 *
 * It exists as its own file so the root layout can stay a Server Component. A `'use client'`
 * directive on the layout itself would make every route beneath it a client route, which is the
 * opposite of the point of the migration.
 *
 * The cart is the only context here, and it is temporary. It reads from `localStorage`, which is
 * how the storefront currently ends up with a cart the server has never seen and cannot price.
 * Phase 2 replaces it with a server cart keyed by a cookie; this provider goes away then, and
 * with it the class of bug where the browser is the authority on what something costs.
 */
export default function StorefrontProviders({children}: {children: ReactNode}) {
	return <CartProvider>{children}</CartProvider>;
}
