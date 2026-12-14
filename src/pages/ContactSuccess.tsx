import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Check } from 'lucide-react';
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
    <div className="min-h-screen pt-8 pb-10">
      <div className="container-custom max-w-2xl">

        {/* Success Message Box */}
        <div className="bg-white rounded-lg shadow-lg p-8 text-center">
          <div className="h-16 w-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <Check className="h-8 w-8 text-green-600" />
          </div>
          
          <h2 className="text-2xl font-bold mb-4">{t('mh_contact_success_title', 'Message sent')}</h2>
          
          <p className="text-gray-600 mb-8">
            {t('mh_contact_success_text', 'Thank you. Your message has reached us, and we answer by e-mail.')}
          </p>

          {/* What happens next. No reply-time promise (docs/rebuild/FACTS.md). */}
          <div className="bg-blue-50 rounded-lg p-6 mb-8 text-left">
            <h3 className="text-lg font-semibold text-blue-900 mb-4">{t('quote_success_what_next', 'What happens next?')}</h3>
            <ul className="space-y-2 text-blue-800">
              <li className="flex items-start">
                <span className="text-blue-600 mr-2">•</span>
                {t('mh_contact_success_next_reply', 'We read your message and answer by e-mail.')}
              </li>
              <li className="flex items-start">
                <span className="text-blue-600 mr-2">•</span>
                {t('mh_contact_success_next_urgent', 'If it is urgent, call us on {{phone}}.', { phone: '+30 697 007 7401' })}
              </li>
            </ul>
          </div>
          
          <div className="flex justify-center">
            <Button 
              onClick={handleReturnHome}
              className="w-full sm:w-auto"
            >
              {t('mh_quote_success_return_home', 'Go to the home page')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactSuccess;

