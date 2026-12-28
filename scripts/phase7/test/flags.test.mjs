// flags.mjs (PHASE7_SPEC.md §4.18, F7-16, H-flags of §4.8): the six per-job flags go off and on through the revision
// rule in SQL: a row whose `enabled` changes takes the next `_sequences('feature_flags_rev')` value, `kv_seed_pending`
// 0 and a new `updated_at`; a row already in the wanted state and every other flag stay untouched.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXIT } from '../lib/cli.mjs';
import { NOW_SQL, PER_JOB_FLAGS, flagStateSql, flagUpdateSql } from '../lib/flags-sql.mjs';
import { main as flagsMain } from '../flags.mjs';
import { DEFAULT_TENANT } from './fixtures/data.mjs';
import { call, collectIo, d1Json, fakeRunner, sqliteRunner, sqliteWithMigrations } from './fixtures/helpers.mjs';

const LOCAL = ['--database', 'microns-db', '--local'];
const flagRows = (db) => db.prepare('SELECT "key", "enabled", "rev", "kv_seed_pending", "updated_at" FROM "feature_flags" ORDER BY "key"').all().map((r) => ({ ...r }));
// The seed takes flag revisions 1…13; migrations 0008 (SEO work order: content_daily paused) 0014 (resumed) and 0016 (seo.strict_404 on) take 14, 15 and 16, and 0311 (agent.daily_digest, new and off) 17, 0313 (agent.rfq_intake: value.routes) 18, 0315 (agent.site_repair, new and off) 19, 0317 (quote.partner_cost_link, new and off) 20, 0319 (agent.site_index, new and off) 21, 0321 (quote.no_account, quote.turnstile_enforce; new and off) 22 and 23, 0322 (agent.rfq_suggest, new and off) 24, 0325 (agent.order_updates, new and off) 25, 0327 (agent.quote: value.follow_up_days) 26, 0328 (agent.missing_info, new and off) 27; the flags of WP 7.6 (two), WP 6.4 and WP 3.2 (one each), all new and off, take the next four; agent.gsc_weekly of WP 7.2 (new and off) takes 32, quote.nda of WP 2.5 (new and off) 33, quote.sketch_upload of WP 2.6 (new and off) 34; WP 6.5 (agent.growth.reddit: value.alert_mail and value.collector) 35; quote.options of WP 2.4 (new and off) 36; agent.techpilot of WP 6.1 (new and off) 37; agent.chat_questions of WP 3.3 (new and off) 38; the two of WP 10.4 (site.materials, site.price_range; new and off) 39 and 40; agent.outreach of WP 6.2 (new and off) 41; site.drawing_check of WP 10.1 (new and off) 42; agent.social_drafts of WP 7.3 (new and off) 43; quote.quality_docs of WP 4.5 (new and off) 44; agent.directories of WP 6.3 (new and off) 45; WP 7.1 (agent.content_daily: topics, fact_check and their cap) 46; agent.voice of WP 5.1 (new and off) 47; agent.case_studies of WP 7.4 (new and off) 48; agent.lead_radar of WP 10.2 (new and off) 49; site.call_button of WP 5.2 (new and off) 50; site.bend_data of WP 10.5 (new and off) 51; portal.customer_area of WP 8.1 (new and off) 52; portal.po_terms and portal.vat_check of WP 8.2 (new and off) 53 and 54; site.replacement_parts of WP 10.7 (new and off) 55; site.ai_quote_tool of WP 9.2 (new and off) 56; site.addin_handover of WP 10.6 (new and off) 57; the two of WP 9.4 (portal.quote_share, quote.target_price; new and off) 58 and 59; site.whatsapp_link of WP 9.1 (new and off) 60; agent.ai_visibility of WP 9.3 (new and off) 61; site.supplier_form of WP 9.5 (new and off) 62; portal.design_office of WP 10.8 (new and off) 63.
// 0395 (owner request of 28 Dec 2026) switches ten flags on and adds dashboard.growth_tools: 64 to 74.
const seq = (db) => db.prepare('SELECT "value" FROM "_sequences" WHERE "name" = \'feature_flags_rev\'').get().value;

test('the six per-job flags of the seed', () => {
  assert.deepEqual([...PER_JOB_FLAGS].sort(), ['agent.content_daily', 'agent.growth.hn', 'agent.growth.reddit', 'agent.growth.tenders', 'agent.growth.xometry', 'agent.ops_digest']);
  assert.match(flagStateSql(), /^SELECT "key", "tenant_id", "enabled", "rev" FROM "feature_flags" WHERE "key" IN \('agent\.growth\.reddit', /);
});

test('flag SQL: two statements per changed row (the revision, then the row); unchanged rows produce none', () => {
  const rows = [
    { key: 'agent.growth.hn', tenant_id: DEFAULT_TENANT, enabled: 1 },
    { key: 'agent.ops_digest', tenant_id: DEFAULT_TENANT, enabled: 0 },
  ];
  const off = flagUpdateSql(rows, false);
  assert.equal(off.length, 2);
  const where = `"key" = 'agent.growth.hn' AND "tenant_id" = '${DEFAULT_TENANT}' AND "enabled" <> 0`;
  assert.equal(off[0], `INSERT INTO "_sequences" ("name", "value") SELECT 'feature_flags_rev', (SELECT coalesce(max(f."rev"), 0) FROM "feature_flags" f) + 1 WHERE EXISTS (SELECT 1 FROM "feature_flags" WHERE ${where}) ON CONFLICT ("name") DO UPDATE SET "value" = max("_sequences"."value" + 1, excluded."value");`);
  assert.equal(off[1], `UPDATE "feature_flags" SET "enabled" = 0, "rev" = (SELECT "value" FROM "_sequences" WHERE "name" = 'feature_flags_rev'), "kv_seed_pending" = 0, "updated_at" = ${NOW_SQL} WHERE ${where};`);
  assert.equal(flagUpdateSql(rows, true).length, 2);
  assert.deepEqual(flagUpdateSql([], true), []);
  assert.throws(() => flagUpdateSql([{ key: 'agent.other', tenant_id: DEFAULT_TENANT, enabled: 1 }], false), /unexpected flag row/);
  assert.throws(() => flagUpdateSql([{ key: 'agent.growth.hn', tenant_id: "x' OR 1=1 --", enabled: 1 }], false), /unexpected flag row/);
});

test('off then on: each changed row takes the next revision; repeating a state changes nothing; other flags untouched', async () => {
  const db = await sqliteWithMigrations();
  const run = sqliteRunner(db);
  const before = flagRows(db);
  assert.equal(before.length, 57);
  assert.equal(seq(db), 74);
  const others = before.filter((r) => !PER_JOB_FLAGS.includes(r.key));
  assert.equal(others.length, 51);

  let io = collectIo();
  assert.equal(await call(flagsMain, ['off', ...LOCAL], { io, run }), 0);
  assert.ok(io.lines.out.includes('flags off: rows changed 6'));
  for (const k of PER_JOB_FLAGS) assert.ok(io.lines.out.includes(`flag ${k} off`), k);
  let after = flagRows(db);
  const jobs = after.filter((r) => PER_JOB_FLAGS.includes(r.key));
  assert.ok(jobs.every((r) => r.enabled === 0 && r.kv_seed_pending === 0));
  assert.deepEqual(jobs.map((r) => r.rev).sort((a, b) => a - b), [75, 76, 77, 78, 79, 80], 'one new revision per changed row');
  assert.equal(seq(db), 80);
  assert.ok(jobs.every((r) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?\+00:00$/.test(r.updated_at)), 'canonical now');
  assert.deepEqual(after.filter((r) => !PER_JOB_FLAGS.includes(r.key)), others, 'other flags untouched');

  io = collectIo();
  assert.equal(await call(flagsMain, ['off', ...LOCAL], { io, run }), 0);
  assert.ok(io.lines.out.includes('flags off: rows changed 0'));
  assert.equal(seq(db), 80, 'no revision taken when nothing changes');
  assert.deepEqual(flagRows(db), after);

  // One flag on by hand (as the dashboard would), then all on: only the five others change.
  db.exec("UPDATE \"feature_flags\" SET \"enabled\" = 1 WHERE \"key\" = 'agent.growth.hn'");
  io = collectIo();
  assert.equal(await call(flagsMain, ['on', ...LOCAL], { io, run }), 0);
  assert.ok(io.lines.out.includes('flags on: rows changed 5'));
  after = flagRows(db);
  assert.ok(after.filter((r) => PER_JOB_FLAGS.includes(r.key)).every((r) => r.enabled === 1));
  assert.equal(after.find((r) => r.key === 'agent.growth.hn').rev, jobs.find((r) => r.key === 'agent.growth.hn').rev, 'the row already on keeps its revision');
  assert.equal(seq(db), 85);
});

test('a lagging or missing revision counter: each changed row still gets a revision above every earlier one', async () => {
  for (const [label, damage] of [
    ['lagging counter', (db) => db.exec("UPDATE \"_sequences\" SET \"value\" = 3 WHERE \"name\" = 'feature_flags_rev'")],
    ['missing counter row', (db) => db.exec("DELETE FROM \"_sequences\" WHERE \"name\" = 'feature_flags_rev'")],
  ]) {
    const db = await sqliteWithMigrations();
    const top = db.prepare('SELECT max("rev") AS m FROM "feature_flags"').get().m;
    assert.equal(top, 74, label);
    damage(db);
    const io = collectIo();
    assert.equal(await call(flagsMain, ['off', ...LOCAL], { io, run: sqliteRunner(db) }), 0, `${label}: ${io.text()}`);
    assert.ok(io.lines.out.includes('flags off: rows changed 6'), label);
    const revs = flagRows(db).filter((r) => PER_JOB_FLAGS.includes(r.key)).map((r) => r.rev).sort((a, b) => a - b);
    assert.deepEqual(revs, [75, 76, 77, 78, 79, 80], label);
    assert.equal(seq(db), 80, `${label}: the counter is at the last revision again`);
  }
});

test('a missing flag row (seed not applied) fails after setting the others; a failing write prints its class only', async () => {
  const db = await sqliteWithMigrations();
  db.exec("DELETE FROM \"feature_flags\" WHERE \"key\" = 'agent.ops_digest'");
  const io = collectIo();
  assert.equal(await call(flagsMain, ['off', ...LOCAL], { io, run: sqliteRunner(db) }), EXIT.FAILED);
  assert.ok(io.lines.err.includes('flag agent.ops_digest missing (the seed migration has not run?)'));
  assert.ok(io.lines.out.includes('flags off: rows changed 5'));

  const state = PER_JOB_FLAGS.map((key) => ({ key, tenant_id: DEFAULT_TENANT, enabled: 1, rev: 1 }));
  const run = fakeRunner((args) => (args.includes('--file')
    ? { code: 1, stdout: '', stderr: 'ERROR CHECK constraint failed: feature_flags' }
    : { code: 0, stdout: d1Json(state), stderr: '' }));
  const io2 = collectIo();
  assert.equal(await call(flagsMain, ['off', '--database', 'microns-db', '--remote'], { io: io2, run }), EXIT.FAILED);
  assert.deepEqual(io2.lines.err, ['flags off FAILED CHECK']);
  const file = run.calls.find((c) => c.args.includes('--file'));
  assert.ok(file.args.includes('--remote') && file.content.startsWith('PRAGMA defer_foreign_keys = true;\n'));
  assert.equal((file.content.match(/^UPDATE "feature_flags"/gm) ?? []).length, 6);
});

test('usage: off|on and a database are required; target options are checked', async () => {
  for (const argv of [[], ['maybe', ...LOCAL], ['off', '--local'], ['off', '--database', 'microns-db'], ['off', '--database', 'microns-db', '--remote', '--persist-to', '/tmp/x'], ['off', 'on', ...LOCAL]]) {
    assert.equal(await call(flagsMain, argv, { io: collectIo(), run: fakeRunner() }), EXIT.REFUSED, argv.join(' '));
  }
});

test('0395 switches on what needs nothing external: only rows that are off, settings kept, a new revision each', async () => {
  const db = await sqliteWithMigrations();
  const sql = readFileSync(new URL('../../../workers/ops/migrations/0395_switch_on_internal_flags.sql', import.meta.url), 'utf8');
  const row = (key) => ({ ...db.prepare('SELECT "enabled", "value", "rev", "kv_synced_rev" FROM "feature_flags" WHERE "key" = ?').get(key) });
  const keys = [...new Set([...sql.matchAll(/^WHERE "key" = '([a-z0-9_.]+)'/gm)].map((m) => m[1]))];
  assert.equal(keys.length, 13);
  for (const key of [...keys, 'dashboard.growth_tools']) assert.equal(row(key).enabled, 1, key);
  // These wait for a key, an account, an approved text or a value of the owner.
  for (const key of ['agent.chat', 'agent.voice', 'agent.quote', 'agent.outreach', 'agent.rfq_intake', 'site.whatsapp_link', 'site.addin_handover', 'site.supplier_form', 'site.drawing_check', 'quote.nda']) assert.equal(row(key).enabled, 0, key);
  const live = JSON.parse(row('site.calculators').value).live;
  assert.equal(live.length, 17);
  for (const tool of ['laser-cutting-cost', 'screw-holes', 'minimum-bend-radius']) assert.ok(!live.includes(tool), tool);

  const before = flagRows(db);
  db.exec(sql);
  assert.deepEqual(flagRows(db), before, 'a second run changes nothing');

  // As in production: a row switched off earlier, in KV with its revision, a counter that lags, a list the owner chose.
  db.exec('UPDATE "feature_flags" SET "enabled" = 0, "kv_synced_rev" = "rev" WHERE "key" IN (\'agent.growth.hn\', \'site.calculators\')');
  db.exec('UPDATE "feature_flags" SET "value" = \'{"live":["thread-chart"]}\' WHERE "key" = \'site.calculators\'');
  db.exec('UPDATE "_sequences" SET "value" = 3 WHERE "name" = \'feature_flags_rev\'');
  const top = db.prepare('SELECT max("rev") AS m FROM "feature_flags"').get().m;
  db.exec(sql);
  assert.deepEqual(row('site.calculators'), { enabled: 1, value: '{"live":["thread-chart"]}', rev: top + 1, kv_synced_rev: 67 });
  assert.equal(row('agent.growth.hn').enabled, 1);
  assert.equal(row('agent.growth.hn').rev, top + 2);
});
