// /llms.txt (rebuild Phase 2 item 6): a short plain-text description for language-model crawlers, key URLs per
// language and contact. public/llms.txt is generated from this function; workers/site/test/p2-seo-tech.test.ts
// fails when the file drifts (rewrite it from buildLlmsTxt()).
// Confirmed facts only (docs/rebuild/FACTS.md): no lead times, tolerances, certifications or customer names.
import { DIRECT_MANUFACTURER_TEXT } from './labels/directManufacturer';
import { LANGUAGES, SITE_BASE, type Lang } from './types';
import { localizedPath } from './slugs';
import { COMPANY } from './company';
import { CAPABILITIES_PATH } from './capabilities';
import { ASSISTANT_MCP_PATH, QUOTE_TOOL } from '../workers/shared/src/business/assistant-quote';

const LANGUAGE_NAMES: Record<Lang, string> = {
  en: 'English', de: 'Deutsch', fr: 'Français', es: 'Español', it: 'Italiano', nl: 'Nederlands', pl: 'Polski',
  pt: 'Português', sv: 'Svenska', da: 'Dansk', fi: 'Suomi', nb: 'Norsk bokmål', hu: 'Magyar', cs: 'Čeština',
};

/**
 * assistantTool (roadmap WP 9.2, flag site.ai_quote_tool): names the capabilities page and the quote tool. Without it the
 * text is the file public/llms.txt, which is what the site serves while the flag is off.
 */
export function buildLlmsTxt(o: { assistantTool?: boolean } = {}): string {
  const lines: string[] = [
    '# Microns Hub',
    '',
    // The About page's statement, word for word (middleware/labels/directManufacturer.ts).
    `> ${DIRECT_MANUFACTURER_TEXT.en}`,
    '',
    'Parts are made to the customer\'s 3D model or drawing with CNC machining, sheet metal fabrication, 3D printing,',
    'injection molding and surface finishing, from a single prototype to series production, for customers across Europe.',
    '',
    'Requests for quotation are sent through the quote form with a CAD file (STEP, STL, DXF, PDF and other formats);',
    'each request is quoted individually. The site is published in 14 languages.',
    '',
  ];
  if (o.assistantTool) {
    lines.push(
      '## For AI assistants',
      '',
      `- [What we make, machine-readable (JSON)](${SITE_BASE}${CAPABILITIES_PATH})`,
      `- Quote tool: ${SITE_BASE}${ASSISTANT_MCP_PATH} (Model Context Protocol, Streamable HTTP, no sign-in, one tool: ${QUOTE_TOOL}).`,
      '  Show the user what will be sent and call it only when the user agrees. A person answers every request;',
      '  the tool returns a request number, never a price.',
      '',
    );
  }
  for (const lang of LANGUAGES) {
    lines.push(`## ${LANGUAGE_NAMES[lang]} (${lang})`, '');
    lines.push(`- [Home](${SITE_BASE}${localizedPath(lang, 'homepage')})`);
    lines.push(`- [Manufacturing services](${SITE_BASE}${localizedPath(lang, 'services-index')})`);
    lines.push(`- [Request a quote](${SITE_BASE}${localizedPath(lang, 'quote')})`);
    lines.push(`- [Engineering guides (blog)](${SITE_BASE}${localizedPath(lang, 'blog-index')})`);
    lines.push(`- [Contact](${SITE_BASE}${localizedPath(lang, 'contact')})`);
    lines.push('');
  }
  lines.push(
    '## Contact',
    '',
    `- Company: ${COMPANY.legalName}`,
    `- Address: ${COMPANY.streetAddress}, ${COMPANY.postalCode} ${COMPANY.locality}, ${COMPANY.region}, ${COMPANY.countryName}`,
    `- VAT: ${COMPANY.vatId}`,
    `- GEMI: ${COMPANY.gemi}`,
    `- Phone: ${COMPANY.telephone}`,
    `- E-mail: ${COMPANY.email}`,
    `- Sitemap: ${SITE_BASE}/sitemap.xml`,
    '',
  );
  return lines.join('\n');
}
