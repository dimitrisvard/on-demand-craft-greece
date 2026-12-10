// Low-stock alerts and seed rows of the post-order unit against the generated schema:
//   - every table and column the post-order seed writes (seed-data.ts, also the T2 seed) is in the generated schema,
//     so a seed the data plane refuses ('unknown column') fails in T1;
//   - LowStockAlertStatus equals the CHECK list of low_stock_alerts.alert_status in the D1 schema migration, and the
//     unresolved statuses are every status but 'resolved';
//   - openLowStockAlerts returns the material's alerts that are active or acknowledged with no resolved_at, with the
//     unit of the material, and reads materials only when an alert is open.

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SCHEMA } from '../../../shared/src/data/schema.generated';
import { OPEN_LOW_STOCK_ALERT_STATUSES, openLowStockAlerts, type LowStockAlertStatus } from '../../src/db/repos/stock';
import { MemoryDb } from '../helpers/memory-db';
import { MATERIAL, TENANT, seedRows } from './seed-data';

const D1_SCHEMA = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations/0001_schema.sql');
const OTHER_MATERIAL = 'a2000000-0000-4000-8000-000000000002';
const alertId = (n: number) => `a5000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('post-order seed rows', () => {
  it('every seeded table and column is in the generated schema', () => {
    const seeds = [seedRows(), seedRows({ lowStockAlert: true, orderPartner: null, sheet: null })];
    const unknown: string[] = [];
    for (const { tables } of seeds) {
      for (const [table, rows] of Object.entries(tables)) {
        const meta = SCHEMA.tables[table];
        if (!meta) {
          unknown.push(table);
          continue;
        }
        const cols = new Set(meta.columns.map((c) => c.name));
        for (const row of rows) for (const key of Object.keys(row)) if (!cols.has(key)) unknown.push(`${table}.${key}`);
      }
    }
    expect([...new Set(unknown)]).toEqual([]);
    expect(Object.keys(seeds[1].tables)).toContain('low_stock_alerts');
  });
});

describe('low-stock alerts', () => {
  it('CHECK-LISTS: LowStockAlertStatus equals low_stock_alerts_alert_status_check; unresolved = all but resolved', () => {
    const sql = readFileSync(D1_SCHEMA, 'utf8');
    const m = /CONSTRAINT "low_stock_alerts_alert_status_check" CHECK \("alert_status" IN \(([^)]*)\)\)/.exec(sql);
    expect(m).not.toBeNull();
    const list = [...(m?.[1] ?? '').matchAll(/'([^']*)'/g)].map((x) => x[1]).sort();
    const statuses: LowStockAlertStatus[] = ['active', 'acknowledged', 'resolved'];
    expect([...statuses].sort()).toEqual(list);
    expect([...OPEN_LOW_STOCK_ALERT_STATUSES].sort()).toEqual(list.filter((s) => s !== 'resolved'));
  });

  it('openLowStockAlerts: active and acknowledged alerts without resolved_at, unit from the material', async () => {
    const db = new MemoryDb();
    db.seed('materials', [
      { id: MATERIAL, tenant_id: TENANT, name: 'Steel sheet', category: 'sheet_metal', base_unit: 'm2', is_active: true },
      { id: OTHER_MATERIAL, tenant_id: TENANT, name: 'Aluminium sheet', category: 'sheet_metal', base_unit: 'sheet', is_active: true },
    ]);
    const alert = (n: number, material: string, alert_status: LowStockAlertStatus, resolved_at: string | null) => ({ id: alertId(n), tenant_id: TENANT, material_id: material, current_stock: n, threshold: 5, alert_status, acknowledged_by: null, resolved_at, created_at: `2026-10-0${n}T08:00:00.000Z` });
    db.seed('low_stock_alerts', [
      alert(1, MATERIAL, 'active', null),
      alert(2, OTHER_MATERIAL, 'acknowledged', null),
      alert(3, MATERIAL, 'resolved', null),
      alert(4, MATERIAL, 'active', '2026-10-04T09:00:00.000Z'),
    ]);
    expect(await openLowStockAlerts(db, [MATERIAL, OTHER_MATERIAL])).toEqual([
      { material_id: MATERIAL, current_stock: 1, threshold: 5, base_unit: 'm2' },
      { material_id: OTHER_MATERIAL, current_stock: 2, threshold: 5, base_unit: 'sheet' },
    ]);
    expect(await openLowStockAlerts(db, [OTHER_MATERIAL])).toEqual([{ material_id: OTHER_MATERIAL, current_stock: 2, threshold: 5, base_unit: 'sheet' }]);
  });

  it('openLowStockAlerts reads materials only when an alert is open, and nothing for no materials', async () => {
    const db = new MemoryDb();
    db.seed('low_stock_alerts', [{ id: alertId(1), tenant_id: TENANT, material_id: MATERIAL, current_stock: 1, threshold: 5, alert_status: 'resolved', acknowledged_by: null, resolved_at: '2026-10-01T09:00:00.000Z', created_at: '2026-10-01T08:00:00.000Z' }]);
    expect(await openLowStockAlerts(db, [])).toEqual([]);
    expect(db.calls).toEqual([]);
    expect(await openLowStockAlerts(db, [MATERIAL])).toEqual([]);
    expect(db.calls.map((c) => `${c.method}:${c.target}`)).toEqual(['select:low_stock_alerts']);
  });
});
