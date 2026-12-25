// Company, VAT number and addresses, asked when a customer accepts a quote while quote.no_account is on (roadmap
// WP 2.1): the quote form no longer asks for them. The server decides (quote_accept refuses without them); this form
// only collects them and says what is missing. Values the customer gave before are filled in.
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CONTACT } from '@/design/facts';
import { countries } from '@/components/quote-form/countries';
import { Field, controlClass } from '@/components/quote-form/fields';
import { detailsComplete, type AcceptAddress, type AcceptDetails } from './acceptDetails';

interface Props {
  initial: AcceptDetails;
  busy: boolean;
  onSubmit: (details: AcceptDetails) => void;
  /** What stands above the button (roadmap WP 8.2). */
  children?: ReactNode;
}

/** Country names in the reader's language; the stored value is the English name, as in the quote form. */
function countryOptions(lang: string) {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' });
  } catch {
    names = null;
  }
  return countries.map((c) => ({ value: c.name, label: names?.of(c.code) ?? c.name })).sort((a, b) => a.label.localeCompare(b.label, lang));
}

export function AcceptDetailsForm({ initial, busy, onSubmit, children }: Props) {
  const { t, i18n } = useTranslation();
  const [company, setCompany] = useState(initial.company_name);
  const [vat, setVat] = useState(initial.vat_id);
  const [billing, setBilling] = useState<AcceptAddress>(initial.billing);
  const [same, setSame] = useState(!initial.delivery);
  const [delivery, setDelivery] = useState<AcceptAddress>(initial.delivery ?? { address: '', city: '', zip_code: '', country: '' });
  const [error, setError] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const details: AcceptDetails = { company_name: company.trim(), vat_id: vat.trim(), billing, ...(same ? {} : { delivery }) };
    const ok = detailsComplete(details);
    setError(!ok);
    if (ok) onSubmit(details);
  };

  const input = (id: string, label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <Field id={id} label={label}>
      <input id={id} value={value} autoComplete={autoComplete} aria-required maxLength={200} onChange={(e) => set(e.target.value)} className={controlClass(error && !value.trim())} />
    </Field>
  );

  const address = (prefix: 'billing' | 'delivery', legend: string, value: AcceptAddress, set: (v: AcceptAddress) => void) => {
    const auto = prefix === 'billing' ? 'billing' : 'shipping';
    return (
      <fieldset className="m-0 mt-4 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-2 p-0 font-bold text-[15px] text-mh-graphite">{legend}</legend>
        {input(`accept-${prefix}-street`, t('mh_q_street', 'Street and number'), value.address, (v) => set({ ...value, address: v }), `${auto} street-address`)}
        {input(`accept-${prefix}-zip`, t('mh_q_postal_code', 'Postal code'), value.zip_code, (v) => set({ ...value, zip_code: v }), `${auto} postal-code`)}
        {input(`accept-${prefix}-city`, t('mh_q_city', 'City'), value.city, (v) => set({ ...value, city: v }), `${auto} address-level2`)}
        <Field id={`accept-${prefix}-country`} label={t('mh_q_country', 'Country')}>
          <select id={`accept-${prefix}-country`} value={value.country} autoComplete={`${auto} country-name`} aria-required onChange={(e) => set({ ...value, country: e.target.value })} className={controlClass(error && !value.country)}>
            <option value="">{t('mh_q_choose', 'Choose')}</option>
            {countryOptions(i18n.language || 'en').map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        </Field>
      </fieldset>
    );
  };

  return (
    <form noValidate onSubmit={submit} className="mt-4 border-t border-mh-rule pt-4" aria-labelledby="accept-details">
      <h3 id="accept-details" className="m-0 font-bold text-[16px] text-mh-graphite">{t('mh_portal_details_title', 'Details for the order')}</h3>
      <p className="m-0 mt-1 mb-4 mh-small mh-muted">{t('mh_portal_details_intro', 'We need these for the invoice and the delivery.')}</p>
      <div className="flex flex-col gap-3">
        {input('accept-company', t('mh_q_company', 'Company'), company, setCompany, 'organization')}
        {input('accept-vat', t('mh_q_vat', 'VAT number'), vat, setVat, 'off')}
        <p className="m-0 -mt-1 mh-small mh-muted">
          <a className="mh-link" href={`mailto:${CONTACT.email}`}>{t('mh_portal_details_no_vat', 'No VAT number? Write to us before you accept.')}</a>
        </p>
      </div>
      {address('billing', t('mh_portal_details_billing', 'Billing address'), billing, setBilling)}
      <label className="mt-4 flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px]">
        <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#0369A1]" />
        <span>{t('mh_portal_details_same', 'Deliver to the billing address')}</span>
      </label>
      {!same && address('delivery', t('mh_portal_details_delivery', 'Delivery address'), delivery, setDelivery)}
      {error && <p role="alert" className="m-0 mt-4 text-[14px] font-semibold text-mh-problem">{t('mh_portal_err_details', 'Please fill in the company, the VAT number and every line of the addresses.')}</p>}
      {children}
      <button type="submit" className="mh-btn mh-btn-action w-full mt-4" disabled={busy}>{t('mh_portal_accept', 'Accept quote and order')}</button>
    </form>
  );
}
