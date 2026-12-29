// What the site tells Google Analytics 4 and Google Ads. Every event goes through src/lib/googleTag.ts: nothing is sent
// before the visitor accepted the cookies, and nothing after "Decline".
import { GA_MEASUREMENT_ID, GOOGLE_ADS_ID, googleEvent } from '@/lib/googleTag';

/** The conversion "request sent" of Google Ads (Goals > Conversions > Tag setup). */
const REQUEST_CONVERSION = `${GOOGLE_ADS_ID}/${import.meta.env.VITE_GOOGLE_ADS_CONVERSION_LABEL || 'b9kmCO_6lcsbEM3j_JRC'}`;

export const trackEvent = (action: string, category: string, label?: string, value?: number) =>
  googleEvent(action, { event_category: category, event_label: label, value });

/** Only the kind of file: the name of a customer's file is not for Google. */
export const trackFileDownload = (fileType: string) => trackEvent('file_download', 'engagement', fileType);

/** A button that matters was pressed. */
export const trackUserInteraction = (action: string, element: string) => trackEvent(action, 'user_interaction', element);

/** A form could not be sent. The successful ones are counted by countRequest and trackContactMessage. */
export const trackFormError = (formName: string) => trackEvent('form_submit_error', 'form', formName);

/** The contact form was sent. Not a conversion of Google Ads. */
export const trackContactMessage = () => googleEvent('contact_form_submit_success');

/** People of the company and its partners: what they send is a test or internal work, never a conversion. */
export const isStaffRole = (role?: string | null): boolean => !!role && role !== 'customer';

/** Requests counted on this page, by number. */
const counted = new Set<string>();

/**
 * Counts a request: `quote_request` and `form_submit_success` for Analytics and the conversion for Google Ads, once per request.
 *
 * Call it when the request holds what the visitor wanted to send: at once when no file was attached, otherwise after every
 * stored file, also one stored by "Try again". The first call counts and the others do nothing. A request whose files could
 * not be stored is never counted (browser test of 29 Dec 2026, remark 1).
 *
 * After a reload the page does not know the request any more and cannot store a file for it, so it cannot count again
 * either. Google Ads also drops a second conversion with the same transaction_id.
 */
export function countRequest(request: { rfqNumber: string; partCount: number; form: 'quote_request_form' | 'replacement_part_form'; staff: boolean }): void {
  const { rfqNumber, partCount, form, staff } = request;
  if (staff || counted.has(rfqNumber)) return;
  counted.add(rfqNumber);
  const facts = { part_count: partCount, transaction_id: rfqNumber };
  googleEvent('quote_request', { send_to: GA_MEASUREMENT_ID, currency: 'EUR', value: 0, industry: 'general', ...facts });
  googleEvent('form_submit_success', { event_category: 'form', event_label: form, currency: 'EUR', value: 0, ...facts });
  // Without a value: 0 would be reported as the worth of the conversion.
  googleEvent('conversion', { send_to: REQUEST_CONVERSION, ...facts });
}
