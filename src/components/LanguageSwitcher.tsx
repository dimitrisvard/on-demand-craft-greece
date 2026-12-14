import React, { useState, useEffect, useRef } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Globe } from 'lucide-react';

/**
 * `placement`: where the list opens. The footer uses "top" so the list does not run off the page.
 * `tone`: "dark" for the navy utility bar of the public header (light text on navy).
 */
const LanguageSwitcher: React.FC<{ placement?: 'bottom' | 'top'; tone?: 'light' | 'dark' }> = ({ placement = 'bottom', tone = 'light' }) => {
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
        className={`flex w-full items-center justify-center gap-2 border-0 bg-transparent px-0 text-[14px] font-semibold transition-colors duration-200 sm:w-auto sm:justify-start ${tone === 'dark' ? 'min-h-[44px] text-[#E2E8F0] hover:text-white' : 'min-h-[44px] text-mh-graphite hover:text-mh-teal'}`}
        aria-label={t('navbar_language_switcher') || 'Language switcher'}
        aria-expanded={isOpen}
        aria-haspopup="menu"
      >
        <Globe className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
        <span className="truncate">{currentLangInfo?.nativeName || currentLangInfo?.name}</span>
        <ChevronDown className={`w-4 h-4 transition-transform flex-shrink-0 ${isOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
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
            className={`absolute left-0 sm:left-auto sm:right-0 ${placement === 'top' ? 'bottom-full mb-1' : 'top-full mt-1'} w-full sm:w-[220px] bg-white border border-mh-rule rounded-[10px] shadow-[0_18px_40px_-12px_rgba(15,23,42,0.28)] p-1.5 z-[70] max-h-[min(70vh,520px)] overflow-y-auto`}
            role="menu"
          >
            <div>
              {Object.entries(supportedLanguages).map(([code, lang]) => (
                <button
                  key={code}
                  onClick={() => handleLanguageChange(code)}
                  className={`${
                    code === currentLanguage
                      ? 'bg-mh-tint font-bold text-mh-graphite'
                      : 'bg-white text-mh-slate hover:bg-mh-paper hover:text-mh-graphite'
                  } block w-full rounded-md border-0 px-3 py-2.5 text-left text-[15px] transition-colors duration-150`}
                  aria-current={code === currentLanguage ? 'true' : undefined}
                  role="menuitem"
                >
                  <div className="flex items-center justify-between">
                    <span className="truncate">{lang.nativeName}</span>
                    {code === currentLanguage && (
                      <span className="ml-2 h-2 w-2 flex-shrink-0 rounded-full bg-mh-teal" aria-hidden="true" />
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

