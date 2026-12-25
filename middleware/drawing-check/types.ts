// The texts of the free drawing check (roadmap WP 10.1), one file per language in ./i18n, same keys everywhere
// (workers/site/test/drawing-check-page.test.ts). Point codes come from workers/shared/src/business/drawing-check.ts.
import type { Coating, MissingCode, PriceCode, ReadFieldId } from '../../workers/shared/src/business/drawing-check';

export type UiKey =
  | 'title' | 'description' | 'nav' | 'h1' | 'lead' | 'drop' | 'choose' | 'formats' | 'checking' | 'again' | 'privacy' | 'firstCheck'
  | 'readTitle' | 'missingTitle' | 'missingNone' | 'priceTitle' | 'priceNone' | 'pleaseCheck' | 'notDrawing' | 'quote' | 'quoteHint'
  | 'mailTitle' | 'mailHint' | 'email' | 'send' | 'mailSent' | 'marketing' | 'normalForm' | 'howTitle' | 'how1' | 'how2' | 'how3' | 'whatTitle';
export type ErrorKey =
  | 'file_type' | 'too_large' | 'too_many_pages' | 'unreadable' | 'encrypted' | 'busy' | 'ip_limit' | 'cap' | 'security' | 'rate_limited'
  | 'unavailable' | 'expired' | 'email' | 'mail_limited' | 'mail_failed';
export type PointCode = MissingCode | PriceCode;

export interface DrawingCheckText {
  ui: Record<UiKey, string>;
  errors: Record<ErrorKey, string>;
  /** The name of a read value or of a point. */
  labels: Record<ReadFieldId | PointCode, string>;
  words: Record<Coating | 'mm' | 'inch' | 'first' | 'third', string>;
  /** One sentence per point: why it matters and how to fix it. */
  points: Record<PointCode, string>;
}
