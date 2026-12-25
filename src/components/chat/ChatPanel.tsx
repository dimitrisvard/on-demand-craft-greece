// The box of the website assistant (roadmap WP 3.3), below an article and in the corner of other pages. Loaded with its
// texts by loadPanel(); nothing of it is in the bundle of a page without the assistant.
//
// Rules
//   - Before the visitor types: an AI answers, it can be wrong, do not enter personal data, link to the privacy text.
//   - Answers are text. No HTML and no markdown of the model is rendered; links come only from the fields the server
//     sends for them and stay on this site (chatApi.ts safePath).
//   - No layout shift: the conversation has a fixed height from the first question on and scrolls inside; everything
//     that arrives later appears in it.
//   - Screen reader: the conversation is a log that is read as it grows, sentence by sentence. Focus stays in the field.
//   - The contact step appears only when the visitor typed an address, and only with a consent text the owner has
//     chosen, in the language of the page (workers/shared/src/business/chat-contact.ts). Its box is never ticked for
//     the visitor.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { Link } from 'react-router-dom';
import TurnstileWidget, { type TurnstileWidgetHandle } from '@/components/security/TurnstileWidget';
import { legalPath } from '../../../middleware/legal';
import { chatContactText } from '../../../workers/shared/src/business/chat-contact';
import { sendContact } from './chatApi';
import { fill, type ChatTexts } from './texts';
import { useChat, type ChatEntry } from './useChat';

/** = MESSAGE_MAX_CHARS of workers/ops/src/chat/settings.ts. */
export const QUESTION_MAX = 800;

export interface ChatPanelProps {
  texts: ChatTexts;
  lang: string;
  /** Path of the page the visitor is on. */
  page: string;
  suggestions: readonly string[];
  /** Setting contact_text of the switch; undefined = no contact step. */
  contactText: unknown;
  /** The visitor started to use the box. */
  onUse: () => void;
  fieldRef?: RefObject<HTMLTextAreaElement>;
  /** Height of the conversation (a class). */
  logClass: string;
}

const LINK = 'mh-link underline underline-offset-2';

function Notice({ text, url, linkText }: { text: string; url: string | null; linkText: string }) {
  return (
    <p className="m-0">
      {text}{url && <> <Link to={url} className={LINK}>{linkText}</Link></>}
    </p>
  );
}

function Entry({ e, t }: { e: ChatEntry; t: ChatTexts }) {
  return (
    <div className="grid gap-3">
      <div className="ml-6 justify-self-end rounded-[10px] bg-mh-tint px-4 py-2.5">
        <span className="sr-only">{t.you}: </span>
        <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{e.question}</span>
      </div>
      <div className="grid gap-3 [overflow-wrap:anywhere]">
        <p className="m-0"><span className="sr-only">{t.assistant}: </span>{e.sentences.map((s, i) => <span key={i}>{s} </span>)}</p>
        {e.running && <p className="m-0 mh-small mh-muted">{t.working}</p>}
        {e.sources.length > 0 && (
          <div className="mh-small">
            <p className="m-0 font-bold text-mh-graphite">{t.sources}</p>
            <ul className="m-0 mt-1 grid list-none gap-1 p-0">
              {e.sources.map((s) => (
                <li key={s.n}>[{s.n}] <a href={s.url} target="_blank" rel="noopener" className={LINK}>{s.title}<span className="sr-only"> {t.new_tab}</span></a></li>
              ))}
            </ul>
          </div>
        )}
        {e.closing && <Notice text={e.closing.text} url={e.closing.url} linkText={t.quote_link} />}
        {e.notice && <Notice text={e.notice.text} url={e.notice.url} linkText={t.quote_link} />}
        {e.problem && <p className="m-0 font-semibold text-[#B42318]">{t[`problem_${e.problem}`]}</p>}
      </div>
    </div>
  );
}

function ContactStep({ t, session, consent }: { t: ChatTexts; session: string; consent: { version: string; text: string } }) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<'open' | 'sending' | 'sent' | 'email' | 'consent' | 'retry' | 'expired'>('open');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state === 'sending') return;
    const address = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setState('email');
    if (!agreed) return setState('consent');
    setState('sending');
    const r = await sendContact(session, { email: address, text: consent.version });
    setState(r === 'ok' ? 'sent' : r === 'expired' ? 'expired' : r === 'refused' ? 'email' : 'retry');
  };
  if (state === 'sent') return <p className="m-0 font-semibold text-mh-graphite">{t.contact_sent}</p>;
  const error = state === 'email' ? t.contact_error_email : state === 'consent' ? t.contact_error_consent : state === 'retry' ? t.problem_network : state === 'expired' ? t.contact_error_expired : null;
  return (
    <form onSubmit={submit} noValidate className="grid gap-3 rounded-[10px] border border-mh-rule bg-white p-4">
      <p className="m-0 font-bold text-mh-graphite">{t.contact_title}</p>
      <div>
        <label htmlFor={`${id}-mail`} className="mb-1 block mh-small font-semibold text-mh-graphite">{t.contact_email}</label>
        <input
          id={`${id}-mail`} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
          aria-invalid={state === 'email' || undefined} aria-describedby={error ? `${id}-error` : undefined}
          className="block min-h-[44px] w-full rounded-[8px] border border-mh-rule-strong bg-white px-3 text-[16px] text-mh-graphite focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mh-teal"
        />
      </div>
      <label className="flex min-h-[44px] cursor-pointer items-start gap-3 mh-small">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} aria-invalid={state === 'consent' || undefined} aria-describedby={error ? `${id}-error` : undefined} className="mt-0.5 h-5 w-5 shrink-0 accent-[#0369A1]" />
        <span>{consent.text}</span>
      </label>
      {error && <p id={`${id}-error`} role="alert" className="m-0 mh-small font-semibold text-[#B42318]">{error}</p>}
      <button type="submit" aria-disabled={state === 'sending'} className="mh-btn mh-btn-outline mh-btn-sm !min-h-[44px] justify-self-start">{t.contact_send}</button>
    </form>
  );
}

export default function ChatPanel({ texts: t, lang, page, suggestions, contactText, onUse, fieldRef, logClass }: ChatPanelProps) {
  const id = useId();
  const [text, setText] = useState('');
  const own = useRef<HTMLTextAreaElement>(null);
  const field = fieldRef ?? own;
  const log = useRef<HTMLDivElement>(null);
  const robot = useRef<TurnstileWidgetHandle>(null);
  const chat = useChat({
    lang,
    page,
    getToken: () => robot.current?.getToken() ?? Promise.resolve(null),
    onTokenUsed: () => robot.current?.reset(),
    onReturn: (q) => setText((now) => (now === '' ? q : now)),
  });
  const { entries, busy, closed } = chat;
  const consent = chat.contactAsked && chat.session ? chatContactText(contactText, lang) : null;

  // Follow the answer until its question stands at the top, so that its beginning stays readable. A visitor who scrolled
  // away is left alone until the next question.
  const following = useRef(true);
  const last = useRef<HTMLDivElement>(null);
  const offered = consent !== null;
  useEffect(() => {
    if (!log.current || !last.current || !following.current) return;
    const top = log.current.scrollTop + last.current.getBoundingClientRect().top - log.current.getBoundingClientRect().top;
    log.current.scrollTop = Math.min(log.current.scrollHeight, top - 16);
  }, [entries, offered]);

  const ask = (question: string): void => {
    const q = question.trim();
    if (q === '' || busy || [...q].length > QUESTION_MAX) return;
    following.current = true;
    onUse();
    chat.ask(q);
    setText('');
    field.current?.focus({ preventScroll: true });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    ask(text);
  };
  const tooLong = [...text.trim()].length > QUESTION_MAX;

  return (
    <div className="grid gap-4 text-[16px] leading-[1.5] text-mh-slate">
      <p id={`${id}-about`} className="m-0 mh-small">
        {t.about} <a href={legalPath(lang, 'privacy-policy')} target="_blank" rel="noopener" className={LINK}>{t.privacy}<span className="sr-only"> {t.new_tab}</span></a>
      </p>
      {entries.length > 0 && (
        <div
          ref={log} role="log" aria-label={t.log} tabIndex={0}
          onWheel={() => { following.current = false; }} onTouchMove={() => { following.current = false; }} onKeyDown={() => { following.current = false; }}
          className={`${logClass} overflow-y-auto overscroll-contain rounded-[10px] border border-mh-rule bg-white p-4 focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mh-teal`}
        >
          <div className="grid gap-6">
            {entries.map((e, i) => <div key={e.id} ref={i === entries.length - 1 ? last : undefined}><Entry e={e} t={t} /></div>)}
            {consent && <ContactStep t={t} session={chat.session!} consent={consent} />}
          </div>
        </div>
      )}
      {!closed && (
        <form onSubmit={(e) => { e.preventDefault(); ask(text); }} onFocus={onUse} className="grid gap-3">
          {entries.length === 0 && suggestions.length > 0 && (
            <ul aria-label={t.suggestions} className="m-0 grid list-none gap-2 p-0">
              {suggestions.map((q) => (
                <li key={q}>
                  <button type="button" onClick={() => ask(q)} className="min-h-[44px] w-full rounded-[10px] border border-mh-rule bg-white px-4 py-2 text-left font-semibold text-mh-teal transition-colors hover:border-mh-teal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mh-teal">{q}</button>
                </li>
              ))}
            </ul>
          )}
          <div>
            <label htmlFor={`${id}-q`} className="mb-1 block mh-small font-semibold text-mh-graphite">{t.label}</label>
            <textarea
              id={`${id}-q`} ref={field} rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} enterKeyHint="send"
              aria-describedby={`${id}-about${tooLong ? ` ${id}-long` : ''}`} aria-invalid={tooLong || undefined}
              className="block w-full resize-none rounded-[8px] border border-mh-rule-strong bg-white px-3 py-2.5 text-[16px] leading-[24px] text-mh-graphite focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mh-teal"
            />
            {tooLong && <p id={`${id}-long`} role="alert" className="m-0 mt-1 mh-small font-semibold text-[#B42318]">{fill(t.too_long, QUESTION_MAX)}</p>}
          </div>
          <TurnstileWidget ref={robot} action="chat" />
          <button type="submit" aria-disabled={busy || text.trim() === '' || tooLong} className="mh-btn mh-btn-action mh-btn-sm !min-h-[44px] justify-self-start aria-disabled:cursor-not-allowed aria-disabled:opacity-60">{t.send}</button>
        </form>
      )}
    </div>
  );
}
