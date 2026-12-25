// What the switch site.whatsapp_link means (src/business/whatsapp.ts, roadmap WP 9.1). All numbers are made up.
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../../../middleware/types';
import { t } from '../../../../middleware/i18n';
import { FLAG_REGISTRY, type FlagNeed } from '../../src/flags/registry';
import { WHATSAPP_FLAG, whatsappHref, whatsappNumber } from '../../src/business/whatsapp';

const GOOD: Array<[string, string]> = [['+441632960011', '441632960011'], ['+44 1632 960011', '441632960011'], ['+44 (1632) 960-011', '441632960011'], ['+44/1632.960011', '441632960011']];
const BAD = ['', '01632 960011', '00441632960011', '441632960011', '+44 (0)1632 960011', '+44 ( 0 ) 1632 960011', '+0441632960011', '+44163', '+4416329600111234', '+44 1632 96001a', '+44 1632 960011?x=1', '+266696687', null, undefined, 441632960011, {}, ['+441632960011']];

describe('the number', () => {
  it.each(GOOD)('%s opens %s', (typed, digits) => expect(whatsappNumber(typed)).toBe(digits));
  it('anything else is no number', () => { for (const v of BAD) expect(whatsappNumber(v), String(v)).toBeNull(); });

  it('the needs of the switch let through what works and refuse the rest', () => {
    const formats = (FLAG_REGISTRY[WHATSAPP_FLAG].needs as readonly FlagNeed[]).flatMap((n) => (n.kind === 'value_format' ? [n.pattern] : []));
    const passes = (v: string) => formats.every((p) => p.test(v));
    for (const [typed] of GOOD) expect(passes(typed), typed).toBe(true);
    for (const v of BAD) if (typeof v === 'string' && v !== '' && v !== '+266696687') expect(passes(v), v).toBe(false);
  });
});

describe('the link', () => {
  it('is a plain wa.me address with the first line, encoded', () => {
    const url = new URL(whatsappHref('441632960011', 'Été & <b>? #1'));
    expect([url.origin, url.pathname, [...url.searchParams]]).toEqual(['https://wa.me', '/441632960011', [['text', 'Été & <b>? #1']]]);
  });

  it('the texts of every language: own words, who runs WhatsApp, no address and no number in the first line', () => {
    for (const key of ['mh_wa_chat', 'mh_wa_text', 'mh_wa_note']) expect(new Set(LANGUAGES.map((l) => t(l, key))).size, key).toBe(LANGUAGES.length);
    for (const l of LANGUAGES) {
      expect(t(l, 'mh_wa_chat'), l).toMatch(/WhatsApp/);
      expect(t(l, 'mh_wa_note'), l).toMatch(/WhatsApp.*Met/);
      expect(t(l, 'mh_wa_text'), l).not.toMatch(/https?:|www\.|\d|@|\{/);
    }
  });
});
