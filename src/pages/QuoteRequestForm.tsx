// The old short quote page. The Worker answers /{lang}/quote-request with a 301 to the quote page (rebuild
// Phase 2); this is the same move for a client-side navigation, so nobody sees the old page (its texts were never
// translated).
import React from 'react';
import { Navigate } from 'react-router-dom';
import { useLanguage } from '@/contexts/LanguageContext';

const QuoteRequestForm = () => {
  const { getLocalizedPath } = useLanguage();
  return <Navigate to={getLocalizedPath('/quote')} replace />;
};

export default QuoteRequestForm;
