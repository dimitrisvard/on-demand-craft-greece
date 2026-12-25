// The free drawing check in React (roadmap WP 10.1): texts of one language (a lazy chunk each), whether the page itself
// says that the check is live (meta mh-drawing-check, the Worker's toolsHead), and the two requests.
// Bodies and answers: workers/shared/src/business/drawing-check.ts.
import { useEffect, useState } from 'react';
import { CHECK_MAX_BYTES, type CheckAnswer, type CheckError, type CheckMailBody } from '../../workers/shared/src/business/drawing-check';
import type { DrawingCheckText, ErrorKey } from '../../middleware/drawing-check/types';
import { fetchWithTurnstile } from '@/utils/turnstile';
import { isPicture } from './pictures';

export const CHECK_URL = '/api/drawing-check';

export const drawingCheckOnPage = (): boolean => typeof document !== 'undefined' && document.querySelector('meta[name="mh-drawing-check"]') !== null;

// ---- texts ----

const loaders = import.meta.glob<{ default: unknown }>('../../middleware/drawing-check/i18n/*.json');
const texts = new Map<string, DrawingCheckText>();
const fileOf = (lang: string): string => `../../middleware/drawing-check/i18n/${lang}.json`;

async function loadText(lang: string): Promise<DrawingCheckText> {
  const hit = texts.get(lang);
  if (hit) return hit;
  const text = (await (loaders[fileOf(lang)] ?? loaders[fileOf('en')])()).default as DrawingCheckText;
  texts.set(lang, text);
  return text;
}

/** null while the language file loads, and for `lang` null (nothing is loaded then). */
export function useDrawingCheckText(lang: string | null): DrawingCheckText | null {
  const [text, setText] = useState<DrawingCheckText | null>(() => (lang ? texts.get(lang) ?? null : null));
  useEffect(() => {
    let live = true;
    setText(lang ? texts.get(lang) ?? null : null);
    if (lang) loadText(lang).then((loaded) => { if (live) setText(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [lang]);
  return text;
}

// ---- requests ----

const MESSAGE: Partial<Record<CheckError, ErrorKey>> = {
  payload_too_large: 'too_large', content_not_accepted: 'file_type', too_many_pages: 'too_many_pages', unreadable: 'unreadable', encrypted: 'encrypted',
  busy: 'busy', ip_limit: 'ip_limit', day_limit: 'cap', month_cap: 'cap', turnstile_failed: 'security', turnstile_unavailable: 'security',
  rate_limited: 'rate_limited', expired: 'expired',
};
/** The message for a refusal; whatever is not known reads as "not available". */
export const messageOf = (error: unknown): ErrorKey => (typeof error === 'string' && Object.prototype.hasOwnProperty.call(MESSAGE, error) ? MESSAGE[error as CheckError] : undefined) ?? 'unavailable';

/** The messages after which the quote form is offered as the way out. */
export const OFFER_FORM: ReadonlySet<ErrorKey> = new Set<ErrorKey>(['cap', 'ip_limit', 'unavailable', 'unreadable', 'too_many_pages', 'security']);

/** A photo is cleaned and made smaller as in the quote form; `error` before anything is sent. */
export async function preparedFile(chosen: File): Promise<{ file: File } | { error: ErrorKey }> {
  if (/\.pdf$/i.test(chosen.name)) return chosen.size > CHECK_MAX_BYTES ? { error: 'too_large' } : { file: chosen };
  if (!isPicture(chosen.name)) return { error: 'file_type' };
  const module = await import('./preparePicture').catch(() => null);
  const file = module ? await module.preparePicture(chosen).catch(() => null) : chosen;
  // HEIC is converted where the browser can; elsewhere nobody can read it.
  if (!file || /\.heic$/i.test(file.name)) return { error: 'file_type' };
  return file.size > CHECK_MAX_BYTES ? { error: 'too_large' } : { file };
}

/** The file as the quote form takes it: WebP is only on its list while another switch is on. */
export async function fileForForm(file: File): Promise<File> {
  if (!/\.webp$/i.test(file.name)) return file;
  const module = await import('./preparePicture').catch(() => null);
  return (await module?.asJpeg(file).catch(() => null)) ?? file;
}

type Token = () => Promise<string | null>;

function answerOf(body: unknown): CheckAnswer | null {
  const b = body as Partial<CheckAnswer> | null;
  const r = b?.result;
  return b?.v === 1 && typeof b.token === 'string' && typeof r === 'object' && r !== null && Array.isArray(r.read) && Array.isArray(r.missing) && Array.isArray(r.price) ? (b as CheckAnswer) : null;
}

export async function checkDrawing(file: File, lang: string, token: Token): Promise<CheckAnswer | { error: ErrorKey }> {
  try {
    const res = await fetchWithTurnstile(`${CHECK_URL}?lang=${encodeURIComponent(lang)}`, {
      method: 'POST', body: file, credentials: 'omit', headers: { 'Content-Type': 'application/octet-stream', Accept: 'application/json' },
    }, token);
    const body: unknown = await res.json().catch(() => null);
    return (res.ok ? answerOf(body) : null) ?? { error: messageOf((body as { error?: unknown } | null)?.error) };
  } catch {
    return { error: 'unavailable' };
  }
}

/** null = sent. */
export async function mailResult(mail: CheckMailBody, token: Token): Promise<ErrorKey | null> {
  try {
    const res = await fetchWithTurnstile(`${CHECK_URL}/mail`, {
      method: 'POST', body: JSON.stringify(mail), credentials: 'omit', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    }, token);
    if (res.ok) return null;
    const error = ((await res.json().catch(() => null)) as { error?: unknown } | null)?.error;
    if (error === 'invalid_request') return 'email';
    if (error === 'rate_limited') return res.headers.has('Retry-After') ? 'rate_limited' : 'mail_limited';
    return error === 'expired' || messageOf(error) === 'security' ? messageOf(error) : 'mail_failed';
  } catch {
    return 'mail_failed';
  }
}
