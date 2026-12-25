// addin_handover_begin, _open and _cleanup (roadmap WP 10.6) on the migrated schema, and the link to a quote request.
import { describe, expect, it } from 'vitest';
import { HANDOVER_TOKEN_MS } from '../../../src/business/addin-handover';
import { HANDOVER_RETENTION_MS } from '../../../src/data/rpc/addin-handover';
import { sha256Hex } from '../../../src/sha256';
import { ANON, attempt, makeWorld, user, type World } from './harness';

const token = (n: number): string => String(n).padStart(43, 'T');
const key = (n: number): string => String(n).padStart(43, 'K');
const FILES = [{ name: 'a.step', kind: 'step', size: 3, object: 'addin-handover/x/1.step' }];
const begin = async (w: World, n: number, more: Record<string, unknown> = {}) =>
  w.rpc('addin_handover_begin', { p_token_sha256: await sha256Hex(token(n)), p_files: FILES, p_ip_key: `ip${n}`, p_limits: { ip_day: 2, day: 3 }, ...more });
const ready = (w: World) => w.db.rows("UPDATE addin_handovers SET status = 'ready' RETURNING id");
const open = async (w: World, n: number, k: number) => w.rpc('addin_handover_open', { p_token_sha256: await sha256Hex(token(n)), p_visit_sha256: await sha256Hex(key(k)) });

describe('addin_handover_begin', () => {
  it('keeps both limits, also for uploads that arrive together', async () => {
    const w = makeWorld();
    expect(await begin(w, 1, { p_ip_key: 'a' })).toEqual({ ok: true });
    expect(await begin(w, 2, { p_ip_key: 'a' })).toEqual({ ok: true });
    expect(await begin(w, 3, { p_ip_key: 'a' })).toEqual({ ok: false, reason: 'ip_limit' });
    expect(await begin(w, 4)).toEqual({ ok: true });
    expect(await begin(w, 5)).toEqual({ ok: false, reason: 'day_limit' });
    // One that could not be stored gives its place of the day back, not the one of its address.
    w.db.rows("UPDATE addin_handovers SET status = 'failed' WHERE ip_key = 'a' RETURNING id");
    expect(await begin(w, 6, { p_ip_key: 'a' })).toEqual({ ok: false, reason: 'ip_limit' });
    expect(await begin(w, 7)).toEqual({ ok: true });
    const many = makeWorld();
    const all = (await Promise.all(Array.from({ length: 8 }, (_, i) => begin(many, i)))) as Array<{ ok: boolean }>;
    expect(all.filter((r) => r.ok)).toHaveLength(3);
  });

  it('refuses a call without every limit', async () => {
    const w = makeWorld();
    for (const p_limits of [{}, { ip_day: 1 }, { ip_day: 1, day: null }, { ip_day: -1, day: 1 }]) expect(await attempt(() => begin(w, 1, { p_limits }))).toHaveProperty('error');
    expect(w.db.rows('SELECT id FROM addin_handovers')).toEqual([]);
  });
});

describe('addin_handover_open', () => {
  it('gives the files to one tab, as often as it asks, and to no other', async () => {
    const w = makeWorld();
    await begin(w, 1);
    expect(await open(w, 1, 1), 'not stored yet').toBeNull();
    ready(w);
    expect(await open(w, 2, 1), 'unknown').toBeNull();
    expect(await open(w, 1, 1)).toEqual({ files: FILES });
    expect(await open(w, 1, 1)).toEqual({ files: FILES });
    expect(await open(w, 1, 2)).toBeNull();
  });

  it('two tabs that ask at the same time: exactly one gets them', async () => {
    const w = makeWorld();
    await begin(w, 1);
    ready(w);
    const got = await Promise.all(Array.from({ length: 6 }, (_, i) => open(w, 1, i)));
    expect(got.filter((r) => r !== null)).toHaveLength(1);
  });

  it('ends after an hour, and with the request', async () => {
    const w = makeWorld();
    await begin(w, 1);
    ready(w);
    w.tick(HANDOVER_TOKEN_MS);
    expect(await open(w, 1, 1)).toBeNull();
    const used = makeWorld();
    await begin(used, 1);
    ready(used);
    await open(used, 1, 1);
    used.db.rows("UPDATE addin_handovers SET rfq_id = 'r' RETURNING id");
    expect(await open(used, 1, 1)).toBeNull();
  });

  it('stores no token and no key', async () => {
    const w = makeWorld();
    await begin(w, 1);
    ready(w);
    await open(w, 1, 1);
    const all = JSON.stringify(w.db.rows('SELECT * FROM addin_handovers'));
    expect(all).not.toContain(token(1));
    expect(all).not.toContain(key(1));
  });

  it('nothing of it is open to the browser', async () => {
    const w = makeWorld();
    for (const who of [ANON, user('10000000-0000-4000-8000-000000000001')]) {
      for (const name of ['addin_handover_begin', 'addin_handover_open', 'addin_handover_cleanup']) expect(await attempt(() => w.rpc(name, {}, w.ctx(who), 'rest')), name).toHaveProperty('error');
    }
  });
});

describe('addin_handover_cleanup', () => {
  type Clean = { due: Array<{ id: string; objects: string[] }>; deleted: number };
  const clean = async (w: World, p_done?: string[]) => (await w.rpc('addin_handover_cleanup', p_done ? { p_done } : {})) as Clean;

  it('names files after a day, or at once with a request, and drops the row only when they are gone', async () => {
    const w = makeWorld();
    await begin(w, 1);
    ready(w);
    expect(await clean(w)).toEqual({ due: [], deleted: 0 });
    w.db.rows("UPDATE addin_handovers SET rfq_id = 'r' RETURNING id");
    const { due } = await clean(w);
    expect(due.map((d) => d.objects)).toEqual([[FILES[0].object]]);
    expect(await clean(w, [due[0].id])).toEqual({ due: [], deleted: 0 });
    w.tick(HANDOVER_RETENTION_MS);
    expect(await clean(w)).toEqual({ due: [], deleted: 1 });

    await begin(w, 2);
    w.tick(HANDOVER_RETENTION_MS);
    const late = await clean(w);
    expect([late.due.length, late.deleted]).toEqual([1, 0]);
    expect((await clean(w)).due, 'named again until they are gone').toEqual(late.due);
    expect(await clean(w, [late.due[0].id])).toEqual({ due: [], deleted: 1 });
  });
});
