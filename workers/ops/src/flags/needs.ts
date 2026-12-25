// Checks the "needs first" conditions of a flag (FlagNeed, workers/shared/src/flags/registry.ts) on the server.
//
// Rules
//   - env: a name counts as set when it is a binding (any object) or a text that is not empty, not an empty JSON
//     object or list, and not a deploy placeholder ("<NAME>"). Names with worker 'site' are looked up in the list of
//     names microns-site reported with the call (OpsCall.siteNames); no list = not set.
//   - table: one row is read; with `usable`, up to 1000 rows, of which one has to pass the named check. A table that cannot be read counts as empty.
//   - A need with `when` counts only while the named list of the flag's value holds the named entry.
//   - env with `setting`: a stored app_settings value that is not empty counts as well.
//   - Fail closed: whatever cannot be checked is reported as missing.
//   - Only the `first` sentences leave this file, never a value.

import { hasRatesFor, rateOfRow, toolRateOfRow } from '../../../../middleware/tools/rates';
import { isFieldSet, needApplies, type FlagNeed, type FlagSpec } from '../../../shared/src/flags/registry';
import type { Db, Filter } from '../db/postgrest';
import { FLAG_DATA_FILES, isDataFileReady } from './data-files';

export interface NeedContext {
  env: object;
  /** Names microns-site has set (only those the flag list asks for). */
  siteNames?: readonly string[];
  db: Db;
  dataFiles?: Readonly<Record<string, unknown>>;
}

export function isEnvSet(value: unknown): boolean {
  if (typeof value !== 'string') return value !== undefined && value !== null;
  const text = value.trim();
  return text !== '' && text !== '{}' && text !== '[]' && !/^<[^<>]*>$/.test(text);
}

/** Checks of FlagNeed.usable. */
const ROW_CHECKS: Readonly<Record<'laser_rate' | 'price_rate', (row: unknown) => boolean>> = {
  laser_rate: (row) => rateOfRow(row) !== null,
  price_rate: (row) => {
    const rate = toolRateOfRow(row);
    return rate !== null && hasRatesFor('price-range', [rate]);
  },
};

async function hasRow(db: Db, need: Pick<Extract<FlagNeed, { kind: 'table' }>, 'table' | 'where' | 'usable'>): Promise<boolean> {
  const filters = Object.entries(need.where ?? {}).map(([column, v]): Filter => (typeof v === 'boolean' ? [column, 'is', v] : [column, 'eq', v]));
  try {
    const rows = await db.select(need.table, { columns: '*', filters, limit: need.usable ? 1000 : 1 });
    return need.usable ? rows.some(ROW_CHECKS[need.usable]) : rows.length > 0;
  } catch {
    return false;
  }
}

async function hasSetting(db: Db, key: string): Promise<boolean> {
  try {
    const [row] = await db.select('app_settings', { columns: 'value', filters: [['key', 'eq', key]], limit: 1 });
    return typeof row?.value === 'string' && row.value.trim() !== '';
  } catch {
    return false;
  }
}

async function isMet(need: FlagNeed, value: Readonly<Record<string, unknown>>, c: NeedContext): Promise<boolean> {
  switch (need.kind) {
    case 'env': {
      const set = (name: string): boolean => (need.worker === 'site' ? (c.siteNames ?? []).includes(name) : isEnvSet((c.env as Record<string, unknown>)[name]));
      return (need.any ? need.names.some(set) : need.names.every(set)) || (need.setting !== undefined && (await hasSetting(c.db, need.setting)));
    }
    case 'value':
      return isFieldSet(value[need.field]);
    case 'value_format': {
      const text = value[need.field];
      return !isFieldSet(text) || (typeof text === 'string' && need.pattern.test(text.trim()));
    }
    case 'table':
      return hasRow(c.db, need);
    case 'value_row': {
      const wanted = value[need.field];
      return typeof wanted === 'string' && wanted.trim() !== '' && hasRow(c.db, { table: need.table, where: { ...need.where, [need.column]: wanted.trim() } });
    }
    case 'data_file':
      return isDataFileReady(need.file, c.dataFiles ?? FLAG_DATA_FILES);
  }
}

/** The `first` sentences of the needs that are not met, in the order of the list. */
export async function missingNeeds(spec: Pick<FlagSpec, 'needs'>, value: Readonly<Record<string, unknown>>, c: NeedContext): Promise<string[]> {
  const needs = (spec.needs ?? []).filter((need) => needApplies(need, value));
  const met = await Promise.all(needs.map((need) => isMet(need, value, c)));
  return needs.filter((_, i) => !met[i]).map((need) => need.first);
}
