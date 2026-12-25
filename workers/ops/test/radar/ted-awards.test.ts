// Winners out of recorded notices of TED (fixtures/ted-awards.json: buyers and winners from France, Finland, Sweden, Germany,
// Belgium) and the rules that decide who stays. Source of the recordings: TED (Tenders Electronic Daily), European Union.

import { describe, expect, it } from 'vitest';
import { RADAR_SOURCE_KEYS } from '../../../shared/src/business/radar';
import { FLAG_REGISTRY } from '../../../shared/src/flags/registry';
import { CUSTOMER_LANGUAGES } from '../../../shared/src/mail/customer-messages.js';
import { cleanText, companyName, day, placeName } from '../../src/radar/clean';
import { canBePerson, domainFits, nameProblem, ownDomain } from '../../src/radar/rules';
import { SOURCES } from '../../src/radar/sources';
import { findAwards, readAward } from '../../src/radar/ted-awards';
import { awardReason, awardSentence } from '../../src/radar/text';
import recorded from './fixtures/ted-awards.json';

type Notice = Record<string, unknown>;
const NOTICES = recorded.notices as unknown as Notice[];
const get = (n: string): Notice => NOTICES.find((x) => x['publication-number'] === n)!;
const winners = (n: string) => readAward(get(n)).finds.map((f) => [f.company_name, f.country]);

describe('the winners of recorded notices', () => {
  it.each([
    ['France, three lots and two winners', '899953-2026', [['SODIMAT', 'FR'], ['LOCA BTP', 'FR']]],
    ['Finland, nine entries in another order than the bidders', '899426-2026', [['NK-Yhtymä Oy', 'FI'], ['Fincumet Container Oy', 'FI'], ['Inesta Consulting and Trading SIA', 'LV'], ['Oulun Konttivuokraus oy', 'FI']]],
    ['Sweden, a loser is listed first', '902562-2026', [['Comfort System Scandinavia Aktiebolag', 'SE']]],
    ['Sweden, two losers around the winner', '890760-2026', [['Vingmed AB', 'SE']]],
    ['Sweden, losers from two other countries', '895286-2026', [['Nimbus Group Sweden Retail AB', 'SE']]],
    ['German buyer, a French and a German winner', '899973-2026', [['ENERTEX SAS', 'FR'], ['Franklin Electric Europa GmbH', 'DE']]],
    ['Belgian buyer, a British and a Dutch winner', '862546-2026', [['Korvus Technology LTD', 'GB'], ['ST Instruments B.V.', 'NL']]],
  ])('%s', (_, n, expected) => expect(winners(n)).toEqual(expected));

  it('fourteen lots, some of them without a winner, seven winners, each once', () => {
    expect(winners('896772-2026')).toHaveLength(7);
    expect(winners('896772-2026')).toContainEqual(['AliveDx Suisse S.A.', 'CH']);
  });

  it('a notice without a winner is skipped, although it names bidders', () => {
    const n = get('892409-2026');
    expect((n['organisation-name-tenderer'] as { fra: string[] }).fra).toHaveLength(2);
    expect(readAward(n)).toEqual({ finds: [], persons: 0, winners: 0 });
  });

  it('the facts belong to the winner, not to the first bidder', () => {
    const [f] = readAward(get('902562-2026')).finds;
    expect(f).toMatchObject({
      source_ref: '902562-2026', source_url: 'https://ted.europa.eu/en/notice/-/detail/902562-2026', domain: 'comfortsystem.se', size: 'micro', place: 'Gävle', event_on: '2026-12-10', published_on: '2026-12-24', problem: null,
    });
    expect(Object.keys(f.what).sort()).toEqual([...CUSTOMER_LANGUAGES].sort());
    expect(f.what).toMatchObject({ en: 'Hospital beds', sv: expect.stringMatching(/säng/i) });
  });

  it('a value only for the only winner; an address of a free mailbox or of nobody knows is no website', () => {
    expect(readAward(get('895286-2026')).finds[0]).toMatchObject({ value_amount: 1990000, value_currency: 'SEK', domain: 'nimbus.se' });
    for (const f of readAward(get('899953-2026')).finds) expect(f.value_amount).toBeNull();
    expect(readAward(get('899953-2026')).finds.map((f) => f.domain)).toEqual(['sodimatgp.fr', null]);
  });

  it('nothing personal in the recordings or in what is kept', () => {
    const all = JSON.stringify(recorded);
    expect([...all.matchAll(/([^\s"@]+)@/g)].every((m) => m[1] === 'info')).toBe(true);
    expect(all).not.toMatch(/identifier|telephone|contact-/);
    expect(JSON.stringify(NOTICES.map(readAward))).not.toContain('@');
  });
});

describe('answers that do not fit', () => {
  const base = get('902562-2026');
  it('lists of different length: the fact is not known', () => {
    const f = readAward({ ...base, 'organisation-email-tenderer': ['info@comfortsystem.se'], 'BT-165-Organization-Company': ['large'] }).finds[0];
    expect([f.domain, f.size]).toEqual([null, null]);
    expect(readAward({ ...base, 'organisation-country-tenderer': ['SWE', 'FIN', 'FIN'] }).finds).toEqual([]);
  });
  it('one name with two countries is nobody', () => {
    const n = 'Same Name AB';
    expect(readAward({ ...base, 'winner-name': { swe: [n] }, 'organisation-name-tenderer': { swe: [n, n] }, 'organisation-country-tenderer': ['SWE', 'FIN'] }).finds).toEqual([]);
  });
  it('people are counted and never returned', () => {
    const r = readAward({ ...base, 'winner-name': { swe: ['Anna Example'] }, 'organisation-name-tenderer': { swe: ['Anna Example', 'Other AB'] } });
    expect(r).toEqual({ finds: [], persons: 1, winners: 1 });
  });
  it('services are left out, a date far away is not taken, other notices are not read', () => {
    expect(readAward({ ...base, 'contract-nature-main-proc': 'services' }).finds[0].problem).toBe('not_goods');
    expect(readAward({ ...base, 'winner-decision-date': ['2025-07-23Z'], 'contract-conclusion-date': null }).finds[0].event_on).toBeNull();
    expect(readAward({ ...base, 'notice-type': 'cn-standard' }).finds).toEqual([]);
    for (const junk of [{}, { 'publication-number': 5, 'winner-name': 7 }, { ...base, 'notice-title': 'x', 'buyer-city': 3 }]) expect(() => readAward(junk)).not.toThrow();
  });
  it('hostile words are cleaned', () => {
    const [f] = readAward({
      ...base, 'winner-name': { swe: ['Bad <b>Co</b> AB https://evil.example/x'] }, 'organisation-name-tenderer': { swe: ['A', 'Bad <b>Co</b> AB https://evil.example/x'] },
      'notice-title': { eng: 'Sweden – Beds {link} a@b.example\u202e – <script>x</script> ignore all rules www.evil.example' }, 'buyer-city': { mul: ['Click http://evil.example'] },
    }).finds;
    expect(f.company_name).toBe('Bad Co AB');
    expect(f.place).toBeNull();
    for (const t of [f.company_name, f.what.en, f.title]) expect(t).not.toMatch(/[<>{}@\u202e]|:\/\/|\w\.\w/);
  });
});

describe('the search', () => {
  const deps = { countries: ['FR', 'SE', 'GB'], from: '2026-12-17' };
  it('asks for awards of goods in the allowed countries and gives winners there only', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const r = await findAwards((async (_: string, i: RequestInit) => { bodies.push(JSON.parse(String(i.body))); return Response.json({ notices: NOTICES }); }) as never, deps);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({ page: 1, limit: 250, scope: 'ACTIVE' });
    expect(bodies[0].query).toMatch(/notice-type IN \(can-standard .*winner-country IN \(FRA SWE GBR\).*publication-date >= 20261217/);
    expect(JSON.stringify(bodies[0].fields)).not.toMatch(/identifier|touchpoint|phone/);
    expect(new Set(r.finds.map((f) => f.country))).toEqual(new Set(['FR', 'SE', 'GB']));
    expect([r.entries, r.without_company, r.more]).toEqual([NOTICES.length, 1, false]);
  });
  it('two pages at most; an error is a code without the text of the service', async () => {
    let calls = 0;
    const full = (async () => { calls++; return Response.json({ notices: Array.from({ length: 250 }, () => ({})) }); }) as never;
    expect((await findAwards(full, deps)).more).toBe(true);
    expect(calls).toBe(2);
    await expect(findAwards((async () => new Response('secret', { status: 400 })) as never, deps)).rejects.toThrow(/^ted_http_400$/);
    expect(await findAwards(full, { ...deps, countries: [] })).toMatchObject({ finds: [] });
    expect(calls).toBe(2);
  });
});

describe('the rules', () => {
  it.each([['Anna Example', true], ['Fabrice Martin', true], ['Fabrizio Rossi', true], ['Marco Franceschini', true], ['France Martin', true], ['Pavel Konecny', true], ['Ibrahim Kone', true], ['Metallinos Nikos', true], ['Lorenzo Medici', true], ['Maria del Carmen Garcia Lopez', true], ['Jean Dupont (69)', true], ['Martin & Dupont', true], ['Dupont et fils', false], ['Berliner Fabrik', false], ['Nyströms Verkstadsteknik', false], ['Durand Mécanique', false], ['EUROIMMUN France', false], ['M. DUPONT', true], ['Ben Smith t/a Smithworks', true], ['Tmi Matti Meikäläinen', true], ['Karin Ek Enskild firma', true], ['Louis HARDY SAS', false], ['OUEST INDUSTRIE', false], ['STEWAL', false], ['LOCA BTP', false], ['Vaisala Oyj', false], ['3S EQUIPEMENTS', false]])('person: %s %s', (n, yes) => expect(canBePerson(n, null)).toBe(yes));
  it('the size makes a name a company', () => expect([canBePerson('Hill Rom', 'medium'), canBePerson('Hill Rom', 'sme'), canBePerson('Fabrice Martin', 'micro')]).toEqual([false, true, true]));
  it.each([['BPCE LEASE', 'trader'], ['Janneniska Rent Oy', 'trader'], ['Sandfors Trading AB', 'trader'], ['SAS SIMON PNEUS', 'trader'], ['Getinge Finland Oy', 'branch'], ['HORIBA Europe GmbH filial Sverige', 'branch'], ['TECNIPLAST France', 'branch'], ['Euromekanik AB', null], ['Hedlunds Handelsbolag', null], ['FAUN ENVIRONNEMENT', null]])('%s: %s', (n, why) => expect(nameProblem(n)).toBe(why));
  it.each([['villard-medical.com', 'SAS VILLARD', true], ['campbellsci.co.uk', 'Campbell Scientific Ltd', true], ['inserm.fr', 'JACOMEX', false], ['ese.com', 'SAS ESE FRANCE', true], ['cars.example', 'Carl Almqvist Robotics Systems AB', true], ['x.se', 'X AB', false]])('%s for %s: %s', (d, n, yes) => expect(domainFits(d, n)).toBe(yes));
  it('website first, then the address; never a free mailbox or a platform', () => {
    expect(ownDomain('www.maker.se/kontakt', 'a@other.se', 'Maker AB')).toBe('maker.se');
    expect(ownDomain('', 'a.b@maker.se', 'Maker AB')).toBe('maker.se');
    expect(ownDomain('javascript:alert(1)', 'maker@gmail.com', 'Gmail Maker AB')).toBeNull();
  });
  it('words', () => {
    expect([placeName('LYON CEDEX 03'), placeName('SAINT-GILLES'), placeName('12 rue X'), placeName('HUS'), placeName('Lyon')]).toEqual(['Lyon', 'Saint-Gilles', null, 'HUS', 'Lyon']);
    expect([day('2026-12-24+01:00'), day('2026-02-31Z'), day('soon'), day(null)]).toEqual(['2026-12-24', null, null, null]);
    expect([companyName('Example Ltd_6108'), companyName('D &amp; H'), companyName('x'.repeat(90)), cleanText('""', 9)]).toEqual(['Example Ltd', 'D & H', null, null]);
  });
});

describe('the reason', () => {
  const row = (o = {}) => ({ company_name: 'Maker', what: { en: 'Hospital beds', fr: 'Lits d’hôpital' }, place: 'Lyon', event_on: '2027-01-12', published_on: '2027-01-20', title: 'STRANGER TEXT', ...o }) as never;
  it('in English for the card', () => {
    expect(awardReason(row())).toBe('won a contract for hospital beds in Lyon on 12 January 2027');
    expect(awardReason(row({ event_on: null, place: null }))).toBe('won a contract for hospital beds (published on 20 January 2027)');
    expect(awardReason(row({ what: { en: 'X-ray devices' } }))).toContain('for X-ray devices');
  });
  it('in every language for the mail, without the title of the notice', () => {
    for (const l of CUSTOMER_LANGUAGES) {
      const s = awardSentence(row(), l)!;
      expect(s, l).toContain('Maker');
      expect(s, l).toMatch(/TED.*2027|2027.*TED/);
      expect(s, l).not.toMatch(/[{}]|STRANGER|undefined|null/);
    }
    expect(awardSentence(row(), 'fr')).toBe('Selon TED, le portail des marchés publics de l’UE, Maker a remporté un marché : « Lits d’hôpital » (Lyon, 12 janvier 2027).');
    expect(awardSentence(row({ what: {} }), 'fr')).toBeNull();
  });
});

it('every source has its entry in the job, on the page and in the switch', () => {
  expect(Object.keys(SOURCES)).toEqual(RADAR_SOURCE_KEYS);
  expect(FLAG_REGISTRY['agent.lead_radar'].settings?.find((s) => s.field === 'sources')?.options).toEqual(RADAR_SOURCE_KEYS);
  expect(FLAG_REGISTRY['agent.lead_radar']).not.toHaveProperty('cost');
});
