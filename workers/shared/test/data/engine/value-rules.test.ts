// The unique value rule on rfqs.rfq_number through the engine (policy/guards.ts UNIQUE_VALUE_RULES; PHASE7_SPEC.md
// §4.6.3 additive, BA7): the guard runs inside the write's batch, so a number taken between the engine's read and its
// batch is still refused; a row that keeps its number is pinned to it, so a concurrent renumbering of that row is not
// undone; a row the caller may not write answers 42501 before its number is judged; the service principal is not
// bound. The driver wrapper runs the concurrent write right after the Phase A read. Every value is synthetic (G7-6).
import { describe, expect, it } from 'vitest';
import { DEFAULT_TENANT_ID } from '../../../src/data/constants';
import { createEngine } from '../../../src/data/engine';
import { SCHEMA } from '../../../src/data/schema.generated';
import { DataError } from '../../../src/data/types';
import type { AuthContext, Condition, SqlDriver, SqlStatement, WriteOptions } from '../../../src/data/types';
import { FIXED_NOW, SERVICE, contextFor, seed, uuidSequence, userPrincipal } from '../../helpers/data-fixtures';
import { createSqliteDriver } from '../../helpers/sqlite-driver';

const STAFF_UID = 'e1000000-0000-4000-8000-000000000001';
const TADM_UID = 'e1000000-0000-4000-8000-000000000002';
const OTHER_TENANT = 'e2000000-0000-4000-8000-000000000001';
const R1 = 'e3000000-0000-4000-8000-000000000001';
const R2 = 'e3000000-0000-4000-8000-000000000002';
const R3 = 'e3000000-0000-4000-8000-000000000003';
const N1 = 'RFQ-01122026-1';
const N2 = 'RFQ-01122026-2';
const TAKEN = { status: 409, code: '23505', message: 'duplicate key value violates unique constraint "rfqs_rfq_number_key"' };

const byId = (id: string): Condition => ({ kind: 'cond', column: 'id', op: 'eq', negate: false, value: id });

const PLAIN: WriteOptions = { onConflict: null, resolution: null, returning: null, missingDefault: false, columns: null, single: false };
const MERGE: WriteOptions = { ...PLAIN, resolution: 'merge' };
const RLS = { status: 403, code: '42501', message: 'new row violates row-level security policy for table "rfqs"' };

/** A database whose `after` runs once, right after the first read of rfqs (the Phase A SELECT). */
function racing(after: ((db: ReturnType<typeof createSqliteDriver>) => void) | null = null) {
  const db = createSqliteDriver();
  db.exec(`INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${STAFF_UID}', 'staff@example.invalid', 'x'), ('${TADM_UID}', 'tadm@example.invalid', 'x')`);
  db.exec(`INSERT INTO tenants (id, slug, name) VALUES ('${OTHER_TENANT}', 'other-tenant', 'Other')`);
  let fired = after === null;
  const read = /^SELECT .* FROM "rfqs" AS r WHERE/;
  const statements: SqlStatement[][] = [];
  const hook = (stmts: readonly SqlStatement[]) => {
    if (!fired && stmts.some((s) => read.test(s.sql))) {
      fired = true;
      after!(db);
    }
  };
  const driver: SqlDriver = {
    async all(stmt) {
      statements.push([stmt]);
      const r = await db.driver.all(stmt);
      hook([stmt]);
      return r;
    },
    async batch(stmts) {
      statements.push([...stmts]);
      const r = await db.driver.batch(stmts);
      hook(stmts);
      return r;
    },
  };
  const engine = createEngine({ driver, now: () => FIXED_NOW, uuid: uuidSequence('e4000000') });
  return { db, engine, statements };
}

const staff: AuthContext = contextFor(userPrincipal(STAFF_UID, 'staff@example.invalid'), { staff: true });
const tenantAdmin: AuthContext = contextFor(userPrincipal(TADM_UID, 'tadm@example.invalid'), { tenantAdminIds: [DEFAULT_TENANT_ID] });

async function outcome(run: () => Promise<{ changes: number; rows: unknown[] | null }>): Promise<{ status: number; code: string; message: string } | { changes: number }> {
  try {
    return { changes: (await run()).changes };
  } catch (e) {
    if (e instanceof DataError) return { status: e.status, code: e.body.code, message: e.body.message };
    throw e;
  }
}

describe('rfqs.rfq_number: a number held by one RFQ', () => {
  it('a number another RFQ takes between the read and the batch is still refused: the guard runs inside the batch', async () => {
    const { db, engine } = racing((d) => {
      d.db.prepare('INSERT INTO rfqs (id, company_name, rfq_number) VALUES (?, ?, ?)').run(R2, 'Concurrent', N2);
    });
    seed(db, SCHEMA, 'rfqs', [{ id: R1, company_name: 'Synthetic A', rfq_number: N1 }]);
    expect(await outcome(() => engine.update('rfqs', { rfq_number: N2 }, [byId(R1)], PLAIN, staff))).toEqual(TAKEN);
    expect(db.rows('SELECT id, rfq_number FROM rfqs ORDER BY id')).toEqual([{ id: R1, rfq_number: N1 }, { id: R2, rfq_number: N2 }]);
  });

  it('two inserts of one number: the first is written, the second refused', async () => {
    const { db, engine } = racing();
    const results = await Promise.all([R1, R2].map((id) => outcome(() => engine.insert('rfqs', [{ id, company_name: 'Synthetic', rfq_number: N1 }], PLAIN, staff))));
    expect(results).toEqual([{ changes: 1 }, TAKEN]);
    expect(db.rows('SELECT id FROM rfqs WHERE rfq_number = ?', N1)).toEqual([{ id: R1 }]);
  });

  it('a row that keeps its number is pinned to it: a concurrent renumbering of that row is not undone', async () => {
    const { db, engine } = racing((d) => {
      d.db.prepare('UPDATE rfqs SET rfq_number = ? WHERE id = ?').run(N2, R1);
    });
    // Copied data in which R1 and R3 share N1; R1 is renumbered to N2 while the write-back of R1 is in flight.
    seed(db, SCHEMA, 'rfqs', [
      { id: R1, company_name: 'Synthetic A', rfq_number: N1 },
      { id: R3, company_name: 'Synthetic C', rfq_number: N1 },
    ]);
    const r = await outcome(() => engine.update('rfqs', { rfq_number: N1, general_notes: 'write-back' }, [byId(R1)], PLAIN, staff));
    expect(r).toEqual({ changes: 0 });
    expect(db.rows('SELECT rfq_number, general_notes FROM rfqs WHERE id = ?', R1)).toEqual([{ rfq_number: N2, general_notes: null }]);
  });

  it('an upsert row that keeps its number is pinned to it: a concurrent renumbering of that row is not undone', async () => {
    const { db, engine } = racing((d) => {
      d.db.prepare('UPDATE rfqs SET rfq_number = ? WHERE id = ?').run(N2, R1);
    });
    // Copied data in which R1 and R3 share N1; R1 is renumbered to N2 while the merge write-back of R1 is in flight.
    seed(db, SCHEMA, 'rfqs', [
      { id: R1, company_name: 'Synthetic A', rfq_number: N1 },
      { id: R3, company_name: 'Synthetic C', rfq_number: N1 },
    ]);
    const r = await outcome(() => engine.insert('rfqs', [{ id: R1, company_name: 'Synthetic A', rfq_number: N1, general_notes: 'write-back' }], MERGE, staff));
    expect(r).toEqual({ changes: 0 });
    expect(db.rows('SELECT rfq_number, general_notes FROM rfqs WHERE id = ?', R1)).toEqual([{ rfq_number: N2, general_notes: null }]);
  });

  it('an update or upsert row that fails the update or insert check answers 42501 before its number is judged', async () => {
    const { db, engine } = racing();
    seed(db, SCHEMA, 'rfqs', [
      { id: R1, company_name: 'Synthetic A', rfq_number: N1 },
      { id: R2, company_name: 'Own tenant', rfq_number: N2 },
    ]);
    // The tenant administrator may give its rows to its own tenants only.
    expect(await outcome(() => engine.update('rfqs', { tenant_id: OTHER_TENANT, rfq_number: N1 }, [byId(R2)], PLAIN, tenantAdmin))).toEqual(RLS);
    expect(await outcome(() => engine.insert('rfqs', [{ id: R3, company_name: 'Elsewhere', tenant_id: OTHER_TENANT, rfq_number: N1 }], MERGE, tenantAdmin))).toEqual(RLS);
    expect(await outcome(() => engine.update('rfqs', { rfq_number: N1 }, [byId(R2)], PLAIN, tenantAdmin))).toEqual(TAKEN);
    expect(await outcome(() => engine.insert('rfqs', [{ id: R3, company_name: 'Own tenant', rfq_number: N1 }], MERGE, tenantAdmin))).toEqual(TAKEN);
    expect(db.rows('SELECT id, tenant_id, rfq_number FROM rfqs ORDER BY id')).toEqual([
      { id: R1, tenant_id: DEFAULT_TENANT_ID, rfq_number: N1 },
      { id: R2, tenant_id: DEFAULT_TENANT_ID, rfq_number: N2 },
    ]);
  });

  it('a row the caller may not write answers 42501 before its number is judged', async () => {
    const { db, engine } = racing();
    seed(db, SCHEMA, 'rfqs', [{ id: R1, company_name: 'Synthetic A', rfq_number: N1 }]);
    // The tenant administrator may write rows of its own tenant only.
    expect(await outcome(() => engine.insert('rfqs', [{ id: R2, company_name: 'Elsewhere', tenant_id: OTHER_TENANT, rfq_number: N1 }], PLAIN, tenantAdmin))).toEqual({
      status: 403,
      code: '42501',
      message: 'new row violates row-level security policy for table "rfqs"',
    });
    expect(await outcome(() => engine.insert('rfqs', [{ id: R2, company_name: 'Own tenant', rfq_number: N1 }], PLAIN, tenantAdmin))).toEqual(TAKEN);
    expect(db.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 1 }]);
  });

  it('the guard follows the write and the insert check in one batch; a write without a number adds none', async () => {
    const { engine, statements } = racing();
    await engine.insert('rfqs', [{ id: R1, company_name: 'Numbered', rfq_number: N1 }], PLAIN, tenantAdmin);
    const batch = statements.at(-1)!.map((s) => s.sql.slice(0, 60));
    expect(batch).toEqual([
      expect.stringMatching(/^INSERT INTO "rfqs"/),
      expect.stringMatching(/^INSERT INTO "_policy_guard" \("ok"\) SELECT NOT/),
      expect.stringMatching(/^INSERT INTO "_policy_guard" \("ok"\) SELECT CASE/),
      expect.stringMatching(/^DELETE FROM "_policy_guard"/),
    ]);
    await engine.insert('rfqs', [{ id: R2, company_name: 'Unnumbered' }], PLAIN, staff);
    expect(statements.at(-1)!.map((s) => s.sql.slice(0, 20))).toEqual([expect.stringMatching(/^INSERT INTO "rfqs"/)]);
  });

  it('the service principal is not bound (the numbering functions and the data copy write numbers themselves)', async () => {
    const { db, engine } = racing();
    seed(db, SCHEMA, 'rfqs', [{ id: R1, company_name: 'Synthetic A', rfq_number: N1 }]);
    expect(await outcome(() => engine.insert('rfqs', [{ id: R2, company_name: 'Copied', rfq_number: N1 }], PLAIN, contextFor(SERVICE)))).toEqual({ changes: 1 });
  });
});
