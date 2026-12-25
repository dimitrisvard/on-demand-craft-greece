// The optional target price of the quote form (flag quote.target_price, roadmap WP 9.4). Rules: the shared file
// workers/shared/src/business/target-price.ts. The amount is typed as the visitor writes numbers; the line below the field
// shows how it was read. Nothing fills the field but the visitor.
import { useEffect } from 'react';
import { getIn, type FormikProps } from 'formik';
import { useTranslation } from 'react-i18next';
import { typedTarget, type TargetPrice as Target } from '../../../workers/shared/src/business/target-price';
import type { FormValues } from './types';
import { Field, controlClass, describedBy } from './fields';
import { fieldId, type Translate } from './quoteOptions';

export const targetExample = (lang: string): string => new Intl.NumberFormat(lang, { minimumFractionDigits: 2 }).format(12.5);

const basisLabel = (t: Translate, basis: Target['basis']): string =>
  basis === 'piece' ? t('mh_q_target_piece', 'per piece') : t('mh_q_target_total', 'for the whole request');

/** "12.50 EUR, per piece" in the visitor's language, or null when nothing valid is typed. */
export function targetText(t: Translate, values: FormValues, lang: string): string | null {
  const target = typedTarget(values.targetPrice, values.targetBasis, values.parts.length, lang);
  if (!target) return null;
  const amount = new Intl.NumberFormat(lang, { style: 'currency', currency: 'EUR', maximumFractionDigits: 4 }).format(target.amount);
  return `${amount}, ${basisLabel(t, target.basis)}`;
}

export function TargetPrice({ formikProps, fieldset, legend }: { formikProps: FormikProps<FormValues>; fieldset: string; legend: string }) {
  const { values, errors, touched, handleBlur, setFieldValue, setValues } = formikProps;
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const lang = i18n.language || 'en';
  const id = fieldId('targetPrice');
  const error = getIn(touched, 'targetPrice') ? (getIn(errors, 'targetPrice') as string | undefined) : undefined;
  const one = values.parts.length === 1;
  const basis: Target['basis'] = one && values.targetBasis === 'piece' ? 'piece' : 'total';
  const read = targetText(tr, values, lang);
  const hint = t('mh_q_target_hint', 'Only our team sees it. It helps the engineer; our quote can be different.');

  // A price for one piece does not become one for all parts when a second part is added: it is asked for again.
  const stale = !one && values.targetBasis === 'piece';
  useEffect(() => {
    if (stale) void setValues((v) => ({ ...v, targetPrice: '', targetBasis: 'total' }));
  }, [stale, setValues]);

  return (
    <fieldset className={fieldset} data-testid="target-price">
      <legend className={legend}>{t('mh_q_target_title', 'Do you have a target price?')}</legend>
      <div className="grid items-start gap-4 [grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr))]">
        <Field id={id} label={t('mh_q_target_label', 'Target price in EUR, without VAT')} optional hint={hint} error={error}>
          <input
            id={id}
            name="targetPrice"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            maxLength={20}
            placeholder={targetExample(lang)}
            value={values.targetPrice ?? ''}
            onChange={(e) => void setFieldValue('targetPrice', e.target.value)}
            onBlur={handleBlur}
            aria-invalid={!!error}
            aria-describedby={describedBy(id, hint, error)}
            className={controlClass(!!error)}
          />
          <p className="m-0 min-h-[22px] text-[14px] font-semibold text-mh-graphite" role="status">{read}</p>
        </Field>
        {one ? (
          <div role="radiogroup" aria-label={t('mh_q_target_for', 'The price is')} className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold leading-[1.4] text-mh-graphite" aria-hidden="true">{t('mh_q_target_for', 'The price is')}</span>
            {(['piece', 'total'] as const).map((b) => (
              <label key={b} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[16px] text-mh-graphite">
                <input type="radio" name="targetBasis" value={b} checked={basis === b} onChange={() => void setFieldValue('targetBasis', b)} className="h-5 w-5 shrink-0 accent-[#0369A1]" />
                {basisLabel(tr, b)}
              </label>
            ))}
          </div>
        ) : (
          <p className="m-0 text-[14px] text-mh-muted sm:pt-7">{t('mh_q_target_all', 'With several parts: one price for the whole request.')}</p>
        )}
      </div>
    </fieldset>
  );
}
