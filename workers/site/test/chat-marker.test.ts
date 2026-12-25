// The mark of the website assistant in the page head (src/seo/handler.ts, roadmap WP 3.3): off = the bytes of before.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FLAG_REGISTRY } from '../../shared/src/flags/registry';
import { handleSiteFlags } from '../src/site-flags';
import { MemoryKV } from './helpers/kv';
import { CASES, runWorker } from './helpers/seo-harness';

const MARK = /\n {4}<meta name="mh-chat" content="([a-z]+)" \/>/;
let kv: MemoryKV;
beforeEach(() => {
  kv = new MemoryKV();
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const documents = CASES.filter((c) => c.expect === 'document').slice(0, 12);
const bodies = async (record: unknown): Promise<string[]> => {
  if (record !== undefined) kv.store.set('agent.chat', typeof record === 'string' ? record : JSON.stringify(record));
  const out: string[] = [];
  for (const c of documents) out.push((await runWorker(c.path, { overrides: c.overrides, flags: kv })).outcome!.body);
  return out;
};

describe('the mark in the head', () => {
  it('off, malformed or unreadable: the same bytes; on: one line more and nothing else', async () => {
    const before = await bodies(undefined);
    expect(before.length).toBeGreaterThan(5);
    expect(before.some((b) => b.includes('mh-chat'))).toBe(false);
    expect(await bodies({ enabled: false, value: { pages: 'all' } })).toEqual(before);
    expect(await bodies('x')).toEqual(before);
    kv.failGet = true;
    expect(await bodies({ enabled: true, value: { pages: 'all' } })).toEqual(before);
    kv.failGet = false;
    for (const [pages, mark] of [['all', 'all'], [undefined, 'all'], ['services', 'services'], ['articles', 'articles'], ['x"><script>', 'articles']] as const) {
      const on = await bodies({ enabled: true, value: { pages, max_cost_cents_per_day: 200 } });
      expect(on.map((b) => MARK.exec(b)?.[1])).toEqual(on.map(() => mark));
      expect(on.map((b) => b.replace(MARK, ''))).toEqual(before);
    }
  });
});

describe('GET /api/site-flags', () => {
  it('says for the assistant only on which pages it stands and which consent text is approved', async () => {
    const read = async () => (await (await handleSiteFlags(new Request('https://www.micronshub.eu/api/site-flags'), { FLAGS: kv.asBinding() })).json()) as { flags: Record<string, unknown> };
    const value = Object.fromEntries([...FLAG_REGISTRY['agent.chat'].settings.map((s) => [s.field, 'x']), ['max_cost_cents_per_month', 1], ['other', 1]]);
    kv.store.set('agent.chat', JSON.stringify({ enabled: true, value: { ...value, pages: 'articles', contact_text: 'chat_contact_v1' } }));
    kv.store.set('agent.chat_questions', JSON.stringify({ enabled: true, value: { per_day: 3 } }));
    expect((await read()).flags).toEqual({ 'agent.chat': { pages: 'articles', contact_text: 'chat_contact_v1' } });
    kv.store.set('agent.chat', JSON.stringify({ enabled: false, value }));
    expect((await read()).flags).toEqual({});
  });
});
