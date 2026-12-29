import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { applyChangedConsent, pageChanged } from '@/lib/googleTag';
import { watchCookieChoice } from '@/lib/cookieConsent';

/**
 * Tells the Google tag about page changes and about a cookie choice made elsewhere (src/lib/googleTag.ts). It sends no page
 * views: the tag does that itself, for the first page and for every change of the address.
 */
export const usePageTracking = () => {
  const { pathname, search } = useLocation();

  useEffect(() => { pageChanged(); }, [pathname, search]);

  useEffect(() => watchCookieChoice(applyChangedConsent), []);
};
