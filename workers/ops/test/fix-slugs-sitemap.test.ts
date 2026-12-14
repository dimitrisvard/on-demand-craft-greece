// fix-slugs review: the generated sitemap lists the renamed service addresses only under their new slugs
// (/pl/uslugi/obrobka-blach, /hu/szolgaltatasok/froccsontes), as <loc> and in every hreflang alternate.
import { describe, expect, it } from 'vitest';
import { buildSitemapXml } from '../src/content/sitemap-xml';

const SITE = 'https://www.micronshub.eu';

describe('sitemap after the slug fix', () => {
  it('has the new addresses as loc and hreflang, never the old ones', () => {
    const { xml } = buildSitemapXml([], { siteUrl: SITE, today: '2026-12-14' });
    expect(xml).toContain(`<loc>${SITE}/pl/uslugi/obrobka-blach</loc>`);
    expect(xml).toContain(`<loc>${SITE}/hu/szolgaltatasok/froccsontes</loc>`);
    expect(xml).toContain(`hreflang="pl" href="${SITE}/pl/uslugi/obrobka-blach"`);
    expect(xml).toContain(`hreflang="hu" href="${SITE}/hu/szolgaltatasok/froccsontes"`);
    expect(xml).not.toContain('obrobka-bluzy');
    expect(xml).not.toContain('frccsnyomas');
  });
});
