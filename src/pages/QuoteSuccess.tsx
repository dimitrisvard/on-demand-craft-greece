import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSiteFlag } from '@/lib/siteFlags';
import { trackUserInteraction } from '@/utils/analytics';
import { CheckCircle2 } from 'lucide-react';
import { MhButton } from '@/design';
import { StatusPill } from '@/components/customer-portal/StatusPill';

interface SuccessState {
  rfqNumber?: string;
  partCount?: number;
  stored?: string[];
  missing?: string[];
  ndaVersion?: string;
}

/**
 * After an anonymous request (rebuild Phase 1, item 4): the number, what was received, what happens next and how to
 * send a missing file. Conversion events are sent by the form itself, once, when the request is created.
 * Design system since p4-misc-pages; no response-time or staffing promise (docs/rebuild/FACTS.md F-13).
 * While quote.no_account is on (roadmap WP 2.1) the confirmation mail carries a link into the portal: the page says so
 * instead of offering an account, with the same words for every address.
 * While quote.nda is on (roadmap WP 2.5) it names the agreement the request is linked to and, only once confirmed, the
 * confidentiality sentence.
 * noindex: a confirmation page has nothing to rank for.
 */
const QuoteSuccess = () => {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  const state = (useLocation().state ?? {}) as SuccessState;
  const noAccount = useSiteFlag('quote.no_account').on;
  const nda = useSiteFlag('quote.nda');
  const stored = state.stored ?? [];
  const missing = state.missing ?? [];
  const title = t('mh_quote_success_title', 'Request received');

  const steps = [
    t('mh_quote_success_step_review', 'We review your request, files and specifications.'),
    t('mh_quote_success_step_reply', 'We reply with a quote, or with questions if something is unclear.'),
    t('quote_success_step_accept', 'You accept the quote and we start production.'),
  ];

  return (
    <main id="main" className="mh bg-mh-paper">
      <SEOMeta title={`${title} | Microns Hub`} noindex />
      <div className="mh-wrap pt-10 pb-20 md:pt-14 md:pb-24">
        <div className="max-w-[780px] rounded-[10px] border border-mh-rule bg-white p-6 md:p-10">
          <span aria-hidden="true" className="mb-5 inline-flex h-[46px] w-[46px] items-center justify-center rounded-[10px] bg-[#ECFDF5] text-[#047857]">
            <CheckCircle2 className="h-6 w-6" />
          </span>
          <h1 className="mh-h1">{title}</h1>
          <p className="mh-lead mt-5 mb-0" role="status">
            {state.rfqNumber
              ? t('quote_success_number', 'Your request number is {{number}}. We have sent a confirmation to your e-mail address.', { number: state.rfqNumber })
              : t('mh_quote_success_message', 'Thank you for your request. We have received it and will review it.')}
          </p>

          {nda.on && (state.ndaVersion || nda.value.confidential_line === true) ? (
            <div className="mt-4 flex flex-col gap-1" data-testid="nda-success">
              {state.ndaVersion ? <p className="m-0">{t('mh_nda_success', 'This request is linked to the non-disclosure agreement you accepted (version {{version}}).', { version: state.ndaVersion })}</p> : null}
              {nda.value.confidential_line === true ? <p className="m-0">{t('mh_nda_confidential', 'We treat your files as confidential.')}</p> : null}
            </div>
          ) : null}

          {stored.length || missing.length ? (
            <section className="mt-10" aria-labelledby="qs-files">
              <h2 id="qs-files" className="mh-h3 mb-4">{t('quote_success_files', 'Files')}</h2>
              <ul className="list-none m-0 p-0 overflow-hidden rounded-[10px] border border-mh-rule divide-y divide-mh-rule">
                {stored.map((name) => (
                  <li key={`s-${name}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3">
                    <span className="break-all font-mono text-[14px] text-mh-graphite">{name}</span>
                    <StatusPill tone="ok">{t('quote_upload_state_done', 'Stored')}</StatusPill>
                  </li>
                ))}
                {missing.map((name) => (
                  <li key={`m-${name}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-3">
                    <span className="break-all font-mono text-[14px] text-mh-graphite">{name}</span>
                    <StatusPill tone="problem">{t('quote_success_not_received', 'Not received')}</StatusPill>
                  </li>
                ))}
              </ul>
              {missing.length ? (
                <p className="mt-4 mb-0">
                  {t('quote_success_missing_help', 'Please reply to the confirmation e-mail with the missing files attached, or send them to info@micronshub.eu with your request number.')}
                </p>
              ) : null}
            </section>
          ) : null}

          <section className="mt-12" aria-labelledby="qs-next">
            <h2 id="qs-next" className="mh-h3">{t('quote_success_what_next', 'What happens next?')}</h2>
            <ol className="list-none mt-4 mb-0 p-0 flex flex-col gap-3">
              {steps.map((s, i) => (
                <li key={i} className="flex items-start gap-4 rounded-[10px] border border-mh-rule bg-mh-paper p-4">
                  <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-mh-tint font-mono text-[14px] font-semibold text-mh-teal" aria-hidden="true">{i + 1}</span>
                  <span className="pt-1.5 text-mh-slate">{s}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="mt-10 rounded-[10px] border border-[#BAE6FD] bg-[#F0F9FF] p-5 md:p-6" aria-labelledby="qs-track">
            <h2 id="qs-track" className="font-extrabold text-[18px] tracking-[-0.01em] text-mh-graphite m-0 mb-2">{t('quote_success_track_title', 'Track this request online')}</h2>
            {noAccount ? (
              <p className="m-0 mh-muted">{t('mh_quote_success_link', 'We have e-mailed you a link that opens this request in your portal. It works once, within 7 days, and needs no password.')}</p>
            ) : (<>
            <p className="m-0 mb-3 mh-muted">
              {t('quote_success_track_desc', 'Create an account with the same e-mail address to see the quote and its status in your portal.')}
            </p>
            <Link
              to={`${getLocalizedPath('/login')}?tab=register`}
              onClick={() => trackUserInteraction('click', 'quote_success_create_account')}
              className="mh-link"
            >
              {t('quote_form_create_account', 'Create an account')}
            </Link>
            </>)}
          </section>

          <div className="mt-10 flex flex-wrap gap-3 border-t border-mh-rule pt-8">
            <MhButton
              to={getLocalizedPath('/quote')}
              onClick={() => trackUserInteraction('click', 'quote_success_submit_another')}
            >
              {t('mh_quote_success_submit_another', 'Send another request')}
            </MhButton>
            <MhButton
              variant="outline"
              to={getLocalizedPath('/')}
              onClick={() => trackUserInteraction('click', 'quote_success_return_home')}
            >
              {t('mh_quote_success_return_home', 'Go to the home page')}
            </MhButton>
          </div>
        </div>
      </div>
    </main>
  );
};

export default QuoteSuccess;
