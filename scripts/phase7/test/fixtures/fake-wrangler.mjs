// A fake wrangler for the safety tests (run as P7_WRANGLER_JS): every call prints an e-mail address and a bcrypt-shaped
// hash on stdout and stderr (built at run time), then answers like wrangler would. The tools must never pass any of it
// on. Behaviour from the environment:
//   FAKE_FAIL=file|all     `d1 execute --file` (or every call) fails with a constraint error that quotes the values
//   FAKE_MARKER=1          the cutover marker query returns a row
//   FAKE_LOG=<file>        append one JSON line per call for the test to read: the argument list, whether a source
//                          credential variable reached the child, and the metrics setting it saw
import { appendFileSync } from 'node:fs';

const args = process.argv.slice(2);
const address = ['someone', ['example', 'test'].join('.')].join('@');
const hash = ['', '2b', '10', 'N'.repeat(53)].join('$');
const noise = `note ${address} ${hash}`;
process.stdout.write(`${noise}\n`);
process.stderr.write(`${noise}\n`);
if (process.env.FAKE_LOG) {
  const sawCredential = ['P7_SOURCE_DSN', 'P7_SOURCE_CA', 'P7_STORAGE_KEY', 'PGPASSWORD'].some((k) => process.env[k] !== undefined);
  appendFileSync(process.env.FAKE_LOG, `${JSON.stringify({ args, sawCredential, metrics: process.env.WRANGLER_SEND_METRICS ?? null })}\n`);
}

const fail = process.env.FAKE_FAIL;
const fails = (what) => fail === 'all' || fail === what;
const json = (sets) => process.stdout.write(`${JSON.stringify(sets.map((results) => ({ results, success: true, meta: {} })))}\n`);

if (fails('all')) {
  process.stdout.write(`${JSON.stringify({ error: { text: `UNIQUE constraint failed: auth_users.email (${address}, ${hash})` } })}\n`);
  process.exit(1);
}

if (args[0] === 'd1' && args[1] === 'execute') {
  const fileAt = args.indexOf('--file');
  const cmdAt = args.indexOf('--command');
  if (fileAt >= 0) {
    if (fails('file')) {
      process.stderr.write(`ERROR UNIQUE constraint failed: auth_users.email ${address}\n`);
      process.exit(1);
    }
    process.exit(0);
  }
  const sql = cmdAt >= 0 ? args[cmdAt + 1] : '';
  if (/_p7_state/.test(sql)) {
    json([process.env.FAKE_MARKER === '1' ? [{ value: '2026-12-06T10:00:00+00:00' }] : []]);
  } else if (/^SELECT "key", "tenant_id", "enabled", "rev" FROM "feature_flags"/.test(sql)) {
    // the flag-state read of flags.mjs (a kept-row count with a feature_flags subquery falls through to the counts)
    const keys = ['agent.content_daily', 'agent.growth.hn', 'agent.growth.reddit', 'agent.growth.tenders', 'agent.growth.xometry', 'agent.ops_digest'];
    json([keys.map((key) => ({ key, tenant_id: '00000000-0000-0000-0000-000000000001', enabled: 0, rev: 1 }))]);
  } else if (/sqlite_master/.test(sql)) {
    json([[{ type: 'table', name: 'tenants' }, { type: 'table', name: 'd1_migrations' }, { type: 'view', name: 'gsc_latest_submissions' }]]);
  } else {
    // count queries and pages: one result set per statement, counts 0
    json(sql.split(';').filter((s) => s.trim()).map((s) => (/count\(\*\)/.test(s) ? [{ n: 0 }] : [])));
  }
  process.exit(0);
}

if (args[0] === 'kv' && args[1] === 'key' && args[2] === 'list') {
  const p = args[args.indexOf('--prefix') + 1];
  process.stdout.write(`${JSON.stringify([{ name: `${p}a` }, { name: `${p}b/${address}` }])}\n`);
  process.exit(0);
}

process.exit(0);
