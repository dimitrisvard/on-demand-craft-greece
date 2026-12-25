// The call button of the website (roadmap WP 5.2): what the flag site.call_button means. Pure; read by microns-site (page
// head and /api/call) and by microns-ops (token and webhook), so that all three decide alike.
//
//   callOffer(button, voice)   what a visitor is offered, or null: nothing is shown
//   callLimits(value)          limits of the calls from a browser; a missing value is the default, never "no limit"
//   phoneNumber(v)             a number as "+302100000000", or null
//   pageLanguage(v)            the language of the page a browser call came from, or null when it is not one of ours
//
// Rules
//   - The number is the one a person entered in the switch. There is no default and no other source.
//   - Who answers is always known and always said. The number of the telephone assistant is answered by the assistant,
//     whatever was chosen; while the assistant is off, nothing is offered that only the assistant could answer.
//   - A call from the browser is always answered by the assistant, so it needs the flag agent.voice.

import { VOICE_OPENING } from '../flags/registry';

export const CALL_FLAG = 'site.call_button' as const;
export const CALL_PATH = '/api/call';
/** Entry of the list `ways` of the flag. */
export const BROWSER_WAY = 'browser';

type Value = Readonly<Record<string, unknown>>;
export interface FlagState { enabled: boolean; value: Value }

export interface CallOffer {
  /** E.164, for the tel: link. */
  number: string;
  /** As entered. */
  display: string;
  /** Who answers the number. */
  answers: 'person' | 'assistant';
  /** A call from the browser is offered as well; the assistant answers it. */
  browser: boolean;
}

/** Spaces and brackets of a number typed by a person are ignored. "(0)" is no number: most countries leave that zero out
 *  when called from abroad, Italy dials it, so the person has to say which. "+266696687" is "anonymous" on a keypad: networks send
 *  it for a hidden number. */
export function phoneNumber(v: unknown): string | null {
  const n = typeof v === 'string' && !/\(\s*0\s*\)/.test(v) ? v.replace(/[\s()/.-]/g, '') : '';
  return /^\+[1-9]\d{6,14}$/.test(n) && n !== '+266696687' ? n : null;
}

/** The assistant answers calls (the same conditions as in microns-ops, src/phone/handler.ts). */
const assistantReady = (voice: FlagState): boolean => voice.enabled && phoneNumber(voice.value.number) !== null && voice.value.opening_text === VOICE_OPENING;

/** The switch offers calls from the browser. */
export const browserCallsOn = (button: FlagState): boolean => button.enabled && Array.isArray(button.value.ways) && button.value.ways.includes(BROWSER_WAY);

export function callOffer(button: FlagState, voice: FlagState): CallOffer | null {
  const number = phoneNumber(button.value.number);
  const chosen = button.value.answered_by;
  if (!button.enabled || number === null || (chosen !== 'person' && chosen !== 'assistant')) return null;
  const answers = number === phoneNumber(voice.value.number) ? 'assistant' : chosen;
  const ready = assistantReady(voice);
  if (answers === 'assistant' && !ready) return null;
  return { number, display: (button.value.number as string).trim(), answers, browser: ready && browserCallsOn(button) };
}

/** Technical limits against abuse and cost, not business figures. The seed row carries them. */
export const CALL_LIMIT_DEFAULTS = { per_visitor: 5, per_day: 30 } as const;
export interface CallLimits { per_visitor: number; per_day: number }

const between = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1000 ? v : fallback);
export const callLimits = (value: Value): CallLimits => ({
  per_visitor: between(value.max_calls_per_visitor_per_day, CALL_LIMIT_DEFAULTS.per_visitor),
  per_day: between(value.max_browser_calls_per_day, CALL_LIMIT_DEFAULTS.per_day),
});

/** The languages of the website (middleware/types.ts LANGUAGES; a test compares them). */
export const PAGE_LANGS = ['en', 'de', 'fr', 'es', 'it', 'nl', 'pl', 'pt', 'sv', 'da', 'fi', 'nb', 'hu', 'cs'] as const;
export const pageLanguage = (v: unknown): (typeof PAGE_LANGS)[number] | null => PAGE_LANGS.find((l) => l === v) ?? null;
