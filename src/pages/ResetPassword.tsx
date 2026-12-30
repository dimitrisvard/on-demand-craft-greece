// /reset-password: ask for a reset link, or set a new password after following one (PLAN.md P6-4).
//
// Recovery flow with this project's client. src/integrations/supabase/client.ts passes no auth options, so
// supabase-js runs the implicit flow with detectSessionInUrl on:
//   1. Request: resetPassword(email) (AuthContext) sends the link with redirectTo <origin>/reset-password.
//   2. The link opens a page of the data plane (workers/ops, /auth/v1/verify); opening it changes nothing. Its button
//      comes back as /reset-password#access_token=…&type=recovery. The client
//      stores that session while it initialises, clears the fragment and emits PASSWORD_RECOVERY.
//   3. With a session this page shows the new-password form and calls supabase.auth.updateUser({ password }).
// The page behind a used or expired link leads here with #error=…&error_code=…&error_description=…; the client leaves
// that in the URL and creates no session, so this page shows the error with the request form.
// The page decides on the session, not on the event alone: the event can fire before this lazily loaded page has
// subscribed, and getSession() waits for the client's initialisation. A PKCE client (?code=…) would also end with
// a session (it emits SIGNED_IN), so the page would keep working if flowType changed.
//
// Not for search engines: a non-language route like /login (robots.txt Disallow), plus a noindex meta tag for
// crawlers that render the page.

import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { MhButton } from '@/design';
import { passwordProblem, recoveryLinkError, MIN_PASSWORD_LENGTH, type ResetMode } from '@/utils/passwordRecovery';
import { HeroGrid } from '@/components/content/HeroGrid';

// Redesign 14 Dec 2026: centred white card on the paper ground, 8px controls, blue focus, blue main action.
const inputCls = 'block w-full box-border min-h-[48px] px-3.5 py-2.5 border border-mh-control rounded-[8px] text-[16px] bg-white text-mh-graphite transition-[border-color,box-shadow] duration-200 hover:border-mh-slate focus:outline-none focus:border-mh-teal focus:shadow-[0_0_0_3px_rgba(3,105,161,0.22)]';
const labelCls = 'flex flex-col gap-1.5 text-[14px] font-semibold text-mh-graphite';
const submitCls = 'mh-btn mh-btn-action disabled:opacity-60 disabled:cursor-not-allowed';

/** i18next interpolates when it is ready; the replace covers the default string before (and in unit tests). */
function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in vars ? vars[k] : m));
}

const ResetPassword = () => {
  const { t } = useTranslation();
  const { resetPassword, getDefaultRoute } = useAuth();
  const navigate = useNavigate();
  // Read once, before anything else can change the address bar.
  const [linkError, setLinkError] = useState<string | null>(() => recoveryLinkError(window.location.href));
  // The helper returns English; the page shows the localized form of its two own messages.
  const linkErrorText = (msg: string) => {
    if (msg === 'This reset link has expired or has already been used.') return t('mh_auth_link_expired', msg);
    if (msg === 'This reset link is not valid.') return t('mh_auth_link_invalid', msg);
    return msg;
  };
  // A failed link wins over a session that existed before it was opened (another tab, an earlier sign-in).
  const failedLink = useRef(linkError !== null);
  const [mode, setMode] = useState<ResetMode>('checking');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted.current) return;
      if (session && event === 'PASSWORD_RECOVERY') {
        failedLink.current = false;
        setLinkError(null);
        setMode((current) => (current === 'done' ? current : 'update'));
      } else if (session && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && !failedLink.current) {
        setMode((current) => (current === 'done' ? current : 'update'));
      } else if (event === 'SIGNED_OUT') {
        setMode((current) => (current === 'done' ? current : 'request'));
      }
    });
    supabase.auth
      .getSession()
      .then(({ data: result }) => {
        if (!mounted.current) return;
        setMode((current) => {
          if (current !== 'checking') return current;
          return result.session && !failedLink.current ? 'update' : 'request';
        });
      })
      .catch(() => {
        if (mounted.current) setMode((current) => (current === 'checking' ? 'request' : current));
      });
    return () => {
      mounted.current = false;
      data.subscription.unsubscribe();
    };
  }, []);

  // Server messages are English; show the text of the page language instead (i18n-public-audit).
  const messageOf = (err: unknown): string => (err && typeof err === 'object' && 'message' in err ? String((err as { message?: unknown }).message ?? '') : '').toLowerCase();
  const isRateLimit = (err: unknown): boolean => /rate limit|too many|security purposes/.test(messageOf(err));
  const changeErrorText = (err: unknown): string => {
    if (isRateLimit(err)) return t('mh_auth_err_rate', 'Too many attempts. Please wait a moment and try again.');
    if (/different from the old/.test(messageOf(err))) return t('mh_auth_err_same_password', 'The new password must be different from the old one.');
    return t('mh_auth_err_change', 'The password could not be changed. Please try again.');
  };

  const requestLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const address = email.trim();
    if (!address) {
      setError(t('mh_auth_err_email', 'Please enter your e-mail address.'));
      return;
    }
    setBusy(true);
    try {
      await resetPassword(address);
      setLinkError(null);
      setMode('sent');
    } catch (err) {
      // The server's own message is English; the visitor gets the text of the page language (i18n-public-audit).
      setError(isRateLimit(err) ? t('mh_auth_err_rate', 'Too many attempts. Please wait a moment and try again.') : t('mh_auth_err_send', 'The link could not be sent. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const updatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const problem = passwordProblem(password, confirm);
    setError(problem === null ? null : password.length < MIN_PASSWORD_LENGTH
      ? fill(t('mh_auth_err_short', 'The password must have at least {{min}} characters.', { min: MIN_PASSWORD_LENGTH }), { min: String(MIN_PASSWORD_LENGTH) })
      : t('mh_auth_err_mismatch', 'The passwords do not match.'));
    if (problem) return;
    setBusy(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(changeErrorText(updateError));
        return;
      }
      setPassword('');
      setConfirm('');
      setMode('done');
    } catch (err) {
      setError(changeErrorText(err));
    } finally {
      setBusy(false);
    }
  };

  const heading = mode === 'update' || mode === 'done'
    ? t('mh_auth_new_password_title', 'Set a new password')
    : t('mh_auth_reset_title', 'Reset your password');
  const backLink = (
    <Link to="/login" className="mh-link inline-flex items-center min-h-[44px]">{t('mh_auth_back_to_signin', 'Back to sign in')}</Link>
  );
  const errorBox = (testId: string, text: string) => (
    <p role="alert" data-testid={testId} className="m-0 rounded-[8px] border border-[#FECACA] border-l-[3px] border-l-[#B42318] bg-[#FEF2F2] px-3.5 py-2.5 text-[15px] text-[#7F1D1D]">{text}</p>
  );

  return (
    <main id="main" className="mh relative overflow-hidden bg-mh-paper">
      <HeroGrid />
      <Helmet>
        <title>{heading} | Microns Hub</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="mh-wrap relative py-12 md:py-20 flex justify-center">
        <div className="mh-card shadow-[0_18px_40px_-20px_rgba(15,23,42,0.25)] p-6 sm:p-8 flex flex-col gap-5 box-border w-full max-w-[460px]">
          <div className="flex flex-col gap-1.5">
            <h1 className="mh-h1 !text-[32px] !leading-[1.1]">{heading}</h1>
            <p className="m-0 mh-muted">
              {mode === 'update' && t('mh_auth_new_password_lead', 'Choose a new password for your account.')}
              {mode === 'done' && t('mh_auth_password_changed', 'Your password has been changed.')}
              {(mode === 'request' || mode === 'checking') && t('mh_auth_reset_lead', 'Enter the e-mail address of your account and we will send you a link.')}
              {mode === 'sent' && t('mh_auth_check_inbox', 'Check your inbox')}
            </p>
          </div>

          {mode === 'checking' && (
            <p className="m-0 mh-muted" role="status">{t('mh_auth_checking_link', 'Checking your reset link…')}</p>
          )}

          {mode === 'request' && (
            <form onSubmit={requestLink} noValidate className="flex flex-col gap-5">
              {linkError && errorBox('link-error', `${linkErrorText(linkError)} ${t('mh_auth_request_new_link', 'Request a new link below.')}`)}
              {error && errorBox('form-error', error)}
              <label className={labelCls} htmlFor="reset-email">
                <span>{t('mh_auth_email', 'Work e-mail')}</span>
                <input id="reset-email" type="email" autoComplete="email" className={inputCls} value={email} onChange={(ev) => setEmail(ev.target.value)} />
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="submit" className={submitCls} disabled={busy}>
                  {busy ? t('mh_auth_sending', 'Sending…') : t('mh_auth_send_link', 'Send reset link')}
                </button>
                {backLink}
              </div>
            </form>
          )}

          {mode === 'sent' && (
            <>
              <p className="m-0" data-testid="sent" role="status">
                {fill(t('mh_auth_sent', 'If an account exists for {{email}}, an e-mail with a reset link is on its way. The link can be used once.', { email: email.trim() }), { email: email.trim() })}
              </p>
              <div>{backLink}</div>
            </>
          )}

          {mode === 'update' && (
            <form onSubmit={updatePassword} noValidate className="flex flex-col gap-5">
              {error && errorBox('form-error', error)}
              <label className={labelCls} htmlFor="new-password">
                <span>{t('mh_auth_new_password', 'New password')}</span>
                <input id="new-password" type="password" autoComplete="new-password" className={inputCls} value={password} onChange={(ev) => setPassword(ev.target.value)} />
              </label>
              <label className={labelCls} htmlFor="confirm-password">
                <span>{t('mh_auth_repeat_new_password', 'Repeat the new password')}</span>
                <input id="confirm-password" type="password" autoComplete="new-password" className={inputCls} value={confirm} onChange={(ev) => setConfirm(ev.target.value)} />
              </label>
              <div>
                <button type="submit" className={submitCls} disabled={busy}>
                  {busy ? t('mh_auth_saving', 'Saving…') : t('mh_auth_save_password', 'Save new password')}
                </button>
              </div>
            </form>
          )}

          {mode === 'done' && (
            <div>
              <MhButton onClick={() => navigate(getDefaultRoute())}>
                {t('mh_auth_continue', 'Continue')}
              </MhButton>
            </div>
          )}
        </div>
      </div>
    </main>
  );
};

export default ResetPassword;
