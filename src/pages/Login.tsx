// Sign in and registration (docs/rebuild/mockups/screens/Login.dc.html), on the design system since p4-misc-pages.
//
// Behaviour is unchanged: password sign-in through AuthContext (returnTo honoured, otherwise AuthContext routes by
// role), registration through supabase.auth.signUp with the customer_profiles / customers upserts, ?tab=register
// opens the registration form. "E-mail me a link" (roadmap WP 2.1) shows while quote.no_account is on: it asks
// POST /auth/v1/access/request (workers/ops/src/data-plane/auth/access.ts), which answers the same for every address;
// the page therefore says the same for every address too. The link's own page starts the session. The mockup's "Invite colleagues later" bullet is an unconfirmed offer and is left out.
import { useState } from "react";
import { useNavigate, Link, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useLanguage } from "@/contexts/LanguageContext";
import { supabase } from "@/integrations/supabase/client";
import { MhButton } from "@/design";
import { useSiteFlag } from "@/lib/siteFlags";
import { legalPath } from "../../middleware/legal";
import { orderOfPath } from "../../workers/shared/src/business/customer-area";
import { HeroGrid } from "@/components/content/HeroGrid";
import { countryOptions } from "@/components/quote-form/countries";

// Redesign 14 Dec 2026: 8px controls with a control-grey border, blue border and ring on focus.
const inputCls = "block w-full box-border min-h-[48px] px-3.5 py-2.5 border border-mh-control rounded-[8px] text-[16px] bg-white text-mh-graphite transition-[border-color,box-shadow] duration-200 hover:border-mh-slate focus:outline-none focus:border-mh-teal focus:shadow-[0_0_0_3px_rgba(3,105,161,0.22)]";
const labelCls = "flex flex-col gap-1.5 text-[14px] font-semibold text-mh-graphite";
const submitCls = "mh-btn mh-btn-action disabled:opacity-60 disabled:cursor-not-allowed";

function CheckIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0 mt-0.5 p-[3px] box-content rounded-full bg-white text-mh-ok">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

function PasswordInput({ id, value, onChange, autoComplete, show, onToggle, showLabel, hideLabel, describedBy }: {
  id: string; value: string; onChange: (v: string) => void; autoComplete: string;
  show: boolean; onToggle?: () => void; showLabel: string; hideLabel: string; describedBy?: string;
}) {
  return (
    <span className="relative block">
      <input
        id={id}
        type={show ? "text" : "password"}
        className={`${inputCls} ${onToggle ? "pr-12" : ""}`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete}
        aria-describedby={describedBy}
        required
      />
      {onToggle && (
        <button
          type="button"
          onClick={onToggle}
          aria-label={show ? hideLabel : showLabel}
          aria-pressed={show}
          className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center w-11 h-11 text-mh-muted hover:text-mh-graphite rounded-[6px] transition-colors"
        >
          {show ? <EyeOff className="h-5 w-5" aria-hidden="true" /> : <Eye className="h-5 w-5" aria-hidden="true" />}
        </button>
      )}
    </span>
  );
}

function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="m-0 rounded-[8px] border border-[#FECACA] border-l-[3px] border-l-[#B42318] bg-[#FEF2F2] px-3.5 py-2.5 text-[15px] text-[#7F1D1D]">
      {children}
    </p>
  );
}

/** Asks for a sign-in link by e-mail; `order`: the order page the visitor came from (roadmap WP 8.1), where the link then leads. The answer never tells whether the address is known. */
function LinkSignIn({ email, language, order }: { email: string; language: string; order: string | null }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'idle' | 'sent' | 'email' | 'busy' | 'failed'>('idle');

  const ask = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setState('email');
      document.getElementById('login-email')?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/auth/v1/access/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ email: email.trim(), language, ...(order ? { order } : {}) }),
      });
      setState(res.ok ? 'sent' : res.status === 429 ? 'busy' : 'failed');
    } catch {
      setState('failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col gap-3 border-t border-mh-rule pt-4" aria-labelledby="login-link">
      <h2 id="login-link" className="m-0 text-[15px] font-semibold text-mh-graphite">{t('mh_auth_link_title', 'Or sign in without a password')}</h2>
      {state === 'sent' ? (
        <p role="status" className="m-0 text-[15px]">{t('mh_auth_link_sent', 'If this address can sign in by link, we have sent one to it. The link works once. Check the spam folder if it does not arrive.')}</p>
      ) : (
        <>
          {state === 'email' && <ErrorBox>{t('mh_auth_err_email', 'Please enter a valid e-mail address.')}</ErrorBox>}
          {state === 'busy' && <ErrorBox>{t('mh_auth_err_rate', 'Too many attempts. Please wait a moment and try again.')}</ErrorBox>}
          {state === 'failed' && <ErrorBox>{t('mh_auth_err_server', 'Server error. Please try again in a moment or contact us.')}</ErrorBox>}
          <div>
            <button type="button" className="mh-btn mh-btn-outline disabled:opacity-60" disabled={busy} onClick={() => void ask()}>{t('mh_auth_link_button', 'E-mail me a link')}</button>
          </div>
        </>
      )}
    </section>
  );
}

const Login = () => {
  const { t, i18n } = useTranslation();
  const { currentLanguage, getLocalizedPath } = useLanguage();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const { toast } = useToast();
  const { signIn } = useAuth();
  const linkSignIn = useSiteFlag('quote.no_account').on;
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const returnTo = searchParams.get('returnTo');
  const [mode, setMode] = useState<'login' | 'register'>(searchParams.get('tab') === 'register' ? 'register' : 'login');

  // Registration fields
  const [regFirstName, setRegFirstName] = useState("");
  const [regLastName, setRegLastName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regConfirmPassword, setRegConfirmPassword] = useState("");
  const [regCompanyName, setRegCompanyName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regCountry, setRegCountry] = useState("");
  const [regVatNumber, setRegVatNumber] = useState("");
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [registrationSuccess, setRegistrationSuccess] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);

  const showLabel = t('mh_auth_show_password', 'Show password');
  const hideLabel = t('mh_auth_hide_password', 'Hide password');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!email || !password) {
      setLoginError(t('mh_auth_err_missing', 'Please enter your e-mail address and password.'));
      return;
    }

    try {
      setLoading(true);
      await signIn(email, password);
      // If there's a return URL, redirect there instead of default
      if (returnTo) {
        navigate(returnTo);
        return;
      }
      // Otherwise navigation is handled by AuthContext based on user role
    } catch (error: any) {
      console.error('Login error:', error);
      const message: string = error?.message || '';
      let description = t('mh_auth_err_generic', 'Sign-in failed. Please check your details and try again.');
      if (message.includes('Invalid login credentials')) {
        description = t('mh_auth_err_invalid', 'Invalid e-mail address or password. Please check your details and try again.');
      } else if (message.includes('Email not confirmed')) {
        description = t('mh_auth_err_unverified', 'Your e-mail address is not verified yet. Please open the verification link in your inbox.');
      }
      setLoginError(description);
    } finally {
      setLoading(false);
    }
  };

  const saveCustomerRecord = async () => {
    const contactName = `${regFirstName} ${regLastName}`.trim();
    await supabase.from('customers').upsert({
      email: regEmail,
      company_name: regCompanyName || contactName,
      first_name: regFirstName,
      last_name: regLastName,
      contact_name: contactName,
      phone: regPhone || null,
      country: regCountry || null,
      vat_tax_id: regVatNumber || '',
      status: 'active',
      street_address: '',
      city: '',
      zip_code: '',
    }, { onConflict: 'email' });
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError(null);

    if (!regFirstName || !regLastName || !regEmail || !regPassword) {
      setRegError(t('mh_auth_err_required', 'Please fill in all required fields.'));
      return;
    }
    if (regPassword.length < 6) {
      setRegError(t('mh_auth_err_short', 'The password must have at least {{min}} characters.', { min: 6 }).replace('{{min}}', '6'));
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setRegError(t('mh_auth_err_mismatch', 'The passwords do not match.'));
      return;
    }

    try {
      setLoading(true);

      // Sign up the user - the database trigger will auto-assign 'customer' role
      const { data, error } = await supabase.auth.signUp({
        email: regEmail,
        password: regPassword,
        options: {
          data: {
            first_name: regFirstName,
            last_name: regLastName,
            company_name: regCompanyName,
            phone: regPhone,
            country: regCountry,
            vat_number: regVatNumber,
            // The confirmation mail and the page behind its link are written in this language.
            language: currentLanguage,
          },
        },
      });

      if (error) throw error;

      // If user was created and confirmed immediately (no email verification required)
      if (data.user && data.session) {
        // Save customer profile data (non-blocking - don't let this fail registration)
        try {
          await supabase.from('customer_profiles').upsert({
            user_id: data.user.id,
            company_name: regCompanyName,
            phone: regPhone,
            country: regCountry,
            vat_number: regVatNumber,
          });
        } catch (profileError) {
          console.warn('Could not save customer profile:', profileError);
        }

        // Also create entry in customers table so account appears in admin customers list
        try {
          await saveCustomerRecord();
        } catch (customerError) {
          console.warn('Could not save to customers table:', customerError);
        }

        toast({
          title: t('mh_auth_account_created', 'Account created'),
          description: t('mh_auth_redirecting', 'Opening your portal.'),
        });

        // Small delay to let role assignment trigger complete
        setTimeout(() => {
          navigate(returnTo || '/customer/dashboard');
        }, 500);
      } else if (data.user && !data.session) {
        // Email verification required - still create customer record
        try {
          await saveCustomerRecord();
        } catch (customerError) {
          console.warn('Could not save to customers table:', customerError);
        }
        setRegistrationSuccess(true);
      } else {
        // User already exists or other edge case
        setRegistrationSuccess(true);
      }
    } catch (error: any) {
      console.error('Registration error:', error);
      const message: string = error?.message || '';
      let description = t('mh_auth_err_register', 'The account could not be created. Please try again.');
      if (message.includes('unexpected_failure') || error?.status === 500) {
        description = t('mh_auth_err_server', 'Server error. Please try again in a moment or contact us.');
      } else if (message.includes('already registered') || message.includes('already been registered')) {
        description = t('mh_auth_err_exists', 'This e-mail address is already registered. Please sign in instead.');
      } else if (message.includes('rate limit') || message.includes('too many')) {
        description = t('mh_auth_err_rate', 'Too many attempts. Please wait a moment and try again.');
      }
      setRegError(description);
    } finally {
      setLoading(false);
    }
  };

  const switchTo = (next: 'login' | 'register') => {
    setMode(next);
    setLoginError(null);
    setRegError(null);
  };

  const sheet = "mh-card shadow-[0_18px_40px_-20px_rgba(15,23,42,0.25)] p-6 sm:p-8 flex flex-col gap-5 box-border w-full max-w-[460px] flex-[1_1_380px]";

  return (
    <main id="main" className="mh relative overflow-hidden bg-mh-paper">
      <HeroGrid />
      <Helmet>
        <title>{mode === 'register' ? t('mh_auth_register_title', 'Create an account') : t('mh_auth_signin_title', 'Sign in to your project space')} | Microns Hub</title>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>
      <div className="mh-wrap relative py-12 md:py-20 flex flex-wrap items-start justify-center gap-10 lg:gap-14">
        {mode === 'login' ? (
          <form onSubmit={handleLogin} className={sheet} noValidate>
            <div className="flex flex-col gap-1.5">
              <h1 className="mh-h1 !text-[32px] !leading-[1.1]">{t('mh_auth_signin_title', 'Sign in to your project space')}</h1>
              <p className="m-0 mh-muted">{t('mh_auth_signin_lead', 'See your quotes, accept them online and follow your orders.')}</p>
            </div>
            {loginError && <ErrorBox>{loginError}</ErrorBox>}
            <label className={labelCls} htmlFor="login-email">
              <span>{t('mh_auth_email', 'Work e-mail')}</span>
              <input id="login-email" type="email" className={inputCls} placeholder="name@company.com" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </label>
            <div className={labelCls}>
              <label htmlFor="login-password">{t('mh_auth_password', 'Password')}</label>
              <PasswordInput id="login-password" value={password} onChange={setPassword} autoComplete="current-password" show={showPassword} onToggle={() => setShowPassword(!showPassword)} showLabel={showLabel} hideLabel={hideLabel} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button type="submit" className={submitCls} disabled={loading}>
                {loading ? t('mh_auth_signing_in', 'Signing in…') : t('mh_auth_signin', 'Sign in')}
              </button>
              <Link to="/reset-password" rel="nofollow" className="mh-link inline-flex items-center min-h-[44px]">
                {t('mh_auth_forgot', 'Forgot your password?')}
              </Link>
            </div>
            {linkSignIn && <LinkSignIn order={orderOfPath(returnTo)} email={email} language={currentLanguage} />}
            <p className="m-0 text-[15px] border-t border-mh-rule pt-4">
              {t('mh_auth_no_account', 'No account yet?')}{' '}
              <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer font-semibold text-[15px]" onClick={() => switchTo('register')}>
                {t('mh_auth_create_account', 'Create an account')}
              </button>
            </p>
          </form>
        ) : registrationSuccess ? (
          <div className={sheet} role="status">
            <h1 className="mh-h1 !text-[32px] !leading-[1.1]">{t('mh_auth_check_inbox', 'Check your inbox')}</h1>
            <p className="m-0">
              {t('mh_auth_check_inbox_text', 'If the address is new, we have sent a verification link to {{email}}. Open it to activate your account, and check the spam folder if it does not arrive.', { email: regEmail })
                .replace('{{email}}', regEmail)}
            </p>
            <div className="flex flex-wrap gap-3">
              <MhButton variant="outline" onClick={() => { setRegistrationSuccess(false); switchTo('login'); }}>
                {t('mh_auth_signin', 'Sign in')}
              </MhButton>
            </div>
          </div>
        ) : (
          <form onSubmit={handleRegister} className={sheet} noValidate>
            <div className="flex flex-col gap-1.5">
              <h1 className="mh-h1 !text-[32px] !leading-[1.1]">{t('mh_auth_register_title', 'Create an account')}</h1>
              <p className="m-0 mh-muted">{t('mh_auth_register_lead', 'Use the e-mail address of your quote requests, so you see them in your portal.')}</p>
            </div>
            {regError && <ErrorBox>{regError}</ErrorBox>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className={labelCls} htmlFor="reg-first-name">
                <span>{t('mh_auth_first_name', 'First name')}</span>
                <input id="reg-first-name" className={inputCls} value={regFirstName} onChange={(e) => setRegFirstName(e.target.value)} autoComplete="given-name" required />
              </label>
              <label className={labelCls} htmlFor="reg-last-name">
                <span>{t('mh_auth_last_name', 'Last name')}</span>
                <input id="reg-last-name" className={inputCls} value={regLastName} onChange={(e) => setRegLastName(e.target.value)} autoComplete="family-name" required />
              </label>
            </div>
            <label className={labelCls} htmlFor="reg-email">
              <span>{t('mh_auth_email', 'Work e-mail')}</span>
              <input id="reg-email" type="email" className={inputCls} placeholder="name@company.com" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} autoComplete="email" required />
            </label>
            <div className={labelCls}>
              <label htmlFor="reg-password">{t('mh_auth_password', 'Password')}</label>
              <PasswordInput id="reg-password" value={regPassword} onChange={setRegPassword} autoComplete="new-password" show={showRegPassword} onToggle={() => setShowRegPassword(!showRegPassword)} showLabel={showLabel} hideLabel={hideLabel} describedBy="reg-password-hint" />
              <span id="reg-password-hint" className="font-normal mh-muted">{t('mh_auth_password_hint', 'At least {{min}} characters', { min: 6 }).replace('{{min}}', '6')}</span>
            </div>
            <div className={labelCls}>
              <label htmlFor="reg-confirm-password">{t('mh_auth_confirm_password', 'Repeat the password')}</label>
              <PasswordInput id="reg-confirm-password" value={regConfirmPassword} onChange={setRegConfirmPassword} autoComplete="new-password" show={showRegPassword} showLabel={showLabel} hideLabel={hideLabel} />
            </div>
            <details className="border-t border-mh-rule pt-3">
              <summary className="cursor-pointer font-semibold min-h-[44px] flex items-center">{t('mh_auth_company_details', 'Company details (optional)')}</summary>
              <div className="flex flex-col gap-4 pt-3">
                <label className={labelCls} htmlFor="reg-company">
                  <span>{t('mh_auth_company', 'Company')}</span>
                  <input id="reg-company" className={inputCls} value={regCompanyName} onChange={(e) => setRegCompanyName(e.target.value)} autoComplete="organization" />
                </label>
                <label className={labelCls} htmlFor="reg-vat">
                  <span>{t('mh_auth_vat', 'VAT number')}</span>
                  <input id="reg-vat" className={inputCls} placeholder="EL123456789" value={regVatNumber} onChange={(e) => setRegVatNumber(e.target.value)} />
                </label>
                <label className={labelCls} htmlFor="reg-phone">
                  <span>{t('mh_auth_phone', 'Phone')}</span>
                  <input id="reg-phone" type="tel" className={inputCls} value={regPhone} onChange={(e) => setRegPhone(e.target.value)} autoComplete="tel" />
                </label>
                <label className={labelCls} htmlFor="reg-country">
                  <span>{t('mh_auth_country', 'Country')}</span>
                  <select id="reg-country" className={inputCls} value={regCountry} onChange={(e) => setRegCountry(e.target.value)} autoComplete="country-name">
                    <option value="">{t('mh_q_choose', 'Choose')}</option>
                    {countryOptions(i18n.language || 'en').map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                  </select>
                </label>
              </div>
            </details>
            <p className="m-0 text-[14px] mh-muted">
              {t('mh_auth_register_consent', 'By creating an account you accept the')}{' '}
              <Link to={legalPath(currentLanguage, 'privacy-policy')} className="mh-link">{t('mh_consent_privacy_link', 'privacy policy')}</Link>.
            </p>
            <div>
              <button type="submit" className={submitCls} disabled={loading}>
                {loading ? t('mh_auth_creating', 'Creating account…') : t('mh_auth_create', 'Create account')}
              </button>
            </div>
            <p className="m-0 text-[15px] border-t border-mh-rule pt-4">
              {t('mh_auth_have_account', 'Already have an account?')}{' '}
              <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer font-semibold text-[15px]" onClick={() => switchTo('login')}>
                {t('mh_auth_signin', 'Sign in')}
              </button>
            </p>
          </form>
        )}

        <aside className="flex flex-col gap-4 flex-[1_1_320px] max-w-[420px] rounded-[10px] border border-[#BAE6FD] bg-mh-tint/50 p-6 sm:p-8 box-border" aria-labelledby="login-new">
          <h2 id="login-new" className="m-0 text-[20px] leading-[1.3] font-extrabold tracking-[-0.01em] text-mh-graphite">{t('mh_auth_new_title', 'New here? You do not need an account.')}</h2>
          <p className="m-0 text-mh-slate">{t('mh_auth_new_text', 'Request a quote first, without signing in. Create an account later with the same e-mail address to see your quotes and orders in one place.')}</p>
          <ul className="list-none m-0 p-0 flex flex-col gap-3 text-[15px] text-mh-graphite font-medium">
            <li className="flex gap-2.5"><CheckIcon /><span>{t('mh_auth_benefit_upload', 'Upload files and send a request without signing in')}</span></li>
            <li className="flex gap-2.5"><CheckIcon /><span>{t('mh_auth_benefit_one_place', 'With an account, your quotes and orders are in one place')}</span></li>
          </ul>
          <div>
            <MhButton to={getLocalizedPath('/quote')}>{t('mh_get_quote', 'Get a quote')}</MhButton>
          </div>
        </aside>
      </div>
    </main>
  );
};

export default Login;
