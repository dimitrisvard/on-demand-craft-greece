// The words of the quality documents (roadmap WP 4.5; FACTS F-19): the same name on the form, the portal, the offer PDF and the
// partner's page, in every language, and never a claim: no certificate or certification of Microns Hub, no standard, no
// document type, no test certificate.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hasUnconfirmedClaim, splitSentences } from '../../../middleware/labels/claimFilter';
import { QUALITY_DOC_PART_NAMES, QUALITY_DOC_SCOPE, QUALITY_DOCS } from '../../shared/src/business/quality-docs';
import { CUSTOMER_LANGUAGES } from '../../shared/src/mail/customer-messages.js';
import { quotePdfText } from '../../shared/src/mail/quote-pdf-messages';
import { LANGUAGE_NAMES, partnerText } from '../src/partner-cost/texts';

const locale = (lang: string) => JSON.parse(readFileSync(new URL(`../../../src/locales/${lang}/translation.json`, import.meta.url), 'utf8')) as Record<string, string>;
const CERTIFICATE = /certif|sertifi|zertifi|certyfik|atest|attest|zeugnis|osvědč|bizonylat|tanúsít|todistu|πιστοπ|10204|3\.1|2\.[12]|accredit|akkredit|guarant|garant/iu;
const STANDARD = /(?<!\p{L})(?:ISO|EN|DIN|AS|CoC|COC|FAI)(?!\p{L})/u;
const clean = (text: string, where: string) => {
  expect(text.trim(), where).not.toBe('');
  expect(text, where).not.toMatch(CERTIFICATE);
  expect(text, where).not.toMatch(STANDARD);
  for (const s of splitSentences(text)) expect(hasUnconfirmedClaim(s), `${where}: ${s}`).toBe(false);
};

describe.each([...CUSTOMER_LANGUAGES])('%s', (lang) => {
  it('form, portal, PDF and partner page say the same, and nothing that is not confirmed', () => {
    const t = locale(lang);
    for (const key of ['mh_qdoc_title', 'mh_qdoc_hint', 'mh_qdoc_scope', ...QUALITY_DOCS.map((k) => `mh_qdoc_${k}`)]) clean(t[key] ?? '', `${lang} ${key}`);
    for (const k of QUALITY_DOCS) expect([quotePdfText(lang, `doc_${k}`), partnerText(lang, `doc_${k}`)], `${lang} ${k}`).toEqual([t[`mh_qdoc_${k}`], t[`mh_qdoc_${k}`]]);
    expect(quotePdfText(lang, 'doc_scope')).toBe(t.mh_qdoc_scope);
  });

  it('is written in this language', () => {
    if (lang === 'en') return;
    const [t, en] = [locale(lang), locale('en')];
    for (const key of Object.keys(en).filter((k) => k.startsWith('mh_qdoc_'))) expect(t[key], `${lang} ${key}`).not.toBe(en[key]);
  });
});

it("the partner's page in all its languages", () => {
  for (const lang of Object.keys(LANGUAGE_NAMES)) for (const key of ['documents_title', 'documents_text', ...QUALITY_DOCS.map((k) => `doc_${k}` as const)] as const) clean(partnerText(lang, key), `${lang} ${key}`);
});

it('the stored English names are the English names a customer reads', () => {
  for (const k of QUALITY_DOCS) expect(QUALITY_DOC_PART_NAMES[k]).toBe(quotePdfText('en', `doc_${k}`));
  expect(QUALITY_DOC_SCOPE).toBe(quotePdfText('en', 'doc_scope'));
});
