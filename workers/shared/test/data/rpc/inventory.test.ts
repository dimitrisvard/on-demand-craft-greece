// complete_nesting_session, select_stock_for_session and get_stock_summary on synthetic inventories (PHASE7_SPEC.md
// §4.7.2, §5.7). The expected values are worked out by hand from the behaviour of the live functions: consumption,
// remnants, the scrap rule and its transaction, hook H-stock (depleted at a remaining value <= 0), totals and
// utilisation rounded to 2 digits; the stock selection order; the summary sums, value and low-stock flag.

import { describe, expect, it } from 'vitest';
import { createEngine, type DataEngine } from '../../../src/data/engine';
import type { SqlDriver } from '../../../src/data/types';
import { addTenant, attempt, makeWorld, T2, type World } from './harness';

const M1 = 'e1000000-0000-4000-8000-000000000001';
const M2 = 'e1000000-0000-4000-8000-000000000002';
const M3 = 'e1000000-0000-4000-8000-000000000003';
const M4 = 'e1000000-0000-4000-8000-000000000004';
const S1 = 'f1000000-0000-4000-8000-000000000001';
const S2 = 'f1000000-0000-4000-8000-000000000002';
const R1 = 'f1000000-0000-4000-8000-000000000003';
const R2 = 'f1000000-0000-4000-8000-000000000004';
const DEP = 'f1000000-0000-4000-8000-000000000005';
const FOREIGN = 'f1000000-0000-4000-8000-000000000006';
const N1 = '91000000-0000-4000-8000-000000000001';
const N2 = '91000000-0000-4000-8000-000000000002';

async function inventory(): Promise<World> {
  const w = makeWorld();
  addTenant(w, T2, 'second');
  await w.insert('materials', [
    { id: M1, name: 'S235 2 mm', category: 'sheet_metal', thickness_mm: 2, cost_per_unit: 50, low_stock_threshold: 2 },
    { id: M2, name: 'AlMg3 3 mm', category: 'sheet_metal', thickness_mm: 3, cost_per_unit: 80 },
    { id: M3, name: 'Old stock', category: 'sheet_metal', is_active: false },
    { id: M4, name: 'Acrylic', category: 'Plastics', thickness_mm: 5 },
    { id: 'e1000000-0000-4000-8000-000000000009', name: 'Foreign', category: 'sheet_metal', tenant_id: T2 },
  ]);
  w.tick();
  await w.insert('stock_items', [
    { id: S1, material_id: M1, width_mm: 3000, height_mm: 1500, received_at: '2026-11-01T08:00:00Z' },
    { id: S2, material_id: M1, width_mm: 3000, height_mm: 1500, remaining_area_mm2: 1000000, received_at: '2026-11-15T08:00:00Z' },
    { id: R1, material_id: M1, origin: 'remnant', width_mm: 1000, height_mm: 500 },
    { id: R2, material_id: M1, origin: 'remnant', width_mm: 800, height_mm: 800 },
    { id: DEP, material_id: M1, width_mm: 1000, height_mm: 1000, remaining_area_mm2: 0 },
    { id: FOREIGN, material_id: M1, width_mm: 3000, height_mm: 1500, tenant_id: T2 },
  ]);
  return w;
}

describe('stock items on insert (hook H-stock)', () => {
  it('derive total and remaining area, remaining quantity, and the depleted status', async () => {
    const w = await inventory();
    expect(w.rows('stock_items', '"id" = ?', S1)[0]).toMatchObject({ total_area_mm2: 4500000, remaining_area_mm2: 4500000, remaining_quantity: 1, status: 'available' });
    expect(w.rows('stock_items', '"id" = ?', S2)[0]).toMatchObject({ total_area_mm2: 4500000, remaining_area_mm2: 1000000 });
    expect(w.rows('stock_items', '"id" = ?', DEP)[0]).toMatchObject({ remaining_area_mm2: 0, status: 'depleted' });
  });
});

describe('get_stock_summary', () => {
  it('sums the available stock per active material of the tenant, ordered by category and name', async () => {
    const w = await inventory();
    const rows = await w.rpc('get_stock_summary', {}) as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.material_name)).toEqual(['Acrylic', 'AlMg3 3 mm', 'S235 2 mm']);
    const m1 = rows.find((r) => r.material_id === M1) as Record<string, unknown>;
    expect(m1).toEqual({
      material_id: M1, material_name: 'S235 2 mm', category: 'sheet_metal', thickness_mm: 2,
      full_sheets: 2, remnants: 2, total_items: 4,
      total_area_mm2: 4500000 + 4500000 + 500000 + 640000,
      total_remaining_area_mm2: 4500000 + 1000000 + 500000 + 640000,
      estimated_value: expect.closeTo(50 + (1000000 * 50) / 4500000 + 50 + 50, 9),
      low_stock: false,
    });
    expect(rows.find((r) => r.material_id === M2)).toEqual({
      material_id: M2, material_name: 'AlMg3 3 mm', category: 'sheet_metal', thickness_mm: 3, full_sheets: 0, remnants: 0, total_items: 0,
      total_area_mm2: 0, total_remaining_area_mm2: 0, estimated_value: 0, low_stock: true,
    });
    expect(rows.find((r) => r.material_id === M4)).toMatchObject({ estimated_value: 0, low_stock: true });
  });

  it('answers for another tenant only its own materials and stock; an explicit NULL tenant matches nothing', async () => {
    const w = await inventory();
    const rows = await w.rpc('get_stock_summary', { p_tenant_id: T2 }) as Array<Record<string, unknown>>;
    expect(rows).toEqual([expect.objectContaining({ material_name: 'Foreign', full_sheets: 0, total_items: 0 })]);
    expect(await w.rpc('get_stock_summary', { p_tenant_id: null })).toEqual([]);
  });
});

describe('select_stock_for_session', () => {
  it('offers the smallest sufficient remnant first, then the full sheets oldest first', async () => {
    const w = await inventory();
    const rows = await w.rpc('select_stock_for_session', { p_material_id: M1, p_required_area_mm2: 600000 }) as Array<Record<string, unknown>>;
    expect(rows).toEqual([
      { stock_item_id: R2, origin: 'remnant', width_mm: 800, height_mm: 800, remaining_area_mm2: 640000, is_remnant: true, selection_priority: 1 },
      { stock_item_id: S1, origin: 'purchased', width_mm: 3000, height_mm: 1500, remaining_area_mm2: 4500000, is_remnant: false, selection_priority: 2 },
      { stock_item_id: S2, origin: 'purchased', width_mm: 3000, height_mm: 1500, remaining_area_mm2: 1000000, is_remnant: false, selection_priority: 2 },
    ]);
  });

  it('offers at most one remnant, nothing too small, nothing of another tenant', async () => {
    const w = await inventory();
    const small = await w.rpc('select_stock_for_session', { p_material_id: M1, p_required_area_mm2: 100000 }) as Array<Record<string, unknown>>;
    expect(small.map((r) => r.stock_item_id)).toEqual([R1, S1, S2]);
    expect(await w.rpc('select_stock_for_session', { p_material_id: M1, p_required_area_mm2: 5000000 })).toEqual([]);
    expect(await w.rpc('select_stock_for_session', { p_material_id: M1, p_required_area_mm2: 100, p_tenant_id: T2 }))
      .toEqual([expect.objectContaining({ stock_item_id: FOREIGN })]);
  });
});

describe('complete_nesting_session', () => {
  async function cutting(w: World): Promise<void> {
    await w.insert('nesting_sessions', [
      { id: N1, material_id: M1, status: 'cutting', total_area_required_mm2: 2000000 },
      { id: N2, material_id: M1, status: 'draft' },
    ]);
    await w.insert('nesting_session_sheets', [
      { session_id: N1, stock_item_id: S1, area_consumed_mm2: 1200000, leftover_action: 'remnant', remnant_width_mm: 1000, remnant_height_mm: 1000 },
      { session_id: N1, stock_item_id: S2, area_consumed_mm2: 600000, leftover_action: 'scrap' },
      { session_id: N1, stock_item_id: R1, area_consumed_mm2: 100000, leftover_action: 'scrap' },
      { session_id: N1, stock_item_id: R2, area_consumed_mm2: 640000, leftover_action: 'depleted' },
    ]);
    w.tick();
  }

  it('consumes the stock, creates the remnant, scraps leftovers and completes the session with its totals', async () => {
    const w = await inventory();
    await cutting(w);
    const result = await w.rpc('complete_nesting_session', { p_session_id: N1 });
    expect(result).toEqual({ status: 'completed', session_id: N1, total_sheets: 4, total_area_consumed_mm2: 2540000 });
    expect(Object.keys(result as object)).toEqual(['status', 'session_id', 'total_sheets', 'total_area_consumed_mm2']);

    const session = w.rows('nesting_sessions', '"id" = ?', N1)[0];
    expect(session).toMatchObject({ status: 'completed', total_sheets: 4, total_area_consumed_mm2: 2540000, overall_utilization_pct: 78.74, updated_at: '2026-12-06T10:00:02+00:00' });
    expect(String(session.completed_at)).toMatch(/^2026-12-06T10:00:02(\.\d+)?\+00:00$/);

    const item = (id: string) => w.rows('stock_items', '"id" = ?', id)[0];
    expect(item(S1)).toMatchObject({ remaining_area_mm2: 3300000, status: 'available', updated_at: '2026-12-06T10:00:02+00:00' });
    expect(item(S2)).toMatchObject({ remaining_area_mm2: 400000, status: 'available' });          // 400,000 - 600,000 > 0 is false
    expect(item(R1)).toMatchObject({ remaining_area_mm2: 0, status: 'depleted' });                // scrapped at 0 → depleted (H-stock)
    expect(item(R2)).toMatchObject({ remaining_area_mm2: 0, status: 'depleted' });

    const remnants = w.rows('stock_items', '"parent_stock_id" = ?', S1);
    expect(remnants).toHaveLength(1);
    expect(remnants[0]).toMatchObject({
      material_id: M1, origin: 'remnant', status: 'available', width_mm: 1000, height_mm: 1000, total_area_mm2: 1000000,
      remaining_area_mm2: 1000000, quantity: 1, remaining_quantity: 1, notes: `Remnant from session ${N1}`,
    });
    expect(w.rows('nesting_session_sheets', '"stock_item_id" = ?', S1)[0].remnant_stock_id).toBe(remnants[0].id);

    const txns = w.rows('stock_transactions').map((t) => [t.stock_item_id, t.transaction_type, t.area_change_mm2, t.session_id, t.notes]);
    expect(txns).toEqual([
      [S1, 'consume', -1200000, N1, 'Consumed in nesting session'],
      [remnants[0].id, 'remnant_create', 1000000, N1, `Remnant created from stock ${S1}`],
      [S2, 'consume', -600000, N1, 'Consumed in nesting session'],
      [S2, 'scrap', -400000, N1, 'Leftover scrapped after nesting'],
      [R1, 'consume', -100000, N1, 'Consumed in nesting session'],
      [R1, 'scrap', -400000, N1, 'Leftover scrapped after nesting'],
      [R2, 'consume', -640000, N1, 'Consumed in nesting session'],
    ]);
  });

  it('refuses an unknown session, a session not in cutting, and a second completion; nothing is written twice', async () => {
    const w = await inventory();
    await cutting(w);
    expect(await attempt(() => w.rpc('complete_nesting_session', { p_session_id: '91000000-0000-4000-8000-0000000000ff' })))
      .toEqual({ error: { code: 'P0001', message: 'Session 91000000-0000-4000-8000-0000000000ff not found' } });
    expect(await attempt(() => w.rpc('complete_nesting_session', { p_session_id: N2 })))
      .toEqual({ error: { code: 'P0001', message: `Session ${N2} is not in cutting status (current: draft)` } });
    await w.rpc('complete_nesting_session', { p_session_id: N1 });
    const txns = w.rows('stock_transactions').length;
    expect(await attempt(() => w.rpc('complete_nesting_session', { p_session_id: N1 })))
      .toEqual({ error: { code: 'P0001', message: `Session ${N1} is not in cutting status (current: completed)` } });
    expect(w.rows('stock_transactions')).toHaveLength(txns);
  });

  it('two concurrent completions of one session: one completes, the other writes nothing', async () => {
    const w = await inventory();
    await cutting(w);
    const results = await Promise.all([1, 2].map(() => attempt(() => w.rpc('complete_nesting_session', { p_session_id: N1 }))));
    expect(results.filter((r) => (r as { status?: string }).status === 'completed')).toHaveLength(1);
    expect(results.filter((r) => 'error' in (r as object))).toEqual([{ error: { code: 'P0001', message: `Session ${N1} is not in cutting status (current: completed)` } }]);
    expect(w.rows('stock_transactions')).toHaveLength(7);
    expect(w.rows('stock_items', '"parent_stock_id" = ?', S1)).toHaveLength(1);
    expect(w.rows('stock_items', '"id" = ?', S1)[0].remaining_area_mm2).toBe(3300000);
  });

  /** An engine over the world's database whose driver lets `writer` change rows right before the n-th guarded batch. */
  function interfering(w: World, writer: (call: number) => void): { engine: DataEngine; calls: () => number } {
    let calls = 0;
    let n = 0;
    const driver: SqlDriver = {
      all: (s) => w.db.driver.all(s),
      batch(stmts) {
        if (/^INSERT INTO "_policy_guard"/.test(stmts[0]?.sql ?? '')) writer(++calls);
        return w.db.driver.batch(stmts);
      },
    };
    const engine = createEngine({ driver, now: () => w.now, uuid: () => `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, '0')}` });
    return { engine, calls: () => calls };
  }

  it('a stock item changed by another writer after the read is not overwritten: the call reads again and consumes from the new value', async () => {
    const w = await inventory();
    await cutting(w);
    // Another writer takes 100,000 mm² of S1 between this call's read and its first batch (an inventory adjustment).
    const { engine, calls } = interfering(w, (call) => {
      if (call === 1) w.exec(`UPDATE "stock_items" SET "remaining_area_mm2" = "remaining_area_mm2" - 100000 WHERE "id" = '${S1}'`);
    });
    const result = await engine.rpc('complete_nesting_session', { p_session_id: N1 }, w.ctx(), 'server');
    expect(calls()).toBe(2);
    expect(result.value).toEqual({ status: 'completed', session_id: N1, total_sheets: 4, total_area_consumed_mm2: 2540000 });
    expect(w.rows('stock_items', '"id" = ?', S1)[0].remaining_area_mm2).toBe(4500000 - 100000 - 1200000);
    expect(w.rows('stock_transactions')).toHaveLength(7);
    expect(w.rows('stock_items', '"parent_stock_id" = ?', S1)).toHaveLength(1);
  });

  it('a stock item that keeps changing: after three reads the call gives up and nothing is written', async () => {
    const w = await inventory();
    await cutting(w);
    const { engine, calls } = interfering(w, () => {
      w.exec(`UPDATE "stock_items" SET "remaining_area_mm2" = "remaining_area_mm2" - 1 WHERE "id" = '${S2}'`);
    });
    expect(await attempt(async () => (await engine.rpc('complete_nesting_session', { p_session_id: N1 }, w.ctx(), 'server')).value))
      .toEqual({ error: { code: 'P0001', message: `Session ${N1} could not be completed: its stock items kept changing; try again` } });
    expect(calls()).toBe(3);
    expect(w.rows('nesting_sessions', '"id" = ?', N1)[0].status).toBe('cutting');
    expect(w.rows('stock_transactions')).toHaveLength(0);
    expect(w.rows('stock_items', '"parent_stock_id" = ?', S1)).toHaveLength(0);
    expect(w.rows('stock_items', '"id" = ?', S1)[0].remaining_area_mm2).toBe(4500000);
  });

  it('utilisation is 0 without a required area, and a session without sheets completes with zero totals', async () => {
    const w = await inventory();
    await w.insert('nesting_sessions', { id: N1, material_id: M1, status: 'cutting' });
    expect(await w.rpc('complete_nesting_session', { p_session_id: N1 })).toEqual({ status: 'completed', session_id: N1, total_sheets: 0, total_area_consumed_mm2: 0 });
    expect(w.rows('nesting_sessions', '"id" = ?', N1)[0]).toMatchObject({ overall_utilization_pct: 0, total_area_consumed_mm2: 0 });
  });
});
