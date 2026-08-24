import 'server-only';

import {crmCatalogRepository} from './crm-repository';
import type {CatalogRepository} from './types';

/**
 * Server-side catalog access. The Phase 3 swap point, matching `modules/content/server`.
 */
export function catalogRepository(): CatalogRepository {
	return crmCatalogRepository;
}
