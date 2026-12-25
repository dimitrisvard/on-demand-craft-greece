// The course of a telephone call (roadmap WP 5.1). Pure: an input and the state give the next state and a list of
// effects; src/do/phone-call.ts carries them out in their order and reports their results as new inputs.
//
//   newCall(lang)            state before the first word
//   next(state, input)       -> { state, effects }
//   factsOf(state)           what the row, the notes and the messages say about a finished call
//   askedQuestions(summary)  the questions out of the summary factsOf() wrote (topics of articles, WP 7.1)
//
// Steps: consent -> talk -> (name -> company -> part -> quantity -> email -> confirm) -> talk ... -> over
//
// Rules
//   - The effect 'record' exists in one place: after a clear yes to the question for permission (understand.ts yesNo).
//     No answer, an unclear one or silence: no recording, and the question is asked at most twice.
//   - The answers to the fixed questions are kept as text. No model reads them and nothing is done with them, except
//     the e-mail address: it gets one mail after the caller has heard it letter by letter and said yes.
//   - The only thing a model sees is a question of the step 'talk' (effect 'ask'). What it answers changes no state.
//     It gets the caller's whole sentence: addresses and telephone numbers that a program recognises are replaced, but a
//     name or a company said inside a question is sent. The answers to the fixed questions are not.
//   - Language: the call starts in the language of the country of the number (number.ts). In the steps consent and talk
//     it changes when the caller names a language, presses its key, or speaks another of the four languages as far as
//     the speech recognition can tell. In the other steps it stays: a foreign name is no change of language.
//   - Every step ends: silence twice, three misunderstood addresses, the longest time or a goodbye.

import type { HistoryMessage } from '../chat/prompt';
import { cleanMessage, redact } from '../chat/redact';
import type { PhoneLang } from './number';
import { PHONE_LANG_NAMES } from './number';
import { OTHER_LANGUAGE, PHONE_TEXTS, type PhoneText } from './texts';
import { emailFromPieces, emailFromSpeech, heardLanguage, intentOf, isRefusal, isSkip, LANG_KEYS, languageWish, maskSpokenEmail, spelled, yesNo } from './understand';

export type Step = 'consent' | 'talk' | 'name' | 'company' | 'part' | 'quantity' | 'email' | 'confirm' | 'over';
type Detail = 'name' | 'company' | 'part' | 'quantity';
export type Consent = 'yes' | 'no' | 'unclear';
export type LinkState = 'sent' | 'not_sent';
/** Why a call ended (phone_calls.reason). */
export type EndReason = 'goodbye' | 'silence' | 'longest_time' | 'hung_up' | 'assistant_failed' | 'session_failed' | 'not_connected' | 'hour_limit' | 'not_available' | 'lost';

export interface Line { who: 'caller' | 'assistant'; text: string }

export interface CallState {
  step: Step;
  lang: PhoneLang;
  consent: Consent | null;
  /** The recording runs. */
  recording: boolean;
  asked_consent: number;
  details: Partial<Record<Detail, string>>;
  /** Dictated, not confirmed. */
  heard_email: string | null;
  /** Pieces of an address that is still being dictated, one per line. */
  spelling: string;
  email_tries: number;
  email: string | null;
  link: LinkState | null;
  silences: number;
  questions: string[];
  /** Same order as questions. */
  answers: string[];
  /** The assistant could not do its work at least once. */
  failed: boolean;
  ended: EndReason | null;
  lines: Line[];
}

export type Input =
  | { type: 'start' }
  | { type: 'said'; text: string; lang?: unknown }
  | { type: 'key'; digit: string }
  | { type: 'silence' }
  | { type: 'longest_time' }
  | { type: 'recording'; ok: boolean }
  /** interrupted: the caller spoke while the answer was read out and has already said what comes next. */
  | { type: 'answered'; failed: boolean; interrupted?: true }
  | { type: 'link'; state: LinkState };

export type Effect =
  | { do: 'say'; text: string; lang: PhoneLang; keep?: true }
  | { do: 'language'; lang: PhoneLang }
  | { do: 'record' }
  | { do: 'delete_recording' }
  | { do: 'ask'; question: string; history: HistoryMessage[] }
  | { do: 'mail'; email: string }
  | { do: 'end' };

/** Questions a model answers in one call. */
export const MAX_QUESTIONS = 8;
const MAX_EMAIL_TRIES = 3;
export const DETAIL_CHARS = 200;
const QUESTION_CHARS = 800;
const MAX_LINES = 400;
const NEXT: Readonly<Record<Detail, Step>> = { name: 'company', company: 'part', part: 'quantity', quantity: 'email' };
const isDetail = (s: Step): s is Detail => s in NEXT;
const EMAIL_MARK = '[e-mail address]';

export const newCall = (lang: PhoneLang): CallState => ({
  step: 'consent', lang, consent: null, recording: false, asked_consent: 0, details: {}, heard_email: null, spelling: '', email_tries: 0, email: null, link: null,
  silences: 0, questions: [], answers: [], failed: false, ended: null, lines: [],
});

/** One line of text without control characters; code points, so no character is cut in half. */
const oneLine = (text: string, max: number): string => [...cleanMessage(text).replace(/\s+/g, ' ')].slice(0, max).join('').trim();

/** What the notes, the row and the model may see of a sentence. */
const shown = (text: string, max: number): string => maskSpokenEmail(redact(oneLine(text, max)).text);

export function next(before: CallState, input: Input): { state: CallState; effects: Effect[] } {
  const s: CallState = structuredClone(before);
  const effects: Effect[] = [];
  const note = (who: Line['who'], text: string): void => {
    if (s.lines.length < MAX_LINES) s.lines.push({ who, text });
  };
  const texts = (key: PhoneText): string => PHONE_TEXTS[s.lang][key];
  /** keep: the caller cannot interrupt it. */
  const speak = (text: string, o: { noted?: string; keep?: true; lang?: PhoneLang } = {}): void => {
    effects.push({ do: 'say', text, lang: o.lang ?? s.lang, ...(o.keep ? { keep: true as const } : {}) });
    note('assistant', o.noted ?? text);
  };
  const say = (...keys: PhoneText[]): void => speak(keys.map(texts).join(' '));
  const end = (reason: EndReason, key: PhoneText): void => {
    say(key);
    s.step = 'over';
    s.ended = reason;
    effects.push({ do: 'end' });
  };
  const opening = (): void => {
    s.asked_consent++;
    speak(texts('opening'), { keep: true });
    if (s.lang === 'el') speak(OTHER_LANGUAGE, { lang: 'en' });
  };
  const switchTo = (lang: PhoneLang): void => {
    s.lang = lang;
    effects.push({ do: 'language', lang });
  };
  const withoutRecording = (consent: Consent): void => {
    s.consent = consent;
    s.step = 'talk';
    say('consent_no', 'help');
  };
  const stopRecording = (): void => {
    s.consent = 'no';
    const ran = s.recording;
    s.recording = false;
    // Also when it does not seem to run: a recording that was just started is then deleted by its id.
    effects.push({ do: 'delete_recording' });
    say(ran ? 'recording_deleted' : 'consent_no');
  };
  const giveUpEmail = (): void => {
    s.step = 'talk';
    s.spelling = '';
    s.heard_email = null;
    say('email_give_up', 'more');
  };
  const retryEmail = (): void => {
    s.email_tries++;
    s.spelling = '';
    s.heard_email = null;
    if (s.email_tries >= MAX_EMAIL_TRIES) return giveUpEmail();
    s.step = 'email';
    say('email_retry');
  };
  const readBack = (email: string): void => {
    s.heard_email = email;
    s.spelling = '';
    s.step = 'confirm';
    speak(texts('email_read').replace('{letters}', () => spelled(email, s.lang)), { noted: texts('email_read').replace('{letters}', EMAIL_MARK) });
  };

  const startQuote = (): void => {
    if (s.link !== null) return say(s.link === 'sent' ? 'link_sent' : 'link_not_sent', 'more');
    const first = (['name', 'company', 'part', 'quantity'] as const).find((d) => s.details[d] === undefined);
    s.step = first ?? 'email';
    say(`ask_${first ?? 'email'}`);
  };

  const heardConsent = (text: string): void => {
    const answer = yesNo(text);
    if (answer === 'yes') {
      s.consent = 'yes';
      s.step = 'talk';
      effects.push({ do: 'record' });
      return;
    }
    if (answer === 'no' || intentOf(text) === 'stop_recording') return withoutRecording('no');
    if (s.asked_consent >= 2) return withoutRecording('unclear');
    s.asked_consent++;
    say('consent_again');
  };

  const heardTalk = (text: string): void => {
    const intent = intentOf(text);
    if (intent === 'goodbye' || isRefusal(text)) return end('goodbye', 'goodbye');
    if (intent === 'person') return say('person');
    if (intent === 'quote') return startQuote();
    if (yesNo(text) === 'yes') return say('help');
    if (s.questions.length >= MAX_QUESTIONS) return say('question_limit');
    const question = shown(text, QUESTION_CHARS);
    // Questions and answers only, never the details of a quote request.
    const history = s.questions.flatMap((q, i): HistoryMessage[] => [{ role: 'user', content: q }, ...(s.answers[i] ? [{ role: 'assistant' as const, content: s.answers[i] }] : [])]).slice(-8);
    s.questions.push(question);
    say('moment');
    effects.push({ do: 'ask', question, history });
  };

  const heard = (text: string, tag: unknown): void => {
    s.silences = 0;
    // What is dictated as an address is not noted: the confirmed address is on the row.
    note('caller', s.step === 'email' || s.step === 'confirm' ? (yesNo(text, { right: true }) ? oneLine(text, 60) : EMAIL_MARK) : shown(text, QUESTION_CHARS));
    if (s.step === 'consent' || s.step === 'talk') {
      const wish = languageWish(text);
      const lang = wish ?? heardLanguage(text, tag, s.lang);
      if (lang && lang !== s.lang) {
        switchTo(lang);
        // The caller must have understood the question: it is asked again, unless this was a clear answer.
        if (s.step === 'consent' && (wish || yesNo(text) === null)) return opening();
        if (wish) return say('help');
      }
    }
    if (s.step === 'consent') return heardConsent(text);
    const intent = intentOf(text);
    if (intent === 'stop_recording') return stopRecording();
    if (s.step === 'talk') return heardTalk(text);
    if (isDetail(s.step)) {
      const skip = isSkip(text);
      if (!skip && intent === 'goodbye') return end('goodbye', 'goodbye');
      s.details[s.step] = skip ? '' : shown(text, DETAIL_CHARS);
      s.step = NEXT[s.step];
      return say(`ask_${s.step as Exclude<Detail, 'name'> | 'email'}`);
    }
    if (s.step === 'email') {
      // Spelling has pauses: the pieces are put together, and nothing is said until the address is whole or silence.
      // An address comes first: "no" may be the beginning of one.
      const email = emailFromPieces(s.spelling, text);
      if (email) return readBack(email);
      if (intent === 'goodbye') return end('goodbye', 'goodbye');
      if (s.spelling === '' && (isSkip(text) || yesNo(text) === 'no')) return giveUpEmail();
      s.spelling = `${s.spelling}\n${oneLine(text, 400)}`.trim().slice(-400);
      return;
    }
    if (s.step === 'confirm') {
      const answer = yesNo(text, { right: true });
      if (answer === 'yes' && s.heard_email) {
        s.email = s.heard_email;
        s.heard_email = null;
        s.step = 'talk';
        effects.push({ do: 'mail', email: s.email });
        return;
      }
      if (answer === 'no') return retryEmail();
      const corrected = emailFromSpeech(text);
      s.email_tries++;
      if (s.email_tries >= MAX_EMAIL_TRIES) return giveUpEmail();
      if (corrected) return readBack(corrected);
      say('email_confirm');
    }
  };

  const silent = (): void => {
    if (s.step === 'email' && s.spelling !== '') return retryEmail();
    s.silences++;
    if (s.silences >= 2) return end('silence', 'goodbye_silence');
    if (s.step === 'consent') {
      s.asked_consent++;
      return say('still_there', 'consent_again');
    }
    say('still_there');
  };

  if (s.step !== 'over') {
    switch (input.type) {
      case 'start': opening(); break;
      case 'said': if (cleanMessage(input.text) !== '') heard(input.text, input.lang); break;
      case 'key': {
        s.silences = 0;
        const lang = LANG_KEYS[input.digit];
        if (lang && (s.step === 'consent' || s.step === 'talk')) {
          if (lang !== s.lang) switchTo(lang);
          if (s.step === 'consent') opening();
          else say('help');
        }
        break;
      }
      case 'silence': silent(); break;
      case 'longest_time': end('longest_time', 'goodbye_length'); break;
      case 'recording':
        s.recording = input.ok;
        // The caller hears that nothing is recorded, so from now on nothing may be kept.
        if (!input.ok) s.consent = 'no';
        say(input.ok ? 'consent_yes' : 'recording_failed', 'help');
        break;
      case 'answered':
        if (input.failed) s.failed = true;
        if (!input.interrupted) say(s.questions.length >= MAX_QUESTIONS ? 'question_limit' : 'more');
        break;
      case 'link':
        s.link = input.state;
        say(input.state === 'sent' ? 'link_sent' : 'link_not_sent', 'more');
        break;
    }
  }
  return { state: s, effects };
}

/** The answer to the last question, which was spoken while it came in. */
export const withAnswer = (s: CallState, text: string): CallState => ({
  ...s, answers: [...s.answers, text], lines: text === '' || s.lines.length >= MAX_LINES ? s.lines : [...s.lines, { who: 'assistant', text }],
});

export interface CallFacts {
  /** done: somebody was served; missed: nobody was, or not fully. Both are announced at once. */
  state: 'done' | 'missed';
  reason: EndReason;
  summary: string;
  transcript: string;
}

export function factsOf(s: CallState): CallFacts {
  const given = (Object.entries(s.details) as Array<[Detail, string]>).filter(([, v]) => v !== '');
  const served = s.questions.length > 0 || given.length > 0 || s.email !== null;
  const reason: EndReason = s.failed ? 'assistant_failed' : (s.ended ?? 'hung_up');
  const parts = [
    s.questions.length > 0 ? `Asked (${s.questions.length}): ${s.questions.map((q) => `"${q}"`).join(' ')}` : 'Asked no question.',
    given.length > 0 ? `Wants a quote. ${given.map(([k, v]) => `${k[0].toUpperCase()}${k.slice(1)}: ${v}`).join('. ')}.` : s.email ? 'Wants a quote.' : '',
    s.link === 'sent' ? 'Got the upload link by e-mail.' : s.link === 'not_sent' ? 'The upload link could not be sent.' : '',
    s.failed ? 'The assistant could not answer everything.' : '',
  ];
  return {
    state: served && !s.failed ? 'done' : 'missed',
    reason,
    summary: [...parts.filter(Boolean).join(' ')].slice(0, 2_000).join(''),
    transcript: [`Language: ${PHONE_LANG_NAMES[s.lang]}`, `Recording: ${s.consent ?? 'no answer'}`, '', ...s.lines.map((l) => `${l.who === 'caller' ? 'Caller' : 'Assistant'}: ${l.text}`)].join('\n'),
  };
}

/** The first n quoted parts, n as the summary itself says: what follows them are details of the caller. */
export function askedQuestions(summary: string): string[] {
  const n = Number(/^Asked \((\d+)\): "/.exec(summary)?.[1] ?? 0);
  return [...summary.matchAll(/"([^"]*)"/g)].slice(0, n).map((m) => m[1].trim()).filter(Boolean);
}
