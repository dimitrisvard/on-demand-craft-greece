// Configuration of microns-ops: wrangler.jsonc (Phase 2 subset), the agreement between config and code (queue
// retries and delay, secret names, OpsEnv), package scripts, .dev.vars.example and .gitignore.
// Phase 4 (agent layer): the Phase 2 expectations hold as a subset, exactly as written where Phase 4 adds
// nothing; the Phase 4 additions are asserted in their own describe block below.
// Phase 5 (consolidated compute): the same rule; the Phase 2 and Phase 4 expectations stay as written (the exact
// top-level key list gains the Phase 5 key), and the Phase 5 additions have their own describe block at the end.
// Phase 7 (data plane, PHASE7_SPEC.md §4.17): the same rule. The earlier expectations stay as written except the
// declared configuration pins (§3.3 row 11 and DV7-19): the SUPABASE_URL value, the exact top-level key list (gains
// d1_databases) and the exact .dev.vars.example name lists (gain AUTH_JWT_SECRET). The Phase 7 additions, the
// Phase 7 bundle-check rules and the agreement of the three Workers' configs have their own describe blocks at the end.

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DATA_CORS_ORIGINS, INTERNAL_DATA_ORIGIN, LEGACY_DATA_ORIGINS, T2_ONLY_VARS as P7_T2_ONLY_NAMES } from '../../shared/src/data/constants';
import type { DataPlaneEnv } from '../src/data-plane/env';
import type { OpsEnv } from '../src/env';
import { P5_T2_ONLY_VARS } from '../src/ports/p5';
import { MAX_RETRIES, RETRY_DELAY_SECONDS } from '../src/queues/scrapes';

const OPS_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (name: string) => readFileSync(path.join(OPS_DIR, name), 'utf8');

// JSON with comments: strips line and block comments outside strings.
function parseJsonc(text: string): any {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (ch === '\\') out += text[++i];
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out);
}

const config = parseJsonc(read('wrangler.jsonc'));

const SECRET_NAMES = [
  'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_ANON_KEY', 'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_CHAT_ID', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI', 'APOLLO_API_KEY',
] as const;

// ----- Phase 4 (agent layer) expectations -----
const PHASE4_KEYS = [
  'kv_namespaces', 'r2_buckets', 'workflows', 'durable_objects', 'migrations', 'vectorize', 'ai', 'browser',
  'analytics_engine_datasets', 'ratelimits', 'routes', 'rules', 'triggers',
];
const PHASE4_ROUTES = [{ pattern: 'mcp.micronshub.eu', custom_domain: true }];
const PHASE4_VARS = {
  AI_GATEWAY_ID: 'microns',
  AGENT_TENANT_ID: '00000000-0000-0000-0000-000000000001',
  QUOTE_FROM: 'MicronsHub Quotations <info@micronshub.eu>',
  QUOTE_REPLY_TO: 'replies@rfq.micronshub.eu',
  MESSAGE_ID_DOMAIN: 'rfq.micronshub.eu',
  CAD_BACKEND_DEFAULT: 'vps',
  MCP_HOSTNAME: 'mcp.micronshub.eu',
  MCP_ROUTE: '/mcp',
  ACCESS_TEAM_DOMAIN: 'micronshub.cloudflareaccess.com',
  MCP_ACCESS_AUD: '<ACCESS_AUD_MCP>',
  SCRAPER_USER_AGENT: 'MicronsHubBot/1.0 (+https://www.micronshub.eu/en/contact)',
  SCRAPER_PERMITTED_HOSTS: '{}',
};
// Names that only generated T2 configs may set (never production vars).
const T2_ONLY_VAR = /^(AGENT_STUBS|AGENT_LLM_BASE_URL|GOOGLE_TOKEN_URL|.*_API_BASE)$/;
const PHASE4_SECRET_NAMES = [
  'AI_GATEWAY_TOKEN', 'CAD_UNFOLD_URL', 'CAD_SHARED_SECRET', 'AGENT_APPROVAL_SECRET', 'CAD_ACCESS_CLIENT_ID', 'CAD_ACCESS_CLIENT_SECRET',
] as const;
const PHASE4_DEPENDENCIES = {
  '@anthropic-ai/sdk': '0.131.0',
  zod: '4.6.5',
  'postal-mime': '2.7.4',
  '@pdf-lib/fontkit': '1.1.1',
  agents: '0.24.0',
  '@modelcontextprotocol/server': '2.0.0',
  '@modelcontextprotocol/sdk': '1.30.0',
  '@modelcontextprotocol/client': '2.0.0',
  '@cloudflare/puppeteer': '1.4.0',
};
const PHASE4_SCRIPTS = {
  'test:integration:agents': 'T2_PROFILE=agents vitest run -c vitest.t2.agents.config.ts',
  'eval:synthetic': 'vitest run -c eval/vitest.eval.config.ts',
  'eval:live': 'EVAL_MODE=live vitest run -c eval/vitest.eval.config.ts',
  'pdf:samples': 'PDF_SAMPLES=1 vitest run test/pdf/samples.test.ts',
  'mcp:parity': 'MCP_PARITY=1 vitest run test/mcp/parity.test.ts',
};

// ----- Phase 5 (consolidated compute) expectations -----
const PHASE5_KEYS = ['containers'];
const PHASE5_VARS = {
  TRACKING_DOMAIN: 'https://micronshub.eu',
  DIGEST_FROM: 'MicronsHub Ops <info@micronshub.eu>',
  MARKETING_FOLLOWUPS_ENABLED: 'false',
  MARKETING_WARMUP_ENABLED: 'false',
  OUTBOUND_MAIL_PAUSED: 'false',
  OUTBOUND_MAIL_STOPPED: 'false',
  CAD_SLOTS: '3',
  // R2 only: no legacy S3 host (legacy AWS is retired; a released bucket name must never be an allowed input host).
  CAD_INPUT_HOSTS: 'eaace3c8134bd69372d1eaea25cb8fb7.eu.r2.cloudflarestorage.com',
  CAD_PROCESSING_TIMEOUT_S: '120',
  CAD_KEEP_WARM: 'off',
} as const;
const PHASE5_T2_ONLY_NAMES = ['PULLPUSH_API_BASE', 'HN_API_BASE', 'XOMETRY_API_BASE', 'INDEXNOW_API_BASE', 'AGENT_GEMINI_BASE_URL', 'CAD_CONTAINER_BASE_URL', 'CONTENT_WAIT_TIMEOUT_S'];
const PHASE5_SECRET_NAMES = ['INDEXNOW_KEY', 'XOMETRY_TOKEN', 'XOMETRY_COOKIE'] as const;
const PHASE5_PRODUCERS = [
  { binding: 'TRANSLATIONS', queue: 'translations' },
  { binding: 'OUTBOUND_MAIL', queue: 'outbound-mail' },
];
const PHASE5_CONSUMERS = [
  { queue: 'translations', max_batch_size: 1, max_retries: 5, retry_delay: 120, max_concurrency: 3, dead_letter_queue: 'translations-dlq' },
  { queue: 'outbound-mail', max_batch_size: 10, max_retries: 3, retry_delay: 60, max_concurrency: 2, dead_letter_queue: 'outbound-mail-dlq' },
];
const PHASE5_WORKFLOWS = [
  { name: 'content-daily', binding: 'CONTENT_DAILY', class_name: 'ContentDailyWorkflow' },
  { name: 'sitemap', binding: 'SITEMAP', class_name: 'SitemapWorkflow' },
  { name: 'ops-digest', binding: 'OPS_DIGEST', class_name: 'OpsDigestWorkflow' },
  { name: 'gsc-weekly', binding: 'GSC_WEEKLY', class_name: 'GscWeeklyWorkflow' },
  { name: 'outreach', binding: 'OUTREACH', class_name: 'OutreachWorkflow' },
  { name: 'lead-radar', binding: 'LEAD_RADAR', class_name: 'LeadRadarWorkflow' },
];
const PHASE5_DURABLE_OBJECTS = [
  { name: 'SENDER_LIMITER', class_name: 'SenderLimiter' },
  { name: 'CAD_CONTAINER', class_name: 'CadContainer' },
];
const PHASE5_MIGRATION = { tag: 'v2', new_sqlite_classes: ['SenderLimiter', 'CadContainer'] };
// ----- Phase 7 (data plane) expectations (§4.1, §4.17) -----
const PHASE7_KEYS = ['d1_databases'];
/** Names the Phase 7 .dev.vars.example adds after the Phase 4 names. */
const PHASE7_DEV_VARS = ['AUTH_JWT_SECRET'] as const;

const PHASE5_CONTAINERS = [{
  name: 'microns-cad',
  class_name: 'CadContainer',
  image: 'registry.cloudflare.com/eaace3c8134bd69372d1eaea25cb8fb7/microns-cad:bc4a8c918ae2',
  instance_type: 'standard-1',
  max_instances: 3,
}];

// Compile-time (Phase 5): every Phase 5 var, T2-only name and secret is an optional string field of OpsEnv (an
// OpsEnv literal with Phase 2 fields only stays valid), and the bindings are optional too.
type Phase5StringName = keyof typeof PHASE5_VARS | (typeof P5_T2_ONLY_VARS)[number] | (typeof PHASE5_SECRET_NAMES)[number];
const phase5Optional = {} satisfies Pick<OpsEnv, Phase5StringName>;
const phase5Strings: Partial<Record<Phase5StringName, string>> = phase5Optional as Pick<OpsEnv, Phase5StringName>;
const phase5Bindings: Pick<OpsEnv, 'TRANSLATIONS' | 'OUTBOUND_MAIL' | 'CONTENT_DAILY' | 'SITEMAP' | 'OPS_DIGEST' | 'SENDER_LIMITER' | 'CAD_CONTAINER' | 'SEO_CACHE'> = {};
void phase5Strings;
void phase5Bindings;

// Compile-time: every secret name and var is a string field of OpsEnv, SCRAPES is the queue.
type SecretName = (typeof SECRET_NAMES)[number];
const envShape: Record<SecretName | 'SUPABASE_URL' | 'SITE_ORIGIN', string> = {} as Pick<OpsEnv, SecretName | 'SUPABASE_URL' | 'SITE_ORIGIN'>;
void envShape;

describe('wrangler.jsonc', () => {
  it('names the Worker, its entry module and the toolchain settings of the migration', () => {
    expect(config.name).toBe('microns-ops');
    expect(config.main).toBe('src/index.ts');
    expect(config.compatibility_date).toBe('2026-09-01');
    expect(config.compatibility_flags).toEqual(['nodejs_compat', 'global_fetch_strictly_public']);
    expect(config.$schema).toBe('./node_modules/wrangler/config-schema.json');
  });

  it('has no public surface: no workers.dev URL, no preview URLs, no routes', () => {
    expect(config.workers_dev).toBe(false);
    expect(config.preview_urls).toBe(false);
    // Phase 4: the only route is the remote MCP Custom Domain (asserted exactly in the Phase 4 block).
    expect(config.routes).toEqual(PHASE4_ROUTES);
    expect(config.route).toBeUndefined();
  });

  it('raises the CPU limit to 300,000 ms and keeps full log sampling', () => {
    expect(config.limits).toEqual({ cpu_ms: 300000 });
    expect(config.observability).toEqual({ enabled: true, head_sampling_rate: 1 });
  });

  it('aliases qrcode to its server build, by a path relative to this folder that exists', () => {
    expect(config.alias).toEqual({ qrcode: './../../node_modules/qrcode/lib/server.js' });
    expect(existsSync(path.resolve(OPS_DIR, config.alias.qrcode))).toBe(true);
  });

  it('vars: SUPABASE_URL and SITE_ORIGIN only', () => {
    // Phase 4: the Phase 2 vars with their values are a subset; the Phase 4 vars are asserted below.
    expect(config.vars).toMatchObject({ SUPABASE_URL: 'https://data.microns.internal', SITE_ORIGIN: 'https://www.micronshub.eu' });
  });

  it('queue scrapes: producer SCRAPES and the consumer settings the code relies on', () => {
    // Phase 4: the scrapes producer and consumer objects are unchanged and stay first; other queues follow.
    expect(config.queues.producers).toContainEqual({ binding: 'SCRAPES', queue: 'scrapes' });
    expect(config.queues.consumers).toContainEqual(
      { queue: 'scrapes', max_batch_size: 1, max_retries: 3, max_concurrency: 2, retry_delay: 300, dead_letter_queue: 'scrapes-dlq' },
    );
    expect(config.queues.consumers[0].queue).toBe('scrapes');
    expect(config.queues.consumers[0].max_retries).toBe(MAX_RETRIES);
    expect(config.queues.consumers[0].retry_delay).toBe(RETRY_DELAY_SECONDS);
  });

  it('secrets.required lists exactly the Phase 2 names', () => {
    expect(config.secrets).toEqual({ required: [...SECRET_NAMES] });
  });

  it('carries no other binding and no VITE_* name', () => {
    const allowed = ['$schema', 'name', 'main', 'compatibility_date', 'compatibility_flags', 'workers_dev', 'preview_urls', 'observability', 'limits', 'alias', 'vars', 'queues', 'secrets'];
    // Phase 4: exactly the Phase 2 keys plus the Phase 4 keys; Phase 5: plus the Phase 5 keys; Phase 7: plus d1_databases.
    expect(Object.keys(config).sort()).toEqual([...allowed, ...PHASE4_KEYS, ...PHASE5_KEYS, ...PHASE7_KEYS].sort());
    expect(read('wrangler.jsonc')).not.toMatch(/VITE_/);
  });
});

describe('package, local secrets template and ignore rules', () => {
  const pkg = JSON.parse(read('package.json'));

  it('scripts: dev, test, typecheck, build:dry (dry run with metafile, then the bundle check), test:integration', () => {
    expect(pkg.scripts).toMatchObject({
      dev: 'wrangler dev --local --port 8788',
      test: 'vitest run',
      typecheck: 'tsc -p tsconfig.json --noEmit',
      'test:integration': 'vitest run -c vitest.t2.config.ts',
    });
    expect(pkg.scripts['build:dry']).toBe('wrangler deploy --dry-run --outdir .wrangler/dry --metafile .wrangler/dry/meta.json && node scripts/check-bundle.mjs');
    // Phase 4 script names are asserted in the Phase 4 block.
  });

  it('dependencies keep the pinned toolchain', () => {
    // Phase 4: hono is a subset; the Phase 4 pins are asserted below.
    expect(pkg.dependencies).toMatchObject({ hono: '4.13.12' });
    expect(pkg.devDependencies).toEqual({
      '@cloudflare/workers-types': '5.20260930.2', typescript: '7.0.2', vitest: '5.0.3', wrangler: '4.145.0',
    });
  });

  it('.dev.vars.example names every required secret, with dummy values only', () => {
    const entries = read('.dev.vars.example')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'))
      .map((line) => line.split('='));
    // Phase 4: the ten Phase 2 names come first, in order; the Phase 4 names follow (asserted below).
    expect(entries.map(([name]) => name).slice(0, SECRET_NAMES.length)).toEqual([...SECRET_NAMES]);
    for (const [, value] of entries) expect(value).toBe('dummy-not-a-secret');
  });

  it('.gitignore ignores .dev.vars and .wrangler but keeps the template', () => {
    const lines = read('.gitignore').split('\n');
    expect(lines).toEqual(expect.arrayContaining(['node_modules/', '.wrangler/', '.dev.vars', '.dev.vars.*', '!.dev.vars.example']));
    expect(lines.indexOf('!.dev.vars.example')).toBeGreaterThan(lines.indexOf('.dev.vars.*'));
  });
});

describe('Phase 4 additions (agent layer)', () => {
  const pkg = JSON.parse(read('package.json'));

  it('vars: the Phase 4 vars with their values, and no T2-only override', () => {
    expect(config.vars).toMatchObject(PHASE4_VARS);
    for (const name of Object.keys(config.vars)) expect(name).not.toMatch(T2_ONLY_VAR);
  });

  it('queues cad-jobs and agent-events: producers and consumers', () => {
    expect(config.queues.producers).toEqual(expect.arrayContaining([
      { binding: 'CAD_JOBS', queue: 'cad-jobs' },
      { binding: 'AGENT_EVENTS', queue: 'agent-events' },
    ]));
    expect(config.queues.consumers).toContainEqual(
      { queue: 'cad-jobs', max_batch_size: 1, max_retries: 2, max_concurrency: 3, dead_letter_queue: 'cad-jobs-dlq' },
    );
    expect(config.queues.consumers).toContainEqual(
      { queue: 'agent-events', max_batch_size: 25, max_batch_timeout: 10, max_retries: 3, dead_letter_queue: 'agent-events-dlq' },
    );
  });

  // Arrays that a later phase extends (workflows, Durable Object bindings, migration tags, KV namespaces, R2 buckets,
  // Vectorize indexes, Analytics Engine datasets, rate limits) are checked by containment, so additions need no change
  // here; the v1 migration tag stays first and is never edited.
  it('Workflows, Durable Objects (migration tag v1) and the other agent bindings', () => {
    expect(config.workflows).toEqual(expect.arrayContaining([
      { name: 'rfq-intake', binding: 'RFQ_INTAKE', class_name: 'RfqIntakeWorkflow' },
      { name: 'quote', binding: 'QUOTE', class_name: 'QuoteWorkflow' },
      { name: 'post-order', binding: 'POST_ORDER', class_name: 'PostOrderWorkflow' },
    ]));
    expect(config.durable_objects.bindings).toEqual(expect.arrayContaining([
      { name: 'RFQ_THREAD', class_name: 'RfqThread' },
      { name: 'MATERIAL_STOCK', class_name: 'MaterialStock' },
      { name: 'CAD_ROUTER', class_name: 'CadRouter' },
    ]));
    expect(config.migrations[0]).toEqual({ tag: 'v1', new_sqlite_classes: ['RfqThread', 'MaterialStock', 'CadRouter'] });
    expect(config.kv_namespaces).toContainEqual({ binding: 'FLAGS', id: 'f64c5a9c0b3b4887bf9ccc627ee03c32' });
    expect(config.r2_buckets).toContainEqual({ binding: 'PRIVATE_FILES', bucket_name: 'microns-private', jurisdiction: 'eu' });
    expect(config.vectorize).toContainEqual({ binding: 'QUOTES_INDEX', index_name: 'quotes-v1' });
    expect(config.ai).toEqual({ binding: 'AI' });
    expect(config.browser).toEqual({ binding: 'BROWSER' });
    expect(config.analytics_engine_datasets).toContainEqual({ binding: 'EVENTS', dataset: 'microns_events' });
    expect(config.ratelimits).toContainEqual({ name: 'MCP_RATE_LIMIT', namespace_id: '2004', simple: { limit: 60, period: 60 } });
    expect(config.routes).toEqual(PHASE4_ROUTES);
    expect(config.rules).toEqual([
      { type: 'Data', globs: ['**/*.ttf', '**/*.png'], fallthrough: true },
      { type: 'Text', globs: ['**/*.md'], fallthrough: true },
    ]);
    expect(config.triggers).toEqual({ crons: ['* * * * *', '*/10 * * * *'] });
  });

  it('secrets.required stays the Phase 2 list (Phase 4 secrets are optional and checked per use)', () => {
    expect(config.secrets.required).toEqual([...SECRET_NAMES]);
    for (const name of PHASE4_SECRET_NAMES) expect(config.secrets.required).not.toContain(name);
  });

  it('dependencies: the Phase 4 pins (exact versions); pdf-lib and supabase-js resolve from the root install', () => {
    expect(pkg.dependencies).toMatchObject(PHASE4_DEPENDENCIES);
    for (const version of Object.values(pkg.dependencies)) expect(version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pkg.dependencies['pdf-lib']).toBeUndefined();
    expect(pkg.dependencies['@supabase/supabase-js']).toBeUndefined();
  });

  it('overrides pin @types/node to the Node 22 types of the repository root install', () => {
    // The Anthropic SDK's declarations pull Node's types into this program (through undici-types); the Node 22
    // types (22.19.17, as in the root package-lock.json) stay compatible with the Workers globals the tests use.
    expect(pkg.overrides).toEqual({ '@types/node': '22.19.17' });
  });

  it('scripts: the Phase 4 names', () => {
    expect(pkg.scripts).toMatchObject(PHASE4_SCRIPTS);
  });

  it('.dev.vars.example lists the Phase 4 secret names after the Phase 2 names', () => {
    const names = read('.dev.vars.example')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'))
      .map((line) => line.split('=')[0]);
    expect(names.slice(SECRET_NAMES.length)).toEqual([...PHASE4_SECRET_NAMES, ...PHASE7_DEV_VARS]);
  });

  it('.gitignore keeps eval recordings and reports out of git', () => {
    const lines = read('.gitignore').split('\n');
    expect(lines).toEqual(expect.arrayContaining(['eval/recordings/', 'eval/out/']));
  });
});

describe('Phase 5 additions (consolidated compute)', () => {
  const pkg = JSON.parse(read('package.json'));

  it('vars: the Phase 5 vars with their values; no Phase 4 or Phase 5 T2-only override', () => {
    expect(config.vars).toMatchObject(PHASE5_VARS);
    expect(P5_T2_ONLY_VARS).toEqual(PHASE5_T2_ONLY_NAMES);
    for (const name of Object.keys(config.vars)) {
      expect(name).not.toMatch(T2_ONLY_VAR);
      expect(PHASE5_T2_ONLY_NAMES).not.toContain(name);
    }
    // CAD_BACKEND_DEFAULT stays 'vps' in the merged file (asserted with the Phase 4 vars); the owner flips it at S9.
    expect(config.vars.CAD_BACKEND_DEFAULT).toBe('vps');
  });

  it('queues translations and outbound-mail: producers and consumers (exact objects); scrapes stays first', () => {
    expect(config.queues.producers).toEqual(expect.arrayContaining(PHASE5_PRODUCERS));
    for (const consumer of PHASE5_CONSUMERS) expect(config.queues.consumers).toContainEqual(consumer);
    expect(config.queues.consumers[0].queue).toBe('scrapes');
    const names = config.queues.consumers.map((c: { queue: string }) => c.queue);
    expect(new Set(names).size).toBe(names.length);
  });

  it('Workflows, Durable Objects and migration tag v2 (v1 unchanged and first)', () => {
    expect(config.workflows).toEqual(expect.arrayContaining(PHASE5_WORKFLOWS));
    expect(config.durable_objects.bindings).toEqual(expect.arrayContaining(PHASE5_DURABLE_OBJECTS));
    expect(config.migrations[0]).toEqual({ tag: 'v1', new_sqlite_classes: ['RfqThread', 'MaterialStock', 'CadRouter'] });
    expect(config.migrations).toContainEqual(PHASE5_MIGRATION);
    const tags = config.migrations.map((m: { tag: string }) => m.tag);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('the telephone (roadmap WP 5.1): its object under a migration of its own; no host until the owner has a number', () => {
    expect(config.durable_objects.bindings).toContainEqual({ name: 'PHONE_CALL', class_name: 'PhoneCall' });
    expect(config.migrations.at(-1)).toEqual({ tag: 'v3', new_sqlite_classes: ['PhoneCall'] });
    expect(config.vars.VOICE_HOSTNAME).toBeUndefined();
    expect(JSON.stringify(config.routes)).not.toContain('voice');
  });

  it('containers: the CAD Container by registry tag, standard-1, three instances; CAD_SLOTS equals max_instances', () => {
    expect(config.containers).toEqual(PHASE5_CONTAINERS);
    expect(config.vars.CAD_SLOTS).toBe(String(config.containers[0].max_instances));
    const classes = config.durable_objects.bindings.map((b: { class_name: string }) => b.class_name);
    expect(classes).toContain(config.containers[0].class_name);
    expect(PHASE5_MIGRATION.new_sqlite_classes).toContain(config.containers[0].class_name);
  });

  it('KV SEO_CACHE (same namespace as microns-site); no PUBLIC_FILES bucket, no Hyperdrive', () => {
    expect(config.kv_namespaces).toContainEqual({ binding: 'SEO_CACHE', id: 'c210af2e3c114ca59628f2ba4309923d' });
    expect(config.r2_buckets.map((b: { binding: string }) => b.binding)).not.toContain('PUBLIC_FILES');
    expect(config.hyperdrive).toBeUndefined();
  });

  it('triggers and secrets.required are unchanged (the schedule is a table in code; Phase 5 secrets are checked per use)', () => {
    expect(config.triggers).toEqual({ crons: ['* * * * *', '*/10 * * * *'] });
    expect(config.secrets.required).toEqual([...SECRET_NAMES]);
    for (const name of PHASE5_SECRET_NAMES) expect(config.secrets.required).not.toContain(name);
    expect(read('wrangler.jsonc')).not.toMatch(/GEMINI_API_KEY/);
  });

  it('dependencies: @cloudflare/containers 0.3.7 (exact); devDependencies and .dev.vars.example unchanged', () => {
    expect(pkg.dependencies).toMatchObject({ '@cloudflare/containers': '0.3.7' });
    expect(pkg.devDependencies).toEqual({
      '@cloudflare/workers-types': '5.20260930.2', typescript: '7.0.2', vitest: '5.0.3', wrangler: '4.145.0',
    });
    const names = read('.dev.vars.example')
      .split('\n')
      .filter((line) => line.trim() !== '' && !line.startsWith('#'))
      .map((line) => line.split('=')[0]);
    expect(names).toEqual([...SECRET_NAMES, ...PHASE4_SECRET_NAMES, ...PHASE7_DEV_VARS]);
  });

  it('the lockfile resolves @cloudflare/containers 0.3.7 once, directly under workers/ops/node_modules', () => {
    const lock = JSON.parse(read('package-lock.json'));
    expect(lock.packages[''].dependencies['@cloudflare/containers']).toBe('0.3.7');
    const entries = Object.keys(lock.packages).filter((key) => key.endsWith('node_modules/@cloudflare/containers'));
    expect(entries).toEqual(['node_modules/@cloudflare/containers']);
    expect(lock.packages['node_modules/@cloudflare/containers'].version).toBe('0.3.7');
  });

  it('script test:integration:jobs runs the T2 profile jobs on its own config', () => {
    expect(pkg.scripts['test:integration:jobs']).toBe('T2_PROFILE=jobs vitest run -c vitest.t2.jobs.config.ts');
  });

  it('vitest.t2.jobs.config.ts collects exactly test/t2-jobs/**/*.jobs.ts with the Phase 2 globalSetup and timeouts', async () => {
    // Imported by URL so that the type program of this package does not take in vitest/config's declarations.
    const configUrl = new URL('../vitest.t2.jobs.config.ts', import.meta.url).href;
    const jobsT2Config = (await import(/* @vite-ignore */ configUrl)).default as { test?: Record<string, unknown> };
    const t = jobsT2Config.test ?? {};
    expect(t.include).toEqual(['test/t2-jobs/**/*.jobs.ts']);
    expect(t.environment).toBe('node');
    expect(t.globalSetup).toEqual([path.join(OPS_DIR, '..', 'site', 'test', 'integration', 'global-setup.mjs')]);
    expect(t.fileParallelism).toBe(false);
    expect(t.testTimeout).toBe(120_000);
    expect(t.hookTimeout).toBe(180_000);
  });
});

// ----- Phase 7 (data plane, PHASE7_SPEC.md §4.1, §4.17) -----
const PHASE7_VARS = {
  AUTH_MAIL_FROM: 'Microns Hub <info@micronshub.eu>',
  AUTH_REDIRECT_HOSTS: 'www.micronshub.eu,staging-microns-site.dimitrisvard.workers.dev,microns-site.dimitrisvard.workers.dev',
  DATA_CORS_ORIGINS: DEFAULT_DATA_CORS_ORIGINS,
} as const;
const PHASE7_SECRET_NAMES = [
  'AUTH_JWT_SECRET', 'TELEGRAM_WEBHOOK_SECRET', 'FACEBOOK_PAGE_ID', 'FACEBOOK_ACCESS_TOKEN', 'LINKEDIN_ORG_ID',
  'LINKEDIN_ACCESS_TOKEN', 'XOMETRY_REVIEW_API_URL', 'XOMETRY_REVIEW_API_TOKEN', 'XOMETRY_PARTNER_AUTH_TOKEN',
  'XOMETRY_PARTNER_COOKIE', 'XOMETRY_COUNTEROFFER_MUTATION', 'XOMETRY_COUNTEROFFER_OPERATION_NAME',
] as const;
const PHASE7_RATELIMITS = [
  { name: 'AUTH_RATE_LIMIT_EMAIL', namespace_id: '2005', simple: { limit: 5, period: 60 } },
  { name: 'AUTH_RATE_LIMIT_IP', namespace_id: '2006', simple: { limit: 30, period: 60 } },
  { name: 'DATA_RATE_LIMIT_PUBLIC', namespace_id: '2007', simple: { limit: 10, period: 60 } },
];
const STORAGE_FILES_BUCKET = { binding: 'STORAGE_FILES', bucket_name: 'microns-storage', jurisdiction: 'eu' };
/** The id that `wrangler d1 create microns-db --jurisdiction eu` printed (hand-off D0-16; not a secret). */
const D1_ID = 'bfed8eda-35bd-4c8a-8e37-aeba9a4c94de';
const PROJECT_HOST = /\.supabase\.co([^m]|$)/;

// Compile-time (Phase 7): every data-plane var, optional secret and binding is an optional field of DataPlaneEnv,
// and none of them is a field of OpsEnv (OpsEnv's field list stays as the earlier tests pin it).
type Phase7StringName = keyof typeof PHASE7_VARS | (typeof PHASE7_SECRET_NAMES)[number];
type Phase7BindingName = 'DB' | 'STORAGE_FILES' | 'AUTH_RATE_LIMIT_EMAIL' | 'AUTH_RATE_LIMIT_IP' | 'DATA_RATE_LIMIT_PUBLIC';
const phase7Optional = {} satisfies Pick<DataPlaneEnv, Phase7StringName | Phase7BindingName>;
const phase7Strings: Partial<Record<Phase7StringName, string>> = phase7Optional as Pick<DataPlaneEnv, Phase7StringName>;
const opsEnvGainsNoField: [Extract<keyof OpsEnv, Phase7StringName | Phase7BindingName | 'T2_DATA_ADMIN' | 'T2_DATA_STUB_URL'>] extends [never] ? true : false = true;
void phase7Strings;
void opsEnvGainsNoField;

const devVarNames = (text: string) => text
  .split('\n')
  .filter((line) => line.trim() !== '' && !line.startsWith('#'))
  .map((line) => line.split('=')[0]);

describe('Phase 7 additions (data plane)', () => {
  const pkg = JSON.parse(read('package.json'));

  it('d1_databases: DB on microns-db with the migrations of ./migrations (0001 schema, 0002 seed)', () => {
    expect(config.d1_databases).toHaveLength(1);
    const [db] = config.d1_databases;
    expect(db).toMatchObject({ binding: 'DB', database_name: 'microns-db', migrations_dir: 'migrations' });
    expect(Object.keys(db).sort()).toEqual(['binding', 'database_id', 'database_name', 'migrations_dir']);
    expect(db.database_id).toBe(D1_ID);
    for (const file of ['0001_schema.sql', '0002_seed.sql']) expect(existsSync(path.join(OPS_DIR, db.migrations_dir, file)), file).toBe(true);
  });

  it('r2_buckets: STORAGE_FILES on microns-storage (EU) after PRIVATE_FILES, which stays first and separate', () => {
    expect(config.r2_buckets[0]).toEqual({ binding: 'PRIVATE_FILES', bucket_name: 'microns-private', jurisdiction: 'eu' });
    expect(config.r2_buckets).toContainEqual(STORAGE_FILES_BUCKET);
    const buckets = config.r2_buckets.map((b: { bucket_name: string }) => b.bucket_name);
    expect(new Set(buckets).size).toBe(buckets.length);
  });

  it('ratelimits: the two auth limits and the public quote limit (exact objects); every namespace id distinct', () => {
    for (const limit of PHASE7_RATELIMITS) expect(config.ratelimits).toContainEqual(limit);
    const ids = config.ratelimits.map((r: { namespace_id: string }) => r.namespace_id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('vars: SUPABASE_URL is the in-process origin, never a project host; the auth and CORS vars with their values', () => {
    expect(config.vars.SUPABASE_URL).toBe(INTERNAL_DATA_ORIGIN);
    expect(LEGACY_DATA_ORIGINS).not.toContain(config.vars.SUPABASE_URL);
    expect(config.vars).toMatchObject(PHASE7_VARS);
    for (const value of Object.values(config.vars as Record<string, string>)) expect(value).not.toMatch(PROJECT_HOST);
  });

  it('no T2-only name (T2_DATA_ADMIN, T2_DATA_STUB_URL) as a var or a secret, in the config or the template', () => {
    expect(P7_T2_ONLY_NAMES).toEqual(['T2_DATA_ADMIN', 'T2_DATA_STUB_URL']);
    for (const name of P7_T2_ONLY_NAMES) {
      expect(Object.keys(config.vars)).not.toContain(name);
      expect(config.secrets.required).not.toContain(name);
      expect(read('wrangler.jsonc')).not.toMatch(new RegExp(`"${name}"`));
      expect(devVarNames(read('.dev.vars.example'))).not.toContain(name);
    }
  });

  it('secrets.required is unchanged: the Phase 7 secrets are optional and checked where they are used', () => {
    expect(config.secrets.required).toEqual([...SECRET_NAMES]);
    for (const name of PHASE7_SECRET_NAMES) expect(config.secrets.required, name).not.toContain(name);
  });

  it('.dev.vars.example: AUTH_JWT_SECRET with a dummy value after the Phase 4 names', () => {
    const lines = read('.dev.vars.example').split('\n').filter((line) => line.trim() !== '' && !line.startsWith('#'));
    expect(lines.at(-1)).toBe('AUTH_JWT_SECRET=dummy-not-a-secret');
  });

  it('dependencies: bcryptjs 3.0.3 (exact), resolved once in the lockfile; script test:integration:data', () => {
    expect(pkg.dependencies.bcryptjs).toBe('3.0.3');
    const lock = JSON.parse(read('package-lock.json'));
    expect(lock.packages[''].dependencies.bcryptjs).toBe('3.0.3');
    const entries = Object.keys(lock.packages).filter((key) => key.endsWith('node_modules/bcryptjs'));
    expect(entries).toEqual(['node_modules/bcryptjs']);
    expect(lock.packages['node_modules/bcryptjs'].version).toBe('3.0.3');
    expect(pkg.scripts['test:integration:data']).toBe('T2_PROFILE=data vitest run -c vitest.t2.data.config.ts');
  });
});

interface CheckBundleP7 {
  SINGLE_COPY_PACKAGES: string[];
  T2_ONLY_VARS: string[];
  P7_T2_ONLY_VARS: string[];
  P7_SUPABASE_URL: string;
  phase4Problems(meta: unknown, config: unknown): string[];
  phase7Problems(meta: unknown, config: unknown): string[];
  forbiddenP7Vars(config: unknown): string[];
}
interface ConfigCheck {
  P7_T2_ONLY_VARS: string[];
  P7_SUPABASE_URL: string;
  configProblems(config: unknown): string[];
  parseJsonc(text: string): any;
}
const importScript = async <T>(relative: string): Promise<T> => (await import(/* @vite-ignore */ new URL(relative, import.meta.url).href)) as T;
const opsCheck = await importScript<CheckBundleP7>('../scripts/check-bundle.mjs');
const siteCheck = await importScript<ConfigCheck>('../../site/scripts/check-bundle.mjs');
const mailCheck = await importScript<ConfigCheck>('../../mail/scripts/check-bundle.mjs');

describe('Phase 7 bundle-check rules (ops, site and mail scripts)', () => {
  const input = () => ({ bytes: 1, imports: [] });
  const PRESENT = {
    'node_modules/bcryptjs/index.js': input(),
    '../../node_modules/@supabase/supabase-js/dist/module/index.js': input(),
    'src/index.ts': input(),
  };
  const clean = { vars: { SUPABASE_URL: INTERNAL_DATA_ORIGIN, SITE_ORIGIN: 'x' }, secrets: { required: ['SUPABASE_SERVICE_ROLE_KEY'] } };

  it('the Phase 7 T2-only names equal the shared list; the Phase 4 list stays as it was; bcryptjs is a single-copy package', () => {
    for (const mod of [opsCheck, siteCheck, mailCheck]) {
      expect(mod.P7_T2_ONLY_VARS).toEqual([...P7_T2_ONLY_NAMES]);
      expect(mod.P7_SUPABASE_URL).toBe(INTERNAL_DATA_ORIGIN);
    }
    expect(opsCheck.T2_ONLY_VARS).toEqual(['AGENT_STUBS', 'AGENT_LLM_BASE_URL', 'RESEND_API_BASE', 'TELEGRAM_API_BASE', 'GMAIL_API_BASE', 'GOOGLE_TOKEN_URL']);
    expect(opsCheck.SINGLE_COPY_PACKAGES).toEqual(expect.arrayContaining(['bcryptjs', '@supabase/supabase-js']));
  });

  it('ops: the real production config and a bundle with bcryptjs and supabase-js pass', () => {
    expect(opsCheck.phase7Problems({ inputs: PRESENT }, config)).toEqual([]);
  });

  it('ops: bcryptjs missing or bundled twice fails', () => {
    const { 'node_modules/bcryptjs/index.js': _bcrypt, ...withoutBcrypt } = PRESENT;
    expect(opsCheck.phase7Problems({ inputs: withoutBcrypt }, config)).toEqual(['bcryptjs is not in the bundle']);
    const twice = { ...PRESENT, '../../node_modules/bcryptjs/index.js': input() };
    expect(opsCheck.phase4Problems({ inputs: twice }, {}).filter((p) => p.startsWith('bcryptjs'))).toEqual([
      'bcryptjs is bundled 2 times (node_modules/bcryptjs, ../../node_modules/bcryptjs)',
    ]);
  });

  it('ops: a T2-only name as a var or a required secret, and a SUPABASE_URL other than the in-process origin, fail', () => {
    expect(opsCheck.forbiddenP7Vars({ vars: { T2_DATA_ADMIN: '1' }, secrets: { required: ['T2_DATA_STUB_URL', 'T2_DATA_ADMIN'] } })).toEqual(['T2_DATA_ADMIN', 'T2_DATA_STUB_URL']);
    expect(opsCheck.phase7Problems({ inputs: PRESENT }, { ...clean, vars: { ...clean.vars, T2_DATA_STUB_URL: 'http://127.0.0.1:1' } })).toEqual([
      'production wrangler.jsonc sets the Phase 7 T2-only name T2_DATA_STUB_URL',
    ]);
    expect(opsCheck.phase7Problems({ inputs: PRESENT }, { vars: { SUPABASE_URL: LEGACY_DATA_ORIGINS[0] } })).toEqual([
      `production var SUPABASE_URL is not the in-process origin (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
    expect(opsCheck.phase7Problems({ inputs: PRESENT }, { vars: {} })).toEqual([
      `production var SUPABASE_URL is missing (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
  });

  it('ops: every env.<name> block is checked as well (vars and secrets are not inherited there)', () => {
    expect(opsCheck.phase7Problems({ inputs: PRESENT }, { ...clean, env: { staging: clean } })).toEqual([]);
    const tampered = { ...clean, env: { staging: { vars: { SUPABASE_URL: LEGACY_DATA_ORIGINS[0], T2_DATA_ADMIN: '1' }, secrets: { required: ['T2_DATA_STUB_URL'] } }, bare: {} } };
    expect(opsCheck.phase7Problems({ inputs: PRESENT }, tampered)).toEqual([
      'env.staging: production wrangler.jsonc sets the Phase 7 T2-only name T2_DATA_ADMIN',
      'env.staging: production wrangler.jsonc sets the Phase 7 T2-only name T2_DATA_STUB_URL',
      `env.staging: production var SUPABASE_URL is not the in-process origin (expected ${INTERNAL_DATA_ORIGIN})`,
      `env.bare: production var SUPABASE_URL is missing (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
  });

  it('site: the real config passes at the top level and in env.production; each environment is checked', () => {
    const site = siteCheck.parseJsonc(readFileSync(path.join(OPS_DIR, '..', 'site', 'wrangler.jsonc'), 'utf8'));
    expect(siteCheck.configProblems(site)).toEqual([]);
    const tampered = { ...clean, env: { production: { ...clean, vars: { ...clean.vars, T2_DATA_ADMIN: '1', SUPABASE_URL: LEGACY_DATA_ORIGINS[0] } } } };
    expect(siteCheck.configProblems(tampered)).toEqual([
      'env.production sets the T2-only name T2_DATA_ADMIN',
      `env.production: var SUPABASE_URL is not the in-process origin (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
    expect(siteCheck.configProblems({ vars: {}, secrets: { required: ['T2_DATA_STUB_URL'] } })).toEqual([
      'top level sets the T2-only name T2_DATA_STUB_URL',
      `top level: var SUPABASE_URL is missing (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
  });

  it('mail: the real config passes; a T2-only name or a project SUPABASE_URL fails', () => {
    const mail = mailCheck.parseJsonc(readFileSync(path.join(OPS_DIR, '..', 'mail', 'wrangler.jsonc'), 'utf8'));
    expect(mailCheck.configProblems(mail)).toEqual([]);
    expect(mailCheck.configProblems({ vars: { SUPABASE_URL: LEGACY_DATA_ORIGINS[0], T2_DATA_STUB_URL: 'x' } })).toEqual([
      'wrangler.jsonc sets the T2-only name T2_DATA_STUB_URL',
      `wrangler.jsonc var SUPABASE_URL is not the in-process origin (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
  });

  it('mail: every env.<name> block is checked as well (vars and secrets are not inherited there)', () => {
    expect(mailCheck.configProblems({ ...clean, env: { staging: clean } })).toEqual([]);
    const tampered = { ...clean, env: { staging: { vars: { SUPABASE_URL: LEGACY_DATA_ORIGINS[0] }, secrets: { required: ['T2_DATA_ADMIN'] } }, bare: {} } };
    expect(mailCheck.configProblems(tampered)).toEqual([
      'env.staging: wrangler.jsonc sets the T2-only name T2_DATA_ADMIN',
      `env.staging: wrangler.jsonc var SUPABASE_URL is not the in-process origin (expected ${INTERNAL_DATA_ORIGIN})`,
      `env.bare: wrangler.jsonc var SUPABASE_URL is missing (expected ${INTERNAL_DATA_ORIGIN})`,
    ]);
  });
});

describe('Phase 7: the three Workers agree (one D1 database, one storage bucket, the in-process origin)', () => {
  const site = siteCheck.parseJsonc(readFileSync(path.join(OPS_DIR, '..', 'site', 'wrangler.jsonc'), 'utf8'));
  const mail = mailCheck.parseJsonc(readFileSync(path.join(OPS_DIR, '..', 'mail', 'wrangler.jsonc'), 'utf8'));
  const readSibling = (worker: string, name: string) => readFileSync(path.join(OPS_DIR, '..', worker, name), 'utf8');
  const scopes = [['ops', config], ['site', site], ['site env.production', site.env.production], ['mail', mail]] as const;
  const pkg = JSON.parse(read('package.json'));

  it('every Worker binds DB to the same database (name and id); only ops names the migrations folder', () => {
    for (const [scope, c] of scopes) {
      expect(c.d1_databases, scope).toHaveLength(1);
      expect(c.d1_databases[0], scope).toMatchObject({ binding: 'DB', database_name: 'microns-db', database_id: config.d1_databases[0].database_id });
      if (scope !== 'ops') expect(c.d1_databases[0].migrations_dir, scope).toBeUndefined();
    }
  });

  it('STORAGE_FILES on ops and site (both site environments) is the same EU bucket; mail has no storage binding', () => {
    for (const [scope, c] of scopes.filter(([s]) => s !== 'mail')) expect(c.r2_buckets, scope).toContainEqual(STORAGE_FILES_BUCKET);
    expect(mail.r2_buckets.map((b: { binding: string }) => b.binding)).toEqual(['PRIVATE_FILES']);
  });

  it('SUPABASE_URL is the in-process origin everywhere; no config names a project host; no T2-only name anywhere', () => {
    for (const [scope, c] of scopes) {
      expect(c.vars.SUPABASE_URL, scope).toBe(INTERNAL_DATA_ORIGIN);
      for (const name of P7_T2_ONLY_NAMES) {
        expect(Object.keys(c.vars), scope).not.toContain(name);
        expect(c.secrets.required, scope).not.toContain(name);
      }
    }
    for (const worker of ['ops', 'site', 'mail']) expect(readSibling(worker, 'wrangler.jsonc'), worker).not.toMatch(PROJECT_HOST);
  });

  it('secrets.required of the site and mail are unchanged (the in-process key keeps its name)', () => {
    expect(mail.secrets).toEqual({ required: ['SUPABASE_SERVICE_ROLE_KEY'] });
    expect(site.secrets.required).not.toContain('AUTH_JWT_SECRET');
    expect(site.env.production.secrets).toEqual(site.secrets);
  });

  it('d1:local applies the ops migrations to each Worker\'s own local state (wrangler dev starts on an empty database)', () => {
    expect(pkg.scripts['d1:local']).toBe('wrangler d1 migrations apply microns-db --local');
    for (const worker of ['site', 'mail']) {
      expect(JSON.parse(readSibling(worker, 'package.json')).scripts['d1:local'], worker).toBe('wrangler d1 migrations apply microns-db --local -c ../ops/wrangler.jsonc --persist-to .wrangler/state');
      expect(readSibling(worker, '.dev.vars.example'), worker).toContain('npm run d1:local');
    }
    expect(read('.dev.vars.example')).toContain('npm run d1:local');
  });

  it('templates: AUTH_JWT_SECRET last in the site and mail templates (§4.17 row All; mail never loads it); dummy values only', () => {
    const siteNames = devVarNames(readSibling('site', '.dev.vars.example'));
    expect(siteNames.at(-1)).toBe('AUTH_JWT_SECRET');
    expect(devVarNames(readSibling('mail', '.dev.vars.example'))).toEqual(['SUPABASE_SERVICE_ROLE_KEY', 'AUTH_JWT_SECRET']);
    expect(mail.secrets.required).not.toContain('AUTH_JWT_SECRET');
    for (const worker of ['site', 'mail']) {
      for (const line of readSibling(worker, '.dev.vars.example').split('\n').filter((l) => /^[A-Z][A-Z0-9_]*=/.test(l))) {
        const name = line.split('=')[0];
        if (name !== 'ACCESS_MACHINE_CLIENT_IDS') expect(line, worker).toBe(`${name}=dummy-not-a-secret`);
      }
      for (const name of P7_T2_ONLY_NAMES) expect(devVarNames(readSibling(worker, '.dev.vars.example')), worker).not.toContain(name);
    }
  });
});
