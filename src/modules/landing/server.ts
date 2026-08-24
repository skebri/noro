import {crmLandingRepository} from './crm-repository';
import type {LandingRepository} from './types';

/**
 * Server-side landing access. The Phase 5 swap point.
 *
 * No `import 'server-only'`, uniquely among the modules named `server.ts`: `pages/[slug].tsx`
 * is a Pages Router route, and Next.js rejects that marker anywhere in such a page's import
 * graph. The guarantee comes from `assertServerRuntime` inside the CRM client instead — see
 * `src/server/runtime.ts`.
 *
 * `buildConfig` is re-exported so `pages/[slug].tsx` needs one dynamic import inside
 * `getServerSideProps` rather than two — see the note there on why that import is dynamic.
 */
export function landingRepository(): LandingRepository {
	return crmLandingRepository;
}

export {buildConfig} from './config';
