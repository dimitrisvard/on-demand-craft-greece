// The page for design offices in React (roadmap WP 10.8): texts of one language (a lazy chunk each), whether the page itself
// says that it is live (meta mh-design-offices, the Worker's toolsHead), and the request.
// Fields and checks: workers/shared/src/business/design-office.ts.
import { useEffect, useState } from 'react';
import { DESIGN_OFFICE_ACTION, DESIGN_OFFICE_PATH, OFFICE_FIELDS, OFFICE_TRAP, type OfficeField } from '../../workers/shared/src/business/design-office';
import type { DesignOfficesText, OfficeErrorKey } from '../../middleware/design-offices/types';
import { fetchWithTurnstile } from '@/utils/turnstile';

/** True only on the site's own pages while the switch is on. */
export const designOfficesOnPage = (): boolean => typeof document !== 'undefined' && document.querySelector('meta[name="mh-design-offices"]') !== null;

// ---- texts ----

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/design-offices/i18n/*.json');
const texts = new Map<string, DesignOfficesText>();
const fileOf = (lang: string): string => `../../middleware/design-offices/i18n/${lang}.json`;

async function loadText(lang: string): Promise<DesignOfficesText> {
  const hit = texts.get(lang);
  if (hit) return hit;
  const text = (await (loaders[fileOf(lang)] ?? loaders[fileOf('en')])()).default as DesignOfficesText;
  texts.set(lang, text);
  return text;
}

/** null while the language file loads, and for `lang` null (nothing is loaded then). */
export function useDesignOfficesText(lang: string | null): DesignOfficesText | null {
  const [text, setText] = useState<DesignOfficesText | null>(() => (lang ? texts.get(lang) ?? null : null));
  useEffect(() => {
    let live = true;
    setText(lang ? texts.get(lang) ?? null : null);
    if (lang) loadText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  return text;
}

// ---- request ----

/** The message for a wrong field. */
export const fieldError = (field: OfficeField): OfficeErrorKey => (field === 'message' ? 'too_long' : field);

const MESSAGES: Readonly<Record<string, OfficeErrorKey>> = {
  turnstile_failed: 'security', turnstile_unavailable: 'security', visitor_limit: 'visitor_limit', day_limit: 'day_limit', rate_limited: 'rate_limited',
  payload_too_large: 'too_long',
};

export type SendResult = { ok: true } | { ok: false; error: OfficeErrorKey; fields: OfficeField[] };

export async function sendApplication(values: Readonly<Record<string, unknown>>, trap: string, token: () => Promise<string | null>): Promise<SendResult> {
  try {
    const res = await fetchWithTurnstile(DESIGN_OFFICE_PATH, {
      method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ ...values, [OFFICE_TRAP]: trap }),
    }, token);
    const body = (await res.json().catch(() => null)) as { ok?: unknown; error?: unknown; fields?: unknown } | null;
    if (res.ok && body?.ok === true) return { ok: true };
    if (res.status === 422 && Array.isArray(body?.fields)) {
      const named: readonly unknown[] = body.fields;
      return { ok: false, error: 'summary', fields: OFFICE_FIELDS.filter((f) => named.includes(f)) };
    }
    const code = typeof body?.error === 'string' ? body.error : '';
    return { ok: false, error: (Object.prototype.hasOwnProperty.call(MESSAGES, code) ? MESSAGES[code] : undefined) ?? 'unavailable', fields: [] };
  } catch {
    return { ok: false, error: 'unavailable', fields: [] };
  }
}

export { DESIGN_OFFICE_ACTION };
