// Meta repair (SEO work order 2026-12-15, Phase 4.1 to 4.3): rule fixes without a model, model rewrites checked by
// meta-rules.ts and never cut, previous values in article_revisions, a dry run that writes nothing, and the nightly
// content-links steps (meta-plan, meta-<n>).

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { metaRepairCandidates, metaRepairPlan, parseMetaRepair, renderMetaRepairPrompt, repairMetaRows, type MetaRow } from '../../../src/content/meta-repair';
import { runContentLinks } from '../../../src/workflows/content-links';
import type { P5Ports } from '../../../src/ports/p5';
import { FakeStep } from '../../helpers/fake-step';
import { contentHarness, DATE, runByKey, T0, uuid } from './helpers';

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterAll(() => vi.restoreAllMocks());

const GOOD_DESC = 'How ISO 2768:2026 general tolerances apply to milled aluminium parts, with the four tolerance classes and typical values for 6061.';
const GOOD_EXCERPT = 'A practical guide to general tolerances on milled aluminium parts: the four classes of ISO 2768:2026 and what each one costs to hold.';
const row = (o: Partial<MetaRow>): MetaRow => ({ id: 'a', language: 'en', slug: 's', title: 'CNC tolerances for aluminium parts', meta_title: 'CNC tolerances | Microns Hub', meta_description: GOOD_DESC, excerpt: GOOD_EXCERPT, ...o });
const answer = (t: string, d: string, e: string) => `===META_TITLE===\n${t}\n===META_DESCRIPTION===\n${d}\n===EXCERPT===\n${e}\n===END===`;

describe('metaRepairPlan', () => {
  it('passes a row that meets every rule', () => {
    expect(metaRepairPlan(row({}))).toEqual({ ruleTitle: null, needTitle: false, needDescription: false, needExcerpt: false });
  });

  it('drops the suffix of a title over 60 when the topic fits', () => {
    const p = metaRepairPlan(row({ meta_title: 'Tolerance stack-up in CNC assemblies explained well | Microns Hub' }));
    expect(p.ruleTitle).toBe('Tolerance stack-up in CNC assemblies explained well');
    expect(p.needTitle).toBe(false);
  });

  it('rebuilds a cut title from the H1 when the H1 fits, else asks the model', () => {
    expect(metaRepairPlan(row({ meta_title: 'Toleranzen beim CNC-Fräsen von Aluminium und ...' , title: 'Toleranzen beim CNC-Fräsen' })).ruleTitle).toBe('Toleranzen beim CNC-Fräsen | Microns Hub');
    const long = metaRepairPlan(row({ meta_title: 'x...', title: 'A very long article heading that is well over the sixty character limit' }));
    expect(long).toMatchObject({ ruleTitle: null, needTitle: true });
  });

  it('flags cut, long and short descriptions and excerpts', () => {
    expect(metaRepairPlan(row({ meta_description: GOOD_DESC.slice(0, 120) + '...' })).needDescription).toBe(true);
    expect(metaRepairPlan(row({ meta_description: 'Short.' })).needDescription).toBe(true);
    expect(metaRepairPlan(row({ excerpt: GOOD_EXCERPT + ' ' + GOOD_EXCERPT })).needExcerpt).toBe(true);
  });
});

describe('prompt and parser', () => {
  it('renders the language name and the plain opening, without tables', () => {
    const p = renderMetaRepairPrompt(row({ language: 'fi', content: '<p>Alku <strong>teksti</strong>.</p><table><tr><td>SECRET</td></tr></table>' }));
    expect(p).toContain('in Finnish');
    expect(p).toContain('Alku teksti .');
    expect(p).not.toContain('SECRET');
  });

  it('parses the three values', () => {
    expect(parseMetaRepair(answer('T', 'D.', 'E.'))).toEqual({ title: 'T', description: 'D.', excerpt: 'E.' });
  });
});

describe('repairMetaRows', () => {
  function seeded() {
    const h = contentHarness();
    h.db.seed('articles', [
      { id: uuid('m1', 1), language: 'en', slug: 'ok', title: 'OK', status: 'published', meta_title: 'OK | Microns Hub', meta_description: GOOD_DESC, excerpt: GOOD_EXCERPT, content: '<p>x</p>', updated_at: 'T' },
      { id: uuid('m1', 2), language: 'de', slug: 'cut', title: 'Ein sehr langer Artikeltitel über CNC-Toleranzen bei Aluminiumteilen', status: 'published', meta_title: 'Ein sehr langer Artikeltitel über CNC-Toleranzen bei...', meta_description: 'Abgeschnitten...', excerpt: GOOD_EXCERPT, content: '<p>Text.</p>', updated_at: 'T' },
      { id: uuid('m1', 3), language: 'en', slug: 'long', title: 'Long', status: 'published', meta_title: 'Tolerance stack-up in CNC assemblies explained well | Microns Hub', meta_description: GOOD_DESC, excerpt: GOOD_EXCERPT, content: '<p>x</p>', updated_at: 'T' },
      { id: uuid('m1', 4), language: 'en', slug: 'draft', title: 'Draft', status: 'draft', meta_title: 'x...', meta_description: 'y', excerpt: 'z', content: '', updated_at: 'T' },
    ]);
    return h;
  }

  it('lists failing published rows, English first', async () => {
    const h = seeded();
    const c = await metaRepairCandidates(h.ports.db);
    expect(c.ids).toEqual([uuid('m1', 3), uuid('m1', 2)]);
    expect(c).toMatchObject({ byRule: 1, byModel: 1 });
  });

  it('writes rule and model values, keeps previous values, never cuts', async () => {
    const h = seeded();
    const prompts: string[] = [];
    const desc = 'Wie die Allgemeintoleranzen nach ISO 2768:2026 für gefräste Aluminiumteile gelten, mit den vier Klassen und ihren typischen Werten.';
    // first answer: title too long and description too short -> second call fixes both
    const answers = [answer('Ein viel zu langer Titel, der über sechzig Zeichen hinausgeht, ganz klar', 'Zu kurz.', 'x'), answer('CNC-Toleranzen bei Aluminiumteilen', desc, 'x')];
    const r = await repairMetaRows(h.ports.db, [uuid('m1', 2), uuid('m1', 3)], { write: true, changeSet: 'meta-test', call: async (p) => (prompts.push(p), answers.shift()!) });
    expect(prompts).toHaveLength(2);
    const de = h.db.rows('articles').find((x) => x.id === uuid('m1', 2))!;
    expect(de.meta_title).toBe('CNC-Toleranzen bei Aluminiumteilen | Microns Hub');
    expect(de.meta_description).toBe(desc);
    expect(de.excerpt).toBe(GOOD_EXCERPT);
    expect(h.db.rows('articles').find((x) => x.id === uuid('m1', 3))!.meta_title).toBe('Tolerance stack-up in CNC assemblies explained well');
    expect(r).toMatchObject({ rows: 2, changed: 2, written: 2, by_rule: 1, model_calls: 2, still_bad: 0, fields: { meta_title: 2, meta_description: 1, excerpt: 0 } });
    const revs = h.db.rows('article_revisions');
    expect(revs.find((x) => x.article_id === uuid('m1', 2) && x.field === 'meta_description')!.old_value).toBe('Abgeschnitten...');
    expect(revs).toHaveLength(3);
  });

  it('leaves a value it cannot bring into range as it was', async () => {
    const h = seeded();
    const r = await repairMetaRows(h.ports.db, [uuid('m1', 2)], { write: true, changeSet: 'meta-test', call: async () => answer('x'.repeat(80), 'Zu kurz.', 'x') });
    expect(r).toMatchObject({ model_calls: 2, still_bad: 1, written: 0 });
    expect(h.db.rows('articles').find((x) => x.id === uuid('m1', 2))!.meta_description).toBe('Abgeschnitten...');
  });

  it('dry run: counts, no model call, no write', async () => {
    const h = seeded();
    const call = vi.fn();
    const r = await repairMetaRows(h.ports.db, [uuid('m1', 2), uuid('m1', 3)], { write: false, changeSet: 'meta-test', call });
    expect(call).not.toHaveBeenCalled();
    expect(r).toMatchObject({ rows: 2, changed: 2, written: 0 });
    expect(h.db.rows('article_revisions')).toHaveLength(0);
  });

  it('runs as steps of the nightly content-links workflow', async () => {
    const h = seeded();
    const desc = 'Wie die Allgemeintoleranzen nach ISO 2768:2026 für gefräste Aluminiumteile gelten, mit den vier Klassen und ihren typischen Werten.';
    const p5 = { textLlm: { gemini: async () => ({ ok: true, text: answer('CNC-Toleranzen bei Aluminiumteilen', desc, 'x'), stop: 'STOP', model: 'gemini-2.5-flash-lite', usage: { model: 'gemini-2.5-flash-lite', input_tokens: 10, output_tokens: 5, cost_usd: 0.0001 } }) } } as unknown as P5Ports;
    const step = new FakeStep({ now: T0 });
    const r = await runContentLinks({ date: DATE }, `content-links-${DATE}`, { env: h.env, ports: h.ports, step, p5, sleep: async () => {} });
    expect(r.outcome).toBe('succeeded');
    expect(step.trace().map((n) => n.split(':')[0])).toEqual(expect.arrayContaining(['meta-plan', 'meta-1']));
    const out = runByKey(h, `content_daily.links:${DATE}`)!.output as { meta: Record<string, unknown> };
    expect(out.meta).toMatchObject({ candidates: 2, written: 2, still_bad: 0 });
  });

  it('monthly AI cost cap reached: the nightly steps apply rule fixes only, no model call', async () => {
    const h = seeded();
    h.setFlag({ value: { steps: ['sitemap'], max_cost_cents_per_month: 0 } });
    const gemini = vi.fn();
    const step = new FakeStep({ now: T0 });
    const r = await runContentLinks({ date: DATE }, `content-links-${DATE}`, { env: h.env, ports: h.ports, step, p5: { textLlm: { gemini } } as unknown as P5Ports, sleep: async () => {} });
    expect(r.outcome).toBe('succeeded');
    expect(gemini).not.toHaveBeenCalled();
    expect(h.db.rows('articles').find((x) => x.id === uuid('m1', 3))!.meta_title).toBe('Tolerance stack-up in CNC assemblies explained well');
    expect(h.db.rows('articles').find((x) => x.id === uuid('m1', 2))!.meta_description).toBe('Abgeschnitten...');
    expect(runByKey(h, `content_daily.links:${DATE}`)!.output).toMatchObject({ meta_model: 'monthly_cap' });
  });

  it('value.meta_repair "off" skips the steps', async () => {
    const h = seeded();
    h.setFlag({ value: { steps: ['sitemap'], meta_repair: 'off' } });
    const step = new FakeStep({ now: T0 });
    await runContentLinks({ date: DATE }, `content-links-${DATE}`, { env: h.env, ports: h.ports, step });
    expect(step.trace().map((n) => n.split(':')[0])).not.toContain('meta-plan');
  });
});
