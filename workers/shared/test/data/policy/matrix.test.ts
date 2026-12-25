// Policy matrix (PHASE7_SPEC.md §5.3): for every browser table, every policy class and the service principal, the
// seeded rows a persona owns and does not own are read, updated and deleted, and labelled candidates are inserted;
// the outcome must equal the hand-written oracle policy-matrix.expected.json. Every server-exposure table refuses
// every browser class and command with 42501, every write to a view is refused with 400 55000, and the service
// principal reaches every table.
//
// The suite runs through the minimal harness (the §4.6.4 mechanics over compileRule, guards and masks) and through the
// /rest/v1 surface (handleRest over the data engine) with the same oracle. The REST variant is required: when the
// engine cannot carry it, a test here fails instead of the variant being skipped silently.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { SCHEMA } from '../../../src/data/schema.generated';
import type { SqlValue } from '../../../src/data/types';
import { refusedStatus, type FilterSpec, type Outcome, type PolicyClient } from './harness/client';
import { encodeFor } from './harness/mini-engine';
import { deleteTargets, keyColumns, keyOf, SCENARIOS, type Key, type Scenario } from './harness/scenarios';
import { openTestDb, type TestDb } from './harness/sqlite';
import { REST_UNAVAILABLE, VARIANTS } from './harness/variants';
import { PERSONA_NAMES, PERSONAS, seedBase, type PersonaName } from './harness/world';
import oracle from './policy-matrix.expected.json';

type Expectation = readonly string[] | 'all' | 'view' | 'skip';
interface PersonaExpectation { S: Expectation; I: Expectation; U: Expectation; D: Expectation }
interface Observed { S: string[]; I: string[]; U: string[]; D: string[]; unexpected: string[] }

const ORACLE = oracle as unknown as {
  personas: readonly PersonaName[];
  tables: Record<string, Record<PersonaName, PersonaExpectation>>;
  server_tables: readonly string[];
};

const sorted = (xs: readonly string[]): string[] => [...xs].sort();

function expand(e: Expectation, all: readonly string[]): string[] | null {
  if (e === 'view' || e === 'skip') return null;
  return sorted(e === 'all' ? all : e);
}

function keyFilter(s: Scenario, key: Key): FilterSpec[] {
  return keyColumns(s).map((c) => ({ column: c, op: 'eq' as const, value: key[c] }));
}

function exists(t: TestDb, s: Scenario, key: Key): boolean {
  const cols = keyColumns(s);
  return t.run(`SELECT 1 FROM ${s.table} WHERE ${cols.map((c) => `${c} IS ?`).join(' AND ')}`, cols.map((c) => key[c])).length === 1;
}

/** True when the stored row carries every value of the scenario's update. */
function touched(t: TestDb, s: Scenario, key: Key): boolean {
  const m = SCHEMA.tables[s.table];
  const cols = keyColumns(s);
  const touch = s.touch ?? {};
  const row = t.run(`SELECT * FROM ${s.table} WHERE ${cols.map((c) => `${c} IS ?`).join(' AND ')}`, cols.map((c) => key[c]))[0];
  if (row === undefined) return false;
  return Object.entries(touch).every(([c, v]) => {
    const col = m.columns.find((x) => x.name === c);
    if (col === undefined) throw new Error(`fixture: no column ${s.table}.${c}`);
    return row[c] === encodeFor(col, v);
  });
}

async function observe(client: PolicyClient, t: TestDb, s: Scenario, labels: Record<string, Key>, persona: PersonaName, exp: PersonaExpectation): Promise<Observed> {
  const p = PERSONAS[persona];
  const cols = keyColumns(s);
  const labelOf = new Map(Object.entries(labels).map(([label, key]) => [JSON.stringify(cols.map((c) => key[c])), label]));
  const out: Observed = { S: [], I: [], U: [], D: [], unexpected: [] };
  const refusal = (label: string, r: { status: number; code: string; message: string }): boolean => {
    if (r.code === '42501' && r.status === refusedStatus(p.principal)) return true;
    out.unexpected.push(`${label}: ${r.status} ${r.code} ${r.message}`);
    return false;
  };
  // A write to a view is refused with 400 55000 for every principal, whatever the rules, and changes nothing.
  const viewRefusal = (label: string, r: Outcome, unchanged: boolean): void => {
    if (r.ok) out.unexpected.push(`${label}: answered ${r.status} on a view`);
    else if (r.status !== 400 || r.code !== '55000') out.unexpected.push(`${label}: ${r.status} ${r.code} ${r.message}`);
    if (!unchanged) out.unexpected.push(`${label}: the view's rows changed`);
  };

  // S: which seeded rows the persona reads.
  const read = await client.select(p.principal, s.table, { columns: cols });
  if (!read.ok) out.unexpected.push(`select: ${read.status} ${read.code} ${read.message}`);
  else out.S = read.rows.map((row) => labelOf.get(JSON.stringify(cols.map((c) => row[c] as SqlValue))) ?? `unlabelled ${JSON.stringify(row)}`);

  // I: which candidates are accepted; every other one must be refused with 42501.
  for (const [label, row] of Object.entries(s.inserts?.(p.actor) ?? {})) {
    await t.isolated(async () => {
      s.prepare?.(label, t, p.actor);
      const r = await client.insert(p.principal, s.table, row);
      if (exp.I === 'view') viewRefusal(`insert ${label}`, r, !exists(t, s, keyOf(s, row)));
      else if (r.ok) out.I.push(exists(t, s, keyOf(s, row)) ? label : `${label} (answered ${r.status} but not stored)`);
      else refusal(label, r);
    });
  }

  // U: which seeded rows the update changes ('!label' = refused with 42501).
  for (const [label, key] of Object.entries(labels)) {
    if (touched(t, s, key)) throw new Error(`fixture: ${s.table}.${label} already carries the update`);
    await t.isolated(async () => {
      const r = await client.update(p.principal, s.table, s.touch ?? {}, keyFilter(s, key));
      if (exp.U === 'view') {
        viewRefusal(`update ${label}`, r, !touched(t, s, key));
        return;
      }
      if (!r.ok) {
        if (refusal(label, r)) out.U.push(`!${label}`);
        return;
      }
      if (touched(t, s, key)) out.U.push(label);
    });
  }

  // D: which seeded rows the delete removes. A 'skip' cell (decided by a table hook) still requires that a browser
  // persona removes nothing, whatever the answer.
  for (const label of deleteTargets(s, Object.keys(labels))) {
    await t.isolated(async () => {
      const r = await client.delete(p.principal, s.table, keyFilter(s, labels[label]));
      const gone = !exists(t, s, labels[label]);
      if (exp.D === 'view') {
        viewRefusal(`delete ${label}`, r, !gone);
        return;
      }
      if (exp.D === 'skip') {
        if (gone && persona !== 'service') out.unexpected.push(`${label}: deleted by ${persona}`);
        return;
      }
      if (!r.ok) {
        if (refusal(label, r)) out.D.push(`!${label}`);
        return;
      }
      if (gone) out.D.push(label);
    });
  }
  return out;
}

describe('policy matrix oracle', () => {
  it('covers exactly the browser tables of the rules fixtures, with every persona', () => {
    expect(sorted(Object.keys(ORACLE.tables))).toEqual(sorted(SCENARIOS.map((s) => s.table)));
    for (const [table, byPersona] of Object.entries(ORACLE.tables)) {
      expect(sorted(Object.keys(byPersona)), table).toEqual(sorted(PERSONA_NAMES));
    }
    expect(sorted(ORACLE.personas)).toEqual(sorted(PERSONA_NAMES));
  });

  it('is checked through the /rest/v1 surface as well as the minimal harness', () => {
    expect(REST_UNAVAILABLE).toBeNull();
  });
});

for (const variant of VARIANTS) {
  const suite = variant.skip === null ? describe : describe.skip;
  suite(`policy matrix through the ${variant.name}${variant.skip === null ? '' : ` (${variant.skip})`}`, () => {
    for (const s of SCENARIOS) {
      describe(s.table, () => {
        let t: TestDb;
        let labels: Record<string, Key>;
        let client: PolicyClient;
        beforeAll(() => {
          t = openTestDb();
          seedBase(t);
          labels = s.seed(t);
          client = variant.make(t);
        });
        afterAll(() => t.close());

        for (const persona of PERSONA_NAMES) {
          it(`${persona} reads, inserts, updates and deletes exactly the rows the matrix allows`, async () => {
            const exp = ORACLE.tables[s.table][persona];
            const rowLabels = Object.keys(labels);
            const candidateLabels = Object.keys(s.inserts?.(PERSONAS[persona].actor) ?? {});
            const got = await observe(client, t, s, labels, persona, exp);
            const want = {
              S: expand(exp.S, rowLabels),
              I: expand(exp.I, candidateLabels),
              U: expand(exp.U, rowLabels),
              D: expand(exp.D, deleteTargets(s, rowLabels)),
              unexpected: [] as string[],
            };
            expect({
              S: want.S === null ? null : sorted(got.S),
              I: want.I === null ? null : sorted(got.I),
              U: want.U === null ? null : sorted(got.U),
              D: want.D === null ? null : sorted(got.D),
              unexpected: got.unexpected,
            }).toEqual(want);
          });
        }
      });
    }

    describe('server exposure', () => {
      let t: TestDb;
      let client: PolicyClient;
      beforeAll(() => {
        t = openTestDb();
        seedBase(t);
        client = variant.make(t);
      });
      afterAll(() => t.close());

      it('lists exactly the tables outside the matrix', () => {
        const browser = new Set(Object.keys(ORACLE.tables));
        expect(sorted(Object.keys(SCHEMA.tables).filter((n) => !browser.has(n)))).toEqual(sorted(ORACLE.server_tables));
      });

      for (const table of ORACLE.server_tables) {
        it(`${table} refuses every browser class and command with 42501`, async () => {
          const m = SCHEMA.tables[table];
          const col = m.primaryKey[0] ?? m.columns[0].name;
          const kind = m.columns.find((c) => c.name === col)?.kind;
          const probe = kind === 'uuid' ? '00000000-0000-4000-8000-000000000999' : kind === 'int' || kind === 'bigint' ? 999 : kind === 'date' ? '2000-01-01' : 'probe';
          const where: FilterSpec[] = [{ column: col, op: 'eq', value: probe }];
          for (const persona of PERSONA_NAMES.filter((n) => n !== 'service')) {
            const p = PERSONAS[persona].principal;
            const results = await t.isolated(async () => [
              await client.select(p, table, { columns: [col] }),
              await client.insert(p, table, { [col]: probe }),
              await client.update(p, table, { [col]: probe }, where),
              await client.delete(p, table, where),
            ]);
            expect(results.map((r) => (r.ok ? `ok ${r.status}` : `${r.status} ${r.code}`)), `${table} as ${persona}`)
              .toEqual(Array(4).fill(`${refusedStatus(p)} 42501`));
          }
        });
      }

      it('the service principal reads every table and view', async () => {
        for (const table of Object.keys(SCHEMA.tables)) {
          const m = SCHEMA.tables[table];
          const r = await client.select(PERSONAS.service.principal, table, { columns: [m.columns[0].name] });
          expect(r.ok, table).toBe(true);
        }
      });

      // consents, nda_texts and case_study_texts are append-only: a hook refuses the delete for every principal (roadmap WP 1.1; the
      // minimal harness has no hooks).
      it('the service principal may update and delete in every server table', async () => {
        for (const table of ORACLE.server_tables) {
          const m = SCHEMA.tables[table];
          const col = m.primaryKey[0] ?? m.columns[0].name;
          const kind = m.columns.find((c) => c.name === col)?.kind;
          const probe = kind === 'uuid' ? '00000000-0000-4000-8000-000000000999' : kind === 'int' || kind === 'bigint' ? 999 : kind === 'date' ? '2000-01-01' : 'probe';
          const where: FilterSpec[] = [{ column: col, op: 'eq', value: probe }];
          const results = await t.isolated(async () => [
            await client.update(PERSONAS.service.principal, table, { [col]: probe }, where),
            await client.delete(PERSONAS.service.principal, table, where),
          ]);
          expect(results.map((r) => (r.ok ? 'ok' : `${r.status} ${r.code} ${r.message}`)), table).toEqual(['ok', ['consents', 'nda_texts', 'case_study_texts'].includes(table) && variant.name === 'rest surface' ? `403 42501 delete on ${table} is not allowed` : 'ok']);
        }
      });
    });
  });
}
