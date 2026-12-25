// Language of the signed-in areas (step i18n-portal-dashboard): which language a customer gets in the portal, and
// the translated words of the partner portal and the dashboard home page. Every value is synthetic.
import { requestLanguage, formatDay, formatMoney, portalErrorText } from '@/components/customer-portal/portalQuote';
import {
  orderStatusLabel, processKind, processKindLabel, processText, requestStatusLabel,
} from '@/components/partner-portal/partnerLabels';
import { detectInitialLanguage, languageWasGuessed, LANGUAGES } from '@/i18n';

const t = (_k: string, fallback: string, o?: Record<string, unknown>) =>
  fallback.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => String(o?.[k] ?? ''));

describe('portal language', () => {
  it('a customer who came from /de keeps German in the portal (saved choice)', () => {
    expect(detectInitialLanguage('/customer/dashboard', 'de')).toBe('de');
    expect(detectInitialLanguage('/partner/jobs', 'fi')).toBe('fi');
    expect(detectInitialLanguage('/dashboard', 'hu')).toBe('hu');
    expect(languageWasGuessed('/customer/dashboard', 'de')).toBe(false);
  });

  it('English is only a guess when the browser has no saved choice and the address has no language', () => {
    expect(detectInitialLanguage('/customer/dashboard', null)).toBe('en');
    expect(languageWasGuessed('/customer/dashboard', null)).toBe(true);
    expect(languageWasGuessed('/login', 'xx')).toBe(true);
    expect(languageWasGuessed('/de/login', null)).toBe(false);
    expect(languageWasGuessed('/', null)).toBe(true);
  });

  it('the guess is replaced by the language of the newest request that has one', () => {
    const rows = [
      { parts_details: [{}, { original_values: { language: 'fr' } }], created_at: '2026-11-01T10:00:00Z' },
      { parts_details: [{}, { original_values: { language: null } }], created_at: '2026-12-10T10:00:00Z' },
      { parts_details: [{}, { original_values: { language: 'DE' } }], created_at: '2026-12-01T10:00:00Z' },
    ];
    expect(requestLanguage(rows, LANGUAGES)).toBe('de');
    expect(requestLanguage([{ parts_details: [{}, { original_values: { language: 'el' } }], created_at: '2026-12-01' }], LANGUAGES)).toBeNull();
    expect(requestLanguage([{ parts_details: [{}, { original_values: { language: 'pt-BR' } }], created_at: '2026-12-01' }], LANGUAGES)).toBe('pt');
    expect(requestLanguage([], LANGUAGES)).toBeNull();
  });

  it('money and dates follow the page language', () => {
    expect(formatMoney(1234.5, 'EUR', 'de')).toMatch(/1\.234,50\s€/);
    expect(formatMoney(1234.5, 'EUR', 'en')).toBe('€1,234.50');
    expect(formatDay('2026-12-14', 'de')).toBe('14. Dezember 2026');
    expect(formatDay('2026-12-14', 'fr')).toBe('14 décembre 2026');
    expect(formatDay('2026-12-14', 'pl')).toBe('14 grudnia 2026');
  });
});

describe('portal error toasts', () => {
  it('server refusals become a sentence from the catalogue, anything else a general one', () => {
    const keyOf = (err: unknown) => portalErrorText(err, (k) => k);
    expect(keyOf(new Error('This request has no quote to accept yet.'))).toBe('mh_portal_err_no_quote_accept');
    expect(keyOf(new Error('This request has no quote to decline.'))).toBe('mh_portal_err_no_quote_decline');
    expect(keyOf(new Error('This quote has no price yet.'))).toBe('mh_portal_err_no_price');
    expect(keyOf(new Error('A declined request cannot become an order.'))).toBe('mh_portal_err_declined');
    expect(keyOf(new Error('request not found'))).toBe('mh_portal_err_not_found');
    expect(keyOf(new Error('permission denied'))).toBe('mh_portal_err_permission');
    expect(keyOf(new Error('TypeError: Failed to fetch'))).toBe('mh_portal_err_retry');
    expect(keyOf(undefined)).toBe('mh_portal_err_retry');
  });
});

describe('partner portal and dashboard words', () => {
  it('order and request statuses are words, unknown values stay readable', () => {
    expect(orderStatusLabel(t, 'in_progress')).toBe('In progress');
    expect(orderStatusLabel(t, 'production')).toBe('In production');
    expect(orderStatusLabel(t, 'in_production')).toBe('In production');
    expect(orderStatusLabel(t, 'on_hold')).toBe('on hold');
    expect(orderStatusLabel(t, null)).toBe('');
    expect(requestStatusLabel(t, 'sent')).toBe('Quoted');
    expect(requestStatusLabel(t, 'received')).toBe('Under review');
    expect(requestStatusLabel(t, 'weird_one')).toBe('weird one');
  });

  it('a stored process or an order title maps to a process family', () => {
    expect(processKind('cnc-milling')).toBe('cnc');
    expect(processKind('CNC Machining')).toBe('cnc');
    expect(processKind('turning')).toBe('turning');
    expect(processKind('3D Printing')).toBe('printing');
    expect(processKind('injection-molding')).toBe('molding');
    expect(processKind('Laser Cutting')).toBe('laser');
    expect(processKind('sheet-metal')).toBe('sheet');
    expect(processKind('Bracket, 20 pcs')).toBe('other');
    expect(processKindLabel(t, 'sheet')).toBe('Sheet metal');
    expect(processText(t, 'cnc-milling')).toBe('CNC machining');
    expect(processText(t, 'Wire EDM')).toBe('Wire EDM');
    expect(processText(t, '')).toBe('');
    expect(processText(t, 'not-sure')).toBe('Not sure, recommend one');
  });
});
