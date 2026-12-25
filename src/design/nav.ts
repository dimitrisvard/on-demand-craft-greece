// Shared navigation model for the public header and footer. The definition lives in middleware/nav.ts so the Worker
// HTML prints the same links (SEO work order 2026-12-15, Phase 5.1). Paths are language-neutral and go through
// getLocalizedPath.
export { SERVICES_NAV, RESOURCES_NAV, COMPANY_NAV, MATERIALS_NAV, TOOLS_NAV } from '../../middleware/nav';
