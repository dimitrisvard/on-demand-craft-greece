// Source grants (src/radar/cordis.ts, zip-csv.ts): the recorded rows of CORDIS through the real ZIP and CSV reader.

import { describe, expect, it } from 'vitest';
import { findGrants, hardwareOf, prepareGrants, type PreparedGrants } from '../../src/radar/cordis';
import { fieldsOf, openZip, readCsv } from '../../src/radar/zip-csv';
import { cordisServer, recordedCsv, zipOf, type CordisServer } from './cordis-server';

const input = (o: Record<string, unknown> = {}) => ({ countries: ['FR', 'FI', 'SE', 'GB'], from: '2026-12-17', now: new Date('2026-12-25T05:00:00Z'), seen: null, ...o });
const read = async (s: CordisServer, o: Record<string, unknown> = {}) => {
  const prepared = JSON.parse(JSON.stringify(await prepareGrants(s.fetch, input(o)))) as PreparedGrants;
  return { prepared, batch: await findGrants(s.fetch, input({ ...o, prepared })) };
};

describe('CORDIS', () => {
  it('keeps new projects that build something, and their small companies and universities in the chosen countries', async () => {
    const { prepared, batch } = await read(cordisServer());
    expect(prepared).toMatchObject({ read: 6, projects: [['101252558', 'HumAMI', '2026-10-13', 'robot'], ['101268704', 'RIPPLE', '2026-10-06', 'prototype'], ['101315030', 'HKM1800', '2026-09-28', 'robot']] });
    expect(batch.finds.map((f) => [f.company_name, f.country, f.kind, f.event_name, f.domain])).toEqual([
      ['COGNIBOTICS AB', 'SE', 'company', 'HKM1800', null],
      ['THE UNIVERSITY OF MANCHESTER', 'GB', 'university', 'RIPPLE', 'manchester.ac.uk'],
      ['ACTEON SARL', 'FR', 'company', 'RIPPLE', 'acteon-environment.eu'],
      ['OULUN YLIOPISTO', 'FI', 'university', 'HumAMI', 'oulu.fi'],
      ['KOVILTA OY', 'FI', 'company', 'HumAMI', null],
    ]);
    // Two words without a legal form can be a person: dropped and counted ("PERTIMM DEVELOPPEMENT").
    expect(batch.persons).toBe(1);
    expect(batch.finds[2]).toMatchObject({ source_ref: '101268704', source_url: 'https://cordis.europa.eu/project/id/101268704', place: 'Colmar', event_on: '2026-10-06', value_amount: 339500, value_currency: 'EUR', size: 'sme', problem: null });
    // Texts of the projects and numbers of the organisations do not come along.
    expect(JSON.stringify([prepared, batch])).not.toMatch(/Title replaced|learns from people|951841213|986399985|vat/i);
  });

  it('asks for the end of the archive and one file, twice; nothing when the file and the countries are the same', async () => {
    const s = cordisServer();
    const { prepared } = await read(s);
    expect(s.ranges).toHaveLength(4);
    expect(s.ranges[0]).toBe('bytes=-65536');
    s.ranges.length = 0;
    const again = await read(s, { seen: prepared.file });
    expect(again.batch).toMatchObject({ unchanged: true, finds: [], file: prepared.file });
    expect(s.ranges).toHaveLength(1);
    expect((await read(s, { seen: prepared.file, countries: ['ES'] })).batch.finds.map((f) => f.company_name)).toEqual(['PAL ROBOTICS SLU']);
  });

  it('takes a website from an older row of the same organisation, and drops names of persons and schools', async () => {
    const [header] = recordedCsv('organization.csv').split('\n');
    const row = (o: Record<string, string>) => fieldsOf(header).map((c) => `"${({ projectID: '101252558', SME: 'true', activityType: 'PRC', country: 'FI', role: 'participant', endOfParticipation: 'false', ...o })[c] ?? ''}"`).join(';');
    const s = cordisServer({
      'project.csv': recordedCsv('project.csv'),
      'organization.csv': [
        header, row({ projectID: '100000001', organisationID: '7', name: 'KOVILTA OY', organizationURL: 'www.kovilta.fi' }), row({ organisationID: '7', name: 'KOVILTA OY' }),
        row({ name: 'Virtanen Maija Helena' }), row({ name: 'OULUN LUKIO', activityType: 'HES', SME: 'false' }), row({ name: 'LEFT OY', endOfParticipation: 'true' }), row({ name: 'AFFILIATED OY', role: 'thirdParty' }), row({ name: 'GROUP OY', SME: 'false' }),
      ].join('\n'),
    });
    const { batch } = await read(s);
    expect(batch.finds.map((f) => [f.company_name, f.domain])).toEqual([['KOVILTA OY', 'kovilta.fi']]);
    expect(batch.persons).toBe(1);
  });

  it.each([
    ['A robotic arm is built and tested', 'robot'], ['We manufacture a test bench for pumps', 'test rig'], ['A demonstrator with new sensors', 'prototype'],
    ['A robot ethics survey', null], ['A software prototype for tax law', null], ['Molecular machinery of the cell', null],
  ])('%s: %s', (text, what) => expect(hardwareOf(text)).toBe(what));

  it('refuses what it cannot read within its limits', async () => {
    const s = cordisServer();
    s.status = 503;
    await expect(read(s)).rejects.toThrow('cordis_http_503');
    s.status = 200;
    await expect(read(s)).rejects.toThrow('cordis_no_ranges');
    s.status = 206;
    const prepared = await prepareGrants(s.fetch, input());
    s.modified = 'Tue, 05 Jan 2027 10:00:00 GMT';
    await expect(findGrants(s.fetch, input({ prepared }))).rejects.toThrow('cordis_changed');
    s.zip = zipOf({ 'project.csv': recordedCsv('project.csv') }, { plain: 300 * 1024 * 1024 });
    await expect(prepareGrants(s.fetch, input())).rejects.toThrow('cordis_too_large');
    s.zip = zipOf({ 'project.csv': `"id"\n"${'x'.repeat(300_000)}` });
    await expect(prepareGrants(s.fetch, input())).rejects.toThrow('cordis_columns');
    s.zip = new Uint8Array(100);
    await expect(prepareGrants(s.fetch, input())).rejects.toThrow('cordis_zip');
  });

  it('a row without an end stops the reading', async () => {
    const s = cordisServer({ 'a.csv': `"id"\n"${'x'.repeat(300_000)}` });
    await expect(readCsv(s.fetch, await openZip(s.fetch, 'https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip'), 'a.csv', () => {})).rejects.toThrow('cordis_row');
  });

  it('reads quotes, separators and line breaks inside fields, however the bytes arrive', async () => {
    const text = '"a";"b"\n"1";"x ""y""; z\nsecond é line"\n\n"2";""\n"3";"last"';
    for (const piece of [1, 7, 4096]) {
      const s = cordisServer({ 'a.csv': text });
      s.piece = piece;
      const rows: string[][] = [];
      await readCsv(s.fetch, await openZip(s.fetch, 'https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip'), 'a.csv', (r) => rows.push(fieldsOf(r)));
      expect(rows).toEqual([['a', 'b'], ['1', 'x "y"; z\nsecond é line'], ['2', ''], ['3', 'last']]);
    }
  });
});
