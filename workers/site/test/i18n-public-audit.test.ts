// i18n-public-audit (14 Dec 2026): one address per page and language, old translated or dead addresses answer
// with a 301, and migration 0004 only rewrites what it should.
import { describe, expect, it } from 'vitest';
import { LANGUAGES, SERVICE_IDS, type Lang } from '../../../middleware/types';
import { localizedPath, resolvePageType, SLUGS } from '../../../middleware/slugs';
import {
  contentAliasRedirectTarget, educationAliasRedirectTarget, educationPath, legalPath, rowLinkAliasRedirectTarget,
  sitePagePath,
} from '../../../middleware/legal';
import { translateUrlSlug, reverseTranslateUrlSlug } from '../../../src/utils/urlSlugTranslator';
import { URL_SLUGS } from '../../../src/i18n-url-slugs';
import rowLinkAliases from '../../../middleware/data/rowLinkAliases.json';
import { COMPANY, companyAddress, contentPageView } from '../../../middleware/labels/contentPageLabels';
import { t as translate } from '../../../middleware/i18n';
// @ts-expect-error plain .mjs module without types
import * as gen from '../../../scripts/rebuild/build-i18n-rows-migration.mjs';

// node:fs through a variable specifier: the Worker tsconfig has no Node types (same as check-bundle.test.ts).
const NODE_FS: string = 'node:fs';
const MIGRATION_URL = new URL(`../../../${gen.MIGRATION}`, (import.meta as unknown as { url: string }).url);
const slugT = (lang: string) => ((key: string, opts?: { defaultValue?: string }) =>
  (URL_SLUGS as Record<string, Record<string, string>>)[lang]?.[key] ?? opts?.defaultValue ?? key) as never;

describe('education page: one address per language', () => {
  it('links use /{lang}/education (cs: /cs/vzdelavani)', () => {
    for (const lang of LANGUAGES) {
      const want = lang === 'cs' ? 'vzdelavani' : 'education';
      expect(educationPath(lang)).toBe(`/${lang}/${want}`);
      expect(translateUrlSlug('education', lang, slugT(lang)), lang).toBe(want);
      // the Worker has a document at that address
      const route = resolvePageType(lang, [want]);
      expect(route?.type, lang).toBe('content-page');
    }
  });

  it('the old translated segments answer with a 301 and still open the page on the client', () => {
    expect(educationAliasRedirectTarget('/de/bildung')).toBe('/de/education');
    expect(educationAliasRedirectTarget('/it/istruzione/')).toBe('/it/education');
    expect(educationAliasRedirectTarget('/sv/utbildning')).toBe('/sv/education');
    expect(contentAliasRedirectTarget('/de/bildung')).toBe('/de/education');
    for (const p of ['/de/education', '/cs/vzdelavani', '/en/education', '/fr/education', '/de/bildung/x', '/de', '/bildung']) {
      expect(educationAliasRedirectTarget(p), p).toBeNull();
    }
    for (const lang of LANGUAGES) {
      const old = (URL_SLUGS as Record<string, Record<string, string>>)[lang].url_slug_education;
      expect(reverseTranslateUrlSlug(old, lang, slugT(lang)), lang).toBe('education');
    }
  });
});

describe('page addresses: router, Worker and migration agree', () => {
  it('sitePagePath equals the Worker address of every page in every language', () => {
    for (const lang of LANGUAGES) {
      expect(sitePagePath(lang, 'home')).toBe(localizedPath(lang, 'homepage'));
      expect(sitePagePath(lang, 'services')).toBe(localizedPath(lang, 'services-index'));
      for (const id of SERVICE_IDS) expect(sitePagePath(lang, `service:${id}`), `${lang} ${id}`).toBe(localizedPath(lang, 'service-detail', id));
      for (const page of ['about', 'contact', 'quote', 'industries', 'our-work'] as const) {
        expect(sitePagePath(lang, page), `${lang} ${page}`).toBe(localizedPath(lang, page));
      }
      expect(sitePagePath(lang, 'blog')).toBe(localizedPath(lang, 'blog-index'));
      expect(sitePagePath(lang, 'legal-notice')).toBe(legalPath(lang, 'legal-notice'));
      expect(sitePagePath(lang, 'nothing')).toBeNull();
    }
  });

  it('the migration generator builds the same addresses', () => {
    const slugs = gen.loadUrlSlugs();
    for (const lang of LANGUAGES) for (const page of gen.PAGES as string[]) {
      expect(gen.pagePath(slugs, lang, page), `${lang} ${page}`).toBe(sitePagePath(lang, page));
    }
  });
});

describe('dead addresses the rows linked to', () => {
  const aliases = (rowLinkAliases as { aliases: Record<string, Record<string, string>> }).aliases;
  const known = new Set<string>();
  for (const lang of LANGUAGES) for (const page of gen.PAGES as string[]) known.add(sitePagePath(lang, page)!);

  it('every alias is a dead address, names a real page and answers with a 301 to it', () => {
    let n = 0;
    for (const [lang, table] of Object.entries(aliases)) {
      expect(LANGUAGES as readonly string[]).toContain(lang);
      for (const [path, page] of Object.entries(table)) {
        n++;
        expect(path.startsWith(`/${lang}/`), path).toBe(true);
        expect(known.has(path), `${path} is a live page`).toBe(false);
        const target = sitePagePath(lang, page);
        expect(target, `${path} -> ${page}`).not.toBeNull();
        expect(known.has(target!)).toBe(true);
        expect(contentAliasRedirectTarget(path), path).toBe(target);
        expect(contentAliasRedirectTarget(`${path}/`), path).toBe(target);
      }
    }
    expect(n).toBeGreaterThan(90);
  });

  it('never redirects a live page', () => {
    for (const path of known) expect(contentAliasRedirectTarget(path), path).toBeNull();
    for (const lang of LANGUAGES) {
      expect(rowLinkAliasRedirectTarget(`/${lang}/${SLUGS[lang as Lang].blog}/some-article`)).toBeNull();
      expect(rowLinkAliasRedirectTarget(`/${lang}/cookie-policy`)).toBeNull();
      expect(rowLinkAliasRedirectTarget(`/${lang}/login`)).toBeNull();
    }
  });
});

describe('migration 0004 generator', () => {
  const slugs = gen.loadUrlSlugs();
  const aliases = (rowLinkAliases as { aliases: Record<string, Record<string, string>> }).aliases;

  it('rewrites dead links by what they point at, keeps live links, fragments and other paths', () => {
    const rows = [{
      slug: 'about', language: 'de', localized_slug: 'ueber-uns',
      cross_links: [
        { label: 'Referenzen', href: '/de/referenzen' },
        { label: 'Kontakt', href: '/de/kontakt' },
        { label: 'Bildung', href: '/de/bildung#preise' },
        { label: 'Bild', href: '/images/workshop/a.webp' },
        { label: 'Extern', href: 'https://example.org/de/referenzen' },
      ],
      sections: JSON.stringify([{ type: 'cta', button_href: '/de/dienstleistungen/cnc-bearbeitung', image_url: '/de/referenzen' }]),
    }];
    const plan = gen.planRows({ content_pages: rows }, slugs, aliases);
    expect(plan.unknown).toEqual([]);
    expect(plan.statements).toHaveLength(2);
    expect(plan.statements[0]).toContain("json_set(cross_links, '$[0].href', '/de/unsere-arbeit')");
    expect(plan.statements[0]).toContain("WHERE slug = 'about' AND language = 'de' AND json_extract(cross_links, '$[0].href') = '/de/referenzen';");
    expect(plan.statements[1]).toContain("json_set(cross_links, '$[2].href', '/de/education#preise')");
  });

  it('reports a link it cannot place instead of guessing', () => {
    const plan = gen.planRows({ service_pages: [{ slug: 'index', language: 'de', cross_links: [{ href: '/de/gibt-es-nicht' }] }] }, slugs, aliases);
    expect(plan.statements).toEqual([]);
    expect(plan.unknown).toHaveLength(1);
  });

  it('sets localized_slug to the segment of the page address', () => {
    const plan = gen.planRows({ content_pages: [
      { slug: 'our-work', language: 'cs', localized_slug: 'projekty' },
      { slug: 'our-work', language: 'de', localized_slug: 'unsere-arbeit' },
      { slug: 'education', language: 'de', localized_slug: 'education' },
    ] }, slugs, aliases);
    expect(plan.statements).toHaveLength(1);
    expect(plan.statements[0]).toContain("SET localized_slug = 'nase-prace'");
    expect(plan.statements[0]).toContain("AND localized_slug = 'projekty';");
  });

  it('replaces an English excerpt or description by the opening of the translated article, and only those', () => {
    const content = "<div><p>Kurz.</p><p>Die Dimensionsstabilität von Präzisionsbuchsen entscheidet über die Lebensdauer einer Baugruppe. Für Ingenieure zählt z. B. die Feuchtigkeitsaufnahme. Dieser Satz ist lang genug, damit der Absatz die Grenze für die Beschreibung sicher überschreitet und gekürzt werden muss.</p></div>";
    const plan = gen.planArticles([
      { slug: 'a', language: 'de', title: 'POM-C vs. Nylon', excerpt: 'Complete engineering analysis comparing the materials and their stability.', meta_description: 'Kurze deutsche Beschreibung des Artikels.', content },
      { slug: 'b', language: 'de', title: 'Deutsch', excerpt: 'Schon deutsch, mit Design for Manufacturing.', meta_description: 'Auch deutsch.', content },
      { slug: 'c', language: 'fi', title: 'Flash Prevention', excerpt: 'Learn the basics and the details of this topic.', meta_description: '', content: '<p>This article is still in English and the body has not been translated at all, which the generator must notice.</p>' },
      { slug: 'd', language: 'en', title: 'English', excerpt: 'The article and the summary are English.', meta_description: '', content },
    ]);
    expect(plan.statements).toHaveLength(1);
    expect(plan.statements[0]).toContain("UPDATE articles SET excerpt = 'Die Dimensionsstabilität von Präzisionsbuchsen entscheidet über die Lebensdauer einer Baugruppe. Für Ingenieure zählt z. B. die Feuchtigkeitsaufnahme.'");
    expect(plan.statements[0]).toContain("WHERE slug = 'a' AND language = 'de' AND excerpt = 'Complete engineering analysis comparing the materials and their stability.';");
    expect(plan.skipped).toHaveLength(1);
    expect(plan.skipped[0]).toContain('articles/fi/c');
  });

  it('opening() keeps whole sentences inside the limit, or cuts at a word with an ellipsis', () => {
    expect(gen.opening('Eins zwei drei. Vier fünf sechs. Sieben.', 32, 5)).toBe('Eins zwei drei. Vier fünf sechs.');
    const cut = gen.opening('Ein sehr langer Satz ohne Ende der immer weiter geht und geht', 30, 10);
    expect(cut.endsWith('…')).toBe(true);
    expect(cut.length).toBeLessThanOrEqual(30);
    expect(gen.looksEnglish('Design for Manufacturing: Rillet operationer vs. lige mønstre')).toBe(false);
    expect(gen.looksEnglish('Ontwerp van de behuizing en de afdichting voor IP65')).toBe(false);
    expect(gen.looksEnglish('Learn the process and its limits with your team')).toBe(true);
  });

  it('looksEnglish with the row language also finds English that has only common function words (review)', () => {
    const missed = 'Expert guide on controlling wall thickness uniformity to prevent warpage in large flat injection molded parts. Design principles, cooling optimization.';
    expect(gen.looksEnglish(missed)).toBe(false);
    for (const lang of LANGUAGES.filter((l) => l !== 'en')) expect(gen.looksEnglish(missed, lang), lang).toBe(true);
    // words shared with the row language do not count
    expect(gen.looksEnglish('De behuizing is in twee delen of in een stuk te maken, en dat is voor de montage van belang.', 'nl')).toBe(false);
    expect(gen.looksEnglish('Varmeafledning er flaskehalsen i cyklustiden, og køling udgør 60-80% for de fleste emner i dag.', 'da')).toBe(false);
    expect(gen.looksEnglish('Il design del pannello in lamiera è critico per la produzione e per il montaggio in serie.', 'it')).toBe(false);
    expect(gen.looksEnglish('Suunnittelu on tärkein vaihe, ja se on tehtävä ennen muotin valmistusta.', 'fi')).toBe(false);
  });

  it('translates the English titles of translated articles and reports the ones it cannot', () => {
    const body = '<p>' + 'Az expandált lemez és a perforált lemez közötti választás meghatározza a védőburkolat tömegét és merevségét. '.repeat(2) + '</p>';
    const [key, fix] = Object.entries(gen.TITLE_FIXES as Record<string, [string, string]>).find(([k]) => k.startsWith('hu/'))!;
    const plan = gen.planArticles([
      { slug: key.slice(3), language: 'hu', title: fix[0], excerpt: 'Magyar kivonat a cikkhez.', meta_description: 'Magyar leírás a cikkhez.', content: body },
      { slug: 'masik', language: 'hu', title: 'How to choose the right material for your part', excerpt: 'Magyar kivonat.', meta_description: 'Magyar leírás.', content: body },
    ]);
    expect(plan.statements).toHaveLength(1);
    expect(plan.statements[0]).toContain(`SET title = '${fix[1]}'`);
    expect(plan.statements[0]).toContain(`AND title = '${fix[0]}';`);
    expect(plan.skipped.join('\n')).toContain('articles/hu/masik: the title is English');
  });

  it('the committed migration is data-only, guarded and within the D1 statement size', async () => {
    const fs = (await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(p: URL, e: string): string };
    const text = fs.readFileSync(MIGRATION_URL, 'utf8');
    const lines: string[] = text.split('\n').filter((l: string) => l && !l.startsWith('--'));
    expect(lines.length).toBeGreaterThan(500);
    for (const line of lines) {
      expect(line).toMatch(/^UPDATE (content_pages|service_pages|articles) SET /);
      expect(line).toMatch(/ WHERE slug = '.*' AND language = '[a-z]{2}' AND .+;$/);
      expect(line).not.toMatch(/\b(DELETE|DROP|INSERT|ALTER|BEGIN|COMMIT)\b/);
      expect(new TextEncoder().encode(line).length).toBeLessThan(100_000);
    }
    // nothing English is written into a non-English article
    // (review: the row language is passed, so the wider check with English function words applies; titles too)
    for (const line of lines.filter((l) => l.startsWith('UPDATE articles'))) {
      const m = line.match(/SET (?:excerpt|meta_description|title) = '((?:[^']|'')*)'/);
      const lang = line.match(/ AND language = '([a-z]{2})' AND /);
      expect(m, line.slice(0, 80)).not.toBeNull();
      expect(lang, line.slice(0, 80)).not.toBeNull();
      expect(gen.looksEnglish(m![1], lang![1]), m![1]).toBe(false);
    }
  });
});

describe('company address in the page language', () => {
  it('keeps street, postcode and town, translates island and country through t()', () => {
    const seen: string[] = [];
    const t = (key: string, fallback: string) => { seen.push(key); return key === 'mh_place_country' ? 'Griechenland' : key === 'mh_place_region' ? 'Kreta' : fallback; };
    expect(companyAddress(t)).toBe(`${COMPANY.street}, ${COMPANY.postcode} ${COMPANY.city}, Kreta, Griechenland`);
    expect(seen).toEqual(['mh_place_region', 'mh_place_country']);
  });

  it('the contact view uses it in every language', () => {
    for (const lang of LANGUAGES) {
      const view = contentPageView('contact', null, lang, (k, d) => translate(lang, k, d));
      const direct = view.sections.find((s) => s.kind === 'direct');
      expect(direct && 'rows' in direct && direct.rows.some((r) => r.value === companyAddress((k, d) => translate(lang, k, d))), lang).toBe(true);
    }
  });
});

// Review of the step: the two fragments the lead merges are complete, and the brass note says brass.
describe('i18n fragments of the step', () => {
  const read = async (name: string) => {
    const fs = (await import(/* @vite-ignore */ NODE_FS)) as { readFileSync(p: URL, e: string): string };
    const url = new URL(`../../../scripts/rebuild/i18n-fragments/${name}`, (import.meta as unknown as { url: string }).url);
    return JSON.parse(fs.readFileSync(url, 'utf8')) as Record<string, Record<string, string>>;
  };
  const placeholders = (s: string) => (s.match(/\{\{?\w+\}?\}/g) ?? []).sort().join(',');

  for (const name of ['i18n-public-audit.json', 'i18n-public-audit-review.json']) {
    it(`${name}: every key has the 14 languages, a text, and the placeholders of the English text`, async () => {
      const fragment = await read(name);
      expect(Object.keys(fragment).length).toBeGreaterThan(0);
      for (const [key, values] of Object.entries(fragment)) {
        expect(Object.keys(values).sort(), key).toEqual([...LANGUAGES].sort());
        for (const lang of LANGUAGES) {
          expect(values[lang].trim().length, `${key} ${lang}`).toBeGreaterThan(0);
          expect(values[lang], `${key} ${lang}`).not.toMatch(/TODO|FIXME/);
          expect(placeholders(values[lang]), `${key} ${lang}`).toBe(placeholders(values.en));
        }
      }
    });
  }

  it('the free-cutting note is only used for brass and never says steel', async () => {
    const note = (await read('i18n-public-audit.json')).mh_q_note_free_cutting;
    for (const lang of LANGUAGES) expect(note[lang], lang).not.toMatch(/stahl|stål|staal|stal\b|ocel|acél|teräs|acciaio|acier|acero|aço/i);
  });
});
