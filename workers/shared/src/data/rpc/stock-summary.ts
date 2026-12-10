// get_stock_summary and select_stock_for_session (PHASE7_SPEC.md §4.7.2; service only; read-only), as the live
// functions answer: numeric values as JSON numbers (F7-10), text order NOCASE then binary.

import { DEFAULT_TENANT_ID } from '../constants';
import type { RpcSpec } from './registry';
import { dec, decToNumber, decodeRow, runBatch, runOne, uuidArg } from './util';
import type { SqlValue } from '../types';

const AVAILABLE = `si."status" = 'available'`;
const PURCHASED_AVAILABLE = `si."origin" = 'purchased' AND ${AVAILABLE}`;
const REMNANT_AVAILABLE = `si."origin" = 'remnant' AND ${AVAILABLE}`;

/** A tenant argument with the live default (omitted → the default tenant; an explicit NULL stays NULL). */
function tenantArg(v: unknown): string | null {
  return v === undefined ? DEFAULT_TENANT_ID : uuidArg(v);
}

const asBool = (v: SqlValue): boolean | null => (v === null ? null : Number(v) !== 0);
const asNumber = (v: SqlValue): number | null => (v === null ? null : Number(v));

/**
 * get_stock_summary(p_tenant_id): per active material of the tenant, the available full sheets (purchased), remnants
 * and items, their area and remaining area, the estimated value (remaining × cost per unit / total area) and whether
 * the full sheets are below the material's low-stock threshold; ordered by category and name.
 */
export const getStockSummary: RpcSpec = {
  name: 'get_stock_summary',
  args: { p_tenant_id: { kind: 'uuid', required: false } },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const tenant = tenantArg(args.p_tenant_id);
    const fullSheets = `sum(CASE WHEN ${PURCHASED_AVAILABLE} THEN 1 ELSE 0 END)`;
    const r = await runOne(rc.driver, {
      sql: `SELECT m."id" AS "material_id", m."name" AS "material_name", m."category" AS "category", m."thickness_mm" AS "thickness_mm", `
        + `${fullSheets} AS "full_sheets", `
        + `sum(CASE WHEN ${REMNANT_AVAILABLE} THEN 1 ELSE 0 END) AS "remnants", `
        + `sum(CASE WHEN ${AVAILABLE} THEN 1 ELSE 0 END) AS "total_items", `
        + `coalesce(sum(CASE WHEN ${AVAILABLE} THEN si."total_area_mm2" END), 0) AS "total_area_mm2", `
        + `coalesce(sum(CASE WHEN ${AVAILABLE} THEN si."remaining_area_mm2" END), 0) AS "total_remaining_area_mm2", `
        + `coalesce(sum(CASE WHEN ${AVAILABLE} THEN si."remaining_area_mm2" * m."cost_per_unit" / nullif(si."total_area_mm2", 0) END), 0) AS "estimated_value", `
        + `(${fullSheets} < m."low_stock_threshold") AS "low_stock" `
        + 'FROM "materials" m LEFT JOIN "stock_items" si ON si."material_id" = m."id" AND si."tenant_id" = ? '
        + 'WHERE m."tenant_id" = ? AND m."is_active" = 1 '
        + 'GROUP BY m."id", m."name", m."category", m."thickness_mm", m."cost_per_unit", m."low_stock_threshold" '
        + 'ORDER BY m."category" COLLATE NOCASE, m."category", m."name" COLLATE NOCASE, m."name", m."id"',
      params: [tenant, tenant],
    });
    return r.rows.map((row) => ({
      material_id: row.material_id,
      material_name: row.material_name,
      category: row.category,
      thickness_mm: asNumber(row.thickness_mm),
      full_sheets: Number(row.full_sheets),
      remnants: Number(row.remnants),
      total_items: Number(row.total_items),
      total_area_mm2: Number(row.total_area_mm2),
      total_remaining_area_mm2: Number(row.total_remaining_area_mm2),
      estimated_value: Number(row.estimated_value),
      low_stock: asBool(row.low_stock),
    }));
  },
};

/**
 * select_stock_for_session(p_material_id, p_required_area_mm2, p_tenant_id): the smallest available remnant that
 * holds the area (at most one), then the available full sheets that hold it, oldest received first.
 */
export const selectStockForSession: RpcSpec = {
  name: 'select_stock_for_session',
  args: {
    p_material_id: { kind: 'uuid', required: true },
    p_required_area_mm2: { kind: 'real', required: true },
    p_tenant_id: { kind: 'uuid', required: false },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const material = uuidArg(args.p_material_id);
    const required = args.p_required_area_mm2 === null || args.p_required_area_mm2 === undefined ? null : decToNumber(dec(args.p_required_area_mm2));
    const tenant = tenantArg(args.p_tenant_id);
    const cols = 'si."id" AS "stock_item_id", si."origin" AS "origin", si."width_mm" AS "width_mm", si."height_mm" AS "height_mm", '
      + 'si."remaining_area_mm2" AS "remaining_area_mm2"';
    const where = `si."material_id" = ? AND si."tenant_id" = ? AND ${AVAILABLE} AND si."remaining_area_mm2" >= ?`;
    const [remnant, sheets] = await runBatch(rc.driver, [
      {
        sql: `SELECT ${cols} FROM "stock_items" si WHERE ${where} AND si."origin" = 'remnant' ORDER BY si."remaining_area_mm2", si."id" LIMIT 1`,
        params: [material, tenant, required],
      },
      {
        sql: `SELECT ${cols} FROM "stock_items" si WHERE ${where} AND si."origin" <> 'remnant' `
          + 'ORDER BY (si."received_at" IS NULL), si."received_at", si."created_at", si."id"',
        params: [material, tenant, required],
      },
    ]);
    const shape = (row: Record<string, SqlValue>, isRemnant: boolean): Record<string, unknown> => {
      const d = decodeRow(rc.engine.schema, 'stock_items', { id: row.stock_item_id, origin: row.origin, width_mm: row.width_mm,
        height_mm: row.height_mm, remaining_area_mm2: row.remaining_area_mm2 });
      return {
        stock_item_id: d.id, origin: d.origin, width_mm: d.width_mm, height_mm: d.height_mm, remaining_area_mm2: d.remaining_area_mm2,
        is_remnant: isRemnant, selection_priority: isRemnant ? 1 : 2,
      };
    };
    return [...remnant.rows.map((row) => shape(row, true)), ...sheets.rows.map((row) => shape(row, false))];
  },
};
