// drawing_check_begin, drawing_check_mail_begin and drawing_check_cleanup (roadmap WP 10.1) on the migrated schema.
import { describe, expect, it } from 'vitest';
import { ANON, attempt, makeWorld, user, type World } from './harness';

const LIMITS = { ip_day: 2, day: 3, month_cents: 100 };
const hash = (n: number): string => n.toString(16).padStart(64, '0');
let n = 0;
const args = (more: Record<string, unknown> = {}) => ({ p_token_sha256: hash(++n), p_file_sha256: hash(10_000 + n), p_file_object: `o${n}`, p_kind: 'pdf', p_language: 'en', p_ip_key: `ip${n}`, p_limits: LIMITS, p_reserve_cents: 10, ...more });
type Begun = { ok: boolean; reason?: string; id: string; run_id: string };
const begin = async (w: World, more: Record<string, unknown> = {}): Promise<Begun> => (await w.rpc('drawing_check_begin', args(more))) as Begun;

describe('drawing_check_begin', () => {
  it('names the reason and changes nothing', async () => {
    const w = makeWorld();
    const count = () => w.db.rows('SELECT (SELECT count(*) FROM agent_runs) AS runs, (SELECT count(*) FROM drawing_checks) AS checks');
    const refused = async (reason: string, more: Record<string, unknown>): Promise<void> => {
      const before = count();
      expect(await begin(w, more)).toEqual({ ok: false, reason });
      expect(count()).toEqual(before);
    };
    expect((await begin(w, { p_ip_key: 'a', p_file_sha256: hash(1) })).ok).toBe(true);
    await refused('busy', { p_file_sha256: hash(1) });
    expect((await begin(w, { p_ip_key: 'a' })).ok).toBe(true);
    await refused('ip_limit', { p_ip_key: 'a' });
    await refused('month_cap', { p_reserve_cents: 81 });
    expect((await begin(w)).ok).toBe(true);
    await refused('day_limit', {});
    // A file refused before anything was paid does not use up the day, but still counts for its address.
    w.db.rows("UPDATE drawing_checks SET status = 'refused' WHERE ip_key = 'a' RETURNING id");
    await refused('ip_limit', { p_ip_key: 'a' });
    expect((await begin(w)).ok).toBe(true);
  });

  it('a check whose Worker stopped blocks its file for five minutes only', async () => {
    const w = makeWorld();
    await begin(w, { p_file_sha256: hash(1) });
    w.tick(5 * 60_000 + 1);
    expect((await begin(w, { p_file_sha256: hash(1) })).ok).toBe(true);
  });

  it('lets requests that arrive together through only while there is room', async () => {
    const w = makeWorld();
    const all = await Promise.all(Array.from({ length: 8 }, () => begin(w)));
    expect(all.filter((r) => r.ok)).toHaveLength(LIMITS.day);
    const file = makeWorld();
    const same = await Promise.all(Array.from({ length: 4 }, () => begin(file, { p_file_sha256: hash(7) })));
    expect(same.filter((r) => r.ok)).toHaveLength(1);
  });

  it('refuses a call without every limit or without a reservation', async () => {
    const w = makeWorld();
    for (const key of Object.keys(LIMITS)) for (const bad of [undefined, null, -1, '5']) expect(await attempt(() => begin(w, { p_limits: { ...LIMITS, [key]: bad } })), key).toHaveProperty('error');
    for (const more of [{ p_reserve_cents: 0 }, { p_ip_key: '' }, { p_token_sha256: 'x' }]) expect(await attempt(() => begin(w, more))).toHaveProperty('error');
    expect(w.db.rows('SELECT id FROM agent_runs')).toEqual([]);
  });

  it('nothing of it is open to the browser, and the tables cannot be listed', async () => {
    const w = makeWorld();
    const { id } = await begin(w);
    for (const who of [ANON, user('10000000-0000-4000-8000-000000000001')]) {
      for (const [name, a] of [['drawing_check_begin', args()], ['drawing_check_mail_begin', { p_check_id: id, p_email: 'a@example.com' }], ['drawing_check_cleanup', {}]] as const) {
        expect(await attempt(() => w.rpc(name, a, w.ctx(who), 'rest')), name).toHaveProperty('error');
      }
    }
  });
});
