// The page "Part no longer available?" in React (roadmap WP 10.7): texts of one language (a lazy chunk each), whether the
// page itself says that it is live (meta mh-replacement-parts, the Worker's toolsHead), and the request.
// The answers are checked on the server: workers/shared/src/business/replacement-part.ts, create_public_rfq.
import { useEffect, useState } from 'react';
import type { ErrorKey, ReplacementText } from '../../middleware/replacement-parts/types';
import type { SafetyAnswer, Urgency } from '../../workers/shared/src/business/replacement-part';
import { acceptedNda } from '@/components/quote-form/ndaVisit';
import { supabase } from '@/integrations/supabase/client';
import { firstVisit } from './attribution';
import { SecurityCheckError } from '@/components/security/SecurityCheck';
import { TURNSTILE_HEADER } from '@/utils/turnstile';

export const replacementOnPage = (): boolean => typeof document !== 'undefined' && document.querySelector('meta[name="mh-replacement-parts"]') !== null;

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/replacement-parts/i18n/*.json');
const texts = new Map<string, ReplacementText>();
const fileOf = (lang: string): string => `../../middleware/replacement-parts/i18n/${lang}.json`;

async function loadText(lang: string): Promise<ReplacementText> {
  const hit = texts.get(lang);
  if (hit) return hit;
  const text = (await (loaders[fileOf(lang)] ?? loaders[fileOf('en')])()).default as ReplacementText;
  texts.set(lang, text);
  return text;
}

/** null while the language file loads, and for `lang` null (nothing is loaded then). */
export function useReplacementText(lang: string | null): ReplacementText | null {
  const [text, setText] = useState<ReplacementText | null>(() => (lang ? texts.get(lang) ?? null : null));
  useEffect(() => {
    let live = true;
    setText(lang ? texts.get(lang) ?? null : null);
    if (lang) loadText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  return text;
}

export interface ReplacementAnswers {
  email: string;
  safety: SafetyAnswer;
  machine: string;
  note: string;
  quantity: number | null;
  urgency: Urgency | null;
  can_post: boolean | null;
  /** Names of the files that follow. */
  files: string[];
}

type Result = { rfqId: string; rfqNumber: string; partId: string } | { error: ErrorKey };

/** Creates the request; `token` reads a fresh sign of the visitor check, or null. Only called with the box ticked. */
export async function sendReplacement(lang: string, a: ReplacementAnswers, token: () => Promise<string | null>): Promise<Result> {
  const { email, ...answers } = a;
  const partId = crypto.randomUUID();
  const nda = acceptedNda();
  const payload = {
    contact_email: email,
    language: lang,
    attribution: firstVisit(),
    replacement: { part_id: partId, rights: true, ...answers },
    ...(nda ? { nda_acceptance: nda.id } : {}),
  };
  type Answer = { data: unknown; error: { code?: string } | null };
  const send = async (value: string | null): Promise<Answer> => {
    // The generated types do not know the function's argument.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = (supabase as any).rpc('create_public_rfq', { p_payload: payload });
    return value ? call.setHeader(TURNSTILE_HEADER, value) : call;
  };
  try {
    const first = await token();
    let { data, error } = await send(first);
    // A refused check stored nothing: once more with a fresh token.
    if (error?.code === 'PT403' && first) {
      const fresh = await token();
      if (fresh) ({ data, error } = await send(fresh));
    }
    if (error) return { error: error.code === 'PGRST429' ? 'rate_limited' : error.code === 'PT403' || error.code === 'PT503' ? 'security' : 'failed' };
    const row = (Array.isArray(data) ? data[0] : data) as { id?: string; rfq_number?: string } | null;
    return row?.id && row.rfq_number ? { rfqId: row.id, rfqNumber: row.rfq_number, partId } : { error: 'failed' };
  } catch (e) {
    // No token: nothing was sent, and the box itself says what to do.
    return { error: e instanceof SecurityCheckError ? 'security' : 'failed' };
  }
}
