import React, { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import { controlClass, describedBy, Field, FieldError } from '@/components/quote-form/fields';
import { materialLabel, processLabel } from '@/components/quote-form/quoteOptions';
import TurnstileWidget, { type TurnstileWidgetHandle } from '@/components/security/TurnstileWidget';
import { Breadcrumbs, MhButton } from '@/design';
import { useLanguage } from '@/contexts/LanguageContext';
import { fieldError, sendEnquiry, SUPPLIER_ACTION, supplierFormOnPage, useSupplierFormText } from '@/lib/supplierForm';
import { DIRECT_MANUFACTURER_TEXT } from '../../middleware/labels/directManufacturer';
import { localizedPath } from '../../middleware/slugs';
import type { SupplierErrorKey, SupplierFormText } from '../../middleware/supplier-form/types';
import { withBrand } from '../../middleware/titles';
import { LANGUAGES, type Lang } from '../../middleware/types';
import { checkEnquiry, SUPPLIER_COUNTRIES, SUPPLIER_FIELDS, SUPPLIER_LIMITS, SUPPLIER_MATERIALS, SUPPLIER_PROCESSES, type SupplierField } from '../../workers/shared/src/business/supplier-enquiry';
import NotFound from './NotFound';

/**
 * Supplier enquiry form (/{lang}/<slug>, roadmap WP 9.5): a company introduces itself. Never indexed, linked from the
 * footer only. Nothing is mailed to the visitor and the page says so. The Worker prints the same head and texts
 * (middleware/renderers/supplierForm.ts). While site.supplier_form is off: the 404 page.
 */
export default function SupplierFormPage({ lang }: { lang: Lang }) {
  const on = supplierFormOnPage();
  const text = useSupplierFormText(on ? lang : null);
  if (!on) return <NotFound />;
  if (!text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  return <Form key={lang} lang={lang} text={text} />;
}

type TextField = 'company' | 'country' | 'contact' | 'email' | 'phone' | 'website' | 'machine_sizes' | 'capacity' | 'certificates' | 'message';
type Values = Record<TextField, string> & { processes: string[]; materials: string[] };
const EMPTY: Values = { company: '', country: '', contact: '', email: '', phone: '', website: '', machine_sizes: '', capacity: '', certificates: '', message: '', processes: [], materials: [] };
const idOf = (field: SupplierField): string => `supplier-${field}`;

/** Country names in the language of the page, sorted; the value sent is the code. */
function countryOptions(lang: string): Array<{ code: string; label: string }> {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' });
  } catch {
    names = null;
  }
  return Object.entries(SUPPLIER_COUNTRIES).map(([code, name]) => ({ code, label: names?.of(code) ?? name })).sort((a, b) => a.label.localeCompare(b.label, lang));
}

const Form: React.FC<{ lang: Lang; text: SupplierFormText }> = ({ lang, text }) => {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  const { ui, errors: messages } = text;
  const turnstile = useRef<TurnstileWidgetHandle>(null);
  const summary = useRef<HTMLParagraphElement>(null);
  const done = useRef<HTMLHeadingElement>(null);
  const [values, setValues] = useState<Values>(EMPTY);
  const [trap, setTrap] = useState('');
  const [wrong, setWrong] = useState<readonly SupplierField[]>([]);
  const [error, setError] = useState<SupplierErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const countries = useMemo(() => countryOptions(lang), [lang]);

  useEffect(() => { if (sent) done.current?.focus(); }, [sent]);

  const set = (field: SupplierField, value: string | string[]) => {
    setValues((v) => ({ ...v, [field]: value }));
    setWrong((w) => (w.includes(field) ? w.filter((f) => f !== field) : w));
  };
  const show = (fields: readonly SupplierField[], message: SupplierErrorKey) => {
    setWrong(fields);
    setError(message);
    const first = SUPPLIER_FIELDS.find((f) => fields.includes(f));
    // After the messages are in the page, so that they are read out with the field.
    setTimeout(() => (first ? document.getElementById(idOf(first)) : summary.current)?.focus(), 0);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const body = { ...values, language: lang };
    const checked = checkEnquiry(body, LANGUAGES);
    if (checked.ok === false) return show(checked.fields, 'summary');
    setBusy(true);
    setError(null);
    setWrong([]);
    try {
      const result = await sendEnquiry(body, trap, async () => (await turnstile.current?.getToken()) ?? null);
      if (result.ok === false) show(result.fields, result.error);
      else setSent(true);
    } finally {
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  const errorOf = (field: SupplierField): string | undefined => (wrong.includes(field) ? messages[fieldError(field)] : undefined);
  const control = (field: TextField, hint?: string) => ({
    id: idOf(field), name: field, value: values[field], className: controlClass(wrong.includes(field)), 'aria-invalid': wrong.includes(field) || undefined,
    'aria-describedby': describedBy(idOf(field), hint, errorOf(field)),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => set(field, e.target.value),
  });
  const input = (field: Exclude<TextField, 'country'>, label: string, o: { required?: boolean; type?: string; autoComplete?: string }) => (
    <Field id={idOf(field)} label={label} required={o.required} optional={!o.required} error={errorOf(field)}>
      <input {...control(field)} type={o.type ?? 'text'} autoComplete={o.autoComplete} maxLength={SUPPLIER_LIMITS[field]} aria-required={o.required || undefined} />
    </Field>
  );
  const area = (field: 'machine_sizes' | 'capacity' | 'certificates' | 'message', label: string, hint: string, rows: number) => (
    <Field id={idOf(field)} label={label} optional hint={hint} error={errorOf(field)}>
      <textarea {...control(field, hint)} rows={rows} maxLength={SUPPLIER_LIMITS[field]} />
    </Field>
  );
  const choices = (field: 'processes' | 'materials', legend: string, all: readonly string[], label: (value: string) => string, required: boolean) => (
    <fieldset className="m-0 min-w-0 border-0 p-0" aria-describedby={describedBy(idOf(field), ui.several, errorOf(field))}>
      <legend className="p-0 text-[14px] font-semibold leading-[1.4] text-mh-graphite">
        {legend} <span className="font-normal text-mh-muted">({required ? t('mh_q_required', 'required') : t('mh_q_optional', 'optional')})</span>
      </legend>
      <p id={`${idOf(field)}-hint`} className="m-0 mt-1 text-[14px] leading-[1.5] text-mh-muted">{ui.several}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {all.map((value, i) => (
          <label key={value} className="flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[8px] border border-mh-control bg-white px-3 py-2.5 text-[16px] text-mh-graphite hover:border-mh-slate">
            <input
              id={i === 0 ? idOf(field) : undefined} type="checkbox" name={field} value={value} checked={values[field].includes(value)} aria-invalid={wrong.includes(field) || undefined}
              onChange={(e) => set(field, e.target.checked ? [...values[field], value] : values[field].filter((v) => v !== value))} className="h-5 w-5 shrink-0 accent-mh-teal"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{label(value)}</span>
          </label>
        ))}
      </div>
      <div className="mt-1.5"><FieldError id={idOf(field)} error={errorOf(field)} /></div>
    </fieldset>
  );

  return (
    <main id="main" className="mh">
      <SEOMeta title={withBrand(ui.title)} noindex />
      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-10 md:pb-14">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={[{ label: t('home', 'Home'), to: localizedPath(lang, 'homepage') }, { label: ui.nav }]} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[22ch] [overflow-wrap:anywhere]">{ui.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{ui.lead}</p>
        </div>
      </section>

      <section className="mh-section !pt-10">
        <div className="mh-wrap max-w-[860px]">
          {sent ? (
            <div className="mh-card p-6 md:p-8">
              <CheckCircle2 aria-hidden="true" className="h-8 w-8 text-mh-teal" />
              <h2 ref={done} tabIndex={-1} className="mh-h3 !mt-4 !mb-2 focus:outline-none">{ui.doneTitle}</h2>
              <p className="m-0 text-[16px] leading-[27px] text-mh-slate">{ui.doneText}</p>
            </div>
          ) : (
            <form noValidate onSubmit={(e) => void submit(e)} className="relative flex flex-col gap-8">
              <div className="flex flex-col gap-3 text-[16px] leading-[27px] text-mh-slate">
                <p className="m-0">{DIRECT_MANUFACTURER_TEXT[lang]}</p>
                <p className="m-0">{ui.note}</p>
                <p className="m-0">{ui.once}</p>
              </div>
              {/* For robots: off-screen, hidden from assistive technology, skipped by the keyboard. */}
              <div aria-hidden="true" className="absolute left-[-9999px] top-[-9999px]">
                <label>Extra contact<input type="text" name="extra_contact" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} /></label>
              </div>

              <section aria-labelledby="h-company" className="flex flex-col gap-5">
                <h2 id="h-company" className="mh-h3 !m-0">{ui.companyTitle}</h2>
                <div className="grid gap-5 sm:grid-cols-2">
                  {input('company', ui.company, { required: true, autoComplete: 'organization' })}
                  <Field id={idOf('country')} label={ui.country} required error={errorOf('country')}>
                    <select {...control('country')} aria-required autoComplete="country">
                      <option value="">{ui.choose}</option>
                      {countries.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
                    </select>
                  </Field>
                  {input('contact', ui.contact, { required: true, autoComplete: 'name' })}
                  {input('email', ui.email, { required: true, type: 'email', autoComplete: 'email' })}
                  {input('phone', ui.phone, { type: 'tel', autoComplete: 'tel' })}
                  {input('website', ui.website, { type: 'text', autoComplete: 'url' })}
                </div>
              </section>

              <section aria-labelledby="h-work" className="flex flex-col gap-6">
                <h2 id="h-work" className="mh-h3 !m-0">{ui.workTitle}</h2>
                {choices('processes', ui.processes, SUPPLIER_PROCESSES, (v) => processLabel(t, v), true)}
                {choices('materials', ui.materials, SUPPLIER_MATERIALS, (v) => materialLabel(t, v), false)}
                {area('machine_sizes', ui.sizes, ui.sizesHint, 3)}
                {area('capacity', ui.capacity, ui.capacityHint, 3)}
                {area('certificates', ui.certificates, ui.certificatesHint, 2)}
                {area('message', ui.message, ui.messageHint, 5)}
              </section>

              <div className="flex flex-col gap-4">
                <p className="mh-small mh-muted m-0 max-w-[76ch]">
                  {ui.privacy} <Link to={getLocalizedPath('/privacy-policy')} className="mh-link">{t('mh_footer_privacy', 'Privacy policy')}</Link>
                </p>
                <TurnstileWidget ref={turnstile} action={SUPPLIER_ACTION} />
                <div role="alert">
                  {error && (error !== 'summary' || wrong.length > 0) && <p ref={summary} tabIndex={-1} className="mh-card m-0 border-mh-problem p-4 text-[16px] font-semibold text-mh-graphite focus:outline-none">{messages[error]}</p>}
                </div>
                <MhButton type="submit" disabled={busy} className="w-full sm:w-auto sm:self-start">{busy ? ui.sending : ui.send}</MhButton>
              </div>
            </form>
          )}
        </div>
      </section>
    </main>
  );
};
