// The policy suite through the /rest/v1 surface: handleRest over the data engine on the node:sqlite driver. When the
// engine cannot carry the suite, the probe reports why: the REST variant of each policy test is skipped and the
// matrix test that requires this variant fails with that reason. The minimal harness runs either way.

import { INTERNAL_DATA_ORIGIN, PUBLIC_ANON_KEY } from '../../../../src/data/constants';
import { createEngine, type DataEngine } from '../../../../src/data/engine';
import { handleRest } from '../../../../src/data/rest';
import type { DataPrincipal } from '../../../../src/data/types';
import type { EmbedSpec, FilterSpec, Outcome, PolicyClient, ReadSpec, Row, WriteSpec } from './client';
import { openTestDb, type TestDb } from './sqlite';

const SERVICE: DataPrincipal = { kind: 'service' };

function selectParam(columns: '*' | readonly string[] | null | undefined, embeds: readonly EmbedSpec[] | undefined): string | null {
  if ((columns === null || columns === undefined) && (embeds === undefined || embeds.length === 0)) return null;
  const items: string[] = columns === null || columns === undefined ? ['*'] : columns === '*' ? ['*'] : [...columns];
  for (const e of embeds ?? []) {
    const inner = e.columns === '*' ? '*' : e.columns.join(',');
    items.push(`${e.alias === undefined ? '' : `${e.alias}:`}${e.relation}(${inner})`);
  }
  return items.join(',');
}

function scalarText(v: unknown): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}

function quoted(v: unknown): string {
  const s = scalarText(v);
  return /[,()"\\:\s]/.test(s) ? `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"` : s;
}

function filterParam(f: FilterSpec): [string, string] {
  switch (f.op) {
    case 'eq':
    case 'neq':
    case 'like':
      return [f.column, `${f.op}.${scalarText(f.value)}`];
    case 'is':
      return [f.column, `is.${scalarText(f.value)}`];
    case 'in':
      return [f.column, `in.(${(f.value as unknown[]).map(quoted).join(',')})`];
    case 'cs':
      return [f.column, `cs.${JSON.stringify(f.value)}`];
  }
}

function url(table: string, params: Array<[string, string]>): string {
  const qs = new URLSearchParams(params).toString();
  return `${INTERNAL_DATA_ORIGIN}/rest/v1/${table}${qs === '' ? '' : `?${qs}`}`;
}

async function outcome(res: Response): Promise<Outcome> {
  const text = await res.text();
  const body = text === '' ? null : (JSON.parse(text) as unknown);
  if (res.status >= 400) {
    const err = (body ?? {}) as { code?: string; message?: string };
    return { ok: false, status: res.status, code: String(err.code ?? ''), message: String(err.message ?? '') };
  }
  const rows = body === null ? [] : Array.isArray(body) ? (body as Row[]) : [body as Row];
  return { ok: true, status: res.status, rows };
}

export function restClientFor(engine: DataEngine): PolicyClient {
  const send = async (p: DataPrincipal, table: string, method: string, params: Array<[string, string]>, init: { body?: unknown; prefer?: string[]; single?: boolean } = {}) => {
    const headers = new Headers({ apikey: PUBLIC_ANON_KEY, accept: init.single ? 'application/vnd.pgrst.object+json' : 'application/json' });
    if (init.prefer !== undefined && init.prefer.length > 0) headers.set('prefer', init.prefer.join(','));
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    const request = new Request(url(table, params), { method, headers, body: init.body === undefined ? undefined : JSON.stringify(init.body) });
    return outcome(await handleRest(request, table, { engine, principal: p }));
  };
  const writeParams = (spec: WriteSpec, where: readonly FilterSpec[] = []): Array<[string, string]> => {
    const params = where.map(filterParam);
    const select = spec.returning === null || spec.returning === undefined ? null : selectParam(spec.returning, spec.embeds);
    if (select !== null) params.unshift(['select', select]);
    if (spec.onConflict !== undefined) params.push(['on_conflict', spec.onConflict.join(',')]);
    return params;
  };
  const writePrefer = (spec: WriteSpec): string[] => {
    const prefer = [spec.returning === null || spec.returning === undefined ? 'return=minimal' : 'return=representation'];
    if (spec.resolution === 'merge') prefer.push('resolution=merge-duplicates');
    if (spec.resolution === 'ignore') prefer.push('resolution=ignore-duplicates');
    return prefer;
  };

  return {
    name: 'rest surface',
    select(p, table, spec: ReadSpec = {}) {
      const params: Array<[string, string]> = [];
      const select = selectParam(spec.columns ?? '*', spec.embeds);
      if (select !== null) params.push(['select', select]);
      params.push(...(spec.where ?? []).map(filterParam));
      if (spec.order !== undefined && spec.order.length > 0) params.push(['order', spec.order.map((o) => `${o.column}.${o.desc ? 'desc' : 'asc'}`).join(',')]);
      return send(p, table, 'GET', params, { single: spec.single });
    },
    insert(p, table, rows, spec: WriteSpec = {}) {
      return send(p, table, 'POST', writeParams(spec), { body: rows, prefer: writePrefer(spec) });
    },
    update(p, table, patch, where, spec: WriteSpec = {}) {
      return send(p, table, 'PATCH', writeParams(spec, where), { body: patch, prefer: writePrefer(spec) });
    },
    delete(p, table, where, spec: WriteSpec = {}) {
      return send(p, table, 'DELETE', writeParams(spec, where), { prefer: writePrefer(spec) });
    },
  };
}

export function restClient(t: TestDb, clock: () => Date): PolicyClient {
  return restClientFor(createEngine({ driver: t.driver, now: clock }));
}

/**
 * Whether the /rest/v1 surface can carry the policy suite yet: a read, insert, update and delete as the service
 * principal on a scratch database must all answer 2xx. Returns null when available, else the reason.
 */
export async function restUnavailableReason(clock: () => Date): Promise<string | null> {
  const t = openTestDb();
  try {
    const client = restClient(t, clock);
    const id = '00000000-0000-4000-8000-00000000abcd';
    const steps: Array<[string, () => Promise<Outcome>]> = [
      ['select', () => client.select(SERVICE, 'silo_categories', { columns: ['id'] })],
      ['insert', () => client.insert(SERVICE, 'silo_categories', { id, name: 'probe' })],
      ['update', () => client.update(SERVICE, 'silo_categories', { name: 'probe-2' }, [{ column: 'id', op: 'eq', value: id }])],
      ['delete', () => client.delete(SERVICE, 'silo_categories', [{ column: 'id', op: 'eq', value: id }])],
    ];
    for (const [name, step] of steps) {
      const out = await step();
      if (!out.ok) return `the data engine answered ${out.status} ${out.code} to a service ${name}`;
    }
    return null;
  } catch (err) {
    return `the data engine is not usable yet (${err instanceof Error ? err.message : String(err)})`;
  } finally {
    t.close();
  }
}
