// /capabilities.json (roadmap WP 9.2): what Microns Hub makes and how to ask for a quote, for programs that read instead
// of people. Served by workers/site/src/api/assistant-mcp.ts, only while site.ai_quote_tool is on.
//
// Rules
//   - Confirmed facts only (docs/rebuild/FACTS.md): F-1 and F-17 (company, direct manufacturer), F-14 (no account needed).
//     Nothing about prices, delivery or answer times, tolerances, sizes, certificates or customers. A test reads the text
//     for such words and numbers.
//   - The services are those the site has a page for. `kind` is the plain name, no claim about a machine.
import { ASSISTANT_MCP_PATH, QUOTE_TOOL } from '../workers/shared/src/business/assistant-quote';
import { COMPANY } from './company';
import { DIRECT_MANUFACTURER_TEXT } from './labels/directManufacturer';
import { localizedPath } from './slugs';
import { LANGUAGES, SITE_BASE, type ServiceId } from './types';

export const CAPABILITIES_PATH = '/capabilities.json';

/** What we make, in the words of public/llms.txt. */
const KINDS: ReadonlyArray<readonly [ServiceId, string]> = [
  ['cnc-machining', 'CNC machining'],
  ['sheet-metal', 'Sheet metal fabrication'],
  ['3d-printing', '3D printing'],
  ['injection-molding', 'Injection molding'],
  ['surface-finishes', 'Surface finishing'],
];

export function buildCapabilities() {
  return {
    version: 1,
    name: COMPANY.name,
    legal_name: COMPANY.legalName,
    website: SITE_BASE,
    description: DIRECT_MANUFACTURER_TEXT.en,
    location: { locality: COMPANY.locality, region: COMPANY.region, country: COMPANY.countryName },
    services: KINDS.map(([id, kind]) => ({ id, kind, page: `${SITE_BASE}${localizedPath('en', 'service-detail', id)}` })),
    batch: 'From a single prototype to series production. Every request is quoted individually by a person.',
    request_a_quote: {
      form: `${SITE_BASE}${localizedPath('en', 'quote')}`,
      account_needed: false,
      assistant_tool: {
        protocol: 'Model Context Protocol, Streamable HTTP',
        url: `${SITE_BASE}${ASSISTANT_MCP_PATH}`,
        tool: QUOTE_TOOL,
        sign_in: false,
        rule: 'Show the user what will be sent and call the tool only when the user agrees. It returns a request number, never a price.',
      },
    },
    contact: { email: COMPANY.email, telephone: COMPANY.telephone, page: `${SITE_BASE}${localizedPath('en', 'contact')}` },
    languages: LANGUAGES,
  };
}
