// The form of VAT numbers and purchase order numbers (roadmap WP 8.2).

import { describe, expect, it } from 'vitest';
import { paymentDays, poNumberOf } from '../../src/business/purchase-terms';
import { readVatNumber, VAT_FORMS } from '../../src/business/vat-number';

const eu = (country: string, number: string) => ({ kind: 'eu', country, number });

describe('readVatNumber', () => {
  it('one right form per member state, with the prefix and with the country of the address only', () => {
    const right: Record<string, string> = {
      AT: 'U12345678', BE: '0123456789', BG: '123456789', CY: '12345678X', CZ: '12345678', DE: '123456789', DK: '12345678', EE: '123456789', EL: '123456789', ES: 'X1234567X',
      FI: '12345678', FR: 'XX123456789', HR: '12345678901', HU: '12345678', IE: '1234567WA', IT: '12345678901', LT: '123456789012', LU: '12345678', LV: '12345678901', MT: '12345678',
      NL: '123456789B01', PL: '1234567890', PT: '123456789', RO: '12', SE: '123456789001', SI: '12345678', SK: '1234567890', XI: '123456789',
    };
    expect(Object.keys(right).sort()).toEqual(Object.keys(VAT_FORMS).sort());
    for (const [c, rest] of Object.entries(right)) {
      expect(readVatNumber(`${c}${rest}`, ''), c).toEqual(eu(c, `${c}${rest}`));
      if (c !== 'XI') expect(readVatNumber(rest, c === 'EL' ? 'Greece' : c), c).toEqual(eu(c, `${c}${rest}`));
      expect(readVatNumber(`${c}${rest}9999999999999`, ''), c).toMatchObject({ kind: 'bad_form', country: c });
    }
  });

  it('spelling does not count: spaces, dots, small letters, GR for Greece, nine Belgian digits', () => {
    expect(readVatNumber(' de 123.456-789 ', 'France')).toEqual(eu('DE', 'DE123456789'));
    expect(readVatNumber('GR123456789', '')).toEqual(eu('EL', 'EL123456789'));
    expect(readVatNumber('BE 123.456.789', '')).toEqual(eu('BE', 'BE0123456789'));
    expect(readVatNumber('ＤＥ１２３４５６７８９', '')).toEqual(eu('DE', 'DE123456789'));
    expect(readVatNumber('U12345678', 'Austria')).toEqual(eu('AT', 'ATU12345678'));
  });

  it('Great Britain, Switzerland and Norway are not in the register, Northern Ireland is', () => {
    expect(readVatNumber('GB123456789', 'United Kingdom')).toEqual({ kind: 'outside', country: 'GB' });
    expect(readVatNumber('CHE-123.456.789 MWST', 'Switzerland')).toEqual({ kind: 'outside', country: 'CH' });
    expect(readVatNumber('NO 999 888 777 MVA', 'Norway')).toEqual({ kind: 'outside', country: 'NO' });
    expect(readVatNumber('999888777', 'Norway')).toEqual({ kind: 'outside', country: 'NO' });
    expect(readVatNumber('12-3456789', 'Canada')).toEqual({ kind: 'outside', country: null });
    expect(readVatNumber('XI123456789', 'United Kingdom')).toEqual(eu('XI', 'XI123456789'));
  });

  it('they stay outside with a billing address whose own numbers have a loose form', () => {
    for (const country of ['France', 'Netherlands', 'Germany', 'Spain', '']) {
      for (const [given, code] of [['GB123456789', 'GB'], ['GB 123 456 789 012', 'GB'], ['NO123456789', 'NO'], ['NO 123 456 789 MVA', 'NO'], ['CHE123456789', 'CH'], ['CHE-123.456.789 TVA', 'CH']]) {
        expect(readVatNumber(given, country), `${given} ${country}`).toEqual({ kind: 'outside', country: code });
      }
    }
    expect(readVatNumber('XX123456789', 'France')).toEqual(eu('FR', 'FRXX123456789'));
    expect(readVatNumber('123456789B01', 'Netherlands')).toEqual(eu('NL', 'NL123456789B01'));
  });

  it('a wrong form and nothing at all', () => {
    expect(readVatNumber('DE12345', 'Germany')).toEqual({ kind: 'bad_form', country: 'DE' });
    expect(readVatNumber('123/456/78901', 'Germany')).toEqual({ kind: 'bad_form', country: 'DE' });
    expect(readVatNumber('123456789', '')).toEqual({ kind: 'bad_form', country: null });
    expect(readVatNumber('1'.repeat(5000), 'DE')).toEqual({ kind: 'bad_form', country: 'DE' });
    for (const none of ['', '  ', 'N/A', 'none', '-', null, undefined, 5, {}]) expect(readVatNumber(none, 'DE')).toEqual({ kind: 'missing' });
  });
});

describe('the purchase order number', () => {
  it('one short line of usual characters', () => {
    for (const ok of ['4500012345', 'PO-2026/118', 'B 12 / 7', '#77', 'ΠΑΡ-12', 'A_1.2']) expect(poNumberOf(ok), ok).toBe(ok);
    expect(poNumberOf('  45  001\n2 ')).toBe('45 001 2');
  });
  it('never markup, a formula, a web address, control characters or something long', () => {
    for (const bad of ['', ' ', '-', '#', '<b>1</b>', '1&2', '"1', "1'", '=1+1', '+1', '-1', '@1', 'www.evil.com', 'evil.com', 'a//b', '1\u202e2', '1\u00002', 'x'.repeat(41), 12, null, {}]) expect(poNumberOf(bad), String(bad)).toBeNull();
  });
  it('a term only as a whole number of days', () => {
    expect([30, 1, 180, 0, 181, 1.5, '30', null, undefined].map((payment_days) => paymentDays({ payment_days }))).toEqual([30, 1, 180, null, null, null, null, null, null]);
    expect(paymentDays(null)).toBeNull();
  });
});
