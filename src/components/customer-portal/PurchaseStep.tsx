// The purchase order and the check of the VAT number at acceptance (roadmap WP 8.2, flags portal.po_terms and
// portal.vat_check). With both off nothing is asked, nothing is shown, and accepting is what it was.
//
//   const purchase = usePurchaseStep(rfq);
//   {purchase.view}                                   above the accept button
//   const ready = await purchase.prepare(details);    before quote_accept; null = the customer has something to look at
//
// Rules
//   - The option appears only for a customer the server names, with the term the owner entered. quote_accept decides again.
//   - A wrong VAT number stops the first click only: the customer is asked to check it, and the next click with the same
//     number goes on. No answer of the register never stops anybody and is not mentioned.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FieldError, controlClass, describedBy } from '@/components/quote-form/fields';
import { useSiteFlag } from '@/lib/siteFlags';
import { fetchPurchaseOffer, uploadPurchaseOrder, vatNeedsLook } from '@/lib/purchaseTerms';
import { PO_FILE_MAX_BYTES, PO_NUMBER_MAX, poNumberOf, type PurchaseTerms } from '../../../workers/shared/src/business/purchase-terms';
import type { AcceptDetails } from './acceptDetails';
import type { PortalRfq } from './portalQuote';

const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,.pdf,.heic';

export interface PurchaseStep {
  view: ReactNode;
  /** A file is on its way. */
  busy: boolean;
  prepare(details?: AcceptDetails): Promise<{ terms?: PurchaseTerms } | null>;
}

export function usePurchaseStep(rfq: PortalRfq | null): PurchaseStep {
  const { t } = useTranslation();
  const vatOn = useSiteFlag('portal.vat_check').on;
  const poOn = useSiteFlag('portal.po_terms').on;
  const [offer, setOffer] = useState<{ payment_days: number } | null>(null);
  const [chosen, setChosen] = useState(false);
  const [number, setNumber] = useState('');
  const [numberError, setNumberError] = useState(false);
  const [file, setFile] = useState<{ id: string; name: string } | null>(null);
  const [fileState, setFileState] = useState<'idle' | 'uploading' | 'failed'>('idle');
  const [warned, setWarned] = useState<string | null>(null);
  const notice = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!poOn || !rfq || rfq.status !== 'sent') return undefined;
    let open = true;
    void fetchPurchaseOffer(rfq.id).then((o) => { if (open) setOffer(o); });
    return () => { open = false; };
  }, [poOn, rfq]);
  useEffect(() => { if (warned) notice.current?.focus(); }, [warned]);

  const take = async (picked: File | undefined) => {
    if (!picked || !rfq) return;
    setFileState('uploading');
    const stored = picked.size > 0 && picked.size <= PO_FILE_MAX_BYTES ? await uploadPurchaseOrder(rfq.id, picked) : null;
    if (stored) setFile(stored);
    setFileState(stored ? 'idle' : 'failed');
  };

  const prepare: PurchaseStep['prepare'] = async (details) => {
    let terms: PurchaseTerms | undefined;
    if (offer && chosen) {
      const po = poNumberOf(number);
      setNumberError(!po);
      if (!po) {
        document.getElementById('accept-po-number')?.focus();
        return null;
      }
      terms = { po_number: po, payment_days: offer.payment_days, ...(file ? { file_id: file.id } : {}) };
    }
    if (vatOn && rfq) {
      const asked = details ? `${details.vat_id}|${details.billing.country}` : '-';
      if (warned !== asked && (await vatNeedsLook(rfq.id, details?.vat_id, details?.billing.country))) {
        setWarned(asked);
        return null;
      }
      if (warned !== asked) setWarned(null);
    }
    return { terms };
  };

  const po = offer && (
    <div className="mt-4 border-t border-mh-rule pt-3">
      <label className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[15px]">
        <input type="checkbox" checked={chosen} aria-describedby="accept-po-note" onChange={(e) => setChosen(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#0369A1]" />
        <span>{t('mh_portal_po_title', 'Pay by invoice against our purchase order')}</span>
      </label>
      <p id="accept-po-note" className="m-0 mh-small mh-muted">{t('mh_portal_po_note', 'Payable within {{days}} days of the invoice.', { days: offer.payment_days })}</p>
      {chosen && (
        <div className="mt-3 flex flex-col gap-3">
          <Field id="accept-po-number" label={t('mh_portal_po_number', 'Your purchase order number')} required error={numberError ? t('mh_portal_po_number_error', 'Enter the number of your purchase order: at most 40 characters, only letters, digits, spaces and . / _ # -') : undefined}>
            <input
              id="accept-po-number" value={number} maxLength={PO_NUMBER_MAX} autoComplete="off" aria-required aria-invalid={numberError} aria-describedby={describedBy('accept-po-number', undefined, numberError ? 'x' : undefined)}
              onChange={(e) => { setNumber(e.target.value); setNumberError(false); }} className={controlClass(numberError)}
            />
          </Field>
          {file ? (
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 text-[15px]">
              <span className="min-w-0 [overflow-wrap:anywhere]">{file.name}</span>
              <button type="button" className="mh-link min-h-[44px] cursor-pointer border-0 bg-transparent p-0" onClick={() => setFile(null)}>{t('mh_portal_po_file_remove', 'Remove file')}</button>
            </div>
          ) : (
            <Field id="accept-po-file" label={t('mh_portal_po_file', 'Purchase order as a file')} optional hint={t('mh_portal_po_file_hint', 'PDF or picture, at most 10 MB')}>
              <input
                id="accept-po-file" type="file" accept={ACCEPT} disabled={fileState === 'uploading'} aria-describedby={describedBy('accept-po-file', 'x', fileState === 'failed' ? 'x' : undefined)}
                onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ''; }} className={controlClass(fileState === 'failed')}
              />
            </Field>
          )}
          {fileState === 'uploading' && <p role="status" className="m-0 mh-small mh-muted">{t('mh_portal_po_file_uploading', 'The file is being uploaded')}</p>}
          {fileState === 'failed' && <div role="alert"><FieldError id="accept-po-file" error={t('mh_portal_po_file_error', 'This file could not be stored. Use a PDF or a picture of at most 10 MB, or accept without it.')} /></div>}
        </div>
      )}
    </div>
  );

  return {
    busy: fileState === 'uploading',
    prepare,
    view: (
      <>
        {po}
        {warned && (
          <p ref={notice} role="alert" tabIndex={-1} className="m-0 mt-4 rounded-[8px] border border-mh-problem p-3 text-[15px] text-mh-graphite focus:outline-none">
            {t('mh_portal_vat_check', 'We could not confirm your VAT number in the EU register (VIES). Please check it. If it is correct, accept again: your order goes ahead and we look into the number.')}
          </p>
        )}
      </>
    ),
  };
}
