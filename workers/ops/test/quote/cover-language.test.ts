import { describe, expect, it } from 'vitest';
import { coverLanguage } from '../../src/workflows/quote';

// The cover e-mail and the offer PDF use the same language (rebuild fix-pdf review finding).
describe('coverLanguage', () => {
  it('follows the PDF language for every site language a country implies', () => {
    expect(coverLanguage('Sweden', null, [])).toBe('sv');
    expect(coverLanguage('Hungary', null, [])).toBe('hu');
    expect(coverLanguage('Germany', null, [])).toBe('de');
  });
  it('uses the language the quote form stored with the parts', () => {
    expect(coverLanguage('Germany', null, [{ original_values: { language: 'fi' } }])).toBe('fi');
  });
  it('keeps a non-site intake or country language (Greek) for the cover e-mail', () => {
    expect(coverLanguage('Greece', null, [])).toBe('el');
    expect(coverLanguage(null, 'el', [])).toBe('el');
  });
  it('falls back to English', () => {
    expect(coverLanguage(null, null, [])).toBe('en');
  });
});
