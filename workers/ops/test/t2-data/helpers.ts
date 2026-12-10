// Helpers of the T2 profile 'data' (PHASE7_SPEC.md §5.5): the T2 admin endpoint of the site (POST /__t2/data, served
// by ops t2-admin.ts only with T2_DATA_ADMIN = 1 on a loopback host), supabase-js 2.101.1 clients on the site origin
// (the browser's same-origin data plane), and the local R2 bucket microns-storage through the Local Explorer.
// Every value is synthetic; passwords are built at run time.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { PUBLIC_ANON_KEY } from '../../../shared/src/data/constants';
import { call, globalUrls, JSON_HEADERS, type Row, type Urls } from '../quote/t2-helpers';

export const PROFILE = process.env.T2_PROFILE ?? '';
export const ENABLED = Boolean(process.env.T2_STUB_URL) && PROFILE === 'data';
export const STORAGE_BUCKET = 'microns-storage';

export function urls(): Urls {
  return globalUrls();
}

/** POST <site>/__t2/data with `body`; throws with the answer unless it is 2xx. */
export async function t2Data<T = unknown>(u: Urls, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${u.site}/__t2/data`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) });
  const text = await res.text();
  if (!res.ok) throw new Error(`/__t2/data ${String(body.op)}: ${res.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

export interface Minted { access_token: string; refresh_token: string; user_id: string; session_id: string }

/** An account with app roles (and a tenant role for super_admin / tenant_admin) and a fresh session. */
export async function mint(u: Urls, email: string, roles: string[], tenantId?: string): Promise<Minted> {
  return t2Data<Minted>(u, { op: 'mint', email, roles, ...(tenantId ? { tenantId } : {}) });
}

/** In-memory Storage for auth-js. */
function memoryStorage(): { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void } {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

/** supabase-js as the browser creates it, on the site origin; signed in with `session` when given. */
export async function siteClient(u: Urls, session?: { access_token: string; refresh_token: string }): Promise<SupabaseClient> {
  const sb = createClient(u.site, PUBLIC_ANON_KEY, { auth: { persistSession: true, storage: memoryStorage(), autoRefreshToken: false, detectSessionInUrl: false } });
  if (session) {
    const { error } = await sb.auth.setSession(session);
    if (error) throw new Error(`setSession: ${error.message}`);
  }
  return sb;
}

/** Rows of a table as the service principal reads them (POST /__t2/data {op: 'rows'}). */
export async function dataRows(u: Urls, table: string): Promise<Row[]> {
  return t2Data<Row[]>(u, { op: 'rows', table });
}

/** Writes an object into the local R2 bucket microns-storage (the Storage objects of the data plane). */
export async function storagePut(u: Urls, key: string, body: Uint8Array | string, contentType: string): Promise<void> {
  const res = await call(`${u.explorer}/r2/buckets/${STORAGE_BUCKET}/objects/${encodeURIComponent(key)}`, { method: 'PUT', headers: { 'content-type': contentType }, body: typeof body === 'string' ? new TextEncoder().encode(body) : body });
  if (!res.ok) throw new Error(`r2 put ${key}: ${res.status} ${await res.text()}`);
}

/** A password built at run time (never a literal in the source). */
export function runtimePassword(tag: string): string {
  return ['t2', tag, crypto.randomUUID().slice(0, 8)].join('-');
}
