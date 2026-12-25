import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { translateBendDataPath } from '../../middleware/bend-data/slugs';
import { translateDrawingCheckPath } from '../../middleware/drawing-check/slugs';
import { translateDesignOfficesPath } from '../../middleware/design-offices/slugs';
import { translateReplacementPath } from '../../middleware/replacement-parts/slugs';
import { translateSupplierFormPath } from '../../middleware/supplier-form/slugs';
import { translateToolPath } from '../../middleware/tools/slugs';
import type { Lang } from '../../middleware/types';
import { translateUrlPath, reverseTranslateUrlPath } from '@/utils/urlSlugTranslator';
import { getSlugT, clearLanguageGuess } from '@/i18n';
import { isMaterialLanguage } from '../../middleware/data/materialSlugs';

// Supported languages
export const SUPPORTED_LANGUAGES = {
  en: { name: 'English', nativeName: 'English' },
  de: { name: 'German', nativeName: 'Deutsch' },
  fr: { name: 'French', nativeName: 'Français' },
  es: { name: 'Spanish', nativeName: 'Español' },
  it: { name: 'Italian', nativeName: 'Italiano' },
  nl: { name: 'Dutch', nativeName: 'Nederlands' },
  pl: { name: 'Polish', nativeName: 'Polski' },
  pt: { name: 'Portuguese', nativeName: 'Português' },
  sv: { name: 'Swedish', nativeName: 'Svenska' },
  da: { name: 'Danish', nativeName: 'Dansk' },
  fi: { name: 'Finnish', nativeName: 'Suomi' },
  nb: { name: 'Norwegian', nativeName: 'Norsk' },
  hu: { name: 'Hungarian', nativeName: 'Magyar' },
  cs: { name: 'Czech', nativeName: 'Čeština' }
};

export const DEFAULT_LANGUAGE = 'en';

// Routes that should NOT have language prefixes
const NON_LANGUAGE_ROUTES = [
  '/dashboard',
  '/customer',
  '/partner',
  '/login',
  '/register',
  '/reset-password',
  '/customers',
  '/partners',
  '/calendar',
  '/products',
  '/rfq',
  '/orders',
];

interface LanguageContextType {
  currentLanguage: string;
  setLanguage: (lang: string) => void;
  supportedLanguages: typeof SUPPORTED_LANGUAGES;
  getLocalizedPath: (path: string) => string;
  getPathWithoutLanguage: (path: string) => string;
  getEnglishPath: (path: string, language: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

interface LanguageProviderProps {
  children: ReactNode;
}

export const LanguageProvider: React.FC<LanguageProviderProps> = ({ children }) => {
  const { i18n, t } = useTranslation();
  // Start from the language src/i18n.ts already loaded for this URL, so the first render does not
  // switch to English and back (which would also need the English catalogue first).
  const [currentLanguage, setCurrentLanguage] = useState<string>(() =>
    SUPPORTED_LANGUAGES[i18n.language as keyof typeof SUPPORTED_LANGUAGES] ? i18n.language : DEFAULT_LANGUAGE);
  const location = useLocation();
  const navigate = useNavigate();

  // Check if a route should have language prefix
  const shouldHaveLanguagePrefix = (path: string) => {
    return !NON_LANGUAGE_ROUTES.some(route => path.startsWith(route));
  };

  // Clean path by removing ALL existing language prefixes
  const cleanPath = (path: string) => {
    let segments = path.split('/');
    
    // Remove all language prefixes from the beginning
    while (segments.length > 1 && SUPPORTED_LANGUAGES[segments[1] as keyof typeof SUPPORTED_LANGUAGES]) {
      segments = segments.slice(2);
    }
    
    return segments.join('/') || '/';
  };

  // Build proper language path
  const buildLanguagePath = (lang: string, path: string) => {
    if (path === '/') {
      return `/${lang}`;
    }
    return `/${lang}${path.startsWith('/') ? path : `/${path}`}`;
  };

  // Initialize language from URL or localStorage
  useEffect(() => {
    const pathSegments = location.pathname.split('/');
    const langFromUrl = pathSegments[1];
    
    console.log('LanguageContext initialization:', {
      pathname: location.pathname,
      langFromUrl,
      currentLanguage,
      shouldHaveLanguagePrefix: shouldHaveLanguagePrefix(location.pathname)
    });
    
    // If this is a non-language route, don't redirect
    if (!shouldHaveLanguagePrefix(location.pathname)) {
      // Set language from localStorage or default
      const stored = localStorage.getItem('preferred-language');
      const savedLang = stored && SUPPORTED_LANGUAGES[stored as keyof typeof SUPPORTED_LANGUAGES] ? stored : DEFAULT_LANGUAGE;
      console.log('Non-language route, using saved language:', savedLang);
      setCurrentLanguage(savedLang);
      i18n.changeLanguage(savedLang);
      return;
    }
    
    if (langFromUrl && SUPPORTED_LANGUAGES[langFromUrl as keyof typeof SUPPORTED_LANGUAGES]) {
      clearLanguageGuess();
      console.log('Setting language from URL:', langFromUrl);
      setCurrentLanguage(langFromUrl);
      i18n.changeLanguage(langFromUrl);
    } else {
      // Check localStorage for saved preference
      const savedLang = localStorage.getItem('preferred-language');
      console.log('No language in URL, using saved language:', savedLang);
      if (savedLang && SUPPORTED_LANGUAGES[savedLang as keyof typeof SUPPORTED_LANGUAGES]) {
        setCurrentLanguage(savedLang);
        i18n.changeLanguage(savedLang);
        
        // Only redirect if we're on a route that should have language prefix
        if (shouldHaveLanguagePrefix(location.pathname)) {
          const cleanCurrentPath = cleanPath(location.pathname);
          const newPath = buildLanguagePath(savedLang, cleanCurrentPath);
          console.log('Redirecting to:', newPath);
          navigate(newPath);
        }
      } else {
        // Default to English and redirect only if needed
        console.log('Using default language:', DEFAULT_LANGUAGE);
        setCurrentLanguage(DEFAULT_LANGUAGE);
        i18n.changeLanguage(DEFAULT_LANGUAGE);
        if (shouldHaveLanguagePrefix(location.pathname)) {
          const cleanCurrentPath = cleanPath(location.pathname);
          const newPath = buildLanguagePath(DEFAULT_LANGUAGE, cleanCurrentPath);
          console.log('Redirecting to default language:', newPath);
          navigate(newPath);
        }
      }
    }
  }, [location.pathname, i18n, navigate]);

  // Update i18n when language changes
  useEffect(() => {
    i18n.changeLanguage(currentLanguage);
    localStorage.setItem('preferred-language', currentLanguage);
  }, [currentLanguage, i18n]);

  const setLanguage = (lang: string) => {
    if (!SUPPORTED_LANGUAGES[lang as keyof typeof SUPPORTED_LANGUAGES]) return;
    clearLanguageGuess(); // a choice (the switcher, or the portal's request language) replaces the English guess
    // Locales are loaded on demand (src/i18n.ts): fetch the new catalogue first, then switch,
    // so the page never shows the new URL with the old (or no) text.
    const apply = () => switchLanguage(lang);
    i18n.loadLanguages(lang).then(apply, apply);
  };

  const switchLanguage = (lang: string) => {
    {
      // Get the current language from URL before changing
      const pathSegments = location.pathname.split('/');
      const currentLangFromUrl = pathSegments[1];
      const currentLangValid = SUPPORTED_LANGUAGES[currentLangFromUrl as keyof typeof SUPPORTED_LANGUAGES];
      const fromLanguage = currentLangValid ? currentLangFromUrl : currentLanguage;
      
      setCurrentLanguage(lang);
      
      // Only update URL if current route should have language prefix
      if (shouldHaveLanguagePrefix(location.pathname)) {
        // Calculators (/{lang}/tools[/<slug>]), "Part no longer available?", the supplier enquiry form and the page for design offices: the slugs come from their own table, not from the url_slug_* texts.
        const toolPage = translateDrawingCheckPath(location.pathname, lang as Lang) ?? translateBendDataPath(location.pathname, lang as Lang)
          ?? translateReplacementPath(location.pathname, lang as Lang) ?? translateSupplierFormPath(location.pathname, lang as Lang)
          ?? translateDesignOfficesPath(location.pathname, lang as Lang) ?? translateToolPath(location.pathname, lang as Lang);
        if (toolPage) {
          navigate(toolPage);
          return;
        }

        // Step 1: Clean path (remove language prefix)
        let cleanCurrentPath = cleanPath(location.pathname);
        
        // Step 2: Reverse-translate from current language to English
        if (fromLanguage !== 'en' && cleanCurrentPath !== '/') {
          const tFromLanguage = getSlugT(fromLanguage);
          cleanCurrentPath = reverseTranslateUrlPath(cleanCurrentPath, fromLanguage, tFromLanguage);
        }
        
        // Material pages (/{lang}/materials[/<slug>]) keep their path in every language that has them; for a
        // language without material pages, go to its home page instead of a 404.
        const plain = cleanCurrentPath.replace(/^\/+/, '');
        const isMaterialsPath = plain === 'materials' || plain.startsWith('materials/');
        if (isMaterialsPath && !isMaterialLanguage(lang)) {
          cleanCurrentPath = '/';
        }

        // Step 3: Translate from English to new language (material paths are the same in every language)
        if (lang !== 'en' && cleanCurrentPath !== '/' && !isMaterialsPath) {
          const tToLanguage = getSlugT(lang);
          cleanCurrentPath = translateUrlPath(cleanCurrentPath, lang, tToLanguage);
        }
        
        // Step 4: Build and navigate to new path
        const newPath = buildLanguagePath(lang, cleanCurrentPath);
        navigate(newPath);
      }
    }
  };

  // Get localized path for current language
  const getLocalizedPath = (path: string) => {
    // If it's a non-language route, return as-is
    if (!shouldHaveLanguagePrefix(path)) {
      return path;
    }
    
    // Get the current language from the URL if available, otherwise use currentLanguage
    const pathSegments = location.pathname.split('/');
    const langFromUrl = pathSegments[1];
    const effectiveLanguage = (langFromUrl && SUPPORTED_LANGUAGES[langFromUrl as keyof typeof SUPPORTED_LANGUAGES]) 
      ? langFromUrl 
      : currentLanguage;
    
    // Clean the path first to remove any existing language prefixes
    let cleanPathValue = cleanPath(path);
    
    // If not English, translate the URL slug using the target language's translations
    // NOTE: This generates translated URLs (e.g., /de/dienstleistungen)
    // Routes in App.tsx currently use English paths, so this will cause routing issues
    // until routes are updated to handle both English and translated slugs
    if (effectiveLanguage !== 'en' && cleanPathValue !== '/') {
      const tForLanguage = getSlugT(effectiveLanguage);
      cleanPathValue = translateUrlPath(cleanPathValue, effectiveLanguage, tForLanguage);
    }
    
    const result = buildLanguagePath(effectiveLanguage, cleanPathValue);
    
    return result;
  };
  
  // Get English path from any language path (for routing)
  const getEnglishPath = (path: string, language: string) => {
    // Clean path (remove language prefix)
    let cleanPathValue = cleanPath(path);
    
    // If not English, reverse translate to English using source language's translations
    if (language !== 'en' && cleanPathValue !== '/') {
      const tForLanguage = getSlugT(language);
      cleanPathValue = reverseTranslateUrlPath(cleanPathValue, language, tForLanguage);
    }
    
    return cleanPathValue;
  };

  // Remove language prefix from path
  const getPathWithoutLanguage = (path: string) => {
    return cleanPath(path);
  };

  const value: LanguageContextType = {
    currentLanguage,
    setLanguage,
    supportedLanguages: SUPPORTED_LANGUAGES,
    getLocalizedPath,
    getPathWithoutLanguage,
    getEnglishPath
  };

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};
