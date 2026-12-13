import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import SEOMeta from '@/components/SEOMeta';
import { useLanguage } from '@/contexts/LanguageContext';
import { trackUserInteraction } from '@/utils/analytics';
import { MhButton, StatusMark } from '@/design';

interface SuccessState {
  rfqNumber?: string;
  partCount?: number;
  stored?: string[];
  missing?: string[];
}

/**
 * After an anonymous request (rebuild Phase 1, item 4): the number, what was received, what happens next and how to
 * send a missing file. Conversion events are sent by the form itself, once, when the request is created.
 * Design system since p4-misc-pages; no response-time or staffing promise (docs/rebuild/FACTS.md F-13).
 * noindex: a confirmation page has nothing to rank for.
 */
const QuoteSuccess = () => {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  const state = (useLocation().state ?? {}) as SuccessState;
  const stored = state.stored ?? [];
  const missing = state.missing ?? [];
  const title = t('mh_quote_success_title', 'Request received');

  const steps = [
    t('mh_quote_success_step_review', 'We review your request, files and specifications.'),
    t('mh_quote_success_step_reply', 'We reply with a quote, or with questions if something is unclear.'),
    t('quote_success_step_accept', 'You accept the quote and we start production.'),
  ];

  return (
    <main id="main" className="mh">
      <SEOMeta title={`${title} | Microns Hub`} noindex />
      <div className="mh-wrap pt-12 pb-20 md:pt-16 md:pb-24">
        <div className="max-w-[68ch]">
          <h1 className="mh-h1">{title}</h1>
          <p className="mh-lead mt-6 mb-0" role="status">
            {state.rfqNumber
              ? t('quote_success_number', 'Your request number is {{number}}. We have sent a confirmation to your e-mail address.', { number: state.rfqNumber })
              : t('mh_quote_success_message', 'Thank you for your request. We have received it and will review it.')}
          </p>

          {stored.length || missing.length ? (
            <section className="mt-10" aria-labelledby="qs-files">
              <h2 id="qs-files" className="mh-h3 mb-4">{t('quote_success_files', 'Files')}</h2>
              <ul className="list-none m-0 p-0 border-t-[1.5px] border-mh-graphite">
                {stored.map((name) => (
                  <li key={`s-${name}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 border-b border-mh-rule">
                    <span className="break-all">{name}</span>
                    <StatusMark tone="ok">{t('quote_upload_state_done', 'Stored')}</StatusMark>
                  </li>
                ))}
                {missing.map((name) => (
                  <li key={`m-${name}`} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 border-b border-mh-rule">
                    <span className="break-all">{name}</span>
                    <StatusMark tone="problem">{t('quote_success_not_received', 'Not received')}</StatusMark>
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
            <ol className="list-none mt-4 mb-0 p-0">
              {steps.map((s, i) => (
                <li key={i} className="flex gap-5 border-t-[1.5px] border-mh-graphite py-4">
                  <span className="font-display font-bold text-[32px] leading-none w-6 shrink-0" aria-hidden="true">{i + 1}</span>
                  <span className="pt-1">{s}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="mt-10 border-t-[1.5px] border-mh-graphite pt-6" aria-labelledby="qs-track">
            <h2 id="qs-track" className="font-bold text-[18px] m-0 mb-2">{t('quote_success_track_title', 'Track this request online')}</h2>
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
          </section>

          <div className="mt-12 flex flex-wrap gap-3">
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
