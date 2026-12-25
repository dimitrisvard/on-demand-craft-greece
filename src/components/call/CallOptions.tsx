// "Call us now" (roadmap WP 5.2): who answers, the number, and, when offered, a call from the browser. Shown in the panel of
// the header (HeaderCall.tsx) and on the contact page while the flag site.call_button is on.
//
// Rules
//   - Who answers stands before each way to call.
//   - The button of the browser call says "agree": what it starts, and who receives what, is the text directly above it.
//     Nothing is requested before the click (src/lib/browserCall.ts).
//   - No opening hours and no waiting time are claimed.
import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Mic, Phone, PhoneOff } from 'lucide-react';
import { useLanguage } from '@/contexts/LanguageContext';
import { canCall, hangUp, isRunning, startCall, useBrowserCall, type CallState } from '@/lib/browserCall';
import type { CallOffer } from '../../../workers/shared/src/business/call-button';

/** Key and English text; idle says nothing. */
const STATUS: Readonly<Record<Exclude<CallState, 'idle'>, [string, string]>> = {
  microphone: ['mh_call_st_microphone', 'Please allow the microphone.'],
  connecting: ['mh_call_st_connecting', 'Connecting…'],
  live: ['mh_call_st_live', 'You are connected. Please speak.'],
  ended: ['mh_call_st_ended', 'The call has ended.'],
  denied: ['mh_call_err_denied', 'The microphone is blocked. Please call the number instead.'],
  missing: ['mh_call_err_missing', 'No microphone was found. Please call the number instead.'],
  busy: ['mh_call_err_busy', 'You are already in a call.'],
  limit: ['mh_call_err_limit', 'You have used up today’s calls from the browser. Please call the number instead.'],
  failed: ['mh_call_err_failed', 'The call could not be connected. Please call the number instead.'],
};
const isError = (s: CallState): boolean => !isRunning(s) && s !== 'idle' && s !== 'ended';
const BUTTON = 'inline-flex w-full items-center justify-center gap-2 min-h-[48px] px-5 rounded-[8px] font-semibold text-[16px] cursor-pointer no-underline transition-colors duration-200';

/** Once per page, in the header. While a call from the browser runs: a bar over the page, below the header, so that scrolling,
 *  another page or a closed panel never hide "Hang up"; `hidden` while the panel shows it. And the one place that tells a
 *  screen reader every state. */
export function CallBar({ hidden }: { hidden: boolean }) {
  const { t } = useTranslation();
  const state = useBrowserCall();
  const text = state === 'idle' ? '' : t(...STATUS[state]);
  return createPortal(
    <div className="mh">
      <p role="status" className="sr-only">{text}</p>
      {isRunning(state) && !hidden && (
        <div data-testid="call-bar" className="fixed z-[10001] right-4 top-[124px] flex items-center gap-4 max-w-[calc(100vw-2rem)] pl-5 pr-2 py-2 rounded-[14px] bg-white text-[15px] text-mh-graphite border border-mh-rule shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)]">
          <span>{text}</span>
          <button type="button" onClick={hangUp} className="inline-flex shrink-0 items-center gap-2 min-h-[44px] px-4 rounded-[8px] font-semibold cursor-pointer bg-[#B42318] text-white border-0 hover:bg-[#912018]">
            <PhoneOff className="w-4 h-4" aria-hidden="true" />{t('mh_call_hang_up', 'Hang up')}
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

function BrowserCall() {
  const { t } = useTranslation();
  const { currentLanguage } = useLanguage();
  const state = useBrowserCall();
  const check = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const running = isRunning(state);
  const was = useRef(running);
  const note = useId();
  // One button stands in for the other: the keyboard focus stays on it.
  const hadFocus = useRef(false);
  useEffect(() => {
    if (was.current !== running && hadFocus.current) button.current?.focus();
    was.current = running;
  }, [running]);
  const act = (work: () => void) => () => { hadFocus.current = true; work(); };

  return (
    <div className="mt-5 pt-5 border-t border-mh-rule">
      <p className="m-0 font-semibold text-mh-graphite">{t('mh_call_browser_title', 'Call from this browser')}</p>
      <p className="m-0 mt-1">{t('mh_call_assistant', 'Our AI assistant answers, not a person.')} {t('mh_call_languages', 'It speaks English, German, Italian and Greek.')}</p>
      <p id={note} className="m-0 mt-2 text-[14px] leading-[21px] text-mh-muted">{t('mh_call_consent', 'The call runs through Twilio, a telephone service from the USA, which receives your voice and your IP address. Before that, Cloudflare checks that you are not a robot. Nothing is sent until you agree; your browser then asks for the microphone.')}</p>
      <div ref={check} />
      {running ? (
        <button ref={button} key="hang-up" type="button" onClick={act(hangUp)} className={`${BUTTON} mt-3 bg-[#B42318] text-white border-0 hover:bg-[#912018]`}>
          <PhoneOff className="w-[18px] h-[18px]" aria-hidden="true" />{t('mh_call_hang_up', 'Hang up')}
        </button>
      ) : (
        <button ref={button} key="start" type="button" aria-describedby={note} onClick={act(() => { if (check.current) void startCall(currentLanguage, check.current); })} className={`${BUTTON} mt-3 bg-white text-mh-graphite border border-mh-rule-strong hover:border-mh-graphite`}>
          <Mic className="w-[18px] h-[18px]" aria-hidden="true" />{t('mh_call_start', 'Agree and call')}
        </button>
      )}
      {/* Its place is kept, so nothing moves; read out by CallBar. */}
      <p data-testid="call-state" className={`m-0 min-h-[24px] mt-2 ${isError(state) ? 'text-[#B42318]' : 'text-mh-graphite'}`}>{state === 'idle' ? '' : t(...STATUS[state])}</p>
    </div>
  );
}

export function CallOptions({ offer, className = '' }: { offer: CallOffer; className?: string }) {
  const { t } = useTranslation();
  return (
    <div className={`text-[15px] leading-6 text-mh-slate ${className}`} data-testid="call-options">
      <p className="m-0 text-[17px] font-bold text-mh-graphite">{t('mh_call_now', 'Call us now')}</p>
      <p className="m-0 mt-1">{offer.answers === 'assistant' ? t('mh_call_assistant', 'Our AI assistant answers, not a person.') : t('mh_call_person', 'A person from our team answers.')}</p>
      <a href={`tel:${offer.number}`} className={`${BUTTON} mt-3 bg-mh-teal !text-white hover:opacity-90`}>
        <Phone className="w-[18px] h-[18px]" aria-hidden="true" /><span className="mh-mono">{offer.display}</span>
      </a>
      {offer.browser && canCall() && <BrowserCall />}
    </div>
  );
}
