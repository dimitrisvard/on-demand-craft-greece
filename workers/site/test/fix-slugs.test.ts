// Step fix-slugs (docs/rebuild/notes/fix-slugs.md, owner decision 14 Dec 2026): two misspelt service addresses are
// renamed, /pl/uslugi/obrobka-bluzy -> /pl/uslugi/obrobka-blach and /hu/szolgaltatasok/frccsnyomas ->
// /hu/szolgaltatasok/froccsontes. The old address answers with a 301 (query kept) in the Worker and middleware.ts,
// the new one is the document with its own canonical and hreflang, and no other language changes.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGUAGES, SERVICE_IDS, type Lang } from '../../../middleware/types';
import { localizedPath, renamedServiceRedirectTarget, RENAMED_SERVICE_SLUGS, SLUGS } from '../../../middleware/slugs';
import { contentAliasRedirectTarget, sitePagePath } from '../../../middleware/legal';
import { URL_SLUGS } from '../../../src/i18n-url-slugs';
import { reverseTranslateUrlSlug } from '../../../src/utils/urlSlugTranslator';
import rowLinkAliases from '../../../middleware/data/rowLinkAliases.json';
import { parseRoute } from '../src/seo/handler';
import { runMiddleware, runWorker } from './helpers/seo-harness';
// @ts-expect-error plain .mjs module without types
import * as gen from '../../../scripts/rebuild/build-slug-fix-migration.mjs';

const NODE_FS: string = 'node:fs';
const MIGRATION_URL = new URL(`../../../${gen.MIGRATION}`, (import.meta as unknown as { url: string }).url);
const SITE = 'https://www.micronshub.eu';
const slugT = (lang: string) => ((key: string, opts?: { defaultValue?: string }) =>
  (URL_SLUGS as Record<string, Record<string, string>>)[lang]?.[key] ?? opts?.defaultValue ?? key) as never;

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

const RENAMES: Array<[Lang, string, string, string]> = [
  ['pl', '/pl/uslugi/obrobka-bluzy', '/pl/uslugi/obrobka-blach', 'sheet-metal'],
  ['hu', '/hu/szolgaltatasok/frccsnyomas', '/hu/szolgaltatasok/froccsontes', 'injection-molding'],
];

// The sheet-metal and injection-molding addresses of every language before this step. Only pl sheet-metal and
// hu injection-molding may differ afterwards.
const BEFORE: Record<Lang, [string, string]> = {
  en: ['/en/services/sheet-metal', '/en/services/injection-molding'],
  de: ['/de/dienstleistungen/blechbearbeitung', '/de/dienstleistungen/spritzguss'],
  fr: ['/fr/services/tolerie', '/fr/services/injection-plastique'],
  es: ['/es/servicios/chapa-metalica', '/es/servicios/moldeo-por-inyeccion'],
  it: ['/it/servizi/lavorazione-lamiera', '/it/servizi/stampaggio-iniezione'],
  nl: ['/nl/diensten/plaatbewerking', '/nl/diensten/spuitgieten'],
  pl: ['/pl/uslugi/obrobka-bluzy', '/pl/uslugi/wtrysk-tworzywa'],
  pt: ['/pt/servicos/chapa-metalica', '/pt/servicos/moldagem-injecao'],
  sv: ['/sv/tjanster/platbearbetning', '/sv/tjanster/formsprutning'],
  da: ['/da/tjenester/pladearbejde', '/da/tjenester/sprojtestobning'],
  fi: ['/fi/palvelut/levytyöstö', '/fi/palvelut/ruiskupuristus'],
  nb: ['/nb/tjenester/platarbeid', '/nb/tjenester/sproytestoping'],
  hu: ['/hu/szolgaltatasok/lemezfeldolgozas', '/hu/szolgaltatasok/frccsnyomas'],
  cs: ['/cs/sluzby/obrabeni-plechu', '/cs/sluzby/vstrekovani'],
};

describe('renamed service slugs: tables', () => {
  it('the Worker table, the React table and the generated slug table agree on the new slugs', () => {
    expect(SLUGS.pl.serviceDetail['sheet-metal']).toBe('obrobka-blach');
    expect(SLUGS.hu.serviceDetail['injection-molding']).toBe('froccsontes');
    expect(URL_SLUGS.pl.url_slug_sheet_metal).toBe('obrobka-blach');
    expect(URL_SLUGS.hu.url_slug_injection_molding).toBe('froccsontes');
    expect(reverseTranslateUrlSlug('obrobka-blach', 'pl', slugT('pl'))).toBe('sheet-metal');
    expect(reverseTranslateUrlSlug('froccsontes', 'hu', slugT('hu'))).toBe('injection-molding');
    expect(Object.keys(RENAMED_SERVICE_SLUGS).sort()).toEqual(['hu', 'pl']);
    expect(gen.RENAMES.map(([l, a, b]: [string, string, string]) => [l, a, b])).toEqual(RENAMES.map(([l, a, b]) => [l, a, b]));
  });

  it('no other language or service changes', () => {
    for (const lang of LANGUAGES) {
      const [sheet, inj] = BEFORE[lang];
      const wantSheet = lang === 'pl' ? '/pl/uslugi/obrobka-blach' : sheet;
      const wantInj = lang === 'hu' ? '/hu/szolgaltatasok/froccsontes' : inj;
      expect(localizedPath(lang, 'service-detail', 'sheet-metal'), lang).toBe(wantSheet);
      expect(localizedPath(lang, 'service-detail', 'injection-molding'), lang).toBe(wantInj);
      expect(sitePagePath(lang, 'service:sheet-metal'), lang).toBe(wantSheet);
      expect(sitePagePath(lang, 'service:injection-molding'), lang).toBe(wantInj);
    }
  });

  it('the old address redirects to the new one (trailing slash, encoded, English services segment); nothing else does', () => {
    for (const [lang, oldPath, newPath] of RENAMES) {
      expect(renamedServiceRedirectTarget(oldPath)).toBe(newPath);
      expect(renamedServiceRedirectTarget(`${oldPath}/`)).toBe(newPath);
      expect(contentAliasRedirectTarget(oldPath)).toBe(newPath);
      const oldSeg = oldPath.split('/').pop();
      expect(renamedServiceRedirectTarget(`/${lang}/services/${oldSeg}`)).toBe(newPath);
      expect(renamedServiceRedirectTarget(newPath)).toBeNull();
      expect(contentAliasRedirectTarget(newPath)).toBeNull();
      expect(renamedServiceRedirectTarget(`${oldPath}/x`)).toBeNull();
      expect(renamedServiceRedirectTarget(`/${lang}/blog/${oldSeg}`)).toBeNull();
    }
    // The old slug of one language is not an address in another.
    expect(renamedServiceRedirectTarget('/de/dienstleistungen/obrobka-bluzy')).toBeNull();
    expect(renamedServiceRedirectTarget('/pl/uslugi/frccsnyomas')).toBeNull();
    for (const lang of LANGUAGES) for (const id of SERVICE_IDS) {
      expect(renamedServiceRedirectTarget(localizedPath(lang, 'service-detail', id))).toBeNull();
    }
  });

  it('the new address is a service page, the old one is not a route of its own', () => {
    for (const [, oldPath, newPath, id] of RENAMES) {
      expect(parseRoute(newPath)).toMatchObject({ type: 'service-detail', serviceId: id });
      expect(parseRoute(oldPath)).toBeNull();
    }
  });

  it('rowLinkAliases no longer lists the new Polish address as dead; the old Hungarian alias leads to the new page', () => {
    const aliases = (rowLinkAliases as { aliases: Record<string, Record<string, string>> }).aliases;
    expect(aliases.pl['/pl/uslugi/obrobka-blach']).toBeUndefined();
    expect(contentAliasRedirectTarget('/hu/szolgaltatasok/muanyag-froccsontes')).toBe('/hu/szolgaltatasok/froccsontes');
  });
});

describe('renamed service slugs: Worker and middleware.ts', () => {
  it('the old address answers 301 to the new one, query string kept, the same in both', async () => {
    for (const [, oldPath, newPath] of RENAMES) {
      for (const path of [`${oldPath}?utm_source=x&a=1`, oldPath]) {
        const wk = await runWorker(path);
        const mw = await runMiddleware(path);
        const query = path.includes('?') ? path.slice(path.indexOf('?')) : '';
        expect(wk.outcome?.status, path).toBe(301);
        expect(wk.outcome?.headers, path).toEqual([['location', `${newPath}${query}`]]);
        expect(mw.outcome, path).toEqual(wk.outcome);
      }
    }
  });

  it('the new address is the document with its own canonical and only new addresses in hreflang', async () => {
    for (const [lang, oldPath, newPath] of RENAMES) {
      const wk = await runWorker(newPath, { emptyForUnknown: true });
      expect(wk.outcome?.status, newPath).toBe(200);
      const html = wk.outcome!.body;
      expect(html).toContain(`<link rel="canonical" href="${SITE}${newPath}"`);
      expect(html).toContain(`hreflang="${lang}" href="${SITE}${newPath}"`);
      expect(html).not.toContain(oldPath);
      const mw = await runMiddleware(newPath, { emptyForUnknown: true });
      expect(mw.outcome?.status).toBe(200);
      expect(mw.outcome?.body).toContain(`<link rel="canonical" href="${SITE}${newPath}"`);
    }
  });
});

/** The node:sqlite D1 stand-in (workers/shared/test/helpers/sqlite-driver.ts), loaded by a computed specifier like
 *  data-route.test.ts does (the helper uses Node types, outside this package's typecheck). Review fix-slugs. */
interface SqliteDb {
  exec(sql: string): void;
  rows(sql: string, ...params: Array<string | number | null>): Array<Record<string, unknown>>;
  close(): void;
}
const SQLITE_HELPER = new URL('../../shared/test/helpers/sqlite-driver.ts', (import.meta as unknown as { url: string }).url).pathname;

describe('migration 0006', () => {
  const load = async () => ((await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(p: URL, e: string): string }).readFileSync(MIGRATION_URL, 'utf8');

  it('only UPDATE statements, each guarded by the old address', async () => {
    const text = await load();
    const statements = text.split('\n').filter((l: string) => l.trim() && !l.startsWith('--'));
    expect(statements.length).toBeGreaterThan(2);
    for (const st of statements) {
      if (st.startsWith('UPDATE gsc_monitored_urls ')) {
        expect(st, st).toMatch(/^UPDATE gsc_monitored_urls SET url = 'https:\/\/www\.micronshub\.eu\/(pl\/uslugi\/obrobka-blach|hu\/szolgaltatasok\/froccsontes)' WHERE url = 'https:\/\/www\.micronshub\.eu\/(pl\/uslugi\/obrobka-bluzy|hu\/szolgaltatasok\/frccsnyomas)' AND NOT EXISTS \(SELECT 1 FROM gsc_monitored_urls WHERE url = '[^']+'\);$/);
        continue;
      }
      expect(st, st).toMatch(/^UPDATE (content_pages|service_pages|articles) SET /);
      expect(st, st).toMatch(/(json_extract\([^)]*\) = '\/(pl\/uslugi\/obrobka-bluzy|hu\/szolgaltatasok\/frccsnyomas)'|instr\(content, 'href="\/(pl\/uslugi\/obrobka-bluzy|hu\/szolgaltatasok\/frccsnyomas)"'\) > 0);$/);
    }
    expect(text).toContain(`WHERE language = 'pl' AND instr(content, 'href="/pl/uslugi/obrobka-bluzy"') > 0;`);
    expect(text).toContain(`WHERE language = 'hu' AND instr(content, 'href="/hu/szolgaltatasok/frccsnyomas"') > 0;`);
  });

  it('runs on the D1 schema after 0001-0004: rewrites the old links only, and a second run changes nothing', async () => {
    const text = await load();
    const { createSqliteDriver } = (await import(/* @vite-ignore */ SQLITE_HELPER)) as { createSqliteDriver(): SqliteDb };
    const db = createSqliteDriver(); // every workers/ops/migrations/*.sql applied, 0006 included
    try {
      db.exec(`DELETE FROM content_pages WHERE slug = 'home' AND language IN ('pl', 'hu');
        INSERT INTO content_pages (slug, language, title, meta_description, h1, lead_paragraph, sections, cross_links) VALUES
          ('home', 'pl', 't', 'm', 'h', 'l',
           '[{"cards":[{"href":"/pl/uslugi/obrobka-cnc"},{"href":"/pl/uslugi/obrobka-bluzy"}]}]',
           '[{"href":"/pl/uslugi/obrobka-cnc"},{"href":"/pl/uslugi/druk-3d"},{"href":"/pl/uslugi/obrobka-bluzy"}]'),
          ('home', 'hu', 't', 'm', 'h', 'l',
           '[{"cards":[{"href":"/a"},{"href":"/b"},{"href":"/c"},{"href":"/hu/szolgaltatasok/frccsnyomas"}]}]', '[]');
        INSERT INTO articles (title, slug, content, language) VALUES
          ('a', 'fix-slugs-a', '<p><a href="/pl/uslugi/obrobka-bluzy">blachy</a> <a href="/pl/uslugi/obrobka-cnc">cnc</a></p>', 'pl'),
          ('b', 'fix-slugs-b', '<p><a href="/hu/szolgaltatasok/frccsnyomas">x</a></p>', 'hu'),
          ('c', 'fix-slugs-c', '<p><a href="/pl/uslugi/obrobka-bluzy">x</a></p>', 'de');
        INSERT INTO gsc_monitored_urls (url, label, language) VALUES
          ('https://www.micronshub.eu/pl/uslugi/obrobka-bluzy', 'pl', 'pl'),
          ('https://www.micronshub.eu/hu/szolgaltatasok/frccsnyomas', 'hu', 'hu'),
          ('https://www.micronshub.eu/hu/szolgaltatasok/froccsontes', 'hu new', 'hu');`);
      const snapshot = () => JSON.stringify([
        db.rows(`SELECT language, sections, cross_links FROM content_pages WHERE slug = 'home' AND language IN ('pl', 'hu') ORDER BY language`),
        db.rows(`SELECT slug, content FROM articles WHERE slug LIKE 'fix-slugs-%' ORDER BY slug`),
        db.rows(`SELECT url FROM gsc_monitored_urls ORDER BY url`),
      ]);
      db.exec(text);
      const once = snapshot();
      const [pages, arts, urls] = JSON.parse(once) as [Array<Record<string, string>>, Array<Record<string, string>>, Array<Record<string, string>>];
      expect(pages.find((r) => r.language === 'pl')!.sections).toContain('/pl/uslugi/obrobka-blach');
      expect(pages.find((r) => r.language === 'pl')!.cross_links).toBe('[{"href":"/pl/uslugi/obrobka-cnc"},{"href":"/pl/uslugi/druk-3d"},{"href":"/pl/uslugi/obrobka-blach"}]');
      expect(pages.find((r) => r.language === 'hu')!.sections).toContain('/hu/szolgaltatasok/froccsontes');
      expect(arts.map((r) => r.content)).toEqual([
        '<p><a href="/pl/uslugi/obrobka-blach">blachy</a> <a href="/pl/uslugi/obrobka-cnc">cnc</a></p>',
        '<p><a href="/hu/szolgaltatasok/froccsontes">x</a></p>',
        '<p><a href="/pl/uslugi/obrobka-bluzy">x</a></p>', // other language: untouched
      ]);
      // pl renamed; hu old row kept because the new URL is already monitored (UNIQUE url), no failure.
      expect(urls.map((r) => r.url)).toEqual([
        'https://www.micronshub.eu/hu/szolgaltatasok/frccsnyomas',
        'https://www.micronshub.eu/hu/szolgaltatasok/froccsontes',
        'https://www.micronshub.eu/pl/uslugi/obrobka-blach',
      ]);
      db.exec(text);
      expect(snapshot()).toBe(once);
    } finally {
      db.close();
    }
  });

  it('the generator rewrites only links to the old addresses and keeps query and hash', () => {
    expect(gen.renameLink('/pl/uslugi/obrobka-bluzy')).toBe('/pl/uslugi/obrobka-blach');
    expect(gen.renameLink('/pl/uslugi/obrobka-bluzy/?a=1#x')).toBe('/pl/uslugi/obrobka-blach?a=1#x');
    expect(gen.renameLink('/hu/szolgaltatasok/frccsnyomas#faq')).toBe('/hu/szolgaltatasok/froccsontes#faq');
    expect(gen.renameLink('/pl/uslugi/obrobka-cnc')).toBeNull();
    expect(gen.renameLink('/pl/uslugi/obrobka-bluzy/x')).toBeNull();
    const plan = gen.planRows({ content_pages: [
      { slug: 'home', language: 'pl', cross_links: [{ href: '/pl/uslugi/obrobka-cnc' }, { href: '/pl/uslugi/obrobka-bluzy' }] },
    ] });
    expect(plan.statements).toHaveLength(1);
    expect(plan.statements[0]).toContain(`json_set(cross_links, '$[1].href', '/pl/uslugi/obrobka-blach')`);
    expect(plan.statements[0]).toContain(`json_extract(cross_links, '$[1].href') = '/pl/uslugi/obrobka-bluzy'`);
  });
});
