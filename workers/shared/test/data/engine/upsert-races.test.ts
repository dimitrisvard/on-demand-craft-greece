// Upserts by a signed-in customer under the real rules (PHASE7_SPEC.md §4.4.6, §4.6.3, §4.6.4): a row that Phase A
// found existing is never inserted, also when it is deleted between Phase A and the batch (the customer controls both
// sides of that race: it may delete its own draft RFQs and its own mails), and a merge upsert on a row the customer
// may not update gives one answer whatever values it guesses for that row's guarded columns. The driver wrapper runs
// the customer's concurrent DELETE right after the Phase A read. Every value is synthetic (G7-6).
import { describe, expect, it } from 'vitest';
import { createEngine } from '../../../src/data/engine';
import { SCHEMA } from '../../../src/data/schema.generated';
import { DataError } from '../../../src/data/types';
import type { SqlDriver, SqlStatement, WriteOptions } from '../../../src/data/types';
import { FIXED_NOW, contextFor, seed, uuidSequence, userPrincipal } from '../../helpers/data-fixtures';
import { createSqliteDriver } from '../../helpers/sqlite-driver';

const U = 'd1000000-0000-4000-8000-000000000001';
const VICTIM = 'd1000000-0000-4000-8000-000000000002';
const C1 = 'd2000000-0000-4000-8000-000000000001';
const C2 = 'd2000000-0000-4000-8000-000000000002';
const X = 'd3000000-0000-4000-8000-000000000001';
const V = 'd3000000-0000-4000-8000-000000000002';
const MINE = 'd4000000-0000-4000-8000-000000000001';

const opts = (resolution: 'merge' | 'ignore', returning = false): WriteOptions => ({
  onConflict: null,
  resolution,
  returning: returning ? [{ kind: 'star' }] : null,
  missingDefault: false,
  columns: null,
  single: false,
});

/** A database whose `table` loses row `id` right after the first read of that table (the Phase A SELECT). */
function racing(table: string, id: string | null) {
  const db = createSqliteDriver();
  db.exec(`INSERT INTO auth_users (id, email, encrypted_password) VALUES ('${U}', 'customer@example.invalid', 'x'), ('${VICTIM}', 'other@example.invalid', 'x')`);
  seed(db, SCHEMA, 'customers', [
    { id: C1, user_id: U, email: 'customer@example.invalid', company_name: 'Synthetic A' },
    { id: C2, email: 'other@example.invalid', company_name: 'Synthetic B' },
  ]);
  let fired = id === null;
  const read = new RegExp(`^SELECT .* FROM "${table}" AS r WHERE`);
  const after = (stmts: readonly SqlStatement[]) => {
    if (!fired && stmts.some((s) => read.test(s.sql))) {
      fired = true;
      db.db.prepare(`DELETE FROM "${table}" WHERE id = ?`).run(id);
    }
  };
  const driver: SqlDriver = {
    async all(stmt) {
      const r = await db.driver.all(stmt);
      after([stmt]);
      return r;
    },
    async batch(stmts) {
      const r = await db.driver.batch(stmts);
      after(stmts);
      return r;
    },
  };
  const engine = createEngine({ driver, now: () => FIXED_NOW, uuid: uuidSequence('d5000000') });
  const ctx = contextFor(userPrincipal(U, 'customer@example.invalid'), { customerIds: [C1] });
  return { db, engine, ctx };
}

async function outcome(run: () => Promise<{ changes: number; rows: unknown[] | null }>): Promise<{ status: number; message: string } | { changes: number; rows: unknown[] | null }> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof DataError) return { status: e.status, message: e.body.message };
    throw e;
  }
}

describe('a row found existing is never inserted (rfqs, customer)', () => {
  const ownEmailRfq = { id: X, customer_id: C1, company_name: 'Synthetic A', status: 'draft', source: 'email', rfq_number: 'RFQ-01122026-7' };

  it('ignore-duplicates: a row deleted after Phase A is not inserted with a foreign customer, a number or an e-mail source', async () => {
    const { db, engine, ctx } = racing('rfqs', X);
    seed(db, SCHEMA, 'rfqs', [{ id: X, customer_id: C1, company_name: 'Synthetic A', status: 'draft' }]);
    const r = await outcome(() =>
      engine.insert('rfqs', [{ id: X, customer_id: C2, company_name: 'Synthetic A', rfq_number: 'RFQ-01012026-1', source: 'email' }], opts('ignore', true), ctx),
    );
    expect(r).toEqual({ changes: 0, rows: [] });
    expect(db.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
  });

  it('merge-duplicates: a row deleted after Phase A is not inserted with guarded values it could only keep on update', async () => {
    const { db, engine, ctx } = racing('rfqs', X);
    seed(db, SCHEMA, 'rfqs', [ownEmailRfq]);
    const r = await outcome(() => engine.insert('rfqs', [{ ...ownEmailRfq, company_name: 'Renamed' }], opts('merge', true), ctx));
    expect(r).toEqual({ changes: 0, rows: [] });
    expect(db.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
  });

  it('without the race: the merge updates the own row (guarded values unchanged) and an insert of the same row is refused', async () => {
    const { db, engine, ctx } = racing('rfqs', null);
    seed(db, SCHEMA, 'rfqs', [ownEmailRfq]);
    const r = await outcome(() => engine.insert('rfqs', [{ ...ownEmailRfq, company_name: 'Renamed' }], opts('merge'), ctx));
    expect(r).toEqual({ changes: 1, rows: null });
    expect(db.rows('SELECT company_name, source, rfq_number FROM rfqs')).toEqual([{ company_name: 'Renamed', source: 'email', rfq_number: 'RFQ-01122026-7' }]);
    db.exec(`DELETE FROM rfqs`);
    const fresh = await outcome(() => engine.insert('rfqs', [{ ...ownEmailRfq, company_name: 'Renamed' }], opts('merge'), ctx));
    expect(fresh).toEqual({ status: 403, message: 'permission denied for column rfq_number' });
    const ignored = await outcome(() => engine.insert('rfqs', [{ ...ownEmailRfq, source: 'web', rfq_number: null, customer_id: C2 }], opts('ignore'), ctx));
    expect(ignored).toEqual({ status: 403, message: 'new row violates row-level security policy for table "rfqs"' });
    expect(db.rows('SELECT count(*) AS n FROM rfqs')).toEqual([{ n: 0 }]);
  });
});

describe('a row found existing is never inserted (user_emails, customer)', () => {
  const planted = { id: MINE, user_id: VICTIM, sender: 'it-support', recipient: 'other', subject: 'synthetic subject' };

  it.each(['ignore', 'merge'] as const)('%s-duplicates: a mail deleted after Phase A is not planted in another user inbox', async (resolution) => {
    const { db, engine, ctx } = racing('user_emails', MINE);
    seed(db, SCHEMA, 'user_emails', [{ id: MINE, user_id: U, sender: 's', recipient: 'r' }]);
    const r = await outcome(() => engine.insert('user_emails', [planted], opts(resolution), ctx));
    expect(r).toEqual({ changes: 0, rows: null });
    expect(db.rows('SELECT count(*) AS n FROM user_emails')).toEqual([{ n: 0 }]);
  });

  it('without the race: ignore leaves the own mail alone; merge refuses giving it to another user', async () => {
    const { db, engine, ctx } = racing('user_emails', null);
    seed(db, SCHEMA, 'user_emails', [{ id: MINE, user_id: U, sender: 's', recipient: 'r' }]);
    expect(await outcome(() => engine.insert('user_emails', [planted], opts('ignore'), ctx))).toEqual({ changes: 0, rows: null });
    expect(await outcome(() => engine.insert('user_emails', [planted], opts('merge'), ctx))).toEqual({
      status: 403,
      message: 'new row violates row-level security policy for table "user_emails"',
    });
    expect(db.rows('SELECT user_id, sender FROM user_emails')).toEqual([{ user_id: U, sender: 's' }]);
  });
});

describe('merge upsert on a row the customer may not update', () => {
  it('two guesses of a guarded value of a foreign row give the same answer, and nothing changes', async () => {
    const { db, engine, ctx } = racing('rfqs', null);
    seed(db, SCHEMA, 'rfqs', [{ id: V, customer_id: C2, company_name: 'Synthetic B', status: 'draft', rfq_number: 'RFQ-07122026-3', source: 'web' }]);
    const guess = (n: string) => outcome(() => engine.insert('rfqs', [{ id: V, customer_id: C1, company_name: 'Synthetic A', rfq_number: n }], opts('merge'), ctx));
    const wrong = await guess('RFQ-07122026-1');
    const right = await guess('RFQ-07122026-3');
    expect(wrong).toEqual({ status: 403, message: 'new row violates row-level security policy for table "rfqs"' });
    expect(right).toEqual(wrong);
    expect(db.rows('SELECT customer_id, company_name FROM rfqs')).toEqual([{ customer_id: C2, company_name: 'Synthetic B' }]);
  });
});
