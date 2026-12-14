import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Globe } from 'lucide-react';

/** `placement`: where the list opens. The footer uses "top" so the list does not run off the page. */
const LanguageSwitcher: React.FC<{ placement?: 'bottom' | 'top' }> = ({ placement = 'bottom' }) => {
  const { currentLanguage, setLanguage, supportedLanguages } = useLanguage();
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const handleLanguageChange = (lang: string) => {
    setLanguage(lang);
    setIsOpen(false);
  };

  const currentLangInfo = supportedLanguages[currentLanguage as keyof typeof supportedLanguages];

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        buttonRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setIsOpen(false); buttonRef.current?.focus(); }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKey);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  return (
    <div className="relative w-full sm:w-auto">
      <button
        ref={buttonRef}
        onClick={() => setIsOpen(!isOpen)}
        className="flex min-h-[44px] w-full items-center justify-center gap-2 border-0 bg-transparent px-0 text-[14px] font-semibold text-mh-graphite hover:text-mh-teal sm:w-auto sm:justify-start"
        aria-label={t('navbar_language_switcher') || 'Language switcher'}
        aria-expanded={isOpen}
        aria-haspopup="menu"
      >
        <Globe className="w-4 h-4 flex-shrink-0" />
        <span className="truncate">{currentLangInfo?.nativeName || currentLangInfo?.name}</span>
        <ChevronDown className={`w-4 h-4 transition-transform flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <>
          {/* Backdrop for mobile */}
          <div
            className="fixed inset-0 z-[45] bg-black/20 sm:hidden"
            onClick={() => setIsOpen(false)}
          />
          
          {/* Dropdown */}
          <div 
            ref={dropdownRef}
            className={`absolute left-0 sm:left-auto sm:right-0 ${placement === 'top' ? 'bottom-full mb-1' : 'top-full mt-1'} w-full sm:w-[220px] bg-white border-[1.5px] border-mh-graphite z-[70] max-h-[min(70vh,520px)] overflow-y-auto`}
            role="menu"
          >
            <div>
              {Object.entries(supportedLanguages).map(([code, lang]) => (
                <button
                  key={code}
                  onClick={() => handleLanguageChange(code)}
                  className={`${
                    code === currentLanguage
                      ? 'bg-mh-desk font-bold text-mh-graphite'
                      : 'bg-white text-mh-graphite hover:bg-mh-paper'
                  } block w-full border-0 border-b border-solid border-mh-rule px-4 py-2.5 text-left text-[15px] last:border-b-0`}
                  aria-current={code === currentLanguage ? 'true' : undefined}
                  role="menuitem"
                >
                  <div className="flex items-center justify-between">
                    <span className="truncate">{lang.nativeName}</span>
                    {code === currentLanguage && (
                      <span className="ml-2 h-[9px] w-[9px] flex-shrink-0 bg-mh-teal" aria-hidden="true" />
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default LanguageSwitcher;

