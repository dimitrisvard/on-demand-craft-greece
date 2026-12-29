// Title and description of the pages whose texts live in middleware/<family>/i18n: the same limits as the scheduled check
// "SEO audit (live site)" (scripts/seo-audit/checks.ts: title with the brand up to 60 characters, description 120 to 160 with
// an end mark), read in every language and also for pages that are still switched off. On 29 Dec 2026 the calculators went live
// with titles up to 63 characters and descriptions from 111 characters, and only the audit of the live site noticed.
import { describe, expect, it } from 'vitest';
import { descriptionIssues, titleIssues } from '../../../scripts/seo-audit/checks';
import { bendDataText } from '../../../middleware/bend-data/i18n';
import { designOfficesText } from '../../../middleware/design-offices/i18n';
import { drawingCheckText } from '../../../middleware/drawing-check/i18n';
import { replacementText } from '../../../middleware/replacement-parts/i18n';
import { supplierFormText } from '../../../middleware/supplier-form/i18n';
import { toolsText } from '../../../middleware/tools/i18n';
import { TOOL_IDS } from '../../../middleware/tools/slugs';
import { withBrand } from '../../../middleware/titles';
import { LANGUAGES, type Lang } from '../../../middleware/types';

const FAMILIES = { 'bend data': bendDataText, 'design offices': designOfficesText, 'drawing check': drawingCheckText, 'replacement parts': replacementText, 'supplier form': supplierFormText };

function heads(lang: Lang): { page: string; title: string; description: string }[] {
  const tools = toolsText(lang);
  return [
    ...TOOL_IDS.map((id) => ({ page: `tool ${id}`, title: tools.tools[id].title, description: tools.tools[id].description })),
    { page: 'tools index', title: tools.ui.indexTitle, description: tools.ui.indexDescription },
    ...Object.entries(FAMILIES).map(([page, text]) => ({ page, title: text(lang).ui.title, description: text(lang).ui.description })),
  ];
}

describe('search result texts', () => {
  it.each([...LANGUAGES])('%s: every title and description passes the audit of the live site', (lang: Lang) => {
    const bad = heads(lang).flatMap((h) => {
      const issues = [...titleIssues(withBrand(h.title)), ...descriptionIssues(h.description)];
      return issues.length ? [`${h.page}: ${issues.join(', ')} (${withBrand(h.title).length} and ${h.description.length} characters)`] : [];
    });
    expect(bad).toEqual([]);
  });
});
