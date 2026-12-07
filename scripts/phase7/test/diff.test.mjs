// diff.mjs (PHASE7_SPEC.md §4.18, F7-31): two exports compared table by table by primary key with row hashes: added,
// changed and removed counts per table (auth users and the storage object list included), exit 0 when nothing
// differs and 4 otherwise; no value is ever printed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EXIT } from '../lib/cli.mjs';
import { compareHashes, diffExports, main as diffMain } from '../diff.mjs';
import { USERS, fixtureSet } from './fixtures/data.mjs';
import { call, collectIo, email, exportFixture, liveRow, model, uuid } from './fixtures/helpers.mjs';

test('compareHashes counts added, changed and removed keys', () => {
  const a = new Map([['k1', 'h1'], ['k2', 'h2'], ['k3', 'h3']]);
  const b = new Map([['k1', 'h1'], ['k2', 'hX'], ['k4', 'h4'], ['k5', 'h5']]);
  assert.deepEqual(compareHashes(a, b), { added: 2, changed: 1, removed: 1 });
  assert.deepEqual(compareHashes(a, a), { added: 0, changed: 0, removed: 0 });
});

test('two exports of the same data do not differ (exit 0), whatever order the rows were read in', async (t) => {
  const m = await model();
  const a = await exportFixture(t, fixtureSet(m.schema));
  const set = fixtureSet(m.schema);
  set.tables.customers.reverse();
  set.tables.capabilities_registry.reverse();
  const b = await exportFixture(t, set);
  const io = collectIo();
  assert.equal(await call(diffMain, ['--a', a.dir, '--b', b.dir], { io }), 0);
  assert.ok(io.lines.out.includes('diff: no difference'));
  assert.ok(io.lines.out.includes('customers added 0 changed 0 removed 0'));
  assert.ok(io.lines.out.includes('storage.objects added 0 changed 0 removed 0'));
  assert.ok(io.lines.out.includes('auth_users added 0 changed 0 removed 0'));
});

test('writes after the final copy are counted per table (rows, accounts, stored files); exit 4; no value printed', async (t) => {
  const m = await model();
  const a = await exportFixture(t, fixtureSet(m.schema));
  const set = fixtureSet(m.schema);
  // customers: one added, one changed, one removed
  set.tables.customers.push(liveRow(m.schema, 'customers', 5, { id: uuid(15, 'd'), email: email('late.quote'), created_at: '2026-12-10T21:05:00+00:00' }));
  set.tables.customers[1] = { ...set.tables.customers[1], company_name: 'Changed Ltd' };
  set.tables.customers.splice(3, 1);
  // materials: one added
  set.tables.materials.push(liveRow(m.schema, 'materials', 2, { id: uuid(32, 'd'), name: 'Aluminium', category: 'aluminium' }));
  // an account signed in (last_sign_in_at changed)
  set.authUsers = set.authUsers.map((u) => (u.id === USERS.linked ? { ...u, last_sign_in_at: '2026-12-10T21:10:00+00:00' } : u));
  // a file uploaded
  set.objects.push({ bucket: 'rfq-files', name: 'quotes/late/x.pdf', size: 1, mimetype: 'application/pdf', cache_control: null, updated_at: '2026-12-10T21:06:00+00:00' });
  const b = await exportFixture(t, set);
  const rows = await diffExports(a.dir, b.dir);
  const byTable = Object.fromEntries(rows.map((r) => [r.table, r]));
  assert.deepEqual(byTable.customers, { table: 'customers', added: 1, changed: 1, removed: 1 });
  assert.deepEqual(byTable.materials, { table: 'materials', added: 1, changed: 0, removed: 0 });
  assert.deepEqual(byTable.auth_users, { table: 'auth_users', added: 0, changed: 1, removed: 0 });
  assert.deepEqual(byTable['storage.objects'], { table: 'storage.objects', added: 1, changed: 0, removed: 0 });
  assert.deepEqual(byTable.articles, { table: 'articles', added: 0, changed: 0, removed: 0 });
  assert.equal(rows.at(-1).table, 'storage.objects');
  const io = collectIo();
  assert.equal(await call(diffMain, ['--a', a.dir, '--b', b.dir], { io }), EXIT.DIFFERENT);
  assert.ok(io.lines.out.includes('diff: 4 tables differ'));
  assert.ok(io.lines.out.includes('customers added 1 changed 1 removed 1'));
  const text = io.text();
  for (const v of ['@', 'Changed Ltd', 'Aluminium', 'late.quote', 'quotes/late', 'x.pdf']) assert.ok(!text.includes(v), `printed ${v}`);
});

test('a table present in only one export counts all its rows as added or removed', async (t) => {
  const m = await model();
  const a = await exportFixture(t, fixtureSet(m.schema));
  const set = fixtureSet(m.schema);
  set.tables.tenders = [];
  const b = await exportFixture(t, set);
  const rows = Object.fromEntries((await diffExports(a.dir, b.dir)).map((r) => [r.table, r]));
  assert.deepEqual(rows.tenders, { table: 'tenders', added: 0, changed: 0, removed: 1 });
  const back = Object.fromEntries((await diffExports(b.dir, a.dir)).map((r) => [r.table, r]));
  assert.deepEqual(back.tenders, { table: 'tenders', added: 1, changed: 0, removed: 0 });
});

test('usage: both directories are required; a directory without an export manifest fails', async (t) => {
  const m = await model();
  const a = await exportFixture(t, fixtureSet(m.schema));
  assert.equal(await call(diffMain, ['--a', a.dir], { io: collectIo() }), EXIT.REFUSED);
  const io = collectIo();
  assert.equal(await call(diffMain, ['--a', a.dir, '--b', `${a.dir}-missing`], { io }), EXIT.FAILED);
  assert.match(io.text(), /--b: no export-manifest\.json/);
});
