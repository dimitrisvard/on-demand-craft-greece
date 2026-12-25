// The supplier enquiry form in React (roadmap WP 9.5): texts of one language (a lazy chunk each), whether the page itself
// says that the form is on (meta mh-supplier-form, set by the Worker), and the request.
// Fields and checks: workers/shared/src/business/supplier-enquiry.ts.
import { useEffect, useState } from 'react';
import { SUPPLIER_ACTION, SUPPLIER_FIELDS, SUPPLIER_PATH, SUPPLIER_TRAP, type SupplierField } from '../../workers/shared/src/business/supplier-enquiry';
import type { SupplierErrorKey, SupplierFormText } from '../../middleware/supplier-form/types';
import { fetchWithTurnstile } from '@/utils/turnstile';

/** True only on the site's own pages while the switch is on: the footer link and the page need nothing else. */
export const supplierFormOnPage = (): boolean => typeof document !== 'undefined' && document.querySelector('meta[name="mh-supplier-form"]') !== null;

// ---- texts ----

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/supplier-form/i18n/*.json');
const texts = new Map<string, SupplierFormText>();
const fileOf = (lang: string): string => `../../middleware/supplier-form/i18n/${lang}.json`;

async function loadText(lang: string): Promise<SupplierFormText> {
  const hit = texts.get(lang);
  if (hit) return hit;
  const text = (await (loaders[fileOf(lang)] ?? loaders[fileOf('en')])()).default as SupplierFormText;
  texts.set(lang, text);
  return text;
}

/** null while the language file loads, and for `lang` null (nothing is loaded then). */
export function useSupplierFormText(lang: string | null): SupplierFormText | null {
  const [text, setText] = useState<SupplierFormText | null>(() => (lang ? texts.get(lang) ?? null : null));
  useEffect(() => {
    let live = true;
    setText(lang ? texts.get(lang) ?? null : null);
    if (lang) loadText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  return text;
}

// ---- request ----

const LONG_TEXTS: readonly SupplierField[] = ['machine_sizes', 'capacity', 'certificates', 'message'];
/** The message for a wrong field. */
export const fieldError = (field: SupplierField): SupplierErrorKey =>
  (LONG_TEXTS.includes(field) ? 'too_long' : field === 'materials' ? 'processes' : (field as SupplierErrorKey));

const MESSAGES: Readonly<Record<string, SupplierErrorKey>> = {
  turnstile_failed: 'security', turnstile_unavailable: 'security', visitor_limit: 'visitor_limit', day_limit: 'day_limit', rate_limited: 'rate_limited',
  payload_too_large: 'too_long',
};

export type SendResult = { ok: true } | { ok: false; error: SupplierErrorKey; fields: SupplierField[] };

export async function sendEnquiry(values: Readonly<Record<string, unknown>>, trap: string, token: () => Promise<string | null>): Promise<SendResult> {
  try {
    const res = await fetchWithTurnstile(SUPPLIER_PATH, {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ...values, [SUPPLIER_TRAP]: trap }),
    }, token);
    const body = (await res.json().catch(() => null)) as { ok?: unknown; error?: unknown; fields?: unknown } | null;
    if (res.ok && body?.ok === true) return { ok: true };
    if (res.status === 422 && Array.isArray(body?.fields)) {
      const named: readonly unknown[] = body.fields;
      return { ok: false, error: 'summary', fields: SUPPLIER_FIELDS.filter((f) => named.includes(f)) };
    }
    const code = typeof body?.error === 'string' ? body.error : '';
    return { ok: false, error: (Object.prototype.hasOwnProperty.call(MESSAGES, code) ? MESSAGES[code] : undefined) ?? 'unavailable', fields: [] };
  } catch {
    return { ok: false, error: 'unavailable', fields: [] };
  }
}

export { SUPPLIER_ACTION };
