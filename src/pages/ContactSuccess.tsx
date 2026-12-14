import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Check } from 'lucide-react';
import { HeroGrid } from '@/components/content/HeroGrid';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { trackUserInteraction, trackContactFormSubmitSuccess } from '@/utils/analytics';

const ContactSuccess = () => {
  const { t } = useTranslation();
  const { getLocalizedPath } = useLanguage();
  const navigate = useNavigate();

  useEffect(() => {
    // Track successful contact submission
    trackContactFormSubmitSuccess();
  }, []);

  const handleReturnHome = () => {
    trackUserInteraction('click', 'contact_success_return_home');
    navigate(getLocalizedPath('/'));
  };

  return (
    <div className="mh relative overflow-hidden min-h-screen bg-mh-paper pt-12 pb-16 md:pt-16 md:pb-24">
      <HeroGrid />
      <div className="mh-wrap relative">
        <div className="max-w-2xl mx-auto">

        {/* Success Message Box */}
        <div className="mh-card p-6 sm:p-10 text-center shadow-[0_18px_40px_-20px_rgba(15,23,42,0.25)]">
          <div className="h-14 w-14 bg-[#D1FAE5] rounded-[12px] flex items-center justify-center mx-auto mb-6">
            <Check className="h-7 w-7 text-[#047857]" aria-hidden="true" />
          </div>
          
          <h2 className="mh-h2 !text-[clamp(26px,3vw,34px)] !mb-3">{t('mh_contact_success_title', 'Message sent')}</h2>
          
          <p className="text-[17px] leading-[28px] text-mh-slate mb-8">
            {t('mh_contact_success_text', 'Thank you. Your message has reached us, and we answer by e-mail.')}
          </p>

          {/* What happens next. No reply-time promise (docs/rebuild/FACTS.md). */}
          <div className="bg-mh-tint/60 border border-[#BAE6FD] rounded-[10px] p-5 sm:p-6 mb-8 text-left">
            <h3 className="mh-h3 !text-[18px] !mb-3">{t('quote_success_what_next', 'What happens next?')}</h3>
            <ul className="space-y-2.5 text-mh-slate text-[16px] leading-[26px]">
              <li className="flex items-start">
                <span className="text-mh-teal font-bold mr-2.5" aria-hidden="true">•</span>
                {t('mh_contact_success_next_reply', 'We read your message and answer by e-mail.')}
              </li>
              <li className="flex items-start">
                <span className="text-mh-teal font-bold mr-2.5" aria-hidden="true">•</span>
                {t('mh_contact_success_next_urgent', 'If it is urgent, call us on {{phone}}.', { phone: '+30 697 007 7401' })}
              </li>
            </ul>
          </div>
          
          <div className="flex justify-center">
            <Button 
              onClick={handleReturnHome}
              className="w-full sm:w-auto min-h-[48px] px-6 rounded-[8px] bg-mh-action hover:bg-[#075985] text-white font-bold text-[16px]"
            >
              {t('mh_quote_success_return_home', 'Go to the home page')}
            </Button>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};

export default ContactSuccess;

