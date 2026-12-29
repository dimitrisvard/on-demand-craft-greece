/**
 * The visitor's cookie choice (CookieConsentBanner): 'accepted', 'declined' or none yet. It is kept in localStorage until
 * the visitor deletes it (listed in the cookie policy, middleware/labels/legalLabels.ts). Where storage is blocked the choice
 * holds for the page that is open, so a click on "Accept" or "Decline" always counts.
 */
export type CookieChoice = 'accepted' | 'declined';

const COOKIE_CONSENT_KEY = 'cookie_consent_choice';

/** Only used when the choice could not be stored. */
let unstored: CookieChoice | null = null;

export function cookieChoice(): CookieChoice | null {
  try {
    const value = localStorage.getItem(COOKIE_CONSENT_KEY);
    if (value === 'accepted' || value === 'declined') return value;
  } catch {
    /* storage blocked */
  }
  return unstored;
}

export function storeCookieChoice(choice: CookieChoice): void {
  unstored = null;
  try {
    localStorage.setItem(COOKIE_CONSENT_KEY, choice);
  } catch {
    unstored = choice;
  }
}

/**
 * Calls `look` when the choice may have changed out of sight of this page: in another tab, or on a later page before the
 * visitor came back with "Back" (the browser then shows this page as it was left, with everything that ran on it). Returns
 * the function that ends it.
 */
export function watchCookieChoice(look: () => void): () => void {
  // `key` is null when the other tab cleared the whole storage.
  const onStorage = (e: StorageEvent) => { if (e.key === COOKIE_CONSENT_KEY || e.key === null) look(); };
  const onShow = (e: PageTransitionEvent) => { if (e.persisted) look(); };
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', onShow);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', onShow);
  };
}
