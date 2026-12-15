// C5: translateToLanguage(). The parts the SEO work order (2026-12-15) left as they were are compared with the live
// translate-article v81 (test/oracles/translate-article.v81.ts, frozen) on bodies without links: table prompts, delimiter
// parse and fallbacks, guards, table placeholders (exact, tolerant and emergency restores), cell translation in chunks
// of 80, the 90 s table budget and broken-table repair. The main prompt is v2, so main prompts are not compared.
// The v2 behaviour has its own tests: links as <lN> tokens (checked, re-asked once, dropped to plain text, restored
// and compiled for the language), meta title and description by rule (re-asked, never cut).

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LANGUAGE_NAMES, TARGET_LANGS } from '../../../src/content/languages';
import { articleIndexFromRows, contextFromRows } from '../../../../shared/src/content/links';
import { normalizeInlineSpacing } from '../../../../shared/src/content/spacing';
import { fitMetaTitle, makeSlug, metaDescriptionOk, TranslationRejectedError, translateToLanguage, type OriginalArticle, type TranslateDeps } from '../../../src/content/translate';
import * as oracle from '../../oracles/translate-article.v81';
import { DEFAULT_META_DESCRIPTION, delimiterAnswer } from './fixtures';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const TABLE_A = "<table class='editor-table'><thead><tr><th>Property</th><th>6061-T6</th></tr></thead><tbody><tr><td>Yield</td><td><strong>276</strong> MPa</td></tr></tbody></table>";
const TABLE_B = '<table><tbody><tr><td>Ra 0.8 <em>µm</em> polished</td><td></td></tr></tbody></table>';

function original(o: Partial<OriginalArticle> = {}): OriginalArticle {
  const body = Array.from({ length: 40 }, (_, i) => `<p>Paragraph ${i} about anodised aluminium and tolerances.</p>`).join('\n');
  return {
    title: 'Anodising Aluminium Parts',
    content: `<p>Intro about anodising.</p>\n${TABLE_A}\n${body}\n${TABLE_B}\n<p>End.</p>`,
    excerpt: 'Excerpt.',
    metaTitle: 'Anodising | Microns Hub',
    metaDescription: DEFAULT_META_DESCRIPTION,
    ...o,
  };
}

type Kind = 'main' | 'table' | 'meta';
type Answer = (prompt: string, kind: Kind) => string | { status: number };

/** Main answer: the content part of the prompt with each paragraph marked, placeholders transformed by `ph`. */
function mainAnswer(o: { ph?: (c: string) => string; extra?: string; meta?: Partial<Parameters<typeof delimiterAnswer>[0]>; end?: boolean } = {}): Answer {
  return (prompt, kind) => {
    if (kind === 'table') {
      const n = Number(/\((\d+) cells total\)/.exec(prompt)![1]);
      const cells = prompt.split('CELLS TO TRANSLATE:\n')[1].split('\n---CELL---\n');
      expect(cells.length).toBe(n);
      return cells.map((c) => `T(${c})`).join('\n---CELL---\n');
    }
    const lang = /into ([A-Za-z]+)\./.exec(prompt)![1];
    let content = prompt.split('\nCONTENT:\n')[1].split('\n\nEXCERPT: ')[0].replace(/<p>Paragraph/g, `<p>${lang} paragraph`);
    if (o.ph) content = o.ph(content);
    if (o.extra) content += o.extra;
    return delimiterAnswer({ title: `${lang} Title Éé`, slug: `${lang}-titel ärger`, content, end: o.end, ...o.meta });
  };
}

/** Kind of a prompt (the table and meta prompts have their own first lines). */
function kindOf(prompt: string): Kind {
  if (prompt.startsWith('Translate the following table cell contents')) return 'table';
  if (prompt.startsWith('Rewrite the meta title')) return 'meta';
  return 'main';
}

interface Run {
  prompts: string[];
  result: { ok: true; value: Record<string, unknown> } | { ok: false; message: string };
}

async function runLive(orig: OriginalArticle, lang: string, answer: Answer, mainMs = 1000): Promise<Run> {
  let now = 1_000_000;
  const prompts: string[] = [];
  oracle.setOracleIo({
    now: () => now,
    setTimeout: (fn: () => void, ms: number) => {
      if (ms < 60_000) Promise.resolve().then(fn);
      return 0;
    },
    clearTimeout: () => {},
    fetch: async (_url: string, init: { body: string }) => {
      const prompt = JSON.parse(init.body).contents[0].parts[0].text as string;
      prompts.push(prompt);
      const kind = kindOf(prompt);
      if (kind === 'main') now += mainMs;
      const a = answer(prompt, kind === 'meta' ? 'main' : kind);
      if (typeof a !== 'string') return new Response('{}', { status: a.status });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: a }] }, finishReason: 'STOP' }] }), { status: 200 });
    },
  });
  try {
    return { prompts, result: { ok: true, value: await oracle.translateToLanguage(orig, (LANGUAGE_NAMES as Record<string, string>)[lang], lang) } };
  } catch (e) {
    return { prompts, result: { ok: false, message: (e as Error).message } };
  }
}

async function runPort(orig: OriginalArticle, lang: string, answer: Answer, mainMs = 1000, extra: Partial<TranslateDeps> = {}): Promise<Run & { tables: boolean | null; notes: string[] }> {
  let now = 1_000_000;
  const prompts: string[] = [];
  let tables: boolean | null = null;
  let notes: string[] = [];
  try {
    const r = await translateToLanguage(orig, (LANGUAGE_NAMES as Record<string, string>)[lang], lang, {
      ...extra,
      now: () => now,
      sleep: async () => {},
      call: async (prompt, kind) => {
        prompts.push(prompt);
        expect(kind).toBe(kindOf(prompt));
        if (kind === 'main') now += mainMs;
        const a = answer(prompt, kind);
        if (typeof a !== 'string') throw new Error(`Gemini API error: ${a.status}`);
        return a;
      },
    });
    const { tablesTranslated, notes: n, ...value } = r;
    tables = tablesTranslated;
    notes = n;
    return { prompts, result: { ok: true, value }, tables, notes };
  } catch (e) {
    expect(e).toBeInstanceOf(TranslationRejectedError);
    return { prompts, result: { ok: false, message: (e as Error).message }, tables, notes };
  }
}

async function same(orig: OriginalArticle, lang: string, answer: Answer, mainMs = 1000) {
  const live = await runLive(orig, lang, answer, mainMs);
  const port = await runPort(orig, lang, answer, mainMs);
  const tablePrompts = (ps: string[]) => ps.filter((p) => kindOf(p) === 'table');
  expect(tablePrompts(port.prompts)).toEqual(tablePrompts(live.prompts));
  expect(port.prompts.filter((p) => kindOf(p) === 'main').length).toBe(live.prompts.filter((p) => kindOf(p) === 'main').length);
  // v2 ends with the spacing pass around inline elements (Phase 2.3); the live result gets the same pass for comparison
  const liveResult = live.result.ok ? { ok: true as const, value: { ...live.result.value, content: normalizeInlineSpacing(String(live.result.value.content)) } } : live.result;
  expect(port.result).toEqual(liveResult);
  return port;
}

describe('translateToLanguage: the unchanged parts against the live function', () => {
  for (const lang of TARGET_LANGS) {
    it(`${lang}: prompts and result equal (tables translated)`, async () => {
      const r = await same(original(), lang, mainAnswer());
      expect(r.result.ok).toBe(true);
      expect(r.tables).toBe(true);
      expect(r.prompts.length).toBe(2);
    });
  }

  it('placeholders with spaces are restored by the tolerant patterns', async () => {
    await same(original(), 'de', mainAnswer({ ph: (c) => c.replace('<!--TABLE_1-->', '<!-- TABLE_1 -->').replace('<!--TABLE_0-->', '<!--TABLE0-->') }));
  });

  it('1-based placeholders and an old-style placeholder', async () => {
    await same(original(), 'fr', mainAnswer({ ph: (c) => c.replace('<!--TABLE_1-->', '<!--TABLE_2-->').replace('<!--TABLE_0-->', '__TABLE_PLACEHOLDER_0__') }));
  });

  it('a dropped placeholder, a duplicated one and an unclosed table in the answer', async () => {
    await same(original(), 'it', mainAnswer({ ph: (c) => c.replace('<!--TABLE_0-->', '').replace('<!--TABLE_1-->', '<!--TABLE_1--><!--TABLE_1-->'), extra: "\n<table class='x'><tr><td>open" }));
  });

  it('table cells: more than 80 cells go in two chunks; a changed separator is re-split', async () => {
    const rowsHtml = Array.from({ length: 50 }, (_, i) => `<tr><td>a${i}</td><td>b${i}</td></tr>`).join('');
    const big = original({ content: original().content.replace(TABLE_B, `<table><tbody>${rowsHtml}</tbody></table>`) });
    const r = await same(big, 'nl', (prompt, kind) => {
      if (kind === 'table') {
        const cells = prompt.split('CELLS TO TRANSLATE:\n')[1].split('\n---CELL---\n');
        return cells.map((c) => `X ${c}`).join(' ---cell--- ');
      }
      return mainAnswer()(prompt, kind);
    });
    expect(r.prompts.length).toBe(3);
  });

  it('a failed table call keeps the English tables', async () => {
    const r = await same(original(), 'sv', (prompt, kind) => (kind === 'table' ? { status: 400 } : mainAnswer()(prompt, kind)));
    expect(r.tables).toBe(false);
    expect(String((r.result as { value: Record<string, unknown> }).value.content)).toContain(TABLE_A);
  });

  it('main call over 90 s: table translation skipped', async () => {
    const r = await same(original(), 'hu', mainAnswer(), 95_000);
    expect(r.prompts.length).toBe(1);
    expect(r.tables).toBe(false);
  });

  it('answers without ===END===, without excerpt and meta delimiters', async () => {
    await same(original(), 'cs', mainAnswer({ end: false }));
    await same(original(), 'da', (prompt, kind) => {
      const full = mainAnswer()(prompt, kind) as string;
      return kind === 'main' ? full.split('===EXCERPT===')[0] : full;
    });
  });

  it('rejections: no usable content, and content under 200 characters', async () => {
    const none = await same(original(), 'fi', () => 'sorry');
    expect(none.result.ok).toBe(false);
    const short = await same(original(), 'nb', (p, k) => (k === 'main' ? delimiterAnswer({ title: 't', slug: 's', content: 'x'.repeat(150) }) : ''));
    expect(short.result).toEqual({ ok: false, message: 'Translated content for Norwegian is empty or truncated (150 chars)' });
  });

  it('no tables: one call, tablesTranslated null', async () => {
    const r = await same(original({ content: original().content.replace(TABLE_A, '').replace(TABLE_B, '') }), 'es', mainAnswer());
    expect(r.prompts.length).toBe(1);
    expect(r.tables).toBe(null);
  });

  it('makeSlug equals the live helper', () => {
    for (const t of ['Élégant Ünïcode — Title!', '  a  b  ', 'Česká tvorba řešení']) expect(makeSlug(t)).toBe(oracle.makeSlug(t));
  });
});

// ----- v2: links as tokens, meta by rule (SEO work order 2026-12-15, Phase 2.2) -----

const STEEL = '71000000-0000-4000-8000-000000000001';
const LINK_ROWS = [
  { translation_id: STEEL, language: 'en', slug: 'steel-guide', status: 'published' },
  { translation_id: STEEL, language: 'fi', slug: 'teras-opas', status: 'published' },
  { translation_id: STEEL, language: 'de', slug: 'stahl-leitfaden', status: 'published' },
];
const LINKS = { ctx: contextFromRows(LINK_ROWS), index: articleIndexFromRows(LINK_ROWS) };
const LINKED = original({
  content: `<p>Intro about <a data-link="article:${STEEL}" href="/en/blog/steel-guide">steel grades</a> and an old <a href="/en/services/cnc-machining" target="_blank">CNC machining</a> link, <a href="/en/blog/steel-guide">again</a>.</p>\n${TABLE_A}\n${Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} about anodised aluminium and tolerances.</p>`).join('\n')}`,
});

/** Main answer that maps each token's words with `words` and keeps (or breaks with `edit`) the tokens. */
function tokenAnswer(edit: (c: string, call: number) => string = (c) => c, meta: Partial<Parameters<typeof delimiterAnswer>[0]> = {}): Answer & { mains: () => number } {
  let mains = 0;
  const f = ((prompt: string, kind: Kind) => {
    if (kind === 'table') return mainAnswer()(prompt, kind);
    if (kind === 'meta') return '===META_TITLE===\nNoch zu lang '.concat('x'.repeat(60), '\n===META_DESCRIPTION===\nkurz\n===END===');
    mains++;
    const content = prompt.split('\nCONTENT:\n')[1].split('\n\nEXCERPT: ')[0];
    return delimiterAnswer({ title: 'Eloxieren von Aluminiumteilen', slug: 'eloxieren', content: edit(content.replace(/Paragraph/g, 'Absatz'), mains), ...meta });
  }) as Answer & { mains: () => number };
  f.mains = () => mains;
  return f;
}

describe('translateToLanguage v2: links', () => {
  it('the model sees numbered tokens only; the result carries references with the local address', async () => {
    const answer = tokenAnswer();
    const r = await runPort(LINKED, 'fi', answer, 1000, { links: LINKS });
    const main = r.prompts.find((p) => kindOf(p) === 'main')!;
    expect(main).toContain('<l1>steel grades</l1>');
    expect(main).toContain('<l2>CNC machining</l2>');
    expect(main.split('\nCONTENT:\n')[1]).not.toMatch(/href|data-link|target=/);
    const content = String((r.result as { value: Record<string, unknown> }).value.content);
    expect(content).toContain(`<a href="/fi/blogi/teras-opas" data-link="article:${STEEL}">steel grades</a>`);
    expect(content).toContain('<a href="/fi/palvelut/cnc-työstö" data-link="page:services/cnc-machining">CNC machining</a>');
    expect(content).not.toContain('target=');
    expect(content).not.toMatch(/<\/?l\d/);
    expect(answer.mains()).toBe(1);
    expect(r.notes).toEqual([]);
  });

  it('a broken token: one repeat naming the error; an intact second answer is used', async () => {
    const answer = tokenAnswer((c, call) => (call === 1 ? c.replace('<l2>', '').replace('</l2>', '') : c));
    const r = await runPort(LINKED, 'de', answer, 1000, { links: LINKS });
    expect(answer.mains()).toBe(2);
    const retry = r.prompts.filter((p) => kindOf(p) === 'main')[1];
    expect(retry).toContain('YOUR PREVIOUS ANSWER BROKE THESE LINK TAGS');
    expect(retry).toContain('<l2>: missing');
    expect(r.notes).toEqual(['links_retried']);
    expect(String((r.result as { value: Record<string, unknown> }).value.content)).toContain('data-link="page:services/cnc-machining"');
  });

  it('broken twice: that link becomes plain text, the others stay, nothing is guessed', async () => {
    const answer = tokenAnswer((c) => c.replace('<l1>steel grades</l1>', '<l1>Stahlsorten</l1><l1>x</l1>'));
    const r = await runPort(LINKED, 'de', answer, 1000, { links: LINKS });
    expect(answer.mains()).toBe(2);
    expect(r.notes).toEqual(['links_dropped:1']);
    const content = String((r.result as { value: Record<string, unknown> }).value.content);
    expect(content).toContain('Intro about Stahlsortenx and');
    expect(content).not.toContain('stahl-leitfaden">Stahlsorten');
    expect(content).toContain(`<a href="/de/blog/stahl-leitfaden" data-link="article:${STEEL}">again</a>`);
    expect(content).not.toMatch(/<\/?l\d/);
  });

  it('without link data the addresses wait for the nightly pass; spacing is still fixed', async () => {
    const answer = tokenAnswer((c) => c.replace('<l2>CNC machining</l2> link,', '<l2>CNC machining</l2>link,'));
    const r = await runPort(LINKED, 'de', answer);
    const content = String((r.result as { value: Record<string, unknown> }).value.content);
    expect(content).toContain('<a href="/en/services/cnc-machining" target="_blank">CNC machining</a> link,');
  });
});

describe('translateToLanguage v2: meta title and description', () => {
  it('fitMetaTitle: brand added when it fits, dropped when the topic alone fits, null when the topic is too long', () => {
    expect(fitMetaTitle('Eloxieren von Aluminium')).toBe('Eloxieren von Aluminium | Microns Hub');
    expect(fitMetaTitle('Eloxieren von Aluminium | Microns Hub')).toBe('Eloxieren von Aluminium | Microns Hub');
    const t52 = 'Toleranzen beim CNC-Fräsen von Aluminium und Messing';
    expect(t52.length).toBe(52);
    expect(fitMetaTitle(`${t52} | Microns Hub`)).toBe(t52);
    expect(fitMetaTitle('x'.repeat(61))).toBeNull();
    expect(fitMetaTitle('Eloxieren von Aluminium...')).toBeNull();
    expect(metaDescriptionOk(DEFAULT_META_DESCRIPTION)).toBe(true);
    expect(metaDescriptionOk(`${DEFAULT_META_DESCRIPTION.slice(0, 140)}...`)).toBe(false);
    expect(metaDescriptionOk('Kurz.')).toBe(false);
  });

  it('out of range: two meta calls, then the H1 for the title; a description still out of range is kept whole and noted', async () => {
    const answer = tokenAnswer(undefined, { metaTitle: `${'Sehr langer Titel '.repeat(5)}| Microns Hub`, metaDescription: 'Zu kurz.' });
    const r = await runPort(LINKED, 'de', answer, 1000, { links: LINKS });
    expect(r.prompts.filter((p) => kindOf(p) === 'meta')).toHaveLength(2);
    const v = (r.result as { value: Record<string, unknown> }).value;
    expect(v.metaTitle).toBe('Eloxieren von Aluminiumteilen | Microns Hub');
    expect(v.metaDescription).toBe('kurz');
    expect(r.notes).toEqual(['meta_description_length:4']);
    expect(`${v.metaTitle}${v.metaDescription}`).not.toMatch(/\.\.\.|…/);
  });

  it('a good second answer from the meta call is used', async () => {
    const good = 'Wie Aluminiumteile eloxiert werden: Schichtdicken von 5 bis 25 µm, Toleranzzugaben für Passungen und die Wahl zwischen Typ II und Typ III.';
    const base = tokenAnswer(undefined, { metaDescription: 'Zu kurz.' });
    const answer: Answer = (p, k) => (k === 'meta' ? `===META_TITLE===\nEloxieren | Microns Hub\n===META_DESCRIPTION===\n${good}\n===END===` : base(p, k));
    const r = await runPort(LINKED, 'de', answer, 1000, { links: LINKS });
    expect(r.prompts.filter((p) => kindOf(p) === 'meta')).toHaveLength(1);
    expect((r.result as { value: Record<string, unknown> }).value.metaDescription).toBe(good);
    expect(r.notes).toEqual([]);
  });
});

describe('translateToLanguage: figure drawings (SEO work order Phase 7.1 item 8)', () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" role="img" viewBox="0 0 720 360" width="720" height="360"><title>Tab layout on a plate</title><rect x="10" y="10" width="100" height="50" fill="#e5e7eb"/><text x="20" y="40">Holding tab</text><text x="20" y="80">0.5 mm</text></svg>';
  const FIG = `<figure class="article-figure">${SVG}<figcaption>Illustration: tabs between the part and the frame.</figcaption></figure>`;
  const body = Array.from({ length: 20 }, (_, i) => `<p>Paragraph ${i} about holding tabs and fixtures.</p>`).join('');

  it('hides the drawing from the main call, puts it back and translates its words only', async () => {
    const prompts: string[] = [];
    const deps: TranslateDeps = {
      now: () => 0,
      call: async (prompt, kind) => {
        prompts.push(prompt);
        if (kind === 'main') {
          expect(prompt).not.toContain('<svg');
          expect(prompt).toContain('<!--SVG_0-->');
          const content = /<!--SVG_0-->/.test(prompt) ? `<figure class="article-figure"><!--SVG_0--><figcaption>Abbildung: Stege.</figcaption></figure>${body}` : body;
          return delimiterAnswer({ title: 'Haltestege', slug: 'haltestege', content });
        }
        if (kind === 'table') return 'Steglage auf einer Platte\n---CELL---\nHaltesteg';
        return '';
      },
    };
    const r = await translateToLanguage({ title: 'Tabs', content: FIG + body, excerpt: 'x', metaTitle: 'Tabs', metaDescription: DEFAULT_META_DESCRIPTION }, 'German', 'de', deps);
    expect(r.content).toContain('<title>Steglage auf einer Platte</title>');
    expect(r.content).toContain('>Haltesteg</text>');
    expect(r.content).toContain('>0.5 mm</text>');
    expect(r.content).toContain('viewBox="0 0 720 360"');
    expect(r.notes).not.toContain('svg_labels_kept');
  });

  it('a lost placeholder goes back into its empty figure; a failed label call keeps the English words', async () => {
    const deps: TranslateDeps = {
      now: () => 0,
      call: async (_prompt, kind) => {
        if (kind === 'main') return delimiterAnswer({ title: 'Haltestege', slug: 'haltestege', content: `<figure class="article-figure"><figcaption>Abbildung.</figcaption></figure>${body}` });
        throw new Error('down');
      },
    };
    const r = await translateToLanguage({ title: 'Tabs', content: FIG + body, excerpt: 'x', metaTitle: 'Tabs', metaDescription: DEFAULT_META_DESCRIPTION }, 'German', 'de', deps);
    expect(r.content).toContain('<figure class="article-figure"><svg');
    expect(r.content).toContain('<title>Tab layout on a plate</title>');
    expect(r.notes).toContain('svg_labels_kept');
  });
});
