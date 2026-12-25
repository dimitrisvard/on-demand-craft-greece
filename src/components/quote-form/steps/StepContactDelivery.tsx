// Quote step 2, delivery and contact (rebuild Phase 5, mockup Quote2; replaces StepCompanyInfo and
// StepDeliveryOptions). Required: e-mail, first and last name, country. Optional: company, phone, VAT ID and the
// delivery address. Speed choices carry no days: the lead-time table is not confirmed (FACTS.md F-04..F-08, owner
// item M-09). While quote.no_account is on (emailOnly) only the e-mail address is required and the country starts with
// the visitor's. Signed-in customers (skipContact) see only the delivery part; their details come from their profile.
import React, { useEffect } from 'react';
import { getIn } from 'formik';
import { useTranslation } from 'react-i18next';
import type { StepComponentProps } from '../types';
import { TargetPrice } from '../TargetPrice';
import { countries } from '../countries';
import { guessCountry } from '../visitorCountry';
import { Field, controlClass, describedBy, FieldError } from '../fields';
import { SPEED_VALUES, speedLabel, speedHint, fieldId, type Translate } from '../quoteOptions';
import { qualityDocLabel } from '@/lib/qualityDocLabels';
import { requestedDocs, type QualityDoc } from '../../../../workers/shared/src/business/quality-docs';

interface Props extends StepComponentProps {
  skipContact?: boolean;
  emailOnly?: boolean;
  /** The quality documents that can be asked for (quote.quality_docs); none = no question. */
  offeredDocs?: readonly QualityDoc[];
  /** quote.target_price: ask which price the visitor hopes for. */
  askTarget?: boolean;
}

/** Country names in the visitor's language; the stored value stays the English name the admin pages expect. */
function countryOptions(lang: string) {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' });
  } catch {
    names = null;
  }
  return countries
    .map((c) => ({ value: c.name, label: names?.of(c.code) ?? c.name }))
    .sort((a, b) => a.label.localeCompare(b.label, lang));
}

const toDateInput = (iso: string) => (iso ? iso.slice(0, 10) : '');
const fromDateInput = (v: string) => (v ? new Date(`${v}T00:00:00Z`).toISOString() : '');
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

const StepContactDelivery: React.FC<Props> = ({ formikProps, skipContact = false, emailOnly = false, offeredDocs = [], askTarget = false }) => {
  const { values, errors, touched, handleChange, handleBlur, setFieldValue } = formikProps;
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const err = (path: string) => (getIn(touched, path) ? (getIn(errors, path) as string | undefined) : undefined);

  // At most one suggestion per request, also after going back to this step or reloading the draft (values.countryAsked).
  const guess = emailOnly && !skipContact && !values.address.country && !values.countryAsked;
  useEffect(() => {
    if (!guess) return undefined;
    let open = true;
    void guessCountry(i18n.language || 'en').then((country) => {
      if (!open) return;
      void setFieldValue('countryAsked', true);
      if (country) void setFieldValue('address.country', country);
    });
    // Closed as soon as the visitor chooses a country or leaves the step.
    return () => { open = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the page language alone does not ask again
  }, [guess]);

  const text = (path: string, label: string, opts: { required?: boolean; optional?: boolean; type?: string; autoComplete?: string; hint?: string; className?: string } = {}) => {
    const id = fieldId(path);
    const e = err(path);
    return (
      <Field id={id} label={label} required={opts.required} optional={opts.optional} hint={opts.hint} error={e} className={opts.className}>
        <input
          id={id}
          name={path}
          type={opts.type ?? 'text'}
          autoComplete={opts.autoComplete}
          value={(getIn(values, path) as string) ?? ''}
          onChange={handleChange}
          onBlur={handleBlur}
          aria-invalid={!!e}
          aria-required={opts.required || undefined}
          aria-describedby={describedBy(id, opts.hint, e)}
          className={controlClass(!!e)}
        />
      </Field>
    );
  };

  const legend = 'mb-4 p-0 font-display text-[19px] font-extrabold leading-[1.25] tracking-[-0.01em] text-mh-graphite';
  const fieldset = 'm-0 min-w-0 border-0 border-t border-mh-rule p-0 pt-6';
  const grid = 'grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]';
  const speedError = err('delivery.speed');
  const countryId = fieldId('address.country');
  const countryError = err('address.country');

  return (
    <section aria-labelledby="q-step-title" className="flex flex-col gap-8">
      <div className="flex flex-col gap-1.5">
        <h2 id="q-step-title" tabIndex={-1} className="mh-h2 !text-[28px] md:!text-[34px] outline-none">
          {skipContact ? t('mh_quote_step_delivery_title', 'Delivery') : t('mh_quote_step_contact_title', 'Where should we send the quote?')}
        </h2>
        {!skipContact && (
          <p className="m-0 max-w-[68ch] text-[16px] leading-[1.55] text-mh-slate">
            {t('mh_quote_step_contact_intro', 'No password and no account. We send the quote to your e-mail address.')}
          </p>
        )}
      </div>

      {!skipContact && (
        <fieldset className={fieldset}>
          <legend className={legend}>{t('mh_q_contact', 'Contact')}</legend>
          <div className={grid}>
            {text('contact.email', t('mh_q_email', 'Work e-mail'), { required: true, type: 'email', autoComplete: 'email' })}
            {text('contact.firstName', t('mh_q_first_name', 'First name'), { required: !emailOnly, optional: emailOnly, autoComplete: 'given-name' })}
            {text('contact.lastName', t('mh_q_last_name', 'Last name'), { required: !emailOnly, optional: emailOnly, autoComplete: 'family-name' })}
            {text('companyName', t('mh_q_company', 'Company'), { optional: true, autoComplete: 'organization' })}
            {text('contact.phone', t('mh_q_phone', 'Phone'), { optional: true, type: 'tel', autoComplete: 'tel' })}
            {text('vatId', t('mh_q_vat', 'VAT number'), { optional: true, hint: t('mh_q_vat_hint', 'For business customers in the EU. VAT on the quote depends on your country and VAT ID.') })}
          </div>
        </fieldset>
      )}

      {!skipContact && (
        <fieldset className={fieldset}>
          <legend className={legend}>{t('mh_q_delivery_address', 'Delivery address')}</legend>
          <p className="-mt-2 mb-4 text-[14px] text-mh-muted">{emailOnly
            ? t('mh_q_details_later', 'Everything here is optional. We ask for the full address when you accept a quote.')
            : t('mh_q_address_hint', 'Only the country is needed for the quote. You can add the full address now or when you order.')}</p>
          <div className={grid}>
            <Field id={countryId} label={t('mh_q_country', 'Country')} required={!emailOnly} optional={emailOnly} error={countryError}>
              <select
                id={countryId}
                name="address.country"
                autoComplete="country-name"
                value={values.address.country}
                onChange={(e) => {
                  if (emailOnly) void setFieldValue('countryAsked', true);
                  void setFieldValue('address.country', e.target.value);
                }}
                onBlur={handleBlur}
                aria-invalid={!!countryError}
                aria-required={!emailOnly || undefined}
                aria-describedby={describedBy(countryId, undefined, countryError)}
                className={controlClass(!!countryError)}
              >
                <option value="">{t('mh_q_choose', 'Choose')}</option>
                {countryOptions(i18n.language || 'en').map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </Field>
            {text('address.zipCode', t('mh_q_postal_code', 'Postal code'), { optional: true, autoComplete: 'postal-code' })}
            {text('address.city', t('mh_q_city', 'City'), { optional: true, autoComplete: 'address-level2' })}
            {text('address.street', t('mh_q_street', 'Street and number'), { optional: true, autoComplete: 'street-address' })}
          </div>
        </fieldset>
      )}

      <fieldset className={fieldset}>
        <legend className={legend}>{t('mh_q_speed_title', 'How fast do you need the parts?')}</legend>
        <div className="grid gap-3 md:grid-cols-3" id={fieldId('delivery.speed')} tabIndex={-1}>
          {SPEED_VALUES.map((s) => {
            const checked = values.delivery.speed === s;
            return (
              <label
                key={s}
                className={`flex min-h-[72px] cursor-pointer items-start gap-3 rounded-[10px] p-4 transition-colors duration-150 ${checked ? 'border-2 border-mh-teal bg-[#F0F9FF]' : 'border border-mh-rule-strong bg-white hover:border-mh-teal'}`}
              >
                <input
                  type="radio"
                  name="delivery.speed"
                  value={s}
                  checked={checked}
                  onChange={() => setFieldValue('delivery.speed', s)}
                  aria-describedby={`q-speed-${s}-hint${speedError ? ` ${fieldId('delivery.speed')}-error` : ''}`}
                  className="mt-1 h-5 w-5 shrink-0 accent-[#0369A1]"
                />
                <span className="flex flex-col">
                  <span className="text-[16px] font-bold text-mh-graphite">{speedLabel(tr, s)}</span>
                  <span id={`q-speed-${s}-hint`} className="text-[14px] text-mh-muted">{speedHint(tr, s)}</span>
                </span>
              </label>
            );
          })}
        </div>
        <FieldError id={fieldId('delivery.speed')} error={speedError} />
        <div className={`${grid} mt-4`}>
          <Field id={fieldId('delivery.maxDeliveryDate')} label={t('mh_q_needed_by', 'Parts needed by')} optional>
            <input
              id={fieldId('delivery.maxDeliveryDate')}
              type="date"
              min={isoDay(2)}
              value={toDateInput(values.delivery.maxDeliveryDate)}
              onChange={(e) => setFieldValue('delivery.maxDeliveryDate', fromDateInput(e.target.value))}
              className={controlClass(false)}
            />
          </Field>
          <Field id={fieldId('delivery.latestOfferDate')} label={t('mh_q_quote_by', 'Quote needed by')} optional>
            <input
              id={fieldId('delivery.latestOfferDate')}
              type="date"
              min={isoDay(0)}
              max={isoDay(30)}
              value={toDateInput(values.delivery.latestOfferDate)}
              onChange={(e) => setFieldValue('delivery.latestOfferDate', fromDateInput(e.target.value))}
              className={controlClass(false)}
            />
          </Field>
        </div>
      </fieldset>

      {offeredDocs.length > 0 && (
        <fieldset className={fieldset} aria-describedby="q-docs-hint">
          <legend className={legend}>{t('mh_qdoc_title', 'Quality documents')}</legend>
          <p id="q-docs-hint" className="m-0 mb-3 text-[14px] text-mh-muted">{t('mh_qdoc_hint', 'Tick what you need. Each document gets its own price on the quote.')}</p>
          <div className="grid gap-3 md:grid-cols-2">
            {offeredDocs.map((kind) => {
              const checked = requestedDocs(values.qualityDocs, offeredDocs).includes(kind);
              return (
                <label
                  key={kind}
                  className={`flex min-h-[56px] cursor-pointer items-center gap-3 rounded-[10px] px-4 py-3 transition-colors duration-150 ${checked ? 'border-2 border-mh-teal bg-[#F0F9FF]' : 'border border-mh-rule-strong bg-white hover:border-mh-teal'}`}
                >
                  <input
                    type="checkbox"
                    name="qualityDocs"
                    value={kind}
                    checked={checked}
                    onChange={(e) => {
                      const others = requestedDocs(values.qualityDocs, offeredDocs).filter((k) => k !== kind);
                      setFieldValue('qualityDocs', e.target.checked ? [...others, kind] : others);
                    }}
                    className="h-5 w-5 shrink-0 accent-[#0369A1]"
                  />
                  <span className="min-w-0 text-[16px] text-mh-graphite [overflow-wrap:anywhere]">{qualityDocLabel(tr, kind)}</span>
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      {askTarget && <TargetPrice formikProps={formikProps} fieldset={fieldset} legend={legend} />}

      <fieldset className={fieldset}>
        <legend className={legend}>{t('mh_q_more_title', 'Anything else we should know?')}</legend>
        <div className={grid}>
          <Field id={fieldId('generalNotes')} label={t('mh_q_general_notes', 'Notes for the whole request')} optional className="col-span-full">
            <textarea
              id={fieldId('generalNotes')}
              name="generalNotes"
              rows={3}
              value={values.generalNotes}
              onChange={handleChange}
              className={`${controlClass(false)} resize-y`}
            />
          </Field>
          {text('internalRequestNumber', t('mh_q_reference', 'Your reference or PO number'), { optional: true })}
        </div>
      </fieldset>
    </section>
  );
};

export default StepContactDelivery;
