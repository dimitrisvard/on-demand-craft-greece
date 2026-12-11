import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { trackUserInteraction } from '@/utils/analytics';

interface SuccessState {
  rfqNumber?: string;
  partCount?: number;
  stored?: string[];
  missing?: string[];
}

/**
 * After an anonymous request (rebuild Phase 1, item 4): the number, what was received, what happens next and how to
 * send a missing file. Conversion events are sent by the form itself, once, when the request is created.
 */
const QuoteSuccess = () => {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  const state = (useLocation().state ?? {}) as SuccessState;
  const stored = state.stored ?? [];
  const missing = state.missing ?? [];

  return (
    <div className="min-h-screen pt-10 pb-16 bg-white">
      <div className="mx-auto max-w-2xl px-5">
        <h1 className="text-3xl md:text-4xl font-bold text-[#23282B] mb-3">
          {t('quote_success_title', 'Request received')}
        </h1>
        {state.rfqNumber ? (
          <p className="text-lg text-[#23282B] mb-6">
            {t('quote_success_number', 'Your request number is {{number}}. We have sent a confirmation to your e-mail address.', { number: state.rfqNumber })}
          </p>
        ) : (
          <p className="text-lg text-[#23282B] mb-6">{t('quote_success_message')}</p>
        )}

        {stored.length || missing.length ? (
          <div className="border-y border-[#C5CCCE] py-4 mb-6">
            <h2 className="text-base font-semibold text-[#23282B] mb-2">{t('quote_success_files', 'Files')}</h2>
            <ul className="space-y-1 text-[15px]">
              {stored.map((name) => (
                <li key={`s-${name}`} className="flex items-center gap-2">
                  <span aria-hidden="true" className="inline-block w-[9px] h-[9px] bg-[#2F7D4F]" />
                  <span>{name}</span>
                  <span className="text-[#5A6367]">{t('quote_upload_state_done', 'Stored')}</span>
                </li>
              ))}
              {missing.map((name) => (
                <li key={`m-${name}`} className="flex items-center gap-2">
                  <span aria-hidden="true" className="inline-block w-[9px] h-[9px] bg-[#C0362C]" />
                  <span>{name}</span>
                  <span className="text-[#5A6367]">{t('quote_success_not_received', 'Not received')}</span>
                </li>
              ))}
            </ul>
            {missing.length ? (
              <p className="mt-3 text-[15px] text-[#23282B]">
                {t('quote_success_missing_help', 'Please reply to the confirmation e-mail with the missing files attached, or send them to info@micronshub.eu with your request number.')}
              </p>
            ) : null}
          </div>
        ) : null}

        <h2 className="text-xl font-semibold text-[#23282B] mb-3">{t('quote_success_what_next', 'What happens next?')}</h2>
        <ol className="list-decimal pl-5 space-y-2 text-[17px] leading-[27px] text-[#23282B] mb-8">
          <li>{t('quote_success_step_review', 'An engineer reviews your files and specifications.')}</li>
          <li>{t('quote_success_step_reply', 'We reply within one working day with a fixed price and lead time, or with questions.')}</li>
          <li>{t('quote_success_step_accept', 'You accept the quote and we start production.')}</li>
        </ol>

        <div className="border border-[#C5CCCE] p-5 mb-8">
          <h2 className="text-base font-semibold text-[#23282B] mb-1">{t('quote_success_track_title', 'Track this request online')}</h2>
          <p className="text-[15px] text-[#5A6367] mb-3">
            {t('quote_success_track_desc', 'Create an account with the same e-mail address to see the quote and its status in your portal.')}
          </p>
          <Link
            to={`${getLocalizedPath('/login')}?tab=register`}
            onClick={() => trackUserInteraction('click', 'quote_success_create_account')}
            className="text-[#23282B] font-semibold underline decoration-[#00C4C4] decoration-2 underline-offset-4"
          >
            {t('quote_form_create_account', 'Create an account')}
          </Link>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <Link
            to={getLocalizedPath('/quote')}
            onClick={() => trackUserInteraction('click', 'quote_success_submit_another')}
            className="inline-flex justify-center items-center px-5 py-3 rounded bg-[#FF5722] text-[#23282B] font-semibold focus:outline focus:outline-2 focus:outline-[#007C7C]"
          >
            {t('quote_success_submit_another')}
          </Link>
          <Link
            to={getLocalizedPath('/')}
            onClick={() => trackUserInteraction('click', 'quote_success_return_home')}
            className="inline-flex justify-center items-center px-5 py-3 rounded border border-[#8A9498] text-[#23282B] font-semibold focus:outline focus:outline-2 focus:outline-[#007C7C]"
          >
            {t('quote_success_return_home')}
          </Link>
        </div>
      </div>
    </div>
  );
};

export default QuoteSuccess;
