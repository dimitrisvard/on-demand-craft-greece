// Lists of exhibitors and the contract of /api/agent/radar-fairs (src/business/fairs.ts, roadmap WP 10.3).

import { describe, expect, it } from 'vitest';
import { batches, FAIR_LIMITS, fairProblem, isFairsBody, parseExhibitors, plainValue } from '../../src/business/fairs';

const entries = (text: string) => {
  const r = parseExhibitors(text);
  return r.ok ? r.entries : r.error;
};

describe('the list of a fair', () => {
  it.each([
    ['one company a line', 'Alfa SRL\r\n\r\n2. Beta S.p.A., Milano\n- Gamma SAS | Hall 14 Stand B32\n', [{ name: 'Alfa SRL' }, { name: 'Beta S.p.A., Milano' }, { name: 'Gamma SAS' }]],
    ['a table of the shops, in any order, other columns dropped', 'Stand;Ragione sociale;Telefono;Paese;Sito web;Settore\nB1;"Rossi; Figli SRL";+39 051 1;Italia;www.rossi.example;Macchine', [{ name: 'Rossi; Figli SRL', country: 'Italia', website: 'www.rossi.example', category: 'Macchine' }]],
    ['commas with a first line', 'Company,Country\n"Alfa, Inc ""A""",FR', [{ name: 'Alfa, Inc "A"', country: 'FR' }]],
    ['tabs without a first line', 'Alfa SAS\tlyon\tFR\thttps://alfa.example/x', [{ name: 'Alfa SAS', country: 'FR', website: 'https://alfa.example/x' }]],
    ['one column with a first line', 'Exhibitor\nAlfa', [{ name: 'Alfa' }]],
    ['formulas, addresses and control signs', '=1+1 Alfa SAS\n@Beta SAS info@beta.example\n\u202eGamma\u0007 SAS', [{ name: '1+1 Alfa SAS' }, { name: 'Beta SAS' }, { name: 'Gamma SAS' }]],
    ['nothing', ' \n ', 'empty'],
    ['a workbook', 'PK\u0003\u0004xx', 'not_text'],
    ['too much', 'x'.repeat(FAIR_LIMITS.file + 1), 'too_large'],
  ])('%s', (_, text, expected) => expect(entries(text)).toEqual(expected));

  it('reads 3,000 lines at most and says that there are more; lines without a name are counted', () => {
    const many = Array.from({ length: 3005 }, (_, i) => `Company ${i} SAS`).join('\n');
    expect(parseExhibitors(many)).toMatchObject({ ok: true, more: true });
    expect(entries(many)).toHaveLength(3000);
    expect(parseExhibitors('Company;Country\nAlfa;FR\n;IT')).toMatchObject({ empty: 1, more: false });
  });

  it('an open quote and very long lines end in linear time', () => {
    const at = Date.now();
    parseExhibitors(`"${'a;"'.repeat(200_000)}`);
    parseExhibitors('a@'.repeat(400_000));
    expect(Date.now() - at).toBeLessThan(3000);
    expect(plainValue('+-=x'.padEnd(1000, 'y'))).toHaveLength(FAIR_LIMITS.value);
  });

  it('every part fits a request of the site', () => {
    const parts = batches(Array.from({ length: 700 }, () => ({ name: '\u00e4'.repeat(160), category: '"'.repeat(160) })));
    expect(parts.flat()).toHaveLength(700);
    for (const p of parts) {
      const body = { v: 1, op: 'import', fair_id: '0a000000-0000-4000-8000-000000000001', country: 'IT', entries: p };
      expect(isFairsBody(body)).toBe(true);
      expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(65_536);
    }
    expect(batches([])).toEqual([]);
  });

  it('checks a fair before it is saved', () => {
    const f = { name: 'MECSPE', place: 'Bologna', country: 'IT', starts_on: '2027-03-03', ends_on: '2027-03-05' };
    const problem = (o: Partial<typeof f>) => fairProblem({ ...f, ...o }, '2026-12-25');
    expect(problem({})).toBeNull();
    expect([problem({ name: '=' }), problem({ place: '' }), problem({ country: '' }), problem({ ends_on: '2027-02-30' }), problem({ ends_on: '2027-03-02' }), problem({ ends_on: '2027-05-01' }), problem({ starts_on: '2026-01-01', ends_on: '2026-01-02' }), problem({ starts_on: '2028-05-01', ends_on: '2028-05-02' })]).toEqual([
      'Enter the name of the fair.', 'Enter the town.', 'Choose the country.', 'Enter the first and the last day.', 'The last day is before the first day.', 'A fair lasts at most three weeks. Check the dates.', 'This fair is over.', 'Enter a fair of the next 13 months.',
    ]);
  });
});
