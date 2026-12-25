// Calls of /functions/v1/purchase-terms (roadmap WP 8.2) for the portal and the dashboard. The function decides who may see
// or do what; the acceptance of a quote decides the terms again.
import { supabase } from '@/integrations/supabase/client';
import type { PurchaseOffer, StaffPurchase } from '../../workers/shared/src/business/purchase-terms';

const URL_BASE = '/functions/v1/purchase-terms';
/** The check of a VAT number takes about a second; the server gives up after five. Nobody waits longer than this. */
const VAT_WAIT_MS = 8000;

async function send(path: string, init: { method?: string; body?: BodyInit; type?: string; signal?: AbortSignal } = {}): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(`${URL_BASE}${path}`, {
    method: init.method ?? 'GET',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, Authorization: `Bearer ${data?.session?.access_token ?? ''}`, ...(init.type ? { 'Content-Type': init.type } : {}) },
    ...(init.body ? { body: init.body } : {}),
    ...(init.signal ? { signal: init.signal } : {}),
  });
}

const post = (body: Record<string, unknown>, signal?: AbortSignal) => send('', { method: 'POST', body: JSON.stringify(body), type: 'application/json', signal });

/** May this customer pay by invoice against a purchase order? null also when it could not be read: he then pays as usual. */
export async function fetchPurchaseOffer(rfqId: string): Promise<PurchaseOffer['po']> {
  try {
    const r = await send(`?rfq=${encodeURIComponent(rfqId)}`);
    const days = r.ok ? ((await r.json()) as PurchaseOffer | null)?.po?.payment_days : null;
    return typeof days === 'number' ? { payment_days: days } : null;
  } catch {
    return null;
  }
}

/** True when the customer should look at the number again. False for everything else, an outage included. */
export async function vatNeedsLook(rfqId: string, vatId?: string, country?: string): Promise<boolean> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), VAT_WAIT_MS);
  try {
    const r = await post({ action: 'check_vat', rfq_id: rfqId, ...(vatId === undefined ? {} : { vat_id: vatId, country }) }, stop.signal);
    return r.ok && ((await r.json()) as { state?: string } | null)?.state === 'check';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** The stored file, or null when it was refused. */
export async function uploadPurchaseOrder(rfqId: string, file: File): Promise<{ id: string; name: string } | null> {
  try {
    const r = await send(`/file?rfq=${encodeURIComponent(rfqId)}&size=${file.size}&name=${encodeURIComponent(file.name.slice(-200))}`, { method: 'POST', body: file, type: 'application/octet-stream' });
    const body = r.ok ? ((await r.json()) as { id?: unknown; name?: unknown }) : null;
    return typeof body?.id === 'string' ? { id: body.id, name: typeof body.name === 'string' ? body.name : file.name } : null;
  } catch {
    return null;
  }
}

/** For staff. null: nothing to see (or the server does not know the function yet). Throws when it could not be read. */
export async function fetchStaffPurchase(at: { order: string } | { rfq: string }): Promise<StaffPurchase | null> {
  const r = await send('order' in at ? `?order=${encodeURIComponent(at.order)}` : `?rfq=${encodeURIComponent(at.rfq)}`);
  if (r.status === 404 || r.status === 403) return null;
  if (!r.ok) throw new Error('purchase terms not read');
  return staffState(await r.json());
}

const staffState = (v: unknown): StaffPurchase | null => (v && typeof v === 'object' && 'vat_check' in v ? (v as StaffPurchase) : null);

export async function staffPurchaseAction(body: Record<string, unknown>): Promise<StaffPurchase> {
  const r = await post(body);
  const state = r.ok ? staffState(await r.json()) : null;
  if (!state) throw new Error('purchase terms not saved');
  return state;
}

export async function openPurchaseFile(id: string, name: string): Promise<void> {
  const r = await send(`/file?file=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error('file not found');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
