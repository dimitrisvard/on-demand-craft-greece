// The content engine (roadmap WP 7.1) on the real schema and data engine, with a model that a test scripts. Synthetic
// data only.
import { vi } from 'vitest';
import { createEngine } from '../../../shared/src/data/engine';
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';
import { dbFromEnv } from '../../src/db/factory';
import type { OpsEnv } from '../../src/env';
import type { LlmCall } from '../../src/ports/index';
import type { Ports } from '../../src/ports/index';
import { makeTestP5Ports } from '../../src/ports/p5-stub/index';
import { articleReview } from '../../src/data-plane/functions/article-review';
import { createContentFunctions } from '../../src/data-plane/functions/content';
import type { FactCheckMessageV1 } from '../../src/queues/messages';
import { translationsConsumer } from '../../src/queues/translations';
import { answer, fnContext, fnRequest, type Caller } from '../data-plane/functions/harness-8a';
import { agentBindings, agentPorts, FakeClock, FakeKV, FakeQueue } from '../helpers/agent-env';
import { opsEnv, testContext } from '../helpers/ops';
import { batchOf, message, uuid } from '../p5/content/helpers';

export const usage = { input_tokens: 2000, output_tokens: 400, cache_read_tokens: 0, cache_write_tokens: 0, cost_usd: 0.01, model: 'test' };
export const GROUP = 'Sheet Metal & Fabrication';

export type Script = (user: string, c: LlmCall) => unknown;

export function world() {
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  const sqlite = createSqliteDriver();
  const flags = new FakeKV();
  const queue = new FakeQueue<unknown>();
  const clock = new FakeClock(Date.now());
  const env = opsEnv({ ...agentBindings({ FLAGS: flags as unknown as KVNamespace }), DATA_PLANE_DB: sqlite.d1 as unknown as D1Database, DB: sqlite.d1 as unknown as D1Database, SEO_CACHE: new FakeKV() as unknown as KVNamespace, TRANSLATIONS: queue as unknown as OpsEnv['TRANSLATIONS'] } as Partial<OpsEnv>);
  const ports = agentPorts({ db: dbFromEnv(env) as never, clock }) as unknown as Ports;
  const p5 = makeTestP5Ports();
  const calls: Array<{ user: string; system: string; prompt: string }> = [];
  let script: Script = () => { throw new Error('no model call expected'); };
  (ports as { llm: unknown }).llm = {
    call: async (c: LlmCall) => {
      const user = (c.user as Array<{ text: string }>).map((b) => b.text).join('');
      calls.push({ user, system: c.system as string, prompt: c.prompt });
      const v = await script(user, c);
      return typeof v === 'object' && v !== null && 'ok' in v ? v : { ok: true, value: v, usage };
    },
  };
  const rows = (sql: string) => sqlite.rows(sql) as Array<Record<string, any>>;
  const now = () => clock.now();
  const w = {
    sqlite, env, ports, p5, clock, calls, queue, flags, rows, db: ports.db,
    model(s: Script) { script = s; },
    async flag(value: Record<string, unknown>, enabled = true) {
      flags.setJson('agent.content_daily', { enabled, mode: 'assist', value: { mode: 'assist', steps: ['generate', 'translate', 'fix_links', 'sitemap'], ...value } });
      sqlite.exec(`UPDATE feature_flags SET enabled = ${enabled ? 1 : 0}, value = '${JSON.stringify({ steps: ['generate', 'translate', 'fix_links', 'sitemap'], ...value })}' WHERE key = 'agent.content_daily'`);
    },
    async fn(name: 'article-review' | 'save-article' | 'generate-daily-article' | 'translate-article', json: unknown, who: Caller = 'staff') {
      const engine = createEngine({ driver: sqlite.driver, now, uuid: () => crypto.randomUUID() });
      const fc = fnContext({ who, env: env as never, engine, now, uuid: () => crypto.randomUUID() });
      const c = createContentFunctions({ p5: () => p5, sleep: async () => {} });
      const handler = { 'article-review': articleReview, 'save-article': c.saveArticle, 'generate-daily-article': c.generateDailyArticle, 'translate-article': c.translateArticle }[name];
      const a = await answer(await handler(fnRequest(name, { method: 'POST', json }), '', fc));
      return { status: a.status, body: a.body as any };
    },
    review: (id: string) => rows(`SELECT * FROM article_reviews WHERE article_id = '${id}'`)[0],
    status: (id: string) => rows(`SELECT status FROM articles WHERE id = '${id}'`)[0]?.status,
    async deliver(body: FactCheckMessageV1, attempts = 1) {
      const m = message(body, attempts);
      await translationsConsumer(batchOf('translations', m) as never, env, testContext(), { ports, p5, sleep: async () => {} });
      return m;
    },
    checkMessage: (id: string, n = 1, parent: string | null = null): FactCheckMessageV1 => ({ v: 1, kind: 'fact_check', article_id: id, request_id: uuid('c', n), parent_run_id: parent }),
    close() { sqlite.close(); vi.restoreAllMocks(); },
  };
  return w;
}
export type World = ReturnType<typeof world>;
