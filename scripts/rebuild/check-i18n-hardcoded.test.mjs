// node --test scripts/rebuild/check-i18n-hardcoded.test.mjs  (also part of `npm run test:node`)
// Step i18n-portal-dashboard: the hard-coded text heuristic, and the rule itself on the portal and shell folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHECKED, checkKeys, keysOf, scanSource } from './check-i18n-hardcoded.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const texts = (code, file = 'x.tsx') => scanSource(file, code).map((h) => h.text);

test('flags JSX text, visible props, toasts and data labels', () => {
  assert.deepEqual(texts('const a = <p>Part not found</p>;'), ['Part not found']);
  assert.deepEqual(texts('const a = <input placeholder="Search orders..." />;'), ['Search orders...']);
  assert.deepEqual(texts('const a = <nav aria-label="Breadcrumb" />;'), ['Breadcrumb']);
  assert.deepEqual(texts("toast({ title: 'Upload failed', variant: 'destructive' });"), ['Upload failed']);
  assert.deepEqual(texts("const nav = [{ to: '/partner/jobs', label: 'Job Board' }];", 'x.ts'), ['Job Board']);
  assert.deepEqual(texts('const a = <b>{saving ? "Saving..." : "Save Changes"}</b>;'), ['Saving...', 'Save Changes']);
  assert.deepEqual(texts('const s = `${n} new`;', 'x.ts'), ['… new']);
  assert.deepEqual(texts('const a = <StatCard title="Customers" sub={`of ${n} total`} />;'), ['Customers', 'of … total']);
});

test('accepts translated text, technical strings, units and brand names', () => {
  const ok = [
    "const a = <p>{t('mh_x', 'Part not found')}</p>;",
    'const a = <p>{t("mh_x", "Part not found", { n: 1 })}</p>;',
    'const a = <div className="flex items-center gap-2 text-sm" id="main" />;',
    "const nav = [{ to: '/partner/jobs', key: 'mh_pp_nav_jobs', label: 'Job board' }];",
    "const q = supabase.from('orders').select('id, title, parts_details').eq('status', 'new');",
    "if (status === 'In Progress') run();",
    "console.error('Error fetching jobs:', e);",
    'const a = <span>{x.toFixed(1)} x {y.toFixed(1)} mm</span>;',
    'const a = <span>&copy; {year} Microns Hub</span>;',
    'const a = <kbd>Ctrl K</kbd>;',
    "const cls = `px-3 py-2 ${active ? 'bg-blue-50 text-blue-700' : 'text-gray-700'}`;",
    "const to = `/customer/quotes/${id}`;",
    "import { Link } from 'react-router-dom';",
    "const s = { boxShadow: '0 4px 12px rgba(0,0,0,.08)', border: '1px solid #e2e8f0' };",
    "const a = 'Stored for staff'; // i18n-ignore",
    "/* i18n-ignore-start */\nconst m = { label: 'CNC Milling' };\n/* i18n-ignore-end */",
  ];
  for (const code of ok) assert.deepEqual(texts(code), [], code);
});

test('reads keys from t() calls and from key / labelKey rows', () => {
  const keys = keysOf("t('mh_a', 'A'); t(\"mh_b\", \"B\"); const n = [{ labelKey: 'dash_nav_home', label: 'Home' }, { key: 'mh_c', label: 'C' }];");
  assert.deepEqual([...keys].sort(), ['dash_nav_home', 'mh_a', 'mh_b', 'mh_c']);
});

function walk(p, out = []) {
  if (!existsSync(p)) return out;
  if (statSync(p).isDirectory()) { for (const n of readdirSync(p)) walk(join(p, n), out); }
  else if (/\.tsx?$/.test(p) && !/\.(test|spec)\.tsx?$/.test(p)) out.push(p);
  return out;
}

test('the customer portal, the partner portal and the dashboard shell have no hard-coded visible text', () => {
  const files = CHECKED.flatMap((p) => walk(join(ROOT, p)));
  assert.ok(files.length >= 20, 'the checked folders exist');
  const hits = files.flatMap((f) => scanSource(f, readFileSync(f, 'utf8')).map((h) => `${f.slice(ROOT.length)}:${h.line} ${h.text}`));
  assert.deepEqual(hits, []);
});

test('every key used there has all 14 languages', () => {
  const files = CHECKED.flatMap((p) => walk(join(ROOT, p)));
  const { problems, count } = checkKeys(files);
  assert.ok(count > 300);
  assert.deepEqual(problems, []);
});

test('the fragment of this step is complete', () => {
  const frag = JSON.parse(readFileSync(join(ROOT, 'scripts/rebuild/i18n-fragments/i18n-portal-dashboard.json'), 'utf8'));
  const langs = ['cs', 'da', 'de', 'en', 'es', 'fi', 'fr', 'hu', 'it', 'nb', 'nl', 'pl', 'pt', 'sv'];
  for (const [key, row] of Object.entries(frag)) {
    assert.deepEqual(Object.keys(row).sort(), langs, key);
    for (const l of langs) assert.ok(typeof row[l] === 'string' && row[l].trim() !== '', `${key} ${l}`);
  }
});
