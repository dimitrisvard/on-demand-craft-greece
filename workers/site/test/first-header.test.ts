// The header in the HTML of every page, for the first picture (browser test of 29 Dec 2026, remark 6): on our own site and its
// previews, also on the not-found page, and never on a tenant's domain. That it is the header of React:
// tests/frontend-api/first-header.test.tsx.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { renderFirstHeader } from '../../../middleware/renderers/firstHeader';
import type { Lang } from '../../../middleware/types';
import { SITE_NAV_ID } from '../../../middleware/renderers/common';
import { runWorker } from './helpers/seo-harness';

beforeEach(() => { for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); });

it.each(['/en', '/it/servizi', '/de/dienstleistungen/cnc-bearbeitung', '/fr/contact', '/pl/blog', '/en/materials', '/cs/login', '/en/materials/zz-not-there'])('%s', async (path) => {
  const html = async (origin: string) => (await runWorker(path, { env: { SITE_ORIGIN: origin, SEO_STRICT_404: 'true' } })).outcome;
  const own = await html('https://www.micronshub.eu');
  if (path.endsWith('/login')) return expect(own).toBeNull(); // a page without a text of the server
  const missing = path.includes('zz-');
  expect(own!.status).toBe(missing ? 404 : 200);
  const header = renderFirstHeader(path.slice(1, 3) as Lang, missing ? {} : { path });
  const at = own!.body.indexOf(header);
  expect(at).toBeGreaterThan(own!.body.indexOf('<body'));
  expect(own!.body.indexOf('<article id="seo-content"')).toBeGreaterThan(at);
  expect(own!.body.match(/id="mh-first-header"/g)).toHaveLength(1);
  // The menu button of the phone leads to the list of all pages at the end of the text.
  if (!missing) expect(own!.body.match(new RegExp(`id="${SITE_NAV_ID}"`, 'g'))).toHaveLength(1);
  // The same address on the domain of another company (the site itself is elsewhere).
  const tenant = await html('https://site.example');
  expect(tenant!.body).toContain('<article id="seo-content"');
  expect(tenant!.body).not.toContain('id="mh-first-header"');
});
