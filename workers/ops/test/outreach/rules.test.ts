// The rules of the daily shortlist one by one (roadmap WP 6.2): countries, the page of a company, the checks on the model's
// passage, the fixed sentences in 14 languages, the mail as Gmail gets it, and the shared daily limit.

import { describe, expect, it } from 'vitest';
import { hasUnconfirmedClaim, splitSentences } from '../../../../middleware/labels/claimFilter';
import { CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import { createSqliteDriver } from '../../../shared/test/helpers/sqlite-driver';
import { employeesOf, fit } from '../../src/outreach/candidates';
import { allowedCountries, COUNTRY_RULES } from '../../src/outreach/countries';
import { dailyLimit, DAILY_HARD_LIMIT, firstDraftsToday, reserveFirstDraft } from '../../src/outreach/limit';
import { headerText, mimeText } from '../../src/outreach/mailbox';
import { decodeEntities, generalAddress, readPage } from '../../src/outreach/page';
import { nameKey } from '../../src/outreach/suppression';
import { cleanName, firstBody, firstSubject, followUpMail, mailLanguage, openingProblem } from '../../src/outreach/text';
import { outreachSettings } from '../../src/workflows/outreach';
import { dbFromEnv } from '../../src/db/factory';
import { opsEnv } from '../helpers/ops';

describe('countries', () => {
  it('no list, no country; consent countries and unknown ones are taken out, whatever the list says', () => {
    expect(allowedCountries(undefined)).toEqual({ allowed: [], excluded: [] });
    expect(allowedCountries('GB')).toEqual({ allowed: [], excluded: [] });
    expect(allowedCountries(['DE', 'Germany', 'Austria', 'it', 'GR', 'constructor', 'fr', 'United Kingdom', 7])).toMatchObject({ allowed: ['FR', 'GB'] });
  });
  it('every entry has a law and a source', () => {
    for (const r of Object.values(COUNTRY_RULES)) {
      expect(r.law.length).toBeGreaterThan(5);
      expect(r.source).toMatch(/^https:\/\//);
    }
    // Allowed only where the text itself was read.
    expect(Object.values(COUNTRY_RULES).filter((r) => r.rule === 'opt_out' && !r.primary)).toEqual([]);
    expect(COUNTRY_RULES.DE.rule).toBe('consent');
  });
});

describe('settings', () => {
  it('cannot go over the limits in code', () => {
    const s = outreachSettings({ enabled: true, mode: 'assist', value: { max_per_day: 99, max_lookups_per_day: 9999, sender_name: 'Jo\r\nBcc: x@example.test', employees_min: -1 } });
    expect(s).toMatchObject({ max_per_day: 10, max_lookups: 20, sender: 'Jo Bcc: x@example.test', employees_min: 10, privacy_published: false, countries: [] });
    expect([dailyLimit(undefined), dailyLimit('9'), dailyLimit(-1), dailyLimit(3.9), DAILY_HARD_LIMIT]).toEqual([5, 5, 5, 3, 10]);
  });
});

describe('the page', () => {
  it('main text only, one line per block, entities decoded once', () => {
    const p = readPage('<html LANG="fr-FR"><head><title>x</title><style>a{}</style></head><body><header>menu</header><p>T&ocirc;le &amp;lt;b&gt; &#233; <b>fine</b></p><!-- <p>no</p> --><p>3 < 5</p><script>"</p>"</script><footer>f</footer></body></html>', 'https://www.maker.example/');
    expect(p.text).toBe('T&ocirc;le &lt;b> é fine\n3 < 5');
    expect(p.language).toBe('fr');
    expect(decodeEntities('&#xD800;&#0;')).toBe('  ');
  });
  it('only a general address on the own domain', () => {
    expect(generalAddress(['anna.smith@maker.example', 'info@other.example', 'anna@maker.example'], 'maker.example')).toBeNull();
    expect(generalAddress(['Info@Maker.example', 'purchasing@mail.maker.example'], 'maker.example')).toBe('purchasing@mail.maker.example');
    expect(generalAddress(['info@gmail.com'], 'gmail.com')).not.toBe('x');
  });
  it('contact pages of the same domain, at most two', () => {
    const p = readPage('<a href="https://evil.example/contact">c</a><a href="/contact#a">c</a><a href="javascript:contact()">c</a><a href="/about">c</a><a href="/kontakt">c</a>', 'https://www.maker.example/');
    expect(p.contact_links).toEqual(['https://www.maker.example/contact', 'https://www.maker.example/about']);
  });
  it('a hostile page is read in time that grows with its length', () => {
    const started = Date.now();
    for (const piece of ['<', '<a ', '<script>', '<!--', '&#', 'a@', '<a href="', '</']) readPage(piece.repeat(Math.floor(400_000 / piece.length)), 'https://www.maker.example/');
    expect(Date.now() - started).toBeLessThan(15_000);
  });
  it('a page full of "<" with one end of a tag behind them is not read again for each', () => {
    const started = Date.now();
    for (const piece of ['<', '1<', '< ']) expect(readPage(`${piece.repeat(Math.floor(1_048_576 / piece.length))}>`, 'https://www.maker.example/').contact_links).toEqual([]);
    // It took more than 10 seconds for one of them before.
    expect(Date.now() - started).toBeLessThan(8_000);
  });
});

describe('the passage of the model', () => {
  const page = 'Welcome\nWe build conveyor systems for bakeries – since 1987.\nOur plant is ISO 9001 certified. Lorem.';
  const ok = { quote: 'conveyor systems for bakeries', opening: 'I read on your website that you build conveyor systems for bakeries. Are the covers made of sheet metal?' };
  const with_ = (opening: string, quote = ok.quote) => openingProblem({ opening, quote }, page, 'en');
  it('takes one that quotes the page', () => {
    expect(openingProblem(ok, page, 'en')).toBeNull();
    expect(with_('I read on your website that you build “conveyor systems for bakeries – since 1987”. Are the covers made of sheet metal?', 'conveyor systems for bakeries - since 1987')).toBeNull();
  });
  it.each([
    ['length', 'conveyor systems for bakeries'],
    ['quote_not_in_text', 'I read on your website that you build something. Are the covers made of sheet metal?'],
    ['not_one_paragraph', `${ok.opening}\nMore.`],
    ['markup_or_address', `${ok.opening} See www.example.com.`],
    ['markup_or_address', `${ok.opening} <b>x</b>`],
    ['figure_outside_quote', `${ok.opening} Often 30 percent cheaper.`],
    ['names_us', `${ok.opening} Microns Hub makes them.`],
    ['speaks_for_us', `${ok.opening} We make such covers.`],
  ])('%s', (problem, opening) => expect(with_(opening)).toBe(problem));
  it('a quote that is not on the page, or carries a claim', () => {
    expect(with_('I read on your website that you build robots for dairies. Are the covers made of sheet metal?', 'robots for dairies')).toBe('quote_not_on_page');
    expect(with_('I read on your website that your plant is ISO 9001 certified. Are the covers made of sheet metal?', 'plant is ISO 9001 certified')).toBe('claim');
    expect(with_(ok.opening, 'conveyor')).toBe('quote_length');
  });
  it('language: page, country, English', () => {
    expect([mailLanguage('sv', 'FI'), mailLanguage(null, 'FI'), mailLanguage('xx', 'GB')]).toEqual(['sv', 'fi', 'en']);
  });
});

describe('the fixed sentences', () => {
  const sender = { name: 'Jo Writer', site_origin: 'https://www.micronshub.eu' };
  it.each(CUSTOMER_LANGUAGES.map((l) => [l]))('%s: who writes, where the address is from, how to object, no claim', (l) => {
    const first = firstBody(l, { domain: 'maker.example', opening: 'OPENING' }, sender);
    const next = followUpMail(l, { company: 'Maker', domain: 'maker.example' }, sender);
    for (const text of [first, next.body]) {
      expect(text).toContain('Jo Writer');
      expect(text).toContain('Microns Hub');
      expect(text).toContain('maker.example');
      expect(text).toContain(`https://www.micronshub.eu/${l}/`);
      expect(text).not.toMatch(/[{}]/);
      expect(splitSentences(text).filter((s) => hasUnconfirmedClaim(s))).toEqual([]);
      expect(text.length).toBeLessThan(1_100);
    }
    expect(first).toContain('OPENING');
    expect(firstSubject(l, 'Maker')).toContain('Maker');
    if (l !== 'en') expect(first).not.toContain('We found this address');
  });
  it('a name that could not stand in a subject', () => {
    expect([cleanName('  A\r\nB '), cleanName('x@y.example'), cleanName('www.maker.example'), cleanName('x'.repeat(81)), cleanName(null)]).toEqual(['A B', null, null, null, null]);
  });
});

describe('the mail', () => {
  it('has no room for a second header', () => {
    const raw = mimeText('owner@office.example', { from_name: 'Jo "X"\r\nBcc: a@b.example', to: 'info@maker.example', subject: 'Teile für Müller\r\nBcc: a@b.example', body: 'Hi', in_reply_to: '<a@b>\r\nBcc: x' });
    expect(raw.split('\r\n\r\n')[0]).not.toMatch(/^Bcc:/m);
    expect(raw).not.toContain('In-Reply-To');
    expect(raw).toContain('Content-Type: text/plain');
    for (const to of ['a@b.example, c@d.example', 'a@b.example\r\nBcc: c@d.example', '<a@b.example>']) expect(() => mimeText('owner@office.example', { from_name: 'J', to, subject: 's', body: 'b' })).toThrow('draft_refused');
  });
  it('long subjects in other alphabets are cut between characters', () => {
    const s = 'Pièces de tôlerie et pièces CNC pour Société Générale de Mécanique 🙂 de Précision';
    const back = headerText(s).split('\r\n ').map((w) => Buffer.from(/^=\?UTF-8\?B\?(.*)\?=$/.exec(w)![1], 'base64').toString('utf8'));
    expect(back.join('')).toBe(s);
    expect(back.some((w) => w.includes('\uFFFD'))).toBe(false);
  });
});

describe('companies', () => {
  it('size and industry', () => {
    const l = { countries: ['GB'], employees_min: 10, employees_max: 1000 };
    expect([employeesOf('51-200'), employeesOf('1,000 - 5,000'), employeesOf('about 1.200'), employeesOf(null), employeesOf('n/a'), employeesOf(12)]).toEqual([51, 1000, 1200, null, null, 12]);
    expect([fit({ industry: 'machinery', employees: null }, l), fit({ industry: 'law practice', employees: 50 }, l), fit({ industry: null, employees: 50 }, l), fit({ industry: 'machinery', employees: 9 }, l)]).toEqual(['fits', 'industry', 'industry_unknown', 'size']);
  });
  it('names are compared without legal form', () => {
    expect(nameKey('Müller Maschinenbau GmbH & Co. KG')).toBe(nameKey('MULLER MASCHINENBAU'));
    expect([nameKey('AB'), nameKey(null), nameKey('Ltd.')]).toEqual([null, null, null]);
  });
});

describe('the daily limit all sources share', () => {
  it('holds when ten reserve at once and another job is already half through', async () => {
    const sqlite = createSqliteDriver();
    const db = dbFromEnv(opsEnv({ DB: sqlite.d1, SUPABASE_SERVICE_ROLE_KEY: 'v'.repeat(48) } as never));
    const now = new Date('2027-01-04T06:00:00Z');
    const row = (n: number, source: string) => ({ id: crypto.randomUUID(), domain: `d${n}.example`, source, company_name: 'x', country: 'GB', language: 'en' });
    for (let n = 0; n < 6; n++) expect(await reserveFirstDraft(db, row(n, 'radar'), { max: 10, now })).toBe('reserved');
    expect(await reserveFirstDraft(db, row(0, 'company_leads'), { max: 10, now })).toBe('known');
    const all = await Promise.all(Array.from({ length: 12 }, (_, n) => reserveFirstDraft(db, row(100 + n, 'company_leads'), { max: 99, now })));
    expect(all.filter((r) => r === 'reserved').length).toBeLessThanOrEqual(4);
    expect(await firstDraftsToday(db, now)).toBeLessThanOrEqual(10);
    expect(await firstDraftsToday(db, new Date('2027-01-05T00:00:00Z'))).toBe(0);
    sqlite.close();
  });
});
