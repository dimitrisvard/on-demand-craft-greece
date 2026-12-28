// Tests of the Phase 7 schema generator (PHASE7_SPEC.md §4.3, WP7-1). Run: node --test scripts/phase7/test/schema.test.mjs
// Offline: the migrations are applied to node:sqlite (and, when workers/ops has wrangler installed, to a throw-away
// local D1 directory); generator runs that change inputs work on a temporary copy of the schema inputs, never on this
// checkout. The oracles are independent of the generator: the agent-layer migration is parsed here, the type table
// of §4.3.1 is written out here, and the result is read back from SQLite itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { check, generate, write } from '../schema/generate.mjs';
import { assembleCatalog, snapshotViolations, stripStructure } from '../schema/lib/catalog.mjs';
import { assertD1Limits, splitStatements } from '../schema/lib/ddl.mjs';
import { parseIndexDefinition, translateCheck, translateExpression } from '../schema/lib/pgexpr.mjs';
import { NOW_SQL, UUID_V4_SQL, parsePgArray } from '../schema/lib/types.mjs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SCHEMA_DIR = join(REPO, 'scripts/phase7/schema');
const MIGRATIONS = join(REPO, 'workers/ops/migrations');
const AGENT_LAYER_SQL = readFileSync(join(REPO, 'supabase/migrations/20261005_agent_layer.sql'), 'utf8');
const STRUCTURE = JSON.parse(readFileSync(join(SCHEMA_DIR, 'live-structure.json'), 'utf8'));
const SQL_0001 = readFileSync(join(MIGRATIONS, '0001_schema.sql'), 'utf8');
const SQL_0002 = readFileSync(join(MIGRATIONS, '0002_seed.sql'), 'utf8');
const { SCHEMA, UNIQUE_KEYS } = await import(pathToFileURL(join(REPO, 'workers/shared/src/data/schema.generated.ts')).href);

const DEFAULT_TENANT = '00000000-0000-0000-0000-000000000001';
const AGENT_TABLES = ['agent_runs', 'feature_flags', 'pricing_rules', 'quote_workflows', 'inbound_emails', 'cad_jobs', 'stock_reservations'];
/** Columns later migrations added to them, at the end: the offer date and the choice of a quote (roadmap WP 2.4). */
const AGENT_LATER_COLUMNS = { quote_workflows: ['offer_date', 'choice'] };
// The same for the live tables the agent layer altered.
const ALTERED_LATER_COLUMNS = { rfqs: ['quality_docs'] };
const AUTH_TABLES = ['auth_users', 'auth_sessions', 'auth_refresh_tokens', 'auth_one_time_tokens'];
const INTERNAL_TABLES = ['_policy_guard', '_sequences', '_p7_state'];
const TYPE_CHECK_SUFFIX = /_(bool|json|array|enum|length)$/;

// The six per-job flags seeded ON with the Phase 5 end state (§4.3.5, D7-12), written out as literals.
const PER_JOB_VALUES = {
  'agent.growth.reddit': '{"mode":"assist"}',
  'agent.growth.hn': '{"mode":"assist"}',
  'agent.growth.tenders': '{"mode":"assist","relevance":false,"llm_cap":20}',
  'agent.growth.xometry': '{"mode":"assist","borderline_exclude":[],"notify_new":false,"token_reminder_hours":24}',
  'agent.content_daily': '{"mode":"assist","steps":["generate","translate","fix_links","sitemap"],"model":"claude-sonnet-5","backfill_per_language_per_day":5,"shadow_generate":false}',
  'agent.ops_digest': '{"mode":"assist","ads_upload":false,"purge":true}',
};

// ----- helpers ----------------------------------------------------------------------------------------------------

function openDb(sqlTexts) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  for (const sql of sqlTexts) db.exec(sql);
  return db;
}

let shared;
function migrated() {
  shared ??= openDb([SQL_0001, SQL_0002]);
  return shared;
}

const tableSql = (db, name) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)?.sql ?? '';
const tableInfo = (db, name) => db.prepare(`SELECT * FROM pragma_table_info('${name}')`).all();
const indexList = (db, name) => db.prepare(`SELECT * FROM pragma_index_list('${name}')`).all();
const indexColumns = (db, index) => db.prepare(`SELECT name FROM pragma_index_info('${index}') ORDER BY seqno`).all().map((r) => r.name);
const checkNames = (sql) => [...sql.matchAll(/CONSTRAINT "([^"]+)" CHECK/g)].map((m) => m[1]);

function foreignKeys(db, name) {
  const rows = db.prepare(`SELECT * FROM pragma_foreign_key_list('${name}') ORDER BY id, seq`).all();
  const byId = new Map();
  for (const r of rows) {
    if (!byId.has(r.id)) byId.set(r.id, { table: r.table, from: [], to: [], onDelete: r.on_delete });
    byId.get(r.id).from.push(r.from);
    byId.get(r.id).to.push(r.to);
  }
  return [...byId.values()];
}

/** Child-process output without Node's own warnings (for example the proxy warning under NODE_USE_ENV_PROXY=1). */
function withoutNodeWarnings(text) {
  return text.split('\n').filter((l) => !/^\(node:\d+\) \[?[A-Z0-9_-]*\]? ?\w*Warning: /.test(l) && !l.startsWith('(Use `node --trace-warnings')).join('\n');
}

function expectFailure(db, sql, pattern) {
  assert.throws(() => db.exec(sql), pattern, sql);
}

/** Every IN (...) list of string literals in an expression, each list sorted, the lists sorted. */
function inLists(text) {
  const lists = [];
  for (const m of text.matchAll(/\bIN\s*\(\s*('(?:[^']|'')*'(?:\s*,\s*'(?:[^']|'')*')*)\s*\)/g)) {
    lists.push([...m[1].matchAll(/'((?:[^']|'')*)'/g)].map((x) => x[1].replaceAll("''", "'")).sort());
  }
  return lists.map((l) => JSON.stringify(l)).sort();
}

/**
 * Normal form of a live Postgres CHECK or index expression and of the emitted SQLite text, independent of the
 * generator's translator: `= ANY (ARRAY[…])` as IN, `<> ALL (ARRAY[…])` as NOT IN, casts removed, the booleans as 1/0,
 * identifiers unquoted, keywords upper case, parentheses dropped. Dropping parentheses is exact only while an
 * expression does not mix AND and OR, which is asserted, so a future mixed expression makes the test fail instead of
 * passing on a regrouped translation.
 */
function normalForm(text) {
  const s = text.trim().replace(/^CHECK /, '')
    .replace(/= ANY \(ARRAY\[([^\]]*)\]\)/g, 'IN ($1)')
    .replace(/<> ALL \(ARRAY\[([^\]]*)\]\)/g, 'NOT IN ($1)');
  const tokens = [];
  for (const m of s.matchAll(/'(?:[^']|'')*'|::[a-z_]+(?: varying| precision| with(?:out)? time zone)?(?:\[\])?|"[^"]+"|[A-Za-z_][A-Za-z0-9_]*|\d+(?:\.\d+)?|<=|>=|<>|!=|\|\||[=<>(),+*/-]|\S/g)) {
    const t = m[0];
    if (t.startsWith('::') || t === '(' || t === ')') continue;
    if (t.startsWith('"')) tokens.push(t.slice(1, -1));
    else if (/^(true|false)$/i.test(t)) tokens.push(t.toLowerCase() === 'true' ? '1' : '0');
    else if (/^(and|or|not|is|null|in|like|glob|between)$/i.test(t)) tokens.push(t.toUpperCase());
    else tokens.push(t);
  }
  assert.ok(!(tokens.includes('AND') && tokens.includes('OR')), `mixed AND/OR needs a grouping-aware comparison: ${text}`);
  return tokens.join(' ');
}

/** `(a, b DESC, lower(c))` after `prefix`, read with balanced parentheses: keys and the rest of the text. */
function keyList(definition, prefix) {
  const start = definition.indexOf(prefix);
  assert.ok(start >= 0, `${prefix} in ${definition}`);
  let i = start + prefix.length;
  let depth = 1;
  let inStr = false;
  let cur = '';
  const keys = [];
  for (; i < definition.length && depth > 0; i++) {
    const c = definition[i];
    if (c === "'") inStr = !inStr;
    if (!inStr && c === '(') depth++;
    if (!inStr && c === ')') depth--;
    if (depth === 0) break;
    if (!inStr && depth === 1 && c === ',') { keys.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  keys.push(cur.trim());
  const rest = definition.slice(i + 1).trim();
  return { keys, where: rest.startsWith('WHERE ') ? rest.slice(6).replace(/;$/, '') : null };
}

/** One index key: a plain column (quoted or not) with its direction, or an expression. */
function indexKey(text) {
  assert.doesNotMatch(text, /NULLS (FIRST|LAST)|COLLATE/, `index key ${text}`);
  const desc = / DESC$/.test(text);
  const body = text.replace(/ (ASC|DESC)$/, '');
  const m = /^"?([a-z_][a-z0-9_]*)"?$/.exec(body);
  return m ? { column: m[1], desc, expr: null } : { column: null, desc, expr: normalForm(body) };
}

// The §4.3.1 type table, written out independently of the generator.
function expectedKind(type) {
  if (/^numeric(\(\d+,\d+\))?$/.test(type)) return 'real';
  if (type === 'text' || /^character varying(\(\d+\))?$/.test(type)) return 'text';
  const fixed = {
    uuid: 'uuid', integer: 'int', smallint: 'int', bigint: 'bigint', boolean: 'bool',
    'timestamp with time zone': 'timestamptz', date: 'date', 'time without time zone': 'time', jsonb: 'json',
    'text[]': 'text_array', 'integer[]': 'int_array', 'uuid[]': 'uuid_array',
  };
  if (fixed[type]) return fixed[type];
  if (STRUCTURE.enums[type]) return 'enum';
  return null;
}
const SQLITE_DECL = { uuid: 'TEXT', text: 'TEXT', int: 'INTEGER', bigint: 'INTEGER', real: 'REAL', bool: 'INTEGER', timestamptz: 'TEXT', date: 'TEXT', time: 'TEXT', json: 'TEXT', text_array: 'TEXT', int_array: 'TEXT', uuid_array: 'TEXT', enum: 'TEXT' };

// ----- an independent reader of the agent-layer migration ---------------------------------------------------------

function stripSqlComments(sql) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (!inStr && c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (c === "'") inStr = !inStr;
    out += c;
  }
  return out;
}

function splitTop(body) {
  const parts = [];
  let depth = 0;
  let inStr = false;
  let cur = '';
  for (const c of body) {
    if (c === "'") inStr = !inStr;
    if (!inStr && c === '(') depth++;
    if (!inStr && c === ')') depth--;
    if (!inStr && depth === 0 && c === ',') { parts.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts.map((p) => p.replace(/\s+/g, ' '));
}

function parseColumn(def) {
  const m = /^(\w+) (timestamptz|uuid|text\[\]|text|integer|bigint|smallint|boolean|jsonb|date|numeric\(\d+,\d+\))(.*)$/.exec(def);
  assert.ok(m, `column definition not understood: ${def}`);
  const rest = m[3];
  const d = /DEFAULT ('(?:[^']|'')*'|[\w().]+)/.exec(rest);
  const ref = /REFERENCES public\.(\w+)\((\w+)\)(?: ON DELETE (SET NULL|CASCADE|RESTRICT))?/.exec(rest);
  const authRef = /REFERENCES auth\.users\(id\)(?: ON DELETE (SET NULL|CASCADE|RESTRICT))?/.exec(rest);
  return {
    name: m[1],
    type: m[2] === 'timestamptz' ? 'timestamp with time zone' : m[2],
    notNull: /NOT NULL|PRIMARY KEY/.test(rest),
    default: d ? d[1] : null,
    ref: ref ? { table: ref[1], column: ref[2], onDelete: ref[3] ?? 'NO ACTION' } : authRef ? { table: 'auth_users', column: 'id', onDelete: authRef[1] ?? 'NO ACTION' } : null,
  };
}

function parseConstraint(def) {
  let m = /^CONSTRAINT (\w+) UNIQUE (NULLS NOT DISTINCT )?\(([^)]*)\)$/.exec(def);
  if (m) return { kind: 'unique', name: m[1], columns: m[3].split(',').map((s) => s.trim()), nullsNotDistinct: !!m[2] };
  m = /^CONSTRAINT (\w+) CHECK \((.*)\)$/.exec(def);
  if (m) return { kind: 'check', name: m[1], text: m[2] };
  m = /^PRIMARY KEY \(([^)]*)\)$/.exec(def);
  if (m) return { kind: 'pk', columns: m[1].split(',').map((s) => s.trim()) };
  assert.fail(`constraint not understood: ${def}`);
}

function readAgentLayer() {
  const sql = stripSqlComments(AGENT_LAYER_SQL);
  const tables = {};
  for (const m of sql.matchAll(/CREATE TABLE public\.(\w+) \(([\s\S]*?)\n\);/g)) {
    const t = { columns: [], uniques: [], checks: [], pk: null };
    for (const part of splitTop(m[2])) {
      if (/^(CONSTRAINT|PRIMARY KEY)/.test(part)) {
        const c = parseConstraint(part);
        if (c.kind === 'unique') t.uniques.push(c);
        else if (c.kind === 'check') t.checks.push(c);
        else t.pk = c.columns;
      } else {
        const col = parseColumn(part);
        if (/PRIMARY KEY/.test(part)) t.pk = [col.name];
        t.columns.push(col);
      }
    }
    tables[m[1]] = t;
  }
  const altered = {};
  for (const m of sql.matchAll(/ALTER TABLE public\.(\w+)\s+([\s\S]*?);/g)) {
    const t = (altered[m[1]] ??= { columns: [], uniques: [], checks: [] });
    for (const part of splitTop(m[2])) {
      if (part.startsWith('ADD COLUMN ')) t.columns.push(parseColumn(part.slice(11)));
      else if (part.startsWith('ADD CONSTRAINT ')) {
        const c = parseConstraint(`CONSTRAINT ${part.slice(15)}`);
        (c.kind === 'unique' ? t.uniques : t.checks).push(c);
      } else assert.fail(`ALTER TABLE part not understood: ${part}`);
    }
  }
  const indexes = [];
  for (const m of sql.matchAll(/CREATE (UNIQUE )?INDEX (\w+)\s+ON public\.(\w+)( USING gin)?\s*\(([^;]*?)\)\s*(WHERE ([^;]*?))?\s*(NULLS NOT DISTINCT)?;/g)) {
    indexes.push({ name: m[2], table: m[3], unique: !!m[1], gin: !!m[4], where: m[7] ?? null, nullsNotDistinct: !!m[8] });
  }
  const seed = [...sql.slice(sql.indexOf('INSERT INTO public.feature_flags')).matchAll(/\('([a-z0-9_.]+)',\s+(true|false), '((?:[^']|'')*)', '((?:[^']|'')*)', (true|false)\)/g)]
    .map((m) => ({ key: m[1], enabled: m[2] === 'true', value: m[3].replaceAll("''", "'"), description: m[4].replaceAll("''", "'"), pending: m[5] === 'true' }));
  return { tables, altered, indexes, seed };
}

const AGENT = readAgentLayer();

/** A Postgres default text of the agent-layer migration as the JSON value / kind the metadata must carry. */
function expectedDefault(col) {
  const d = col.default;
  if (d === null) return null;
  if (d === 'gen_random_uuid()') return { kind: 'uuid' };
  if (d === 'now()') return { kind: 'now' };
  if (d === 'current_date') return { kind: 'current_date' };
  if (d === 'true' || d === 'false') return { kind: 'literal', json: d === 'true' };
  if (/^-?\d+$/.test(d)) return { kind: 'literal', json: Number(d) };
  const s = d.slice(1, -1).replaceAll("''", "'");
  if (col.type === 'jsonb') return { kind: 'literal', json: JSON.parse(s) };
  if (col.type === 'text[]') return { kind: 'literal', json: s === '{}' ? [] : assert.fail(`array default ${s}`) };
  return { kind: 'literal', json: s };
}

// ----- counts and kinds -------------------------------------------------------------------------------------------

// Change 0007 (SEO work order, 15 Dec 2026) adds three internal tables: article_revisions, outbound_link_pool, article_outbound_links.
const SEO_TABLES = ['article_outbound_links', 'article_revisions', 'outbound_link_pool'];
// Change 0018 adds article_retranslate_requests, change 0308 (roadmap WP 1.1, 24 Dec 2026) three more.
const LATER_TABLES = [...SEO_TABLES, 'article_retranslate_requests', 'business_events', 'consents', 'lead_attribution', 'drafts', 'notice_log', 'intake_routes', 'site_findings', 'partner_cost_requests', 'site_index_pages', 'customer_access_links', 'form_errors', 'order_mails', 'order_photos', 'order_reviews', 'quote_outcomes', 'public_estimate_rules', 'company_profiles', 'company_lookups', 'lead_scores', 'chat_sessions', 'chat_messages', 'chat_limits', 'gsc_query_stats', 'gsc_weekly_reports', 'oauth_state_uses', 'nda_texts', 'nda_acceptances', 'nda_requests', 'techpilot_rfqs', 'article_questions', 'case_study_texts', 'case_studies', 'case_study_photos', 'outreach_prospects', 'outreach_suppressions', 'drawing_checks', 'drawing_check_mails', 'social_stories', 'addin_handovers', 'directory_listings', 'article_reviews', 'phone_calls', 'radar_companies', 'phone_web_grants', 'rfq_file_hashes', 'quote_sent_prices', 'reorders', 'vat_checks', 'order_vat_checks', 'customer_po_terms', 'order_po_terms', 'po_files', 'radar_fairs', 'replacement_requests', 'assistant_requests', 'quote_shares', 'rfq_target_prices', 'ai_visibility_answers', 'supplier_applications', 'supplier_attempts', 'design_offices', 'design_office_attempts', 'design_office_projects', 'design_office_requests', 'radar_staging', 'rfq_file_readings'];

test('the schema holds 72 live tables, 7 agent-layer tables, impressum_settings, 4 auth tables, 73 internal tables and 1 view', () => {
  const by = (pred) => Object.values(SCHEMA.tables).filter(pred).map((t) => t.name).sort();
  assert.equal(Object.keys(STRUCTURE.tables).length, 72);
  assert.deepEqual(by((t) => t.kind === 'table' && t.origin === 'live'), Object.keys(STRUCTURE.tables).sort());
  assert.deepEqual(by((t) => t.origin === 'agent_layer'), [...AGENT_TABLES].sort());
  assert.deepEqual(by((t) => t.origin === 'phase7'), ['impressum_settings']);
  assert.deepEqual(by((t) => t.origin === 'auth'), [...AUTH_TABLES].sort());
  assert.deepEqual(by((t) => t.origin === 'internal'), [...INTERNAL_TABLES, ...LATER_TABLES].sort());
  assert.deepEqual(by((t) => t.kind === 'view'), ['gsc_latest_submissions']);
  assert.equal(Object.keys(SCHEMA.tables).length, 158);
  assert.equal((SQL_0001.match(/^CREATE TABLE /gm) ?? []).length, 87);
  assert.equal((SQL_0001.match(/^CREATE VIEW /gm) ?? []).length, 1);
  const db = migrated();
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite%'").all().map((r) => r.name).sort();
  // 0001 and 0002 hold everything but the tables of later change files (0007, 0018 and 0308 so far).
  assert.deepEqual(names, Object.keys(SCHEMA.tables).filter((n) => !LATER_TABLES.includes(n)).sort());
});

test('every live column has its §4.3.1 kind, SQLite type and nullability; numeric(p,s) carries precision and scale', () => {
  const db = migrated();
  let scaled = 0;
  let plain = 0;
  for (const [name, t] of Object.entries(STRUCTURE.tables)) {
    const meta = SCHEMA.tables[name];
    const info = new Map(tableInfo(db, name).map((r) => [r.name, r]));
    for (const col of t.columns) {
      const m = meta.columns.find((c) => c.name === col.name);
      assert.ok(m, `${name}.${col.name} in the metadata`);
      const kind = expectedKind(col.type);
      assert.ok(kind, `${name}.${col.name}: type ${col.type} is in the type table`);
      assert.equal(m.kind, kind, `${name}.${col.name}`);
      assert.equal(m.pgType, col.type);
      assert.equal(m.nullable, col.nullable, `${name}.${col.name} nullable`);
      assert.equal(info.get(col.name).type, SQLITE_DECL[kind], `${name}.${col.name} SQLite type`);
      const pk = (t.primary_key?.columns ?? []).includes(col.name);
      if (!pk) assert.equal(info.get(col.name).notnull === 1, !col.nullable, `${name}.${col.name} NOT NULL`);
      const ps = /^numeric\((\d+),(\d+)\)$/.exec(col.type);
      if (ps) {
        scaled++;
        assert.equal(m.precision, Number(ps[1]));
        assert.equal(m.scale, Number(ps[2]));
      } else {
        assert.equal(m.precision, undefined);
        assert.equal(m.scale, undefined);
        if (col.type === 'numeric') plain++;
      }
      const vc = /^character varying\((\d+)\)$/.exec(col.type);
      if (vc) assert.equal(m.maxLength, Number(vc[1]));
      if (kind === 'enum') assert.deepEqual(m.enumValues, STRUCTURE.enums[col.type]);
    }
    assert.deepEqual(meta.columns.slice(0, t.columns.length).map((c) => c.name), t.columns.map((c) => c.name), `${name} column order`);
  }
  assert.equal(scaled, 50);
  assert.equal(plain, 13);
});

test('every column type CHECK refuses what the type does not allow', () => {
  const db = openDb([SQL_0001, SQL_0002]);
  db.exec("INSERT INTO marketing_settings (id) VALUES ('11111111-1111-4111-8111-111111111111')");
  db.exec("INSERT INTO auth_users (id, email, encrypted_password) VALUES ('77777777-7777-4777-8777-777777777777', 'r@example.invalid', 'x')");
  expectFailure(db, "INSERT INTO app_settings (key, is_secret) VALUES ('k1', 2)", /CHECK constraint failed: app_settings_is_secret_bool/);
  expectFailure(db, "INSERT INTO article_generation_logs (summary_data) VALUES ('{not json')", /CHECK constraint failed: article_generation_logs_summary_data_json/);
  expectFailure(db, "UPDATE marketing_settings SET active_days = '{1,2}'", /CHECK constraint failed: marketing_settings_active_days_array/);
  expectFailure(db, "UPDATE marketing_settings SET active_days = '{\"a\":1}'", /CHECK constraint failed: marketing_settings_active_days_array/);
  expectFailure(db, "INSERT INTO user_roles (user_id, role) VALUES ('77777777-7777-4777-8777-777777777777', 'owner')", /CHECK constraint failed: user_roles_role_enum/);
  db.exec("INSERT INTO user_roles (user_id, role) VALUES ('77777777-7777-4777-8777-777777777777', 'partner_seller')");
  const vc = Object.values(SCHEMA.tables).flatMap((t) => t.columns.filter((c) => c.maxLength).map((c) => [t.name, c])).find(([, c]) => c.maxLength === 3);
  assert.ok(vc, 'a character varying(3) column exists');
  assert.match(tableSql(db, vc[0]), new RegExp(`length\\("${vc[1].name}"\\) <= 3`));
});

// ----- keys, constraints and indexes ------------------------------------------------------------------------------

test('every live primary key, UNIQUE constraint and foreign key exists in SQLite; the 6 auth.users keys point at auth_users', () => {
  const db = migrated();
  let toAuth = 0;
  for (const [name, t] of Object.entries(STRUCTURE.tables)) {
    const pk = tableInfo(db, name).filter((r) => r.pk > 0).sort((a, b) => a.pk - b.pk).map((r) => r.name);
    assert.deepEqual(pk, t.primary_key.columns, `${name} primary key`);
    const uniques = indexList(db, name).filter((i) => i.origin === 'u').map((i) => JSON.stringify(indexColumns(db, i.name)));
    for (const u of t.unique_constraints) assert.ok(uniques.includes(JSON.stringify(u.columns)), `${name} UNIQUE ${u.name}`);
    const fks = foreignKeys(db, name);
    assert.ok(fks.length >= t.foreign_keys.length, `${name} foreign key count`);
    for (const f of t.foreign_keys) {
      const target = f.ref_schema === 'auth' ? 'auth_users' : f.ref_table;
      if (f.ref_schema === 'auth') toAuth++;
      const found = fks.find((x) => x.table === target && JSON.stringify(x.from) === JSON.stringify(f.columns));
      assert.ok(found, `${name}.${f.name}`);
      assert.deepEqual(found.to, f.ref_columns);
      assert.equal(found.onDelete, f.on_delete, `${name}.${f.name} ON DELETE`);
    }
  }
  assert.equal(toAuth, 6);
  const meta = Object.values(SCHEMA.tables).filter((t) => t.origin === 'live').flatMap((t) => t.foreignKeys.filter((f) => f.refTable === 'auth_users'));
  assert.equal(meta.length, 6);
});

test('every live CHECK is translated under its own name, with the same value lists and the same expression', () => {
  const db = migrated();
  let n = 0;
  for (const [name, t] of Object.entries(STRUCTURE.tables)) {
    const sql = tableSql(db, name);
    for (const c of t.check_constraints) {
      n++;
      assert.ok(checkNames(sql).includes(c.name), `${name}.${c.name}`);
      const body = new RegExp(`CONSTRAINT "${c.name}" CHECK \\((.*)\\)(,\\n|\\n\\))`).exec(sql)[1];
      assert.deepEqual(inLists(body), inLists(c.definition.replace(/= ANY \(ARRAY\[([^\]]*)\]\)/g, (_, l) => `IN (${l.replace(/::\w+( \w+)*/g, '')})`)), `${name}.${c.name} values`);
      // token by token: column, operator and operand of every comparison
      assert.equal(normalForm(body), normalForm(c.definition), `${name}.${c.name} expression`);
    }
  }
  assert.equal(n, 28);
  // the normal form tells a changed operand, operator or column apart
  assert.notEqual(normalForm('("priority" >= 2) AND ("priority" <= 10)'), normalForm('CHECK (((priority >= 1) AND (priority <= 10)))'));
  assert.notEqual(normalForm('"score" > 1'), normalForm('CHECK ((score >= 1))'));
  assert.notEqual(normalForm('("material_id" IS NOT NULL) OR ("tenant_id" IS NOT NULL)'), normalForm('CHECK (((material_id IS NOT NULL) OR (category_id IS NOT NULL)))'));
  assert.throws(() => normalForm('(a = 1 OR b = 2) AND c = 3'), /mixed AND\/OR/);
  expectFailure(db, "INSERT INTO leads (source, title, status) VALUES ('reddit', 't', 'unknown')", /CHECK constraint failed: leads_status_check/);
  expectFailure(db, "INSERT INTO leads (source, title) VALUES ('forum', 't')", /CHECK constraint failed: leads_source_check/);
  expectFailure(db, "INSERT INTO gsc_config (id, client_id, client_secret, refresh_token, service_account) VALUES (2, 'a', 'b', 'c', '{}')", /CHECK constraint failed: gsc_config_id_check/);
  expectFailure(db, "INSERT INTO material_documents (title, file_url) VALUES ('t', 'u')", /CHECK constraint failed: chk_doc_link/);
  const cat = db.prepare("INSERT INTO material_categories (name, slug, form_factor) VALUES ('Sheets', 'sheets', 'sheet') RETURNING id").get().id;
  db.exec(`INSERT INTO catalog_materials (category_id, name, material_grade, form_factor, stock_quantity) VALUES ('${cat}', 'n', 'g', 'sheet', 0)`);
  expectFailure(db, `INSERT INTO catalog_materials (category_id, name, material_grade, form_factor, stock_quantity) VALUES ('${cat}', 'n', 'g', 'sheet', -1)`, /CHECK constraint failed: chk_stock_qty/);
  expectFailure(db, "INSERT INTO gsc_monitored_urls (url, priority) VALUES ('https://x.invalid/', 11)", /CHECK constraint failed: gsc_monitored_urls_priority_check/);
});

test('every live btree index exists with its uniqueness, key columns, directions and predicate; the 4 GIN indexes are listed as dropped', () => {
  const db = migrated();
  let btree = 0;
  let partial = 0;
  let descKeys = 0;
  for (const [name, t] of Object.entries(STRUCTURE.tables)) {
    const list = new Map(indexList(db, name).map((i) => [i.name, i]));
    for (const ix of t.indexes) {
      if (ix.method === 'gin') {
        assert.ok(!list.has(ix.name), `${ix.name} is not emitted`);
        assert.match(SQL_0001, new RegExp(`^--\\s+${ix.name} on ${name} \\(GIN`, 'm'));
        continue;
      }
      btree++;
      const got = list.get(ix.name);
      assert.ok(got, `${name}: index ${ix.name}`);
      assert.equal(got.unique === 1, ix.unique, `${ix.name} unique`);
      assert.equal(got.partial === 1, ix.partial, `${ix.name} partial`);
      const xinfo = db.prepare(`SELECT cid, name, "desc" FROM pragma_index_xinfo('${ix.name}') WHERE key = 1 ORDER BY seqno`).all();
      assert.equal(xinfo.some((r) => r.cid === -2), ix.expression, `${ix.name} expression`);
      // key columns and directions read back from SQLite, against an independent parse of the live definition
      const live = keyList(ix.definition, 'USING btree (');
      const emitted = keyList(db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').get(ix.name).sql, `ON "${name}" (`);
      const want = live.keys.map(indexKey);
      assert.equal(xinfo.length, want.length, `${ix.name} key count`);
      want.forEach((k, i) => {
        assert.equal(xinfo[i].desc === 1, k.desc, `${ix.name} key ${i + 1} direction`);
        if (k.column) assert.equal(xinfo[i].name, k.column, `${ix.name} key ${i + 1} column`);
        else {
          assert.equal(xinfo[i].cid, -2, `${ix.name} key ${i + 1} is an expression`);
          assert.equal(indexKey(emitted.keys[i]).expr, k.expr, `${ix.name} key ${i + 1} expression`);
        }
        if (k.desc) descKeys++;
      });
      // the partial-index predicate, token by token
      assert.equal(live.where === null, !ix.partial, `${ix.name} WHERE in the live definition`);
      assert.equal(emitted.where === null, !ix.partial, `${ix.name} WHERE in SQLite`);
      if (ix.partial) {
        partial++;
        assert.equal(normalForm(emitted.where), normalForm(live.where), `${ix.name} predicate`);
      }
    }
  }
  assert.equal(btree, 120);
  assert.equal(partial, 16);
  assert.equal(descKeys, 14);
  assert.equal(Object.values(STRUCTURE.tables).flatMap((t) => t.indexes).filter((i) => i.method === 'gin').length, 4);
});

test('orders has no unique key beyond its primary key', () => {
  const db = migrated();
  assert.deepEqual(STRUCTURE.tables.orders.unique_constraints, []);
  const uniques = indexList(db, 'orders').filter((i) => i.unique === 1).map((i) => i.origin);
  assert.deepEqual(uniques, ['pk']);
  assert.deepEqual(SCHEMA.tables.orders.uniques, []);
  assert.deepEqual(UNIQUE_KEYS.orders.map((k) => k.name), ['orders_pkey']);
});

test('marketing_campaign_recipients gets the unique key and on_conflict alias of §4.3.6', () => {
  const db = migrated();
  const ix = indexList(db, 'marketing_campaign_recipients').find((i) => i.name === 'marketing_campaign_recipients_campaign_subscriber_seq_key');
  assert.ok(ix);
  assert.equal(ix.unique, 1);
  assert.equal(ix.partial, 0);
  assert.deepEqual(indexColumns(db, ix.name), ['campaign_id', 'subscriber_id', 'sequence_number']);
  const t = SCHEMA.tables.marketing_campaign_recipients;
  assert.deepEqual(t.conflictAliases, { 'campaign_id,subscriber_id': ['campaign_id', 'subscriber_id', 'sequence_number'] });
  assert.ok(t.uniques.some((u) => JSON.stringify(u) === JSON.stringify(['campaign_id', 'subscriber_id', 'sequence_number'])));
  const others = Object.values(SCHEMA.tables).filter((x) => x.name !== t.name && Object.keys(x.conflictAliases).length);
  assert.deepEqual(others, []);
});

test('rfqs.rfq_number has a plain and a lower() index that number lookups use; neither is unique, so copied data still loads', () => {
  const db = migrated();
  const ixs = new Map(indexList(db, 'rfqs').map((i) => [i.name, i]));
  assert.equal(ixs.get('idx_rfqs_rfq_number')?.unique, 0);
  assert.equal(ixs.get('idx_rfqs_rfq_number_lower')?.unique, 0);
  assert.deepEqual(indexColumns(db, 'idx_rfqs_rfq_number'), ['rfq_number']);
  const lowerKey = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND name = 'idx_rfqs_rfq_number_lower'").get().sql;
  assert.match(lowerKey, /ON "rfqs" \(lower\("rfq_number"\)\)$/);
  const plan = (sql) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => r.detail).join(' | ');
  assert.match(plan('SELECT 1 FROM rfqs o WHERE o.rfq_number = ?'), /USING (COVERING )?INDEX idx_rfqs_rfq_number \(/);
  assert.match(plan("SELECT 1 FROM rfqs o WHERE o.rfq_number >= 'RFQ-01012026-' AND o.rfq_number < 'RFQ-01012026.'"), /USING (COVERING )?INDEX idx_rfqs_rfq_number \(/);
  assert.match(plan('SELECT 1 FROM rfqs o WHERE lower(o.rfq_number) = ?'), /USING (COVERING )?INDEX idx_rfqs_rfq_number_lower \(/);
  // Two RFQs with one number still load (the copy keeps the source rows unchanged; the write rule and the
  // post-copy count report them).
  const fresh = openDb([SQL_0001, SQL_0002]);
  fresh.exec("INSERT INTO rfqs (id, company_name, rfq_number) VALUES ('a0000000-0000-4000-8000-000000000001', 'A', 'RFQ-01012026-1'), ('a0000000-0000-4000-8000-000000000002', 'B', 'RFQ-01012026-1')");
  assert.equal(fresh.prepare("SELECT count(*) AS n FROM rfqs WHERE rfq_number = 'RFQ-01012026-1'").get().n, 2);
  fresh.close();
});

// ----- agent layer -------------------------------------------------------------------------------------------------

test('agent-layer tables carry the columns, types, nullability, defaults and foreign keys of the agent-layer migration', () => {
  const db = migrated();
  assert.deepEqual(Object.keys(AGENT.tables).sort(), [...AGENT_TABLES].sort());
  for (const [name, src] of Object.entries(AGENT.tables)) {
    const meta = SCHEMA.tables[name];
    assert.equal(meta.origin, 'agent_layer');
    assert.deepEqual(meta.columns.map((c) => c.name), [...src.columns.map((c) => c.name), ...(AGENT_LATER_COLUMNS[name] ?? [])], `${name} columns`);
    assert.deepEqual(meta.primaryKey, src.pk, `${name} primary key`);
    const fks = foreignKeys(db, name);
    for (const col of src.columns) {
      const m = meta.columns.find((c) => c.name === col.name);
      assert.equal(m.pgType, col.type, `${name}.${col.name} type`);
      assert.equal(m.nullable, !col.notNull, `${name}.${col.name} nullable`);
      const want = expectedDefault(col);
      if (want === null) assert.equal(m.default, null, `${name}.${col.name} default`);
      else {
        assert.equal(m.default?.kind, want.kind, `${name}.${col.name} default kind`);
        if (want.kind === 'literal') assert.deepEqual(m.default.json, want.json, `${name}.${col.name} default value`);
      }
      if (col.ref) {
        const fk = fks.find((f) => JSON.stringify(f.from) === JSON.stringify([col.name]));
        assert.ok(fk, `${name}.${col.name} foreign key`);
        assert.equal(fk.table, col.ref.table);
        assert.deepEqual(fk.to, [col.ref.column]);
        assert.equal(fk.onDelete, col.ref.onDelete, `${name}.${col.name} ON DELETE`);
      }
    }
    assert.equal(fks.length, src.columns.filter((c) => c.ref).length, `${name} foreign key count`);
  }
  for (const [name, src] of Object.entries(AGENT.altered)) {
    const meta = SCHEMA.tables[name];
    const later = ALTERED_LATER_COLUMNS[name] ?? [];
    const tail = meta.columns.slice(-(src.columns.length + later.length));
    assert.deepEqual(tail.map((c) => c.name), [...src.columns.map((c) => c.name), ...later], `${name} agent columns`);
    for (const [i, col] of src.columns.entries()) {
      assert.equal(tail[i].pgType, col.type);
      assert.equal(tail[i].nullable, !col.notNull);
    }
  }
  assert.equal(Object.values(AGENT.altered).reduce((n, t) => n + t.columns.length, 0), 6);
});

test('agent-layer CHECK constraints keep their names and value lists; unique keys and indexes keep their names', () => {
  const db = migrated();
  const all = { ...AGENT.tables };
  for (const [name, a] of Object.entries(AGENT.altered)) all[name] = { checks: a.checks, uniques: a.uniques, extra: true };
  for (const [name, src] of Object.entries(all)) {
    const sql = tableSql(db, name);
    const got = checkNames(sql).filter((n) => !TYPE_CHECK_SUFFIX.test(n));
    const want = src.checks.map((c) => c.name);
    if (src.extra) for (const n of want) assert.ok(got.includes(n), `${name}.${n}`);
    else assert.deepEqual([...got].sort(), [...want].sort(), `${name} CHECK names`);
    for (const c of src.checks) {
      const body = new RegExp(`CONSTRAINT "${c.name}" CHECK \\((.*)\\)(,\\n|\\n\\))`).exec(sql)[1];
      assert.deepEqual(inLists(body), inLists(c.text), `${name}.${c.name} value lists`);
    }
    const uniq = new Map(UNIQUE_KEYS[name].map((k) => [k.name, k]));
    for (const u of src.uniques) {
      assert.ok(uniq.has(u.name), `${name} unique ${u.name}`);
      assert.deepEqual(uniq.get(u.name).columns, u.columns);
    }
  }
  for (const ix of AGENT.indexes) {
    const got = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?").get(ix.name);
    if (ix.gin) { assert.equal(got, undefined, `${ix.name} (GIN) is not emitted`); assert.match(SQL_0001, new RegExp(`--\\s+${ix.name} on`)); continue; }
    assert.ok(got, `index ${ix.name}`);
    const meta = indexList(db, ix.table).find((i) => i.name === ix.name);
    assert.equal(meta.unique === 1, ix.unique, `${ix.name} unique`);
    assert.equal(meta.partial === 1, ix.where !== null, `${ix.name} partial`);
    if (ix.where) {
      const where = db.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(ix.name).sql.split(' WHERE ')[1];
      assert.deepEqual(inLists(where), inLists(ix.where), `${ix.name} predicate lists`);
    }
  }
});

test('agent-layer CHECKs translated without regular expressions accept and refuse the same values', () => {
  const db = openDb([SQL_0001, SQL_0002]);
  const hex = 'a'.repeat(64);
  const ins = (cols) => `INSERT INTO agent_runs (agent, "trigger", idempotency_key${cols ? `, ${cols[0]}` : ''}) VALUES ('rfq_intake', 'email', 'k-${Math.random()}'${cols ? `, ${cols[1]}` : ''})`;
  db.exec(ins());
  for (const bad of ['Upper', 'a..b', '.a', 'a.', 'a-b', '']) expectFailure(db, `INSERT INTO agent_runs (agent, "trigger", idempotency_key) VALUES ('${bad}', 'email', 'x${bad}')`, /agent_runs_agent_check/);
  db.exec("INSERT INTO agent_runs (agent, \"trigger\", idempotency_key) VALUES ('growth.reddit_t1', 'cron', 'ok-1')");
  expectFailure(db, ins(['workflow_instance_id', "'-bad'"]), /agent_runs_instance_check/);
  db.exec(ins(['workflow_instance_id', "'quote-1_x-2'"]));
  expectFailure(db, ins(['subject_type', "'Rfq'"]), /agent_runs_subject_check/);
  expectFailure(db, `INSERT INTO agent_runs (agent, "trigger", idempotency_key, status, approval_token_sha256) VALUES ('a', 'cron', 'tok1', 'waiting_human', '${'A'.repeat(64)}')`, /agent_runs_token_check/);
  db.exec(`INSERT INTO agent_runs (agent, "trigger", idempotency_key, status, approval_token_sha256) VALUES ('a', 'cron', 'tok2', 'waiting_human', '${hex}')`);
  expectFailure(db, ins(['human_action', "'[1]'"]), /agent_runs_human_action_check/);
  // quote_workflows.approved_by: user:<uuid> or telegram:-?<digits>
  const rfq = db.prepare("INSERT INTO rfqs (company_name) VALUES ('c') RETURNING id").get().id;
  const qw = (v, by) => `INSERT INTO quote_workflows (rfq_id, quote_version, workflow_instance_id, approved_by) VALUES ('${rfq}', ${v}, 'quote-${rfq}-v${v}', ${by})`;
  db.exec(qw(1, `'user:${DEFAULT_TENANT}'`));
  db.exec(`UPDATE quote_workflows SET status = 'won' WHERE rfq_id = '${rfq}'`);
  db.exec(qw(2, "'telegram:-1001234'"));
  db.exec(`UPDATE quote_workflows SET status = 'lost' WHERE rfq_id = '${rfq}'`);
  for (const [v, bad] of [[3, "'telegram:'"], [4, "'telegram:-'"], [5, "'telegram:12a'"], [6, "'user:xyz'"], [7, "'User:" + DEFAULT_TENANT + "'"]]) expectFailure(db, qw(v, bad), /quote_workflows_approved_by_check/);
  expectFailure(db, `INSERT INTO quote_workflows (rfq_id, quote_version, workflow_instance_id) VALUES ('${rfq}', 9, 'quote-other')`, /quote_workflows_instance_check/);
  // one active quote workflow per RFQ (partial unique index)
  db.exec(qw(10, 'NULL'));
  expectFailure(db, qw(11, 'NULL'), /UNIQUE constraint failed/);
  // cad_jobs: idempotency key format and its prefix; NULLS NOT DISTINCT for (rfq_id, idempotency_key)
  const key = (t) => `${hex}:${t}:${'b'.repeat(64)}`;
  const cad = (k, t, r) => `INSERT INTO cad_jobs (idempotency_key, job_type, rfq_id, input_r2_key, input_sha256) VALUES ('${k}', '${t}', ${r}, 'in', '${hex}')`;
  db.exec(cad(key('flat_dxf'), 'flat_dxf', 'NULL'));
  expectFailure(db, cad(key('flat_dxf'), 'flat_dxf', 'NULL'), /UNIQUE constraint failed/);
  db.exec(cad(key('flat_dxf'), 'flat_dxf', `'${rfq}'`));
  expectFailure(db, cad(key('flat_dxf'), 'flat_dxf', `'${rfq}'`), /UNIQUE constraint failed/);
  expectFailure(db, cad(key('analyse'), 'flat_svg', 'NULL'), /cad_jobs_idem_check/);
  expectFailure(db, cad(`${hex}:FLAT:${'b'.repeat(64)}`, 'flat_dxf', 'NULL'), /cad_jobs_idem_check/);
  expectFailure(db, cad(`${hex}:flat_dxf:${'b'.repeat(63)}`, 'flat_dxf', 'NULL'), /cad_jobs_idem_check/);
  // feature_flags: key format, object value of at most 8 KiB, mode labels
  const ff = (k, v) => `INSERT INTO feature_flags (key, value) VALUES ('${k}', '${v}')`;
  db.exec(ff('test.flag_a', '{"mode":"auto"}'));
  expectFailure(db, ff('test.flag_b', '{"mode":"fast"}'), /feature_flags_mode_check/);
  expectFailure(db, ff('test.flag_c', '{"mode":null}'), /feature_flags_mode_check/);
  expectFailure(db, ff('test.flag_d', '[]'), /feature_flags_value_check/);
  expectFailure(db, ff('test.flag_e', `{"x":"${'y'.repeat(8200)}"}`), /feature_flags_value_check/);
  expectFailure(db, ff('Test.Flag', '{}'), /feature_flags_key_check/);
  // rfq_files.r2_key must sit under rfq/<rfq_id>/
  db.exec(`INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size, r2_key) VALUES ('${rfq}', 'a', '${rfq}/a', 'stl', 1, 'rfq/${rfq}/a')`);
  expectFailure(db, `INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size, r2_key) VALUES ('${rfq}', 'b', '${rfq}/b', 'stl', 1, 'RFQ/${rfq}/b')`, /rfq_files_r2_key_check/);
  expectFailure(db, `INSERT INTO rfq_files (rfq_id, file_name, file_path, file_type, file_size, source) VALUES ('${rfq}', 'c', '${rfq}/c', 'stl', 1, 'upload')`, /rfq_files_source_check/);
  // pricing_rules: NULLS NOT DISTINCT scope key
  const pr = () => "INSERT INTO pricing_rules (process, rule_key, value, unit) VALUES ('cnc', 'setup_fixed', 10, 'EUR')";
  db.exec(pr());
  expectFailure(db, pr(), /UNIQUE constraint failed/);
  expectFailure(db, "INSERT INTO pricing_rules (process, rule_key, value, unit, currency) VALUES ('cnc', 'x', 1, 'EUR', 'eur')", /pricing_rules_currency_check/);
});

test('NULLS NOT DISTINCT keys: the metadata names the null variant, and each conflict target behaves as Postgres', () => {
  // which keys are NULLS NOT DISTINCT, read from the agent-layer migration
  const nnd = Object.entries(AGENT.tables).flatMap(([t, src]) => src.uniques.filter((u) => u.nullsNotDistinct).map((u) => `${t}.${u.name}`));
  assert.deepEqual(nnd, ['cad_jobs.cad_jobs_idem_key']);
  const marked = Object.entries(UNIQUE_KEYS).flatMap(([t, keys]) => keys.filter((k) => k.nullsNotDistinct).map((k) => `${t}.${k.name}`));
  assert.deepEqual(marked, nnd);
  // NULLS NOT DISTINCT indexes are expression indexes that fold NULL themselves (never an on_conflict target)
  for (const ix of AGENT.indexes.filter((i) => i.nullsNotDistinct)) {
    assert.equal(UNIQUE_KEYS[ix.table].find((k) => k.name === ix.name).expression, true, ix.name);
  }
  const keys = UNIQUE_KEYS.cad_jobs;
  const key = keys.find((k) => k.name === 'cad_jobs_idem_key');
  assert.deepEqual({ ...key }, { name: 'cad_jobs_idem_key', columns: ['rfq_id', 'idempotency_key'], primary: false, where: null, expression: false, nullsNotDistinct: true });
  const variants = keys.filter((k) => k.nullVariantOf === key.name);
  assert.equal(variants.length, 1);
  const variant = variants[0];
  assert.deepEqual({ ...variant, whenNull: [...variant.whenNull] }, { name: 'cad_jobs_idem_key_null_rfq', columns: ['idempotency_key'], primary: false, where: '"rfq_id" IS NULL', expression: false, nullVariantOf: 'cad_jobs_idem_key', whenNull: ['rfq_id'] });
  assert.equal(SCHEMA.tables.cad_jobs.columns.find((c) => c.name === 'rfq_id').nullable, true);
  assert.ok(SCHEMA.tables.cad_jobs.uniques.some((u) => JSON.stringify(u) === JSON.stringify(key.columns)), 'the key stays an on_conflict target');
  // the statements an engine builds from the metadata, run on the generated schema
  const db = openDb([SQL_0001, SQL_0002]);
  const rfq = db.prepare("INSERT INTO rfqs (company_name) VALUES ('c') RETURNING id").get().id;
  const hex = 'a'.repeat(64);
  const idem = `${hex}:flat_dxf:${'b'.repeat(64)}`;
  const target = (k) => `(${k.columns.map((c) => `"${c}"`).join(', ')})${k.where ? ` WHERE ${k.where}` : ''}`;
  const upsert = (k, rfqId) => db.prepare(`INSERT INTO cad_jobs (idempotency_key, job_type, rfq_id, input_r2_key, input_sha256) VALUES (?, 'flat_dxf', ?, 'in', ?) ON CONFLICT ${target(k)} DO NOTHING RETURNING id`).all(idem, rfqId, hex);
  /** The key a row uses: the variant whose whenNull columns are exactly the NULL key columns of the row, else the key. */
  const keyFor = (row) => {
    const nulls = key.columns.filter((c) => row[c] === null);
    if (!nulls.length) return key;
    return variants.find((v) => v.whenNull.length === nulls.length && v.whenNull.every((c) => nulls.includes(c)));
  };
  // a row without an RFQ: the variant target ignores the duplicate; the full key would raise UNIQUE (SQLite NULLs differ)
  assert.equal(keyFor({ rfq_id: null }), variant);
  assert.equal(upsert(variant, null).length, 1);
  assert.equal(upsert(variant, null).length, 0, 'second NULL-rfq insert is a duplicate (Postgres: 0 rows)');
  assert.throws(() => upsert(key, null), /UNIQUE constraint failed: cad_jobs\.idempotency_key/);
  // a row with an RFQ: the key itself; the variant target does not match its conflict
  assert.equal(keyFor({ rfq_id: rfq }), key);
  assert.equal(upsert(key, rfq).length, 1, 'same key under an RFQ is a different row');
  assert.equal(upsert(key, rfq).length, 0);
  assert.throws(() => upsert(variant, rfq), /UNIQUE constraint failed: cad_jobs\.rfq_id, cad_jobs\.idempotency_key/);
  // merge-duplicates on the variant updates the existing NULL-rfq row
  const merged = db.prepare(`INSERT INTO cad_jobs (idempotency_key, job_type, rfq_id, input_r2_key, input_sha256, error) VALUES (?, 'flat_dxf', NULL, 'in', ?, 'x') ON CONFLICT ${target(variant)} DO UPDATE SET error = excluded.error RETURNING error`).all(idem, hex);
  assert.deepEqual(merged.map((r) => r.error), ['x']);
  assert.equal(db.prepare('SELECT count(*) n FROM cad_jobs').get().n, 2);
  // Phase A: a row-value match on the full key never finds the NULL-rfq row; the variant predicate does
  const payload = JSON.stringify([[null, idem]]);
  assert.equal(db.prepare('SELECT id FROM cad_jobs WHERE ("rfq_id", "idempotency_key") IN (SELECT json_extract(value, \'$[0]\'), json_extract(value, \'$[1]\') FROM json_each(?))').all(payload).length, 0);
  assert.equal(db.prepare(`SELECT id FROM cad_jobs WHERE ${variant.where} AND ("idempotency_key") IN (SELECT json_extract(value, '$[1]') FROM json_each(?))`).all(payload).length, 1);
});

// ----- seed ------------------------------------------------------------------------------------------------------

test('0002 seeds the 13 flags with revisions 1 to 13; the six per-job flags are on with the Phase 5 end-state values', () => {
  const db = migrated();
  const rows = db.prepare('SELECT * FROM feature_flags ORDER BY rev').all();
  assert.equal(AGENT.seed.length, 13);
  assert.deepEqual(rows.map((r) => r.key), AGENT.seed.map((s) => s.key));
  assert.deepEqual(rows.map((r) => r.rev), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  assert.deepEqual(Object.keys(PER_JOB_VALUES).sort(), rows.filter((r) => r.enabled === 1).map((r) => r.key).sort());
  for (const r of rows) {
    const src = AGENT.seed.find((s) => s.key === r.key);
    assert.equal(r.tenant_id, DEFAULT_TENANT);
    assert.equal(r.description, src.description);
    assert.equal(r.kv_synced_rev, null);
    if (PER_JOB_VALUES[r.key]) {
      assert.equal(r.value, PER_JOB_VALUES[r.key], r.key);
      assert.equal(r.enabled, 1);
      assert.equal(r.kv_seed_pending, 0);
    } else {
      assert.equal(r.value, src.value, r.key);
      assert.equal(r.enabled, src.enabled ? 1 : 0);
      assert.equal(r.kv_seed_pending, src.pending ? 1 : 0);
    }
  }
  for (const [k, v] of Object.entries(PER_JOB_VALUES)) assert.ok(SQL_0002.includes(`'${k}'`) && SQL_0002.includes(`'${v}'`), k);
  assert.deepEqual(db.prepare('SELECT name, value FROM _sequences').all().map((r) => ({ ...r })), [{ name: 'feature_flags_rev', value: 13 }]);
});

test('0002 seeds the default tenant the agent-layer keys reference and the impressum row', () => {
  const db = migrated();
  const tenant = db.prepare('SELECT id, slug, name, is_active FROM tenants').all().map((r) => ({ ...r }));
  assert.deepEqual(tenant, [{ id: DEFAULT_TENANT, slug: 'micronshub', name: 'Microns Hub', is_active: 1 }]);
  const imp = db.prepare('SELECT * FROM impressum_settings').all();
  assert.equal(imp.length, 1);
  const tr = JSON.parse(imp[0].translations);
  assert.deepEqual(Object.keys(tr), ['en', 'de', 'fr', 'it', 'pl', 'pt', 'es', 'nl', 'cs', 'hu', 'sv', 'nb', 'fi', 'da']);
  for (const lang of Object.values(tr)) assert.deepEqual(Object.keys(lang), ['legal_form_detail', 'register_detail', 'vat_detail', 'eu_dispute_text', 'consumer_dispute_text']);
  assert.match(tr.fr.register_detail, /Numéro d'enregistrement/);
  const repo = readFileSync(join(REPO, 'supabase/migrations/20260311_create_impressum_settings.sql'), 'utf8');
  const cols = [...repo.slice(repo.indexOf('CREATE TABLE'), repo.indexOf(');')).matchAll(/^\s+([a-z_]+) (uuid|text|jsonb|timestamptz)/gm)].map((m) => m[1]);
  assert.deepEqual(SCHEMA.tables.impressum_settings.columns.map((c) => c.name), cols);
  assert.equal(db.prepare('SELECT count(*) n FROM pragma_foreign_key_check').get().n, 0);
});

test('the seeded flags pin the default tenant: a reload keeps that row and replaces its values', () => {
  // The 13 feature_flags rows of 0002 reference tenants(id) = the default tenant and are never emptied by the data
  // move (§4.18), so a reset that deletes every tenant fails its deferred foreign-key check, while one that keeps the
  // default tenant passes, and the import writes the exported default tenant over the seeded row by its id.
  const db = openDb([SQL_0001, SQL_0002]);
  const fk = SCHEMA.tables.feature_flags.foreignKeys.find((f) => f.columns.length === 1 && f.columns[0] === 'tenant_id');
  assert.deepEqual([fk.refTable, fk.onDelete], ['tenants', 'NO ACTION']);
  assert.equal(db.prepare('SELECT count(*) n FROM feature_flags WHERE tenant_id = ?').get(DEFAULT_TENANT).n, 13);
  const tx = (sql) => db.exec(`BEGIN; PRAGMA defer_foreign_keys = true; ${sql} COMMIT;`);
  assert.throws(() => tx('DELETE FROM tenants;'), /FOREIGN KEY constraint failed/);
  db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT count(*) n FROM tenants').get().n, 1);
  db.exec("INSERT INTO tenants (id, slug, name) VALUES ('99999999-9999-4999-8999-999999999999', 'other', 'Other')");
  tx(`DELETE FROM tenants WHERE id <> '${DEFAULT_TENANT}';`);
  assert.deepEqual(db.prepare('SELECT id FROM tenants').all().map((r) => r.id), [DEFAULT_TENANT]);
  // the exported row of the default tenant (synthetic values) lands on the seeded one by its id
  tx(`INSERT INTO tenants (id, slug, name, is_active) VALUES ('${DEFAULT_TENANT}', 'micronshub', 'Imported name', 1) ON CONFLICT (id) DO UPDATE SET slug = excluded.slug, name = excluded.name, is_active = excluded.is_active;`);
  assert.deepEqual({ ...db.prepare('SELECT id, name FROM tenants').get() }, { id: DEFAULT_TENANT, name: 'Imported name' });
  assert.equal(db.prepare('SELECT count(*) n FROM pragma_foreign_key_check').get().n, 0);
});

// ----- auth and internal tables -----------------------------------------------------------------------------------

test('auth tables: one-time tokens allow recovery and link only; no lockout columns anywhere', () => {
  const db = openDb([SQL_0001, SQL_0002]);
  const uid = '22222222-2222-4222-8222-222222222222';
  db.exec(`INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${uid}', 'u@example.invalid', 'x')`);
  const ott = (type, n) => `INSERT INTO auth_one_time_tokens (user_id, token_type, token_sha256, expires_at) VALUES ('${uid}', '${type}', '${String(n).repeat(64).slice(0, 64)}', '2026-12-07T00:00:00+00:00')`;
  db.exec(ott('recovery', 1));
  db.exec(ott('link', 2));
  expectFailure(db, ott('magiclink', 3), /CHECK constraint failed: auth_one_time_tokens_token_type_check/);
  const raw = db.prepare('SELECT raw_app_meta_data a, raw_user_meta_data u FROM auth_users').get();
  assert.deepEqual(JSON.parse(raw.a), { provider: 'email', providers: ['email'] });
  assert.deepEqual(JSON.parse(raw.u), {});
  for (const t of Object.values(SCHEMA.tables)) {
    for (const c of t.columns) assert.ok(!['failed_logins', 'locked_until'].includes(c.name), `${t.name}.${c.name}`);
  }
  assert.doesNotMatch(SQL_0001, /failed_logins|locked_until/);
  // deleting a user removes its sessions, refresh tokens and one-time tokens; customers keep their row
  const sid = '33333333-3333-4333-8333-333333333333';
  db.exec(`INSERT INTO auth_sessions (id, user_id, amr) VALUES ('${sid}', '${uid}', 'password')`);
  db.exec(`INSERT INTO auth_refresh_tokens (id, token_sha256, session_id, user_id) VALUES ('rt1', '${'c'.repeat(64)}', '${sid}', '${uid}')`);
  db.exec(`INSERT INTO customers (company_name, email, user_id) VALUES ('c', 'u@example.invalid', '${uid}')`);
  db.exec(`DELETE FROM auth_users WHERE id = '${uid}'`);
  assert.equal(db.prepare('SELECT count(*) n FROM auth_sessions').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM auth_refresh_tokens').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) n FROM auth_one_time_tokens').get().n, 0);
  assert.equal(db.prepare('SELECT user_id FROM customers').get().user_id, null);
  expectFailure(db, "INSERT INTO auth_sessions (user_id, amr) VALUES ('44444444-4444-4444-8444-444444444444', 'sso')", /CHECK constraint failed: auth_sessions_amr_check|FOREIGN KEY/);
});

test('internal tables: the policy guard refuses ok = 0 by the constraint name policy_check', () => {
  const db = openDb([SQL_0001]);
  db.exec('INSERT INTO _policy_guard (ok) SELECT 1');
  expectFailure(db, 'INSERT INTO _policy_guard (ok) SELECT NOT EXISTS (SELECT 1)', /CHECK constraint failed: policy_check/);
  assert.match(tableSql(db, '_policy_guard'), /"ok" INTEGER NOT NULL/);
  assert.deepEqual(SCHEMA.tables._policy_guard.primaryKey, []);
  assert.deepEqual(SCHEMA.tables._sequences.primaryKey, ['name']);
  assert.deepEqual(SCHEMA.tables._p7_state.primaryKey, ['key']);
});

test('the view returns the latest successful submission per URL with its submitter', () => {
  const db = openDb([SQL_0001]);
  const a = '55555555-5555-4555-8555-555555555555';
  db.exec(`INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${a}', 'a@example.invalid', 'x'), ('66666666-6666-4666-8666-666666666666', 'b@example.invalid', 'x')`);
  db.exec(`INSERT INTO gsc_indexing_log (url, action, status, submitted_at, submitted_by) VALUES
    ('https://x.invalid/a', 'URL_UPDATED', 'success', '2026-01-01T00:00:00+00:00', '66666666-6666-4666-8666-666666666666'),
    ('https://x.invalid/a', 'URL_UPDATED', 'success', '2026-02-01T00:00:00+00:00', '${a}'),
    ('https://x.invalid/a', 'URL_UPDATED', 'error', '2026-03-01T00:00:00+00:00', '66666666-6666-4666-8666-666666666666')`);
  assert.deepEqual(db.prepare('SELECT * FROM gsc_latest_submissions').all().map((r) => ({ ...r })), [{ url: 'https://x.invalid/a', submitted_at: '2026-02-01T00:00:00+00:00', submitted_by: a }]);
});

// ----- defaults -------------------------------------------------------------------------------------------------

test('SQLite defaults: random v4 uuids, canonical timestamps, UTC dates and the static literals', () => {
  const db = openDb([SQL_0001, SQL_0002]);
  const ids = new Set();
  for (let i = 0; i < 200; i++) {
    const id = db.prepare(`SELECT ${UUID_V4_SQL} AS id`).get().id;
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    ids.add(id);
  }
  assert.equal(ids.size, 200);
  for (let i = 0; i < 20; i++) assert.match(db.prepare(`SELECT ${NOW_SQL} AS t`).get().t, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{0,2}[1-9])?\+00:00$/);
  for (const [input, want] of [['2026-12-06T15:20:10.000', '2026-12-06T15:20:10+00:00'], ['2026-12-06T15:20:10.500', '2026-12-06T15:20:10.5+00:00'], ['2026-12-06T15:20:00.120', '2026-12-06T15:20:00.12+00:00']]) {
    assert.equal(db.prepare(`SELECT ${NOW_SQL.replace("'now'", `'${input}'`)} AS t`).get().t, want);
  }
  const row = db.prepare("INSERT INTO marketing_settings DEFAULT VALUES RETURNING *").get();
  assert.equal(row.active_days, '[1,2,3,4,5]');
  assert.equal(row.sending_window_start, '09:00:00');
  const pr = db.prepare("INSERT INTO pricing_rules (process, rule_key, value, unit) VALUES ('global', 'margin_pct', 1, 'pct') RETURNING valid_from, is_active, currency").get();
  assert.match(pr.valid_from, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(pr.is_active, 1);
  assert.equal(pr.currency, 'EUR');
  const idx = db.prepare("INSERT INTO gsc_indexing_log (url, action, status) VALUES ('u', 'URL_UPDATED', 'success') RETURNING id").get();
  assert.equal(idx.id, 1);
  assert.match(tableSql(db, 'gsc_index_log'), /"id" INTEGER PRIMARY KEY AUTOINCREMENT/);
  const ac = SCHEMA.tables.marketing_campaigns.columns.find((c) => c.name === 'ab_test_config');
  assert.deepEqual(ac.default, { kind: 'literal', sql: `'${JSON.stringify(ac.default.json)}'`, json: { enabled: false, duration_hours: 4, winning_metric: 'opens', test_percentage: 20 } });
  assert.deepEqual(Object.values(SCHEMA.tables).flatMap((t) => t.columns.filter((c) => c.default?.kind === 'identity').map((c) => `${t.name}.${c.name}`)).sort(),
    ['gsc_index_log.id', 'gsc_indexing_log.id', 'gsc_monitored_urls.id', 'xometry_offers.id']);
});

// ----- D1 limits and dialect --------------------------------------------------------------------------------------

test('every generated statement is within the D1 limits and uses no transaction statement', () => {
  for (const [name, sql] of [['0001', SQL_0001], ['0002', SQL_0002]]) {
    assert.ok(sql.startsWith('PRAGMA defer_foreign_keys = true;\n'), `${name} starts with the pragma`);
    for (const stmt of splitStatements(sql)) {
      assert.ok(Buffer.byteLength(stmt) < 100 * 1024, `${name}: statement below 100 KB`);
      assert.doesNotMatch(stmt, /^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT)/i);
      for (const m of stmt.matchAll(/\b(GLOB|LIKE)\s+'((?:[^']|'')*)'/g)) assert.ok(Buffer.byteLength(m[2]) <= 50, `${name}: pattern ${m[2]}`);
      assert.doesNotMatch(stmt, /\bregexp\b|::|gen_random_uuid|now\(\)|jsonb_|char_length|pg_column_size/i);
    }
  }
  assert.throws(() => assertD1Limits(`SELECT 1 WHERE 'x' GLOB '${'a'.repeat(51)}';`, 't'), /50 bytes/);
  assert.throws(() => assertD1Limits(`INSERT INTO t VALUES ('${'a'.repeat(102400)}');`, 't'), /100 KB/);
  assert.throws(() => assertD1Limits('BEGIN;', 't'), /transaction/);
  assert.throws(() => assertD1Limits(`SELECT json_object(${Array.from({ length: 128 }, () => '1').join(', ')});`, 't'), /127/);
});

test('the Postgres expression translator rewrites the live forms and refuses what it does not know', () => {
  assert.equal(translateCheck("CHECK ((status = ANY (ARRAY['a'::text, 'b''c'::text])))"), `"status" IN ('a', 'b''c')`);
  assert.equal(translateCheck('CHECK ((stock_quantity >= (0)::numeric))'), '"stock_quantity" >= 0');
  assert.equal(translateCheck('CHECK (((priority >= 1) AND (priority <= 10)))'), '("priority" >= 1) AND ("priority" <= 10)');
  assert.equal(translateExpression('(processed = false)'), '"processed" = 0');
  assert.equal(translateExpression("(status = 'available'::stock_status)", new Set(['stock_status'])), `"status" = 'available'`);
  assert.equal(translateExpression("(x <> ALL (ARRAY['a'::text]))"), `"x" NOT IN ('a')`);
  const ix = parseIndexDefinition("CREATE UNIQUE INDEX i ON public.t USING btree (lower(email)) WHERE (email IS NOT NULL)");
  assert.deepEqual([ix.unique, ix.keys[0].sql, ix.keys[0].column, ix.where], [true, 'lower("email")', null, '"email" IS NOT NULL']);
  const ix2 = parseIndexDefinition('CREATE INDEX j ON public.t USING btree (url, submitted_at DESC)');
  assert.deepEqual(ix2.keys.map((k) => [k.column, k.desc]), [['url', false], ['submitted_at', true]]);
  assert.throws(() => translateCheck("CHECK ((code ~ '^[a-z]+$'::text))"), /unsupported/);
  assert.throws(() => translateCheck('CHECK ((jsonb_typeof(v) = 1))'), /unsupported function/);
  assert.throws(() => translateCheck("CHECK ((v = 'x'::inet))"), /unknown type/);
  assert.throws(() => translateCheck("CHECK ((v LIKE 'x%'::text))"), /unsupported/);
  assert.deepEqual(parsePgArray('{}'), []);
  assert.deepEqual(parsePgArray('{1,2,3}'), ['1', '2', '3']);
  assert.deepEqual(parsePgArray('{a,"b c",NULL}'), ['a', 'b c', null]);
});

// ----- snapshot ---------------------------------------------------------------------------------------------------

test('the committed snapshot is structure only (§4.3.7) and stripping it again changes nothing', () => {
  assert.deepEqual(snapshotViolations(STRUCTURE), []);
  // an independent walk: no forbidden key, no function body, no e-mail-shaped string
  const forbidden = new Set(['row_count', 'total_bytes', 'last_value', 'policy_count', 'policies', 'functions', 'triggers', 'note', 'owner', 'grants']);
  const emailRe = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
  const walk = (v, path) => {
    if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${path}[${i}]`));
    if (v && typeof v === 'object') return Object.entries(v).forEach(([k, x]) => { assert.ok(!forbidden.has(k), `${path}.${k}`); walk(x, `${path}.${k}`); });
    if (typeof v === 'string') assert.doesNotMatch(v, emailRe, path);
  };
  walk(STRUCTURE, '');
  assert.deepEqual(stripStructure(STRUCTURE), STRUCTURE);
  for (const seq of STRUCTURE.sequences) assert.ok(!('last_value' in seq));
});

test('a snapshot that holds row counts, policies, function bodies or an e-mail address is refused', () => {
  const bad = structuredClone(STRUCTURE);
  bad.tables.rfqs.row_count = 2;
  bad.tables.rfqs.policies = [];
  bad.functions = { f: { definition: 'BEGIN END' } };
  bad.tables.rfqs.columns[1].default = `'${['someone', 'example.invalid'].join('@')}'::text`;
  const v = snapshotViolations(bad);
  assert.ok(v.some((x) => x.includes('row_count')));
  assert.ok(v.some((x) => x.includes('policies')));
  assert.ok(v.some((x) => x.includes('functions')));
  assert.ok(v.some((x) => x.includes('e-mail')));
  // stripping drops counts, sizes, policies, triggers, notes and sequence values
  const raw = {
    meta: { schema: 'public', captured_at: '2026-12-06T14:00Z' },
    summary: { total_rows: 1 },
    tables: { t: { row_count: 1, total_bytes: 9, policy_count: 2, triggers: ['x'], rls_enabled: true, columns: [{ name: 'id', type: 'uuid', nullable: false, default: null }], primary_key: { name: 't_pkey', columns: ['id'] } } },
    views: { v: { owner: 'o', note: 'n', row_count: 3, columns: [{ name: 'id', type: 'uuid', nullable: true }], definition: 'SELECT 1' } },
    enums: {},
    sequences: [{ schema: 'public', name: 's', data_type: 'bigint', start: 1, increment: 1, last_value: 99, owned_by: 't.id', kind: 'identity' }],
  };
  const s = stripStructure(raw);
  assert.deepEqual(snapshotViolations(s), []);
  assert.deepEqual(Object.keys(s.tables.t).sort(), ['check_constraints', 'columns', 'foreign_keys', 'indexes', 'primary_key', 'unique_constraints']);
  assert.deepEqual(Object.keys(s.views.v).sort(), ['columns', 'definition']);
  assert.equal(s.sequences[0].last_value, undefined);
});

test('catalog rows assemble into the snapshot shape', () => {
  const rows = {
    tables: [{ table_name: 'p' }, { table_name: 'c' }],
    views: [{ view_name: 'v', definition: 'SELECT 1' }],
    columns: [
      { table_name: 'p', name: 'id', type: 'uuid', is_enum: false, is_array: false, nullable: false, default: 'gen_random_uuid()', identity: null, generated: null },
      { table_name: 'c', name: 'id', type: 'bigint', is_enum: false, is_array: false, nullable: false, default: null, identity: 'ALWAYS', generated: null },
      { table_name: 'c', name: 'p_id', type: 'uuid', is_enum: false, is_array: false, nullable: true, default: null, identity: null, generated: null },
      { table_name: 'v', name: 'id', type: 'uuid', is_enum: false, is_array: false, nullable: true, default: null, identity: null, generated: null },
    ],
    constraints: [
      { table_name: 'p', name: 'p_pkey', type: 'p', columns: ['id'] },
      { table_name: 'c', name: 'c_pkey', type: 'p', columns: ['id'] },
      { table_name: 'c', name: 'c_p_id_fkey', type: 'f', columns: ['p_id'], ref_schema: 'public', ref_table: 'p', ref_columns: ['id'], on_delete: 'n', on_update: 'a' },
      { table_name: 'c', name: 'c_check', type: 'c', columns: ['id'], definition: 'CHECK ((id > 0))' },
    ],
    indexes: [{ table_name: 'c', name: 'c_idx', definition: 'CREATE INDEX c_idx ON public.c USING btree (p_id)', unique: false, method: 'btree', partial: false, expression: false }],
    enums: [{ enum_name: 'e', label: 'b' }, { enum_name: 'e', label: 'a' }],
    sequences: [{ schema: 'public', name: 'c_id_seq', data_type: 'bigint', start: '1', increment: '1', owned_by: 'c.id', kind: 'identity' }],
  };
  const s = stripStructure(assembleCatalog(rows, { capturedAt: '2026-12-06T00:00Z' }));
  assert.deepEqual(Object.keys(s.tables), ['c', 'p']);
  assert.deepEqual(s.tables.c.foreign_keys, [{ name: 'c_p_id_fkey', columns: ['p_id'], ref_schema: 'public', ref_table: 'p', ref_columns: ['id'], on_delete: 'SET NULL', on_update: 'NO ACTION' }]);
  assert.deepEqual(s.tables.c.check_constraints, [{ name: 'c_check', definition: 'CHECK ((id > 0))' }]);
  assert.deepEqual(s.views.v, { columns: [{ name: 'id', type: 'uuid', nullable: true }], definition: 'SELECT 1' });
  assert.deepEqual(s.enums, { e: ['b', 'a'] });
  assert.deepEqual(s.sequences, [{ schema: 'public', name: 'c_id_seq', data_type: 'bigint', start: 1, increment: 1, owned_by: 'c.id', kind: 'identity' }]);
});

test('snapshot.mjs refuses credentials in arguments and the transaction pooler port before connecting', () => {
  const tool = join(SCHEMA_DIR, 'snapshot.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'p7-snapshot-'));
  try {
    const dsn = ['postgres', 'ql://reader@db.example.invalid:6543/postgres'].join('');
    let r = spawnSync(process.execPath, [tool, '--dsn-env', dsn, '--out', join(dir, 'x.json')], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    assert.doesNotMatch(r.stdout + r.stderr, /example\.invalid/);
    r = spawnSync(process.execPath, [tool, '--dsn', 'x', '--out', join(dir, 'x.json')], { encoding: 'utf8' });
    assert.equal(r.status, 2);
    r = spawnSync(process.execPath, [tool, '--dsn-env', 'P7_TEST_DSN', '--out', join(dir, 'x.json')], { encoding: 'utf8', env: { ...process.env, P7_TEST_DSN: dsn } });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /refused: port 6543/);
    assert.doesNotMatch(r.stdout + r.stderr, /example\.invalid|reader/);
    assert.ok(!existsSync(join(dir, 'x.json')));
    writeFileSync(join(dir, 'dump.json'), JSON.stringify(STRUCTURE));
    r = spawnSync(process.execPath, [tool, '--from-json', join(dir, 'dump.json'), '--out', join(dir, 'out.json')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^tables 72 columns 902 views 1 enums 9 sequences 4\n$/);
    assert.equal(readFileSync(join(dir, 'out.json'), 'utf8'), readFileSync(join(SCHEMA_DIR, 'live-structure.json'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('snapshot.mjs refuses a connection string whose TLS parameters would replace the verified TLS settings', () => {
  const tool = join(SCHEMA_DIR, 'snapshot.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'p7-snapshot-tls-'));
  const base = ['postgres', 'ql://reader@db.example.invalid:5432/postgres'].join('');
  const env = { ...process.env };
  delete env.P7_SOURCE_CA;
  const run = (dsn) => spawnSync(process.execPath, [tool, '--dsn-env', 'P7_TEST_DSN', '--out', join(dir, 'x.json')], { encoding: 'utf8', env: { ...env, P7_TEST_DSN: dsn } });
  try {
    const cases = [
      [`${base}?sslmode=disable`, 'sslmode'],
      [`${base}?sslmode=no-verify`, 'sslmode'],
      [`${base}?application_name=p7&ssl=false`, 'ssl'],
      [`${base}?ssl=0`, 'ssl'],
      [`${base}?sslrootcert=/tmp/other.pem`, 'sslrootcert'],
      [`${base}?uselibpqcompat=true&sslmode=require`, 'sslmode, uselibpqcompat'],
      [`${base}?%73slmode=disable`, 'sslmode'],
      [`${base}?SSLMODE=disable`, 'sslmode'],
      ['host=db.example.invalid port=5432 user=reader sslmode=disable', 'sslmode'],
    ];
    for (const [dsn, names] of cases) {
      const r = run(dsn);
      assert.equal(r.status, 2, dsn);
      assert.equal(r.stdout, '');
      assert.match(withoutNodeWarnings(r.stderr), new RegExp(`^refused: the connection string carries TLS parameters \\(${names}\\)`), dsn);
      assert.doesNotMatch(r.stdout + r.stderr, /example\.invalid|reader|disable|no-verify|other\.pem|pg package/);
    }
    // without TLS parameters the tool goes on to its next requirement (the CA file), so the refusal above is specific
    const r = run(`${base}?application_name=p7`);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /P7_SOURCE_CA/);
    assert.doesNotMatch(r.stderr, /example\.invalid|reader/);
    assert.ok(!existsSync(join(dir, 'x.json')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('generate.mjs and snapshot.mjs run as commands from a path with a space and through a symbolic link', () => {
  const dir = mkdtempSync(join(tmpdir(), 'p7-entry-'));
  try {
    const copy = join(dir, 'dir with space é', 'schema');
    cpSync(SCHEMA_DIR, copy, { recursive: true, filter: (src) => !src.includes(`${SCHEMA_DIR}/changes`) });
    symlinkSync(join(copy, 'generate.mjs'), join(dir, 'gen-link.mjs'));
    for (const script of [join(copy, 'generate.mjs'), join(dir, 'gen-link.mjs')]) {
      const r = spawnSync(process.execPath, [script, '--check', '--root', join(dir, 'nonexistent')], { encoding: 'utf8' });
      assert.equal(r.status, 1, `${script}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /schema generator: cannot read/);
    }
    const ok = spawnSync(process.execPath, [join(copy, 'generate.mjs'), '--check', '--root', REPO], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /schema artefacts are up to date/);
    const s = spawnSync(process.execPath, [join(copy, 'snapshot.mjs'), '--from-json', join(dir, 'nonexistent.json'), '--out', join(dir, 'out.json')], { encoding: 'utf8' });
    assert.equal(s.status, 1, s.stdout + s.stderr);
    assert.match(s.stderr, /snapshot failed/);
    // imported as a module, neither runs its command
    const imp = spawnSync(process.execPath, ['--input-type=module', '-e', `await import(${JSON.stringify(pathToFileURL(join(copy, 'generate.mjs')).href)}); await import(${JSON.stringify(pathToFileURL(join(copy, 'snapshot.mjs')).href)});`], { encoding: 'utf8' });
    assert.equal(imp.status, 0, imp.stderr);
    assert.equal(withoutNodeWarnings(imp.stdout + imp.stderr), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ----- generated artefacts ----------------------------------------------------------------------------------------

test('the committed artefacts equal the generator output (generate.mjs --check) and the generator is deterministic', () => {
  const r = spawnSync(process.execPath, [join(SCHEMA_DIR, 'generate.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const a = generate(REPO).files;
  const b = generate(REPO).files;
  assert.deepEqual([...a.keys()], [...b.keys()]);
  for (const [k, v] of a) assert.equal(v, b.get(k), k);
  assert.deepEqual(check(REPO), []);
});

test('schema.generated.ts loads in a plain Node process', () => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', "const s = await import('./workers/shared/src/data/schema.generated.ts'); console.log(Object.keys(s.SCHEMA.tables).length)"], { cwd: REPO, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), '158');
});

test('types.ts is UTF-8 and lists the public tables, the view and the functions callable through /rest/v1/rpc', () => {
  const buf = readFileSync(join(REPO, 'src/integrations/supabase/types.ts'));
  assert.notEqual(buf[0], 0xef, 'no BOM');
  assert.ok(!buf.includes(0), 'no NUL byte (not UTF-16)');
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  const tables = text.slice(text.indexOf('    Tables: {'), text.indexOf('    Views: {'));
  const names = [...tables.matchAll(/^ {6}([a-z0-9_]+): \{$/gm)].map((m) => m[1]);
  const expected = Object.values(SCHEMA.tables).filter((t) => t.kind === 'table' && ['live', 'agent_layer', 'phase7'].includes(t.origin)).map((t) => t.name).sort();
  assert.deepEqual(names, expected);
  assert.equal(names.length, 80);
  assert.match(text, /^ {6}gsc_latest_submissions: \{$/m);
  for (const fn of ['create_public_rfq', 'my_rfq_ids', 'next_po_number']) assert.match(text, new RegExp(`^ {6}${fn}: `, 'm'));
  assert.doesNotMatch(text, /auth_users|_policy_guard|_sequences|_p7_state|has_role/);
  assert.match(text, /export const Constants = \{/);
  assert.match(text, /id\?: never/, 'identity ALWAYS columns cannot be written');
});

// ----- change files (F7-33) ---------------------------------------------------------------------------------------

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'p7-schema-'));
  mkdirSync(join(root, 'scripts/phase7/schema/changes'), { recursive: true });
  for (const f of ['live-structure.json', 'additions.json']) cpSync(join(SCHEMA_DIR, f), join(root, 'scripts/phase7/schema', f));
  const r = write(root);
  assert.deepEqual(r.problems, []);
  return root;
}

const sha = (text) => createHash('sha256').update(text).digest('hex');
const runCli = (root, ...args) => spawnSync(process.execPath, [join(SCHEMA_DIR, 'generate.mjs'), '--root', root, ...args], { encoding: 'utf8' });

const SAMPLE_CHANGE = {
  description: 'sample additive change',
  operations: [
    { op: 'create_table', table: { name: 'sample_notes', origin: 'phase7', columns: [
      { name: 'id', type: 'uuid', nullable: false, default: 'gen_random_uuid()' },
      { name: 'rfq_id', type: 'uuid', nullable: false, default: null },
      { name: 'body', type: 'text', nullable: false, default: null },
      { name: 'pinned', type: 'boolean', nullable: false, default: 'false' },
      { name: 'created_at', type: 'timestamp with time zone', nullable: true, default: 'now()' },
    ], primary_key: { name: 'sample_notes_pkey', columns: ['id'] },
    foreign_keys: [{ name: 'sample_notes_rfq_id_fkey', columns: ['rfq_id'], ref_schema: 'public', ref_table: 'rfqs', ref_columns: ['id'], on_delete: 'CASCADE' }],
    indexes: [{ name: 'sample_notes_rfq_idx', unique: false, keys: ['rfq_id', 'created_at DESC'] }] } },
    { op: 'add_column', table: 'rfqs', column: { name: 'priority', type: 'integer', nullable: false, default: '0' }, checks: [{ name: 'rfqs_priority_check', sqlite: '"priority" >= 0' }] },
    { op: 'add_column', table: 'rfqs', column: { name: 'note_id', type: 'uuid', nullable: true, default: null }, foreign_key: { name: 'rfqs_note_id_fkey', columns: ['note_id'], ref_schema: 'public', ref_table: 'sample_notes', ref_columns: ['id'], on_delete: 'SET NULL' } },
    { op: 'create_index', table: 'rfqs', index: { name: 'rfqs_priority_idx', unique: false, keys: ['priority'], where: '"priority" > 0' } },
    { op: 'insert_rows', table: '_p7_state', rows: [{ key: 'sample', value: 'v' }], on_conflict: 'nothing' },
  ],
};

test('a change file produces an additive 000N migration and the cumulative metadata; 0001 and 0002 do not change', () => {
  const root = tempRoot();
  try {
    const before = { s: readFileSync(join(root, 'workers/ops/migrations/0001_schema.sql'), 'utf8'), d: readFileSync(join(root, 'workers/ops/migrations/0002_seed.sql'), 'utf8') };
    writeFileSync(join(root, 'scripts/phase7/schema/changes/0003_sample.json'), JSON.stringify(SAMPLE_CHANGE));
    assert.equal(runCli(root, '--check').status, 1, 'the committed tree is out of date once a change file exists');
    const w = runCli(root);
    assert.equal(w.status, 0, w.stdout + w.stderr);
    assert.equal(runCli(root, '--check').status, 0);
    assert.equal(readFileSync(join(root, 'workers/ops/migrations/0001_schema.sql'), 'utf8'), before.s);
    assert.equal(readFileSync(join(root, 'workers/ops/migrations/0002_seed.sql'), 'utf8'), before.d);
    const sql = readFileSync(join(root, 'workers/ops/migrations/0003_sample.sql'), 'utf8');
    assert.match(sql, /^PRAGMA defer_foreign_keys = true;/);
    assert.match(sql, /CREATE TABLE "sample_notes"/);
    assert.match(sql, /ALTER TABLE "rfqs" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0 CONSTRAINT "rfqs_priority_check" CHECK \("priority" >= 0\);/);
    assert.match(sql, /ALTER TABLE "rfqs" ADD COLUMN "note_id" TEXT CONSTRAINT "rfqs_note_id_fkey" REFERENCES "sample_notes" \("id"\) ON DELETE SET NULL;/);
    assert.match(sql, /CREATE INDEX "rfqs_priority_idx" ON "rfqs" \("priority"\) WHERE "priority" > 0;/);
    assert.match(sql, /INSERT INTO "_p7_state" \("key", "value"\) VALUES \('sample', 'v'\) ON CONFLICT DO NOTHING;/);
    assert.doesNotMatch(sql, /DROP|RENAME|ALTER TABLE \S+ (DROP|RENAME)/);
    // applied after 0001 and 0002 on a database that holds rows
    const db = openDb([before.s, before.d]);
    db.exec("INSERT INTO rfqs (company_name) VALUES ('existing')");
    db.exec(sql);
    assert.equal(db.prepare("SELECT priority FROM rfqs").get().priority, 0);
    expectFailure(db, 'UPDATE rfqs SET priority = -1', /rfqs_priority_check/);
    assert.equal(db.prepare('SELECT count(*) n FROM pragma_foreign_key_check').get().n, 0);
    // the cumulative metadata knows the change
    const ts = readFileSync(join(root, 'workers/shared/src/data/schema.generated.ts'), 'utf8');
    assert.match(ts, /version: '0003_sample\+[0-9a-f]{12}'/);
    assert.match(ts, /sample_notes: \{/);
    assert.match(ts, /\{ name: 'priority', kind: 'int', pgType: 'integer', nullable: false, default: \{ kind: 'literal', sql: '0', json: 0 \} \}/);
    assert.match(readFileSync(join(root, 'src/integrations/supabase/types.ts'), 'utf8'), /^ {6}sample_notes: \{$/m);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a change that is not additive fails the generator and writes nothing', () => {
  const root = tempRoot();
  try {
    const cases = [
      { operations: [{ op: 'drop_table', table: 'rfqs' }] },
      { operations: [{ op: 'alter_column', table: 'rfqs', column: 'title' }] },
      { operations: [{ op: 'rename_column', table: 'rfqs', from: 'title', to: 'name' }] },
      { operations: [{ op: 'create_table', table: { name: 'rfqs', columns: [{ name: 'id', type: 'uuid', nullable: false, default: null }] } }] },
      { operations: [{ op: 'add_column', table: 'rfqs', column: { name: 'title', type: 'text', nullable: true, default: null } }] },
      { operations: [{ op: 'add_column', table: 'rfqs', column: { name: 'x', type: 'text', nullable: false, default: null } }] },
      { operations: [{ op: 'add_column', table: 'rfqs', column: { name: 'y', type: 'timestamp with time zone', nullable: true, default: 'now()' } }] },
      { operations: [{ op: 'create_index', table: 'rfqs', index: { name: 'idx_rfqs_tenant', keys: ['tenant_id'] } }] },
      { operations: [{ op: 'create_index', table: 'rfqs', index: { name: 'z_idx', keys: ['title'], where: "title ~ 'x'" } }] },
    ];
    const migrationsBefore = readFileSync(join(root, 'workers/ops/migrations/0001_schema.sql'), 'utf8');
    for (const body of cases) {
      writeFileSync(join(root, 'scripts/phase7/schema/changes/0003_bad.json'), JSON.stringify(body));
      const r = runCli(root);
      assert.equal(r.status, 1, JSON.stringify(body));
      assert.match(r.stderr, /schema generator: /);
      assert.ok(!existsSync(join(root, 'workers/ops/migrations/0003_bad.sql')));
    }
    assert.match(runCli(root).stderr, /not additive|exists already|literal default|expression default|is used by|Postgres-only/);
    assert.equal(readFileSync(join(root, 'workers/ops/migrations/0001_schema.sql'), 'utf8'), migrationsBefore);
    rmSync(join(root, 'scripts/phase7/schema/changes/0003_bad.json'));
    writeFileSync(join(root, 'scripts/phase7/schema/changes/0004_gap.json'), JSON.stringify(SAMPLE_CHANGE));
    assert.match(runCli(root).stderr, /expected number 0003/);
  } finally {
    rmSync(join(root), { recursive: true, force: true });
  }
});

test('--check fails when a frozen migration changes on disk or would change by regeneration', () => {
  const root = tempRoot();
  try {
    const mig = (f) => join(root, 'workers/ops/migrations', f);
    const f = runCli(root, '--freeze');
    assert.equal(f.status, 0, f.stdout + f.stderr);
    const frozen = JSON.parse(readFileSync(join(root, 'scripts/phase7/schema/frozen.json'), 'utf8'));
    assert.deepEqual(frozen, { frozen: ['0001_schema.sql', '0002_seed.sql'], sha256: { '0001_schema.sql': sha(readFileSync(mig('0001_schema.sql'), 'utf8')), '0002_seed.sql': sha(readFileSync(mig('0002_seed.sql'), 'utf8')) } });
    assert.equal(runCli(root, '--check').status, 0);
    // after the freeze a change file is the way to change the schema
    writeFileSync(join(root, 'scripts/phase7/schema/changes/0003_sample.json'), JSON.stringify(SAMPLE_CHANGE));
    assert.equal(runCli(root).status, 0);
    assert.equal(runCli(root, '--check').status, 0);
    rmSync(join(root, 'scripts/phase7/schema/changes/0003_sample.json'));
    rmSync(mig('0003_sample.sql'));
    assert.equal(runCli(root).status, 0);
    // edited on disk
    const original = readFileSync(mig('0001_schema.sql'), 'utf8');
    writeFileSync(mig('0001_schema.sql'), `${original}-- edited\n`);
    let r = runCli(root, '--check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /frozen workers\/ops\/migrations\/0001_schema\.sql changed on disk/);
    writeFileSync(mig('0001_schema.sql'), original);
    // inputs of a frozen migration edited instead of adding a change file
    const additionsPath = join(root, 'scripts/phase7/schema/additions.json');
    const additions = JSON.parse(readFileSync(additionsPath, 'utf8'));
    additions.tables.find((t) => t.name === 'pricing_rules').columns.push({ name: 'extra', type: 'text', nullable: true, default: null });
    writeFileSync(additionsPath, JSON.stringify(additions));
    r = runCli(root, '--check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /frozen workers\/ops\/migrations\/0001_schema\.sql would change: add a change file/);
    r = runCli(root);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /nothing written/);
    assert.equal(readFileSync(mig('0001_schema.sql'), 'utf8'), original);
    assert.equal(runCli(root, '--freeze').status, 1, 'a tree that fails --check is not frozen again');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a data-only migration listed in data-migrations.json passes --check, keeps its number and is frozen by its disk SHA', () => {
  const root = tempRoot();
  try {
    const mig = (f) => join(root, 'workers/ops/migrations', f);
    const listPath = join(root, 'scripts/phase7/schema/data-migrations.json');
    const dataSql = "UPDATE content_pages SET title = 'x' WHERE slug = 'home' AND title = 'y';\n";
    writeFileSync(mig('0003_data.sql'), dataSql);
    let r = runCli(root, '--check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /unexpected workers\/ops\/migrations\/0003_data\.sql/);
    writeFileSync(listPath, JSON.stringify({ migrations: { '0003_data.sql': 'sample data fix' } }));
    r = runCli(root, '--check');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(check(root), []);
    // the next schema change file takes 0004
    writeFileSync(join(root, 'scripts/phase7/schema/changes/0003_sample.json'), JSON.stringify(SAMPLE_CHANGE));
    assert.match(runCli(root).stderr, /expected number 0004/);
    rmSync(join(root, 'scripts/phase7/schema/changes/0003_sample.json'));
    writeFileSync(join(root, 'scripts/phase7/schema/changes/0004_sample.json'), JSON.stringify(SAMPLE_CHANGE));
    r = runCli(root);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.ok(existsSync(mig('0004_sample.sql')));
    assert.equal(readFileSync(mig('0003_data.sql'), 'utf8'), dataSql, 'the generator never rewrites a data migration');
    assert.equal(runCli(root, '--check').status, 0);
    // frozen by its SHA on disk
    assert.equal(runCli(root, '--freeze').status, 0);
    assert.ok(JSON.parse(readFileSync(join(root, 'scripts/phase7/schema/frozen.json'), 'utf8')).frozen.includes('0003_data.sql'));
    writeFileSync(mig('0003_data.sql'), `${dataSql}-- edited\n`);
    r = runCli(root, '--check');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /frozen workers\/ops\/migrations\/0003_data\.sql changed on disk/);
    writeFileSync(mig('0003_data.sql'), dataSql);
    assert.equal(runCli(root, '--check').status, 0);
    // a schema statement or a missing file is refused
    writeFileSync(mig('0003_data.sql'), 'ALTER TABLE content_pages ADD COLUMN x text;\n');
    assert.match(runCli(root, '--check').stdout, /contains a schema statement/);
    rmSync(mig('0003_data.sql'));
    assert.match(runCli(root, '--check').stdout, /data migration workers\/ops\/migrations\/0003_data\.sql is missing/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the committed data-only migrations hold no schema statement and stay under the D1 statement limit', () => {
  const list = JSON.parse(readFileSync(join(SCHEMA_DIR, 'data-migrations.json'), 'utf8')).migrations;
  for (const name of Object.keys(list)) {
    const text = readFileSync(join(SCHEMA_DIR, '../../../workers/ops/migrations', name), 'utf8');
    assert.doesNotMatch(text, /^\s*(CREATE|ALTER|DROP|PRAGMA|BEGIN|COMMIT)\b/im, name);
    const statements = splitStatements(text);
    assert.ok(statements.length > 0, name);
    for (const st of statements) assert.ok(Buffer.byteLength(st) < 100_000, `${name}: statement over 100 KB`);
  }
});

test('a NULLS NOT DISTINCT key without its null variant, or a variant of the wrong shape, fails the generator', () => {
  const root = tempRoot();
  try {
    const path = join(root, 'scripts/phase7/schema/additions.json');
    const original = readFileSync(path, 'utf8');
    const mutate = (fn) => {
      const a = JSON.parse(original);
      fn(a.tables.find((t) => t.name === 'cad_jobs'));
      writeFileSync(path, JSON.stringify(a));
      return runCli(root, '--check');
    };
    const variantOf = (t) => t.indexes.find((i) => i.name === 'cad_jobs_idem_key_null_rfq');
    const cases = [
      [(t) => { t.indexes = t.indexes.filter((i) => i.name !== 'cad_jobs_idem_key_null_rfq'); }, /needs exactly one null variant for rfq_id IS NULL \(found 0\)/],
      [(t) => { delete variantOf(t).null_variant_of; delete variantOf(t).when_null; }, /needs exactly one null variant for rfq_id IS NULL \(found 0\)/],
      [(t) => { variantOf(t).where = '"rfq_id" IS NOT NULL'; }, /must be WHERE "rfq_id" IS NULL/],
      [(t) => { variantOf(t).keys = ['rfq_id', 'idempotency_key']; }, /must index \(idempotency_key\)/],
      [(t) => { variantOf(t).unique = false; }, /must be a unique index/],
      [(t) => { variantOf(t).when_null = ['idempotency_key']; }, /found 0|not nullable/],
      [(t) => { delete t.unique_constraints[0].nulls_not_distinct; }, /not a NULLS NOT DISTINCT unique constraint/],
      [(t) => { delete variantOf(t).when_null; }, /needs both null_variant_of/],
    ];
    for (const [fn, re] of cases) {
      const r = mutate(fn);
      assert.equal(r.status, 1, String(fn));
      assert.match(r.stderr, re, String(fn));
    }
    writeFileSync(path, original);
    assert.equal(runCli(root, '--check').status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// ----- local D1 (G7-g), when wrangler is installed ---------------------------------------------------------------

const WRANGLER = join(REPO, 'workers/ops/node_modules/.bin/wrangler');

test('the migrations apply to a local D1 database and leave no foreign-key violation (G7-g)', { skip: !existsSync(WRANGLER) && 'wrangler is not installed in workers/ops' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'p7-d1-'));
  try {
    const config = join(dir, 'wrangler.jsonc');
    writeFileSync(join(dir, 'worker.js'), 'export default { fetch() { return new Response(null, { status: 404 }); } };\n');
    writeFileSync(config, JSON.stringify({
      name: 'p7-schema-test', main: join(dir, 'worker.js'), compatibility_date: '2026-09-01',
      d1_databases: [{ binding: 'DB', database_name: 'microns-db', database_id: '00000000-0000-0000-0000-000000000000', migrations_dir: MIGRATIONS }],
    }));
    const env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' };
    // wrangler prints the whole table again after every migration: more than the default 1 MiB buffer, and minutes.
    const opts = { cwd: join(REPO, 'workers/ops'), encoding: 'utf8', env, timeout: 540_000, maxBuffer: 256 * 1024 * 1024 };
    let r = spawnSync(WRANGLER, ['d1', 'migrations', 'apply', 'microns-db', '--local', '--persist-to', join(dir, 'state'), '-c', config], opts);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    r = spawnSync(WRANGLER, ['d1', 'execute', 'microns-db', '--local', '--persist-to', join(dir, 'state'), '-c', config, '--json', '--command', 'PRAGMA foreign_key_check'], opts);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const json = (out) => JSON.parse(out.slice(out.search(/^\[/m)));
    assert.deepEqual(json(r.stdout)[0].results, []);
    r = spawnSync(WRANGLER, ['d1', 'execute', 'microns-db', '--local', '--persist-to', join(dir, 'state'), '-c', config, '--json', '--command', "SELECT name FROM sqlite_master WHERE type = 'table'"], opts);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const names = json(r.stdout)[0].results.map((x) => x.name).filter((n) => Object.hasOwn(SCHEMA.tables, n));
    assert.equal(names.length, 157); // 87 of 0001 plus LATER_TABLES
    r = spawnSync(WRANGLER, ['d1', 'execute', 'microns-db', '--local', '--persist-to', join(dir, 'state'), '-c', config, '--json', '--command', 'SELECT count(*) AS n FROM feature_flags WHERE enabled = 1'], opts);
    assert.equal(json(r.stdout)[0].results[0].n, 18); // the seed's 6, seo.strict_404 (migration 0016) and the 11 of 0395
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
