import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import TurnstileWidget, { type TurnstileWidgetHandle } from './TurnstileWidget';
import type { TurnstileAction } from '@/utils/turnstile';

// The security check of a form whose server refuses a request without a token (quote.turnstile_enforce), with the
// sentence that says what to do when it is not passed (QA report of 28 Dec 2026, P0-3).
//
// Rules:
// - The check loads and is visible as soon as this is on the page, so it is normally done before "Send" is pressed.
// - Without a token nothing is sent: getToken() throws SecurityCheckError and the sentence stays next to the box.
//   The server's check is unchanged; this only spares the visitor a request that would be refused.
// - A build without a site key has no check here: getToken() is null and the server decides, as before.

/** How long a check may run after "Send" before the visitor is told to look at the box. */
export const TICK_HINT_MS = 2000;

export type SecurityProblem = 'tick' | 'blocked' | 'refused';

export class SecurityCheckError extends Error {
  constructor(readonly problem: SecurityProblem) {
    super(`security check: ${problem}`);
    this.name = 'SecurityCheckError';
  }
}

export interface SecurityCheckHandle {
  /** A fresh token; null only when this build has no check. Throws SecurityCheckError when there is none to send. */
  getToken(): Promise<string | null>;
  /** The server refused the token: says so next to the box. */
  refused(): void;
  /** Starts a new check; call after every attempt to send. */
  reset(): void;
}

export const SecurityCheck = forwardRef<SecurityCheckHandle, { action: TurnstileAction }>(({ action }, ref) => {
  const { t } = useTranslation();
  const widget = useRef<TurnstileWidgetHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<SecurityProblem | null>(null);

  const show = (p: SecurityProblem) => {
    setProblem(p);
    setTimeout(() => box.current?.scrollIntoView?.({ block: 'center' }), 0);
  };

  useImperativeHandle(ref, () => ({
    async getToken() {
      const w = widget.current;
      if (!w?.enabled) return null;
      setProblem(null);
      const hint = setTimeout(() => { if (!w.isAbsent()) show('tick'); }, TICK_HINT_MS);
      const token = await w.getToken().finally(() => clearTimeout(hint));
      if (token) {
        setProblem(null);
        return token;
      }
      const p: SecurityProblem = w.isAbsent() ? 'blocked' : 'tick';
      show(p);
      throw new SecurityCheckError(p);
    },
    refused: () => show('refused'),
    reset: () => widget.current?.reset(),
  }), []);

  const text = problem === 'blocked'
    ? t('mh_q_check_blocked', 'The security check could not load, so nothing was sent. An ad blocker or a company network may be blocking challenges.cloudflare.com: please allow it and send again, or e-mail your files to info@micronshub.eu. Everything you entered is still here.')
    : problem === 'refused'
      ? t('mh_q_check_refused', 'The security check did not pass, so nothing was sent. Please complete the new check and send again, or e-mail your files to info@micronshub.eu. Everything you entered is still here.')
      : t('mh_q_check_tick', 'Please tick the box of the security check, then send your request. Everything you entered and your files are still here.');

  return (
    <div ref={box} className="flex flex-col gap-3">
      <TurnstileWidget ref={widget} action={action} eager />
      {problem && (
        <p role="alert" data-security-problem={problem} className="m-0 rounded-[8px] border border-mh-problem px-4 py-3 text-[16px] font-semibold text-mh-graphite">{text}</p>
      )}
    </div>
  );
});
SecurityCheck.displayName = 'SecurityCheck';

export default SecurityCheck;
