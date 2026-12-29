import React, { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import { controlClass, describedBy, Field } from '@/components/quote-form/fields';
import TurnstileWidget, { type TurnstileWidgetHandle } from '@/components/security/TurnstileWidget';
import { Breadcrumbs, MhButton } from '@/design';
import { useLanguage } from '@/contexts/LanguageContext';
import { DESIGN_OFFICE_ACTION, designOfficesOnPage, fieldError, sendApplication, useDesignOfficesText } from '@/lib/designOffices';
import { designOfficesPath } from '../../middleware/design-offices/slugs';
import type { DesignOfficesText, OfficeErrorKey } from '../../middleware/design-offices/types';
import { DIRECT_MANUFACTURER_TEXT } from '../../middleware/labels/directManufacturer';
import { localizedPath } from '../../middleware/slugs';
import { withBrand } from '../../middleware/titles';
import { LANGUAGES, type Lang } from '../../middleware/types';
import { checkApplication, OFFICE_COUNTRIES, OFFICE_FIELDS, OFFICE_LIMITS, OFFICE_TRAP, type OfficeField } from '../../workers/shared/src/business/design-office';
import NotFound from './NotFound';

const SITE_BASE_URL = 'https://www.micronshub.eu';

/**
 * For design offices (/{lang}/<slug>, roadmap WP 10.8): what an approved office gets in its customer account, and a short
 * application. Nothing is mailed to the visitor and the page says so. The Worker prints the same head and texts
 * (middleware/renderers/designOffices.ts). While portal.design_office is off: the 404 page.
 */
export default function DesignOfficesPage({ lang }: { lang: Lang }) {
  const on = designOfficesOnPage();
  const text = useDesignOfficesText(on ? lang : null);
  if (!on) return <NotFound />;
  if (!text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  return <Page key={lang} lang={lang} text={text} />;
}

type Values = Record<OfficeField, string>;
const EMPTY: Values = { company: '', country: '', contact: '', email: '', website: '', message: '' };
const idOf = (field: OfficeField): string => `office-${field}`;

/** Country names in the language of the page, sorted; the value sent is the code. */
function countryOptions(lang: string): Array<{ code: string; label: string }> {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang, 'en'], { type: 'region' });
  } catch {
    names = null;
  }
  return OFFICE_COUNTRIES.map((code) => ({ code, label: names?.of(code) ?? code })).sort((a, b) => a.label.localeCompare(b.label, lang));
}

const Page: React.FC<{ lang: Lang; text: DesignOfficesText }> = ({ lang, text }) => {
  const { t } = useTranslation();
  const { ui } = text;
  return (
    <main id="main" className="mh">
      <SEOMeta
        title={withBrand(ui.title)}
        description={ui.description}
        canonicalUrl={`${SITE_BASE_URL}${designOfficesPath(lang)}`}
        hreflangLinks={[...LANGUAGES.map((l) => ({ lang: l as string, url: `${SITE_BASE_URL}${designOfficesPath(l)}` })), { lang: 'x-default', url: `${SITE_BASE_URL}${designOfficesPath('en')}` }]}
      />
      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-10 md:pb-14">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={[{ label: t('home', 'Home'), to: localizedPath(lang, 'homepage') }, { label: ui.nav }]} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[22ch] [overflow-wrap:anywhere]">{ui.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{ui.lead}</p>
        </div>
      </section>

      <section className="mh-section !pt-10 !pb-0" aria-labelledby="h-offer">
        <div className="mh-wrap">
          <p className="m-0 max-w-[76ch] text-[16px] leading-[27px] text-mh-slate">{DIRECT_MANUFACTURER_TEXT[lang]}</p>
          <h2 id="h-offer" className="mh-h2 !mt-10 !mb-0">{ui.offerTitle}</h2>
          <div className="mt-6 grid gap-5 md:grid-cols-3">
            {([['offer1Title', 'offer1'], ['offer2Title', 'offer2'], ['offer3Title', 'offer3']] as const).map(([title, body]) => (
              <div key={title} className="mh-card p-6">
                <h3 className="mh-h3 !m-0">{ui[title]}</h3>
                <p className="m-0 mt-2 text-[16px] leading-[27px] text-mh-slate">{ui[body]}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mh-section !pt-12">
        <div className="mh-wrap max-w-[860px]"><Form lang={lang} text={text} /></div>
      </section>
    </main>
  );
};

const Form: React.FC<{ lang: Lang; text: DesignOfficesText }> = ({ lang, text }) => {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  const { ui, errors: messages } = text;
  const turnstile = useRef<TurnstileWidgetHandle>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [trap, setTrap] = useState('');
  const [wrong, setWrong] = useState<readonly OfficeField[]>([]);
  const [error, setError] = useState<OfficeErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const countries = useMemo(() => countryOptions(lang), [lang]);

  useEffect(() => { if (sent) done.current?.focus(); }, [sent]);

  const show = (fields: readonly OfficeField[], message: OfficeErrorKey) => {
    setWrong(fields);
    setError(message);
    const first = OFFICE_FIELDS.find((f) => fields.includes(f));
    // After the messages are in the page, so that they are read out with the field.
    setTimeout(() => (first ? document.getElementById(idOf(first)) : summary.current)?.focus(), 0);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const body = { ...values, language: lang };
    const checked = checkApplication(body, LANGUAGES);
    if (checked.ok === false) return show(checked.fields, 'summary');
    setBusy(true);
    setError(null);
    setWrong([]);
    try {
      const result = await sendApplication(body, trap, async () => (await turnstile.current?.getToken()) ?? null);
      if (result.ok === false) show(result.fields, result.error);
      else setSent(true);
    } finally {
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  const errorOf = (field: OfficeField): string | undefined => (wrong.includes(field) ? messages[fieldError(field)] : undefined);
  const control = (field: OfficeField, hint?: string) => ({
    id: idOf(field), name: field, value: values[field], className: controlClass(wrong.includes(field)), 'aria-invalid': wrong.includes(field) || undefined,
    'aria-describedby': describedBy(idOf(field), hint, errorOf(field)),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      const { value } = e.target;
      setValues((v) => ({ ...v, [field]: value }));
      setWrong((w) => (w.includes(field) ? w.filter((f) => f !== field) : w));
    },
  });
  const input = (field: 'company' | 'contact' | 'email' | 'website', o: { required?: boolean; type?: string; autoComplete?: string; hint?: string }) => (
    <Field id={idOf(field)} label={ui[field]} required={o.required} optional={!o.required} hint={o.hint} error={errorOf(field)}>
      <input {...control(field, o.hint)} type={o.type ?? 'text'} autoComplete={o.autoComplete} maxLength={OFFICE_LIMITS[field]} aria-required={o.required || undefined} />
    </Field>
  );

  if (sent) {
    return (
      <div className="mh-card p-6 md:p-8">
        <CheckCircle2 aria-hidden="true" className="h-8 w-8 text-mh-teal" />
        <h2 ref={done} tabIndex={-1} className="mh-h3 !mt-4 !mb-2 focus:outline-none">{ui.doneTitle}</h2>
        <p className="m-0 text-[16px] leading-[27px] text-mh-slate">{ui.doneText}</p>
      </div>
    );
  }
  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="relative flex flex-col gap-6" aria-labelledby="h-form">
      <h2 id="h-form" className="mh-h2 !m-0">{ui.formTitle}</h2>
      <div className="flex flex-col gap-3 text-[16px] leading-[27px] text-mh-slate">
        <p className="m-0">{ui.note}</p>
        <p className="m-0">{ui.once}</p>
      </div>
      {/* For robots: off-screen, hidden from assistive technology, skipped by the keyboard. */}
      <div aria-hidden="true" className="absolute left-[-9999px] top-[-9999px]">
        <label>Second contact<input type="text" name={OFFICE_TRAP} tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        {input('company', { required: true, autoComplete: 'organization' })}
        <Field id={idOf('country')} label={ui.country} required error={errorOf('country')}>
          <select {...control('country')} aria-required autoComplete="country">
            <option value="">{ui.choose}</option>
            {countries.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </select>
        </Field>
        {input('contact', { required: true, autoComplete: 'name' })}
        {input('website', { autoComplete: 'url' })}
        <div className="sm:col-span-2">{input('email', { required: true, type: 'email', autoComplete: 'email', hint: ui.emailHint })}</div>
      </div>
      <Field id={idOf('message')} label={ui.message} optional hint={ui.messageHint} error={errorOf('message')}>
        <textarea {...control('message', ui.messageHint)} rows={5} maxLength={OFFICE_LIMITS.message} />
      </Field>
      <div className="flex flex-col gap-4">
        <p className="mh-small mh-muted m-0 max-w-[76ch]">
          {ui.privacy} <Link to={getLocalizedPath('/privacy-policy')} className="mh-link">{t('mh_footer_privacy', 'Privacy policy')}</Link>
        </p>
        <TurnstileWidget ref={turnstile} action={DESIGN_OFFICE_ACTION} />
        <div role="alert">
          {error && <p ref={summary} tabIndex={-1} className="mh-card m-0 border-mh-problem p-4 text-[16px] font-semibold text-mh-graphite focus:outline-none">{messages[error]}</p>}
        </div>
        <MhButton type="submit" disabled={busy} className="w-full sm:w-auto sm:self-start">{busy ? ui.sending : ui.send}</MhButton>
      </div>
    </form>
  );
};
