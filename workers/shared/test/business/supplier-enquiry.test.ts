// The fields of the supplier enquiry form (roadmap WP 9.5): what passes, what is refused, and that the lists are those of
// the quote form.

import { describe, expect, it } from 'vitest';
import { checkEnquiry, cleanName, cleanWebsite, newPartner, SUPPLIER_COUNTRIES, SUPPLIER_FIELDS, SUPPLIER_LIMITS, SUPPLIER_MATERIALS, SUPPLIER_PROCESSES, supplierLimits } from '../../src/business/supplier-enquiry';
import { countries } from '../../../../src/components/quote-form/countries';
import * as quote from '../../../../src/components/quote-form/quoteOptions';

const LANGS = ['en', 'de'];
const GOOD = { language: 'de', company: 'Muster Metall GmbH', country: 'DE', contact: 'Ada Example', email: ' Ada@Muster.example ', processes: ['turning', 'cnc-milling'] };
const check = (o: Record<string, unknown> = {}) => checkEnquiry({ ...GOOD, ...o }, LANGS);
const wrong = (o: Record<string, unknown>) => { const r = check(o); return r.ok ? [] : r.fields; };

describe('checkEnquiry', () => {
  it('takes the needed fields; the rest is null; lists in our order', () => {
    expect(check()).toEqual({
      ok: true,
      value: { language: 'de', company: 'Muster Metall GmbH', country: 'DE', contact: 'Ada Example', email: 'ada@muster.example', phone: null, website: null, processes: ['cnc-milling', 'turning'], materials: [], machine_sizes: null, capacity: null, certificates: null, message: null },
    });
    expect(check({ language: 'xx' })).toMatchObject({ value: { language: 'en' } });
  });

  it('nothing at all: every needed field, in the order of the page', () => {
    for (const x of [null, undefined, [], 'x', 7, {}]) expect(checkEnquiry(x, LANGS)).toEqual({ ok: false, fields: ['company', 'country', 'contact', 'email', 'processes'] });
  });

  it.each<[string, Record<string, unknown>]>([
    ['company', { company: 'x'.repeat(SUPPLIER_LIMITS.company + 1) }], ['company', { company: '===' }], ['company', { company: { a: 1 } }],
    ['country', { country: 'Germany' }], ['country', { country: 'constructor' }], ['country', { country: 'US' }],
    ['email', { email: 'a@b' }], ['email', { email: 'a@b.example\r\nBcc: c@d.example' }], ['email', { email: 'a b@c.example' }], ['email', { email: `${'a'.repeat(250)}@b.example` }],
    ['phone', { phone: 'call me' }], ['phone', { phone: '=1+1' }],
    ['website', { website: 'javascript:alert(1)' }], ['website', { website: 'http://user:pass@example.com' }], ['website', { website: 'localhost' }], ['website', { website: 'http://10.0.0.1' }],
    ['processes', { processes: [] }], ['processes', { processes: ['welding'] }], ['processes', { processes: 'turning' }], ['processes', { processes: Array(500).fill('turning') }],
    ['materials', { materials: ['wood'] }], ['materials', { materials: [{}] }],
    ['machine_sizes', { machine_sizes: 'x'.repeat(601) }], ['capacity', { capacity: 'x'.repeat(601) }], ['certificates', { certificates: 'x'.repeat(401) }], ['message', { message: 'x'.repeat(2001) }], ['message', { message: 5 }],
  ])('%s is refused: %j', (field, o) => {
    expect(wrong(o)).toEqual([field]);
  });

  it('text keeps its lines and loses control and direction characters', () => {
    expect(check({ message: 'one\r\ntwo\u0000\u202E\u200Bx', certificates: '   ' })).toMatchObject({ value: { message: 'one\ntwox', certificates: null } });
  });

  it('names never start as a formula', () => {
    expect(['=HYPERLINK("x")', '+cmd|x', ' -A', '@SUM', '\t=1a', '=+-@x'].map((s) => cleanName(s, 50))).toEqual(['HYPERLINK("x")', 'cmd|x', 'A', 'SUM', '1a', 'x']);
  });

  it('web addresses lose query and fragment', () => {
    expect(['www.example.com/a?b=1#c', 'http://Example.com/', 'example.com:8080', '', 5].map(cleanWebsite)).toEqual(['https://www.example.com/a', 'http://example.com', 'https://example.com:8080', null, null]);
  });
});

it('processes, materials and countries are those of the quote form', () => {
  const values = Object.values(quote).filter(Array.isArray).map((list) => (list as unknown[]).map((x) => (typeof x === 'object' && x !== null ? (x as { value?: unknown }).value : x)).filter((v) => v !== 'not-sure').sort().join());
  expect(values).toContain([...SUPPLIER_PROCESSES].sort().join());
  expect(values).toContain([...SUPPLIER_MATERIALS].sort().join());
  expect(SUPPLIER_COUNTRIES).toEqual(Object.fromEntries(countries.map((c) => [c.code, c.name])));
  expect(SUPPLIER_FIELDS).toHaveLength(12);
});

it('limits: broken values are the defaults, zero closes the form', () => {
  expect(supplierLimits({})).toEqual({ per_visitor: 3, per_day: 50 });
  expect(supplierLimits({ max_per_visitor_per_day: '9', max_per_day: -1 })).toEqual({ per_visitor: 3, per_day: 50 });
  expect(supplierLimits({ max_per_visitor_per_day: 1, max_per_day: 0 })).toEqual({ per_visitor: 1, per_day: 0 });
});

it('newPartner needs company, contact and address', () => {
  expect(newPartner({ company_name: 'A', contact_name: 'B', email: 'a@b.example', specializations: ['=x', 5, ''], active: true })).toEqual({ company_name: 'A', contact_name: 'B', email: 'a@b.example', phone: null, country: null, specializations: ['x'], active: true });
  for (const x of [null, {}, { company_name: 'A', contact_name: 'B', email: 'no' }, { company_name: 'A', contact_name: 'B', email: 'a@b.example', phone: 'x' }]) expect(newPartner(x)).toBeNull();
});
