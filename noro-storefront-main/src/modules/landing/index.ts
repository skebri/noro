/**
 * Landing pages: the `/[slug]` funnel.
 *
 * `buildConfig` is a pure mapping and lives here so it can be unit tested and, in Phase 5,
 * called from a Client Component if the funnel needs it. The repository is in `./server`.
 */

export {buildConfig} from './config';
export type {LandingBundle, LandingConfig, LandingRepository, LandingScope} from './types';
