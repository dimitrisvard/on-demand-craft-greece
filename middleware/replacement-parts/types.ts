// The texts of the page "Part no longer available?" (roadmap WP 10.7), one file per language in ./i18n, same keys
// everywhere (workers/site/test/replacement-parts-page.test.ts). A new wording of `rights` gets a new RIGHTS_VERSION
// (workers/shared/src/business/replacement-part.ts).
export type UiKey =
  | 'title' | 'description' | 'nav' | 'h1' | 'lead' | 'form' | 'photos' | 'photosHint' | 'take' | 'choose' | 'formats' | 'remove'
  | 'machine' | 'machineHint' | 'quantity' | 'urgency' | 'stopped' | 'soon' | 'spare' | 'post' | 'postHint' | 'yes' | 'no' | 'note' | 'noteHint'
  | 'safety' | 'safetyHint' | 'unsure' | 'safetyMarked' | 'rights' | 'email' | 'emailHint' | 'send' | 'sending' | 'privacy' | 'quoteForm'
  | 'howTitle' | 'how1' | 'how2' | 'how3' | 'limitsTitle' | 'limit1' | 'limit2' | 'limit3';
export type ErrorKey = 'photos' | 'too_many' | 'file_type' | 'safety' | 'rights' | 'email' | 'rate_limited' | 'security' | 'failed';

export interface ReplacementText {
  ui: Record<UiKey, string>;
  errors: Record<ErrorKey, string>;
}
