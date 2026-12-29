// Read-only production facts for .github/workflows/ops-diagnostics.yml (roadmap WP 0).
//   node scripts/diagnostics.mjs flags | secrets | counts | resources      (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
//   node scripts/diagnostics.mjs provider-output <file>   prints `wrangler workflows instances describe --json`
//                                                         of provider-check; exit 0 done, 3 not finished yet, 1 failed
//
// Rules
//   - The action logs of this public repository are public. Printed are counts, enum values, names of our own resources
//     and flag values. Never an address of a person, an answer text of an API or an exception message.
//   - Every string passes a filter first: redact() for flag values, label() for grouped columns, state() for the
//     provider results. A value the filter does not know prints as a placeholder.
//   - Only GET requests, and SELECT statements on the D1 query endpoint (which is a POST).
//   - A part the token may not read prints "not permitted" and the next part goes on.

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const API = 'https://api.cloudflare.com/client/v4';
const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const ZONE = 'micronshub.eu';
const PRIVATE_BUCKET = 'microns-private';

/** ISO text of a moment n days ago, in the form the created_at defaults use (a text comparison). */
const daysAgo = (n) => `strftime('%Y-%m-%dT%H:%M:%S','now','-${n} days')`;

export const FLAG_SQL = 'SELECT key, tenant_id, enabled, value, rev, kv_synced_rev FROM feature_flags ORDER BY tenant_id, key';

export const COUNT_QUERIES = Object.freeze({
  'inbound_emails by mailbox, kind, status': 'SELECT mailbox, kind, status, count(*) AS n FROM inbound_emails GROUP BY mailbox, kind, status ORDER BY mailbox, n DESC',
  'agent_runs of the last 30 days by agent, status': `SELECT agent, status, count(*) AS n, max(substr(created_at,1,10)) AS last_day FROM agent_runs WHERE created_at >= ${daysAgo(30)} GROUP BY agent, status ORDER BY agent, n DESC`,
  'quote_workflows by status': 'SELECT status, count(*) AS n FROM quote_workflows GROUP BY status ORDER BY n DESC',
  'pricing_rules rows': 'SELECT count(*) AS n FROM pricing_rules',
  'leads of the last 30 days by source': `SELECT source, count(*) AS n FROM leads WHERE discovered_at >= ${daysAgo(30)} GROUP BY source ORDER BY n DESC`,
  'rfqs since 11 December 2026 by week (Monday) and source': "SELECT date(substr(created_at,1,10),'weekday 0','-6 days') AS week, source, count(*) AS n FROM rfqs WHERE created_at >= '2026-12-11' GROUP BY week, source ORDER BY week, source",
  // File names a visitor attached against the files that arrived (browser test of 29 Dec 2026, F1).
  'web requests with attached files since September 2026 by week: files stored or lost': "SELECT week, count(*) AS with_files, sum(stored = 0) AS none_stored, sum(stored > 0 AND stored < declared) AS some_missing FROM ("
    + "SELECT date(substr(r.created_at,1,10),'weekday 0','-6 days') AS week, (SELECT count(*) FROM rfq_files f WHERE f.rfq_id = r.id) AS stored, "
    + "(SELECT count(*) FROM json_each(CASE WHEN json_type(r.parts_details) = 'array' THEN r.parts_details ELSE '[]' END) p, "
    + "json_each(CASE WHEN p.type = 'object' THEN p.value ELSE '{}' END, '$.original_values.files') n) AS declared "
    + "FROM rfqs r WHERE r.source = 'web' AND r.created_at >= '2026-09-01') WHERE declared > 0 GROUP BY week ORDER BY week",
  'orders by status': 'SELECT status, count(*) AS n FROM orders GROUP BY status ORDER BY n DESC',
  'migrations applied (head)': 'SELECT name, (SELECT count(*) FROM d1_migrations) AS n FROM d1_migrations ORDER BY id DESC LIMIT 1',
});

// ----- filters -----

/** A flag value with every string that could be personal replaced: '@', more than 80 characters, a phone-like or long
 *  number (chat ids). Object keys pass the same filter. */
export function redact(v) {
  if (typeof v === 'string') return v.includes('@') || v.length > 80 || /\+\d|\d{9,}/.test(v) ? '<redacted>' : v;
  if (typeof v === 'number') return Math.abs(v) >= 1e8 ? '<redacted>' : v;
  if (Array.isArray(v)) return v.map(redact);
  if (v !== null && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [redact(k), redact(x)]));
  return v;
}

/** An enum value, day or file name of a grouped row; other text prints as '(other)'. */
export function label(v) {
  if (v === null || typeof v === 'number') return v;
  return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(v) ? v : '(other)';
}

export const PROVIDERS = Object.freeze(['resend', 'telegram', 'telegram_webhook', 'google_oauth', 'apollo', 'ai_anthropic', 'ai_gemini']);

/** A provider result as src/workflows/provider-check.ts defines it; anything else prints as 'unreadable'. */
export function state(name, v) {
  if (typeof v !== 'string') return 'unreadable';
  if (/^(valid|rejected|not_set|error:(\d{3}|network|timeout|other))$/.test(v)) return v;
  if (name === 'telegram_webhook' && /^[a-z0-9.-]+\.[a-z]+(\/([A-Za-z0-9._-]{0,32}|<masked>))*$/.test(v)) return v;
  return 'unreadable';
}

// ----- flags against the KV mirror (same comparison as src/cron/flags-sync.ts) -----

export const kvKeyOf = (row) => (row.tenant_id === DEFAULT_TENANT_ID ? row.key : `t:${row.tenant_id}:${row.key}`);

const sorted = (v) =>
  Array.isArray(v) ? v.map(sorted) : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v;
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** 'match' | 'absent_off' (never mirrored and off: readers see "off") | 'missing' | 'malformed' | 'behind' | 'differs' */
export function mirrorState(row, raw) {
  const enabled = Number(row.enabled) === 1;
  if (raw === null) return enabled ? 'missing' : 'absent_off';
  let kv;
  try {
    kv = JSON.parse(raw);
  } catch {
    return 'malformed';
  }
  if (kv === null || typeof kv !== 'object' || typeof kv.enabled !== 'boolean') return 'malformed';
  if (typeof kv.rev === 'number' && kv.rev > 0 && kv.rev < Number(row.rev)) return 'behind';
  const value = JSON.parse(row.value);
  const mode = typeof value.mode === 'string' ? value.mode : undefined;
  return kv.enabled === enabled && same(kv.value ?? {}, value) && kv.mode === mode ? 'match' : 'differs';
}

/** Lines of a provider-check instance and the exit code. */
export function providerReport(text) {
  let instance;
  try {
    instance = JSON.parse(text.slice(text.indexOf('{')));
  } catch {
    return { code: 3, lines: ['the instance is not readable yet'] };
  }
  const status = String(instance.status ?? '').toLowerCase();
  if (status === 'errored' || status === 'terminated') return { code: 1, lines: [`the instance ended ${status}`] };
  if (status !== 'complete') return { code: 3, lines: [`status ${label(status)}`] };
  let output = instance.output;
  if (typeof output === 'string') {
    try {
      output = JSON.parse(output);
    } catch {
      output = null;
    }
  }
  return { code: 0, lines: PROVIDERS.map((p) => `${p}: ${state(p, output?.[p])}`) };
}

// ----- Cloudflare API -----

class ApiError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Pure: what an unsuccessful API answer prints as. */
export function failureText(status, codes) {
  return status === 401 || status === 403 || codes.includes(10000) || codes.includes(9109) ? 'not permitted' : `failed (HTTP ${status})`;
}

function client(env = process.env) {
  const token = env.CLOUDFLARE_API_TOKEN;
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new ApiError('CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are needed');
  const request = async (path, init = {}) => {
    try {
      return await fetch(`${API}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...init.headers }, signal: AbortSignal.timeout(30_000) });
    } catch {
      throw new ApiError('failed (network)');
    }
  };
  const json = async (path, init) => {
    const res = await request(path, init);
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.success === false) throw new ApiError(failureText(res.status, (body?.errors ?? []).map((e) => e?.code)));
    return body?.result;
  };
  const config = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const database = /"database_id":\s*"([0-9a-f-]+)"/.exec(config)[1];
  const flagsKv = /"binding":\s*"FLAGS",\s*"id":\s*"([0-9a-f]+)"/.exec(config)[1];
  return {
    json,
    account: `/accounts/${account}`,
    query: async (sql) =>
      (await json(`/accounts/${account}/d1/database/${database}/query`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sql }) }))[0].results,
    kvGet: async (key) => {
      const res = await request(`/accounts/${account}/storage/kv/namespaces/${flagsKv}/values/${encodeURIComponent(key)}`);
      if (res.status === 404) return null;
      if (!res.ok) throw new ApiError(failureText(res.status, []));
      return res.text();
    },
  };
}

/** Prints a heading and the lines of fn; a failure is one line and never stops the next part. */
async function part(title, fn) {
  console.log(`== ${title}`);
  try {
    const lines = await fn();
    console.log(lines.length > 0 ? lines.join('\n') : '(none)');
  } catch (e) {
    console.log(e instanceof ApiError ? e.message : 'failed (unexpected answer)');
  }
}

async function flags(cf) {
  let rows = [];
  await part('feature_flags', async () => {
    rows = await cf.query(FLAG_SQL);
    return rows.map((r) => JSON.stringify({ key: kvKeyOf(r), enabled: Number(r.enabled) === 1, value: redact(JSON.parse(r.value)), rev: r.rev, kv_synced_rev: r.kv_synced_rev }));
  });
  if (rows.length === 0) return;
  await part('KV mirror against the table', async () => {
    const found = [];
    for (const r of rows) found.push([kvKeyOf(r), mirrorState(r, await cf.kvGet(kvKeyOf(r)))]);
    const differ = found.filter(([, s]) => s !== 'match' && s !== 'absent_off');
    const n = (s) => found.filter(([, x]) => x === s).length;
    return [`match: ${n('match')}, not in KV and off: ${n('absent_off')}, differ: ${differ.length}`, ...differ.map(([k, s]) => `${k}: ${s}`)];
  });
}

async function secrets(cf) {
  for (const worker of ['microns-ops', 'microns-site']) {
    await part(`secret names on ${worker}`, async () => (await cf.json(`${cf.account}/workers/scripts/${worker}/secrets`)).map((s) => label(s.name)).sort());
  }
}

async function counts(cf) {
  for (const [title, sql] of Object.entries(COUNT_QUERIES)) {
    await part(title, async () => (await cf.query(sql)).map((r) => JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, label(v)])))));
  }
}

/** Pure: one Email Routing rule; only addresses of rfq.micronshub.eu are printed, a forward target never. */
export function ruleLine(rule) {
  const matchers = (rule.matchers ?? []).map((m) => (m.type === 'all' ? 'catch-all' : /^[a-z0-9._-]+@rfq\.micronshub\.eu$/i.test(m.value ?? '') ? m.value : '<other address>'));
  const actions = (rule.actions ?? []).map((a) => (a.type === 'worker' ? `worker ${(a.value ?? []).map(label).join(',')}` : label(a.type)));
  return `${matchers.join(' + ')} -> ${actions.join(' + ')} (${rule.enabled ? 'enabled' : 'disabled'})`;
}

async function resources(cf) {
  await part('queues', async () => (await cf.json(`${cf.account}/queues?per_page=100`)).map((q) => `${label(q.queue_name)}: ${Number(q.producers_total_count ?? 0)} producers, ${Number(q.consumers_total_count ?? 0)} consumers`));
  await part('vectorize indexes', async () => (await cf.json(`${cf.account}/vectorize/v2/indexes`)).map((i) => `${label(i.name)}: ${Number(i.config?.dimensions)} dimensions, ${label(i.config?.metric)}`));
  await part(`lifecycle rules of ${PRIVATE_BUCKET}`, async () => {
    const { rules = [] } = await cf.json(`${cf.account}/r2/buckets/${PRIVATE_BUCKET}/lifecycle`, { headers: { 'cf-r2-jurisdiction': 'eu' } });
    return rules.map((r) => {
      const age = r.deleteObjectsTransition?.condition?.maxAge;
      return `${JSON.stringify(redact(r.conditions?.prefix ?? ''))}: ${age ? `delete after ${Number(age) / 86400} days` : 'no delete'} (${r.enabled ? 'enabled' : 'disabled'})`;
    });
  });
  let zone = null;
  await part(`zone ${ZONE}`, async () => {
    zone = (await cf.json(`/zones?name=${ZONE}`))[0]?.id ?? null;
    return [zone ? 'visible to the token' : 'not permitted'];
  });
  if (!zone) return;
  await part('email routing', async () => {
    const r = await cf.json(`/zones/${zone}/email/routing`);
    return [`enabled: ${r.enabled === true}, status: ${label(r.status)}`];
  });
  await part('email routing rules', async () => (await cf.json(`/zones/${zone}/email/routing/rules?per_page=50`)).map(ruleLine));
}

const SECTIONS = { flags, secrets, counts, resources };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, file] = process.argv.slice(2);
  if (name === 'provider-output') {
    const report = providerReport(readFileSync(file, 'utf8'));
    console.log(report.lines.join('\n'));
    process.exitCode = report.code;
  } else if (SECTIONS[name]) {
    try {
      await SECTIONS[name](client());
    } catch (e) {
      console.log(e instanceof ApiError ? e.message : 'failed');
      process.exitCode = 1;
    }
  } else {
    console.log(`usage: node scripts/diagnostics.mjs ${Object.keys(SECTIONS).join(' | ')} | provider-output <file>`);
    process.exitCode = 1;
  }
}
