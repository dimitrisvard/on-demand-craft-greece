// The texts of the page for design offices (roadmap WP 10.8), one file per language in ./i18n, same keys everywhere
// (workers/site/test/design-offices-page.test.ts). "Partner" is not used: Microns Hub is a direct manufacturer (docs/rebuild/FACTS.md).
export type OfficeUiKey =
  | 'title' | 'description' | 'nav' | 'h1' | 'lead' | 'offerTitle' | 'offer1Title' | 'offer1' | 'offer2Title' | 'offer2' | 'offer3Title'
  | 'offer3' | 'formTitle' | 'company' | 'emailHint' | 'country' | 'choose' | 'contact' | 'email' | 'website' | 'message' | 'messageHint'
  | 'note' | 'once' | 'privacy' | 'send' | 'sending' | 'doneTitle' | 'doneText';
export type OfficeErrorKey =
  | 'summary' | 'company' | 'country' | 'contact' | 'email' | 'website' | 'too_long' | 'security' | 'visitor_limit' | 'day_limit'
  | 'rate_limited' | 'unavailable';

export interface DesignOfficesText {
  ui: Record<OfficeUiKey, string>;
  errors: Record<OfficeErrorKey, string>;
}
