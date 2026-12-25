// The texts of the supplier enquiry form (roadmap WP 9.5), one file per language in ./i18n, same keys everywhere
// (workers/site/test/supplier-form.test.ts). The names of processes and materials are those of the quote form.
export type SupplierUiKey =
  | 'title' | 'description' | 'nav' | 'h1' | 'lead' | 'note' | 'once' | 'privacy' | 'companyTitle' | 'workTitle'
  | 'several' | 'company' | 'country' | 'choose' | 'contact' | 'email' | 'phone' | 'website' | 'processes'
  | 'materials' | 'sizes' | 'sizesHint' | 'capacity' | 'capacityHint' | 'certificates' | 'certificatesHint' | 'message'
  | 'messageHint' | 'send' | 'sending' | 'doneTitle' | 'doneText';
export type SupplierErrorKey =
  | 'summary' | 'company' | 'country' | 'contact' | 'email' | 'phone' | 'website' | 'processes' | 'too_long'
  | 'security' | 'visitor_limit' | 'day_limit' | 'rate_limited' | 'unavailable';

export interface SupplierFormText {
  ui: Record<SupplierUiKey, string>;
  errors: Record<SupplierErrorKey, string>;
}
