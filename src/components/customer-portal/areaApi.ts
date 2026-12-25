// Calls of the customer area (roadmap WP 8.1): the function customer-area, which decides what a customer may see and answers 404
// while portal.customer_area is off. Files of a part are opened through /api/s3, which checks the owner again and gives
// an address that expires.
import { supabase } from '@/integrations/supabase/client';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { apiAuthHeaders } from '@/utils/apiAuth';
import { CUSTOMER_AREA_URL, type AreaOrder, type AreaOrderDetail, type PartsAnswer, type ReorderAnswer } from '../../../workers/shared/src/business/customer-area';

/** `code`: the word the function answers (not_found, too_many, …), or null. */
export class AreaError extends Error {
  constructor(public readonly status: number, public readonly code: string | null) {
    super(`customer area: ${status}`);
  }
}

async function ask(path: string, body?: unknown): Promise<Response> {
  const res = await fetch(`${CUSTOMER_AREA_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, ...(await apiAuthHeaders()), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
  throw new AreaError(res.status, typeof said?.error === 'string' ? said.error : null);
}

export const fetchOrders = async (): Promise<AreaOrder[]> => ((await (await ask('/orders')).json()) as { orders: AreaOrder[] }).orders;
export const fetchOrder = async (id: string): Promise<AreaOrderDetail> => (await ask(`/order?id=${encodeURIComponent(id)}`)).json();
export const fetchParts = async (): Promise<PartsAnswer> => (await ask('/parts')).json();
export const fetchPhoto = async (order: string, photo: string): Promise<Blob> => (await ask(`/photo?order=${encodeURIComponent(order)}&photo=${encodeURIComponent(photo)}`)).blob();
export const reorder = async (order: string, language: string): Promise<ReorderAnswer> => (await ask('/reorder', { order_id: order, language })).json();

/** Opens a stored file in a new tab; false when it cannot be opened. The tab opens in the click itself (Safari). */
export async function openPartFile(path: string): Promise<boolean> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  const url = await getSignedUrl(path);
  if (!url) {
    tab?.close();
    return false;
  }
  if (tab) tab.location.href = url;
  else window.location.assign(url);
  return true;
}
