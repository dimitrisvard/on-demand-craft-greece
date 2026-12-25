// The choices of a quote on the portal quote page (roadmap WP 2.4): one option per part, a quantity with standard or
// express delivery, with the prices of the offer PDF. Parts without a choice are not shown here.
import { useTranslation } from 'react-i18next';
import type { OfferLine } from '../../../workers/shared/src/business/quote-options';
import type { Picks } from './portalQuote';

export interface ChoicePickerProps {
  lines: OfferLine[];
  /** Name of a line's part. */
  nameOf: (line: OfferLine) => string;
  picked: Picks;
  onPick: (lineNo: number, pick: Picks[number]) => void;
  money: (n: number) => string;
  disabled: boolean;
}

export function ChoicePicker({ lines, nameOf, picked, onPick, money, disabled }: ChoicePickerProps) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="mh-portal-choice" className="rounded-[10px] bg-white border border-mh-rule p-5 md:p-6" data-testid="quote-choices">
      <h2 id="mh-portal-choice" className="m-0 font-bold text-[18px] tracking-[-0.01em] text-mh-graphite">{t('mh_portal_choice_title', 'Choose quantity and delivery')}</h2>
      <p className="m-0 mt-1 mh-muted">{t('mh_portal_choice_body', 'Pick one option per part. The total and your order follow your choice.')}</p>
      {lines.filter((l) => l.options.length > 1).map((l) => (
        <fieldset key={l.line_no} disabled={disabled} className="m-0 mt-5 p-0 border-0 min-w-0">
          <legend className="p-0 font-mono text-[14px] font-semibold text-mh-graphite [overflow-wrap:anywhere]">{nameOf(l)}</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {l.options.map((o) => {
              const on = picked[l.line_no]?.qty === o.qty && picked[l.line_no]?.speed === o.speed;
              return (
                <label key={`${o.qty}-${o.speed}`} className={`flex gap-3 rounded-[10px] border p-3 cursor-pointer min-h-[44px] ${on ? 'border-mh-teal bg-mh-tint' : 'border-mh-rule bg-white'}`}>
                  <input type="radio" name={`choice-${l.line_no}`} checked={on} onChange={() => onPick(l.line_no, { qty: o.qty, speed: o.speed })} className="mt-1 shrink-0 accent-mh-teal" />
                  <span className="min-w-0 text-[14.5px]">
                    <span className="block font-mono text-[14px] font-semibold text-mh-graphite [overflow-wrap:anywhere]">
                      {t('mh_portal_line_priced', '{{qty}} × {{unit}} = {{total}}', { qty: o.qty, unit: money(o.unit_price), total: money(o.line_total) })}
                    </span>
                    <span className="block mh-small mh-muted">
                      {o.speed === 'express' ? t('mh_portal_speed_express', 'Express delivery') : t('mh_portal_speed_standard', 'Standard delivery')}, {t('mh_portal_working_days', 'working days: {{days}}', { days: o.days })}
                    </span>
                    {o.qty === l.qty && o.speed === 'standard' && <span className="block mh-small mh-muted">{t('mh_portal_choice_requested', 'as you requested')}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
    </section>
  );
}
