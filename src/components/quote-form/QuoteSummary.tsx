// "Your request" summary of the quote form v2 (rebuild Phase 5, mockups Quote1/Quote2/MobileQuote): a sticky panel
// on the right from 1024 px, a bottom sheet below that. It holds the one primary button of the step (continue or
// send). No date or response time is promised: lead times and reply times are not confirmed (FACTS.md).
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronUp, ChevronDown, Check } from 'lucide-react';
import type { FormValues } from './types';
import { speedLabel, type Translate } from './quoteOptions';

interface Props {
  values: FormValues;
  primaryLabel: string;
  onPrimary: () => void;
  busy?: boolean;
  showSpeed: boolean;
}

export function QuoteSummary({ values, primaryLabel, onPrimary, busy, showSpeed }: Props) {
  const { t } = useTranslation();
  const tr = t as unknown as Translate;
  const [open, setOpen] = useState(false);
  const parts = values.parts;
  const pieces = parts.reduce((n, p) => n + (Number(p.quantity) > 0 ? Number(p.quantity) : 0), 0);
  const files = parts.reduce((n, p) => n + p.files.length, 0);
  const countLine = parts.length
    ? t('mh_q_summary_count', 'Parts: {{parts}}, pieces: {{pieces}}', { parts: parts.length, pieces })
    : t('mh_q_summary_empty_short', 'No parts yet');

  return (
    <aside
      aria-labelledby="q-summary-title"
      className="sticky bottom-[var(--mh-banner-h,0px)] z-30 -mx-5 border-t border-mh-rule bg-white shadow-[0_-10px_30px_-14px_rgba(15,23,42,0.25)] sm:mx-0 sm:rounded-t-[10px] sm:border-x lg:bottom-auto lg:top-6 lg:z-auto lg:self-start lg:rounded-[10px] lg:border lg:border-mh-rule lg:shadow-none"
    >
      {/* Bottom sheet handle (below 1024 px) */}
      <div className="flex items-center justify-between gap-3 px-5 pt-3 lg:hidden">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="q-summary-body"
          className="flex min-h-[44px] cursor-pointer items-center gap-2 bg-transparent text-left text-[15px] font-bold text-mh-graphite"
        >
          {open ? <ChevronDown className="h-5 w-5" aria-hidden="true" /> : <ChevronUp className="h-5 w-5" aria-hidden="true" />}
          <span>{countLine}</span>
          <span className="sr-only">{open ? t('mh_q_summary_hide', 'Hide your request') : t('mh_q_summary_show', 'Show your request')}</span>
        </button>
        <span className="text-[14px] text-mh-muted">{t('mh_q_price_after_review_short', 'Price after review')}</span>
      </div>

      <div id="q-summary-body" className={`${open ? 'block' : 'hidden'} max-h-[55vh] overflow-y-auto px-5 pt-3 lg:block lg:max-h-none lg:overflow-visible lg:p-6 lg:pb-0`}>
        <h3 id="q-summary-title" className="m-0 text-[18px] font-extrabold leading-[1.3] tracking-[-0.01em] text-mh-graphite">{t('mh_q_summary_title', 'Your request')}</h3>
        {parts.length === 0 ? (
          <p className="mb-0 mt-3 text-[14px] text-mh-muted">{t('mh_q_summary_empty', 'Your parts appear here as you add files.')}</p>
        ) : (
          <ul className="m-0 mt-3 flex list-none flex-col p-0 text-[14px]">
            {parts.map((p, i) => (
              <li key={p.uid ?? i} className="flex justify-between gap-3 border-t border-mh-rule py-3">
                <span className={`min-w-0 truncate text-mh-graphite ${p.files[0] ? 'font-mono text-[13px] font-medium' : 'font-semibold'}`}>{p.files[0]?.name ?? p.name}</span>
                <span className="shrink-0 font-mono text-[13px] text-mh-muted">{t('mh_q_pcs', '{{qty}} pcs', { qty: Number(p.quantity) || 0 })}</span>
              </li>
            ))}
          </ul>
        )}
        <dl className="m-0 mt-2 flex flex-col gap-2 rounded-[8px] border border-mh-rule bg-mh-paper p-4 text-[14px]">
          {files > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="text-mh-muted">{t('mh_q_files', 'Files')}</dt>
              <dd className="m-0 text-right font-semibold text-mh-graphite">{t('mh_q_summary_files', '{{n}}, uploaded when you send', { n: files })}</dd>
            </div>
          )}
          {showSpeed && (
            <div className="flex justify-between gap-3">
              <dt className="text-mh-muted">{t('mh_q_speed', 'Speed')}</dt>
              <dd className="m-0 text-right font-semibold text-mh-graphite">{speedLabel(tr, values.delivery.speed)}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-mh-muted">{t('mh_q_price', 'Price')}</dt>
            <dd className="m-0 text-right font-semibold text-mh-graphite">{t('mh_q_price_after_review', 'After engineer review')}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-mh-muted">{t('mh_q_vat_label', 'VAT')}</dt>
            <dd className="m-0 text-right font-semibold text-mh-graphite">{t('mh_q_vat_depends', 'VAT depends on your country and VAT ID')}</dd>
          </div>
        </dl>
        <ul className="m-0 mt-4 hidden list-none flex-col gap-2 p-0 text-[14px] leading-[1.5] text-mh-muted lg:flex">
          <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mh-teal" aria-hidden="true" /><span>{t('mh_q_no_account', 'No account or password needed')}</span></li>
          <li className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-mh-teal" aria-hidden="true" /><span>{t('mh_q_no_order_yet', 'Nothing is ordered until you accept a quote')}</span></li>
        </ul>
      </div>

      <div className="px-5 pb-4 pt-3 lg:p-6">
        <button type="button" onClick={onPrimary} disabled={busy} aria-busy={busy || undefined} className="mh-btn mh-btn-action w-full disabled:cursor-wait disabled:opacity-80">
          {primaryLabel}
        </button>
      </div>
    </aside>
  );
}
