// Quote step 3, check and send (rebuild Phase 5). Every choice with its visible label (never a raw value such as
// sheet-metal or stainless-steel), the sheet thickness, and no flat VAT rate: VAT depends on the country and VAT ID.
// The send button lives in the summary (QuoteSummary); the consent checkbox is here, next to what is being sent.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import type { StepComponentProps, PartDetails } from '../types';
import { FieldError } from '../fields';
import { qualityDocLabel } from '@/lib/qualityDocLabels';
import { requestedDocs, type QualityDoc } from '../../../../workers/shared/src/business/quality-docs';
import { targetText } from '../TargetPrice';
import { countries } from '../countries';
import {
  processLabel, materialLabel, gradeLabel, finishLabel, toleranceLabel, roughnessLabel, documentationLabel,
  speedLabel, THICKNESS_PROCESSES, formatBytes, fieldId, type Translate,
} from '../quoteOptions';

interface Props extends StepComponentProps {
  skipContact?: boolean;
  /** The country was asked for although the contact step is skipped. */
  askCountry?: boolean;
  /** quote.no_account with marketing_box: the separate, unticked box for news by e-mail. */
  marketingBox?: boolean;
  /** The quality documents that can be asked for. */
  offeredDocs?: readonly QualityDoc[];
  /** quote.target_price is on. */
  askTarget?: boolean;
  goToStep: (step: 'parts' | 'contact') => void;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b border-mh-rule py-2.5 last:border-b-0 sm:grid-cols-[minmax(160px,220px)_1fr] sm:gap-4">
      <dt className="text-[14px] text-mh-muted">{label}</dt>
      <dd className="m-0 min-w-0 text-[15px] text-mh-graphite [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

export function partRows(t: Translate, part: PartDetails): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    [t('mh_q_process', 'Process'), part.process ? processLabel(t, part.process) : '-'],
    [t('mh_q_material', 'Material'), part.material ? materialLabel(t, part.material) : '-'],
  ];
  if (part.material && part.material !== 'not-sure' && part.materialSubtype) {
    rows.push([t('mh_q_grade', 'Grade'), gradeLabel(t, part.material, part.materialSubtype)]);
  }
  if (THICKNESS_PROCESSES.includes(part.process) || part.thickness) {
    rows.push([t('mh_q_thickness', 'Sheet thickness (mm)'), part.thickness ? `${part.thickness} mm` : '-']);
  }
  if (part.process === 'sheet-metal') {
    rows.push([t('mh_q_bending_short', 'Bending'), part.needsBending ? t('mh_q_yes', 'Yes') : t('mh_q_no', 'No')]);
  }
  const finish = part.surfaceTreatment === 'other'
    ? `${finishLabel(t, 'other')}: ${part.surfaceTreatmentOther}`
    : finishLabel(t, part.surfaceTreatment || 'none');
  rows.push([t('mh_q_finish', 'Finish'), finish]);
  rows.push([t('mh_q_tolerance', 'Tolerance'), toleranceLabel(t, part.tolerance)]);
  if (part.surfaceRoughness) rows.push([t('mh_q_roughness', 'Surface roughness'), roughnessLabel(t, part.surfaceRoughness)]);
  if (part.documentation && part.documentation !== 'none') rows.push([t('mh_q_documentation', 'Documentation with the parts'), documentationLabel(t, part.documentation)]);
  rows.push([t('mh_q_quantity', 'Quantity'), t('mh_q_pcs', '{{qty}} pcs', { qty: part.quantity })]);
  if (part._dimensions) {
    const d = part._dimensions;
    rows.push([t('mh_q_detected_size', 'Detected size'), `${d.x.toFixed(1)} × ${d.y.toFixed(1)} × ${d.z.toFixed(1)} mm`]);
  }
  if (part.comments) rows.push([t('mh_q_notes', 'Notes for the engineer'), part.comments]);
  return rows;
}

const StepReviewSubmit: React.FC<Props> = ({ formikProps, skipContact = false, askCountry = false, marketingBox = false, offeredDocs = [], askTarget = false, goToStep }) => {
  const { values, errors, touched, setFieldValue } = formikProps;
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const { getLocalizedPath } = useLanguage();
  const consentError = touched.termsAccepted ? (errors.termsAccepted as string | undefined) : undefined;
  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(i18n.language || 'en', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
    } catch {
      return iso.slice(0, 10);
    }
  };
  const sectionHead = 'flex items-center justify-between gap-4 border-b border-mh-rule pb-2';
  const name = [values.contact.firstName, values.contact.lastName].filter(Boolean).join(' ');
  // The stored country is the English name (the admin pages expect it); the summary shows it in the visitor's language.
  const countryName = (stored: string) => {
    const code = countries.find((c) => c.name === stored)?.code;
    if (!code) return stored;
    try {
      return new Intl.DisplayNames([i18n.language || 'en'], { type: 'region' }).of(code) ?? stored;
    } catch {
      return stored;
    }
  };
  const address = [values.address.street, [values.address.zipCode, values.address.city].filter(Boolean).join(' '), values.address.country && countryName(values.address.country)].filter(Boolean).join(', ');

  return (
    <section aria-labelledby="q-step-title" className="flex flex-col gap-8">
      <div className="flex flex-col gap-1.5">
        <h2 id="q-step-title" tabIndex={-1} className="mh-h2 !text-[28px] md:!text-[34px] outline-none">
          {t('mh_quote_step_review_title', 'Check and send')}
        </h2>
        <p className="m-0 max-w-[68ch] text-[16px] leading-[1.55] text-mh-slate">
          {t('mh_quote_step_review_intro', 'An engineer checks the files and prices every part. Nothing is ordered until you accept a quote.')}
        </p>
      </div>

      <div>
        <div className={sectionHead}>
          <h3 className="m-0 font-display text-[19px] font-extrabold tracking-[-0.01em] text-mh-graphite">{t('mh_q_parts_heading', 'Parts ({{n}})', { n: values.parts.length })}</h3>
          <button type="button" onClick={() => goToStep('parts')} className="mh-link min-h-[44px] bg-transparent text-[15px]">
            {t('mh_q_edit_parts', 'Edit parts')}
          </button>
        </div>
        {values.parts.map((part, i) => (
          <div key={part.uid ?? i} className="mt-4 rounded-[10px] border border-mh-rule px-4 pt-3">
            <h4 className={`m-0 text-[15px] text-mh-graphite [overflow-wrap:anywhere] ${part.files[0] ? 'font-mono font-semibold' : 'font-bold'}`}>
              {part.files[0]?.name ?? part.name}
            </h4>
            <dl className="m-0">
              {partRows(tr, part).map(([label, value]) => <Row key={label} label={label} value={value} />)}
              <Row
                label={t('mh_q_files', 'Files')}
                value={part.files.length
                  ? part.files.map((f) => `${f.name} (${formatBytes(f.size)})`).join(', ')
                  : t('mh_q_no_file', 'No file attached')}
              />
            </dl>
          </div>
        ))}
      </div>

      <div>
        <div className={sectionHead}>
          <h3 className="m-0 font-display text-[19px] font-extrabold tracking-[-0.01em] text-mh-graphite">{skipContact ? t('mh_quote_step_delivery_title', 'Delivery') : t('mh_q_contact_delivery', 'Contact and delivery')}</h3>
          <button type="button" onClick={() => goToStep('contact')} className="mh-link min-h-[44px] bg-transparent text-[15px]">
            {t('mh_q_edit_contact', 'Edit details')}
          </button>
        </div>
        <dl className="m-0">
          {askCountry && values.address.country && <Row label={t('mh_q_country', 'Country')} value={countryName(values.address.country)} />}
          {!skipContact && (
            <>
              <Row label={t('mh_q_name', 'Name')} value={name || '-'} />
              <Row label={t('mh_q_email', 'Work e-mail')} value={values.contact.email || '-'} />
              {values.companyName && <Row label={t('mh_q_company', 'Company')} value={values.companyName} />}
              {values.contact.phone && <Row label={t('mh_q_phone', 'Phone')} value={values.contact.phone} />}
              {values.vatId && <Row label={t('mh_q_vat', 'VAT number')} value={values.vatId} />}
              <Row label={t('mh_q_delivery_address', 'Delivery address')} value={address || '-'} />
            </>
          )}
          <Row label={t('mh_q_speed', 'Speed')} value={speedLabel(tr, values.delivery.speed)} />
          {values.delivery.maxDeliveryDate && <Row label={t('mh_q_needed_by', 'Parts needed by')} value={fmtDate(values.delivery.maxDeliveryDate)} />}
          {values.delivery.latestOfferDate && <Row label={t('mh_q_quote_by', 'Quote needed by')} value={fmtDate(values.delivery.latestOfferDate)} />}
          {requestedDocs(values.qualityDocs, offeredDocs).length > 0 && (
            <Row label={t('mh_qdoc_title', 'Quality documents')} value={<span className="flex flex-col">{requestedDocs(values.qualityDocs, offeredDocs).map((k) => <span key={k}>{qualityDocLabel(tr, k)}</span>)}</span>} />
          )}
          {askTarget && targetText(tr, values, i18n.language || 'en') && <Row label={t('mh_q_target_row', 'Your target price')} value={targetText(tr, values, i18n.language || 'en')} />}
          {values.generalNotes && <Row label={t('mh_q_general_notes', 'Notes for the whole request')} value={<span className="whitespace-pre-line">{values.generalNotes}</span>} />}
          {values.internalRequestNumber && <Row label={t('mh_q_reference', 'Your reference or PO number')} value={values.internalRequestNumber} />}
        </dl>
      </div>

      <div>
        <div className={sectionHead}>
          <h3 className="m-0 font-display text-[19px] font-extrabold tracking-[-0.01em] text-mh-graphite">{t('mh_q_price', 'Price')}</h3>
        </div>
        <dl className="m-0">
          <Row label={t('mh_q_price', 'Price')} value={t('mh_q_price_after_review', 'After engineer review')} />
          <Row label={t('mh_q_vat_label', 'VAT')} value={t('mh_q_vat_depends', 'VAT depends on your country and VAT ID')} />
        </dl>
      </div>

      <div className="flex flex-col gap-2 rounded-[10px] border border-mh-rule bg-mh-paper p-4">
        <label htmlFor={fieldId('termsAccepted')} className="flex cursor-pointer items-start gap-3 text-[15px] leading-[1.5]">
          <input
            id={fieldId('termsAccepted')}
            type="checkbox"
            checked={values.termsAccepted}
            onChange={(e) => setFieldValue('termsAccepted', e.target.checked)}
            aria-invalid={!!consentError}
            aria-describedby={consentError ? `${fieldId('termsAccepted')}-error` : undefined}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#0369A1]"
          />
          <span>
            {t('mh_q_consent', 'I agree to be contacted about this request and accept the')}{' '}
            <a href={getLocalizedPath('/privacy-policy')} target="_blank" rel="noopener" className="mh-link">
              {t('mh_q_privacy_policy', 'privacy policy')}
              <span className="sr-only"> ({t('mh_q_opens_new_tab', 'opens in a new tab')})</span>
            </a>.
          </span>
        </label>
        <FieldError id={fieldId('termsAccepted')} error={consentError} />
        {marketingBox && (
          <label htmlFor={fieldId('marketingOptIn')} className="mt-2 flex cursor-pointer items-start gap-3 border-t border-mh-rule pt-4 text-[15px] leading-[1.5]">
            <input
              id={fieldId('marketingOptIn')}
              type="checkbox"
              checked={values.marketingOptIn === true}
              onChange={(e) => setFieldValue('marketingOptIn', e.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[#0369A1]"
            />
            <span>{t('mh_q_marketing', 'Also send me occasional news and offers from Microns Hub by e-mail. I can unsubscribe at any time.')}</span>
          </label>
        )}
      </div>
    </section>
  );
};

export default StepReviewSubmit;
