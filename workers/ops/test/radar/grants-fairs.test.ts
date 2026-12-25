// The sources grants and fairs (roadmap WP 10.3) through the real job, table, shortlist and route: a sample of each ends in
// radar_companies with the right reason, 200 pasted names come in once, and nobody is written to by the radar.

import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batches, DRAFT_COUNTRIES, FAIR_SUGGESTIONS, isFairsAnswer, parseExhibitors, type ExhibitorEntry, type FairsAnswer } from '../../../shared/src/business/fairs';
import type { OpsHono } from '../../src/env';
import { COUNTRY_RULES } from '../../src/outreach/countries';
import { exhibitorCountry, fairWindow, isBuilder, isCompetitor } from '../../src/radar/fair-rules';
import { createAgentHandler } from '../../src/routes/agent';
import { runLeadRadar } from '../../src/workflows/lead-radar';
import { FakeStep } from '../helpers/fake-step';
import { bodyOf, outreachHarness, PAGE, type Harness } from '../outreach/harness';
import { cordisServer, type CordisServer } from './cordis-server';

let h: Harness;
let cordis: CordisServer;
const FAIR = { name: 'MECSPE', place: 'Bologna', country: 'IT', starts_on: '2027-03-03', ends_on: '2027-03-05' };
const setRadar = (sources: string[], o: Record<string, unknown> = {}) => h.flags.setJson('agent.lead_radar', { enabled: true, mode: 'assist', rev: 1, value: { sources }, ...o });
const go = (iso_week = '2027-W01', step = new FakeStep()) => runLeadRadar({ iso_week, trigger: 'cron' }, `lead-radar-${iso_week}`, {
  env: h.env, ports: h.ports, p5: { telegramText: { send: async (t: string) => { h.texts.push(t); return { ok: true, status: 200 }; } } } as never, step, fetch: cordis.fetch,
});
const rows = () => h.rows('SELECT * FROM radar_companies ORDER BY company_name');
const output = (week = '2027-W01') => JSON.parse(String(h.rows('SELECT output FROM agent_runs WHERE idempotency_key = ?', `lead_radar:${week}`)[0].output)) as { sources: Record<string, Record<string, unknown>> } & Record<string, unknown>;
const profile = (domain: string, o: Record<string, unknown> = {}) => ({ domain, status: 'found', industry: 'machinery', employees: 80, country: null, source: 'apollo', fetched_at: '2027-01-01T00:00:00Z', expires_at: '2027-06-01T00:00:00Z', ...o });

async function call(body: unknown, cls = 'STAFF'): Promise<Response> {
  const app = new Hono<OpsHono>();
  app.use('*', async (c, next) => {
    c.set('call', { v: 1, requestId: 'r', endpoint: 'agent', action: 'radar-fairs', functionUrl: '/api/agent/radar-fairs', principal: { class: cls, uid: '0a000000-0000-4000-8000-000000000001' } } as never);
    await next();
  });
  app.all('/api/agent/*', createAgentHandler(() => h.ports) as never);
  return app.request('/api/agent/radar-fairs', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }, h.env as never);
}
const create = async (o: Record<string, unknown> = {}) => ((await (await call({ v: 1, op: 'create', ...FAIR, ...o })).json()) as FairsAnswer).fair_id;
/** What the page does with a pasted list. */
async function paste(fair_id: string, text: string, country = 'IT') {
  const list = parseExhibitors(text);
  if (!list.ok) throw new Error(list.error);
  const sum = { added: 0, completed: 0, duplicates: 0, unusable: 0, competitors: 0 };
  let persons = 0;
  for (const entries of batches(list.entries)) {
    const a: unknown = await (await call({ v: 1, op: 'import', fair_id, country, entries })).json();
    if (!isFairsAnswer(a)) throw new Error(JSON.stringify(a));
    for (const k of Object.keys(sum) as Array<keyof typeof sum>) sum[k] += a[k];
    persons += a.persons.length;
  }
  return { ...sum, persons };
}

beforeEach(async () => {
  h = await outreachHarness('2027-01-04T04:50:00Z');
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation(() => {});
  cordis = cordisServer();
  h.setFlag({ value: { countries: ['FR', 'FI', 'SE', 'GB'] } });
});
afterEach(() => {
  vi.restoreAllMocks();
  h.sqlite.close();
});

describe('grants', () => {
  beforeEach(() => setRadar(['grants']));

  it('the recorded sample ends in radar_companies with its reason; the next run reads nothing again', async () => {
    await h.ports.db.insert('company_profiles', profile('acteon-environment.eu'));
    expect(await go()).toMatchObject({ outcome: 'done' });
    expect(rows().map((r) => [r.company_name, r.kind, r.status, r.status_reason, r.reason])).toEqual([
      ['ACTEON SARL', 'company', 'shortlisted', null, 'takes part in the EU research project RIPPLE (prototype), signed on 6 October 2026'],
      ['COGNIBOTICS AB', 'company', 'filtered', 'no_website', null],
      ['KOVILTA OY', 'company', 'filtered', 'no_website', null],
      ['OULUN YLIOPISTO', 'university', 'shortlisted', null, 'takes part in the EU research project HumAMI (robot), signed on 13 October 2026'],
      ['THE UNIVERSITY OF MANCHESTER', 'university', 'shortlisted', null, 'takes part in the EU research project RIPPLE (prototype), signed on 6 October 2026'],
    ]);
    expect(output().sources.grants).toMatchObject({ entries: 3, companies: 5, added: 5, persons: 1, file: 'Fri, 04 Dec 2026 14:36:05 GMT FI,FR,GB,SE' });
    expect(cordis.ranges).toHaveLength(4);
    h.clock.advance(7 * 86_400_000);
    await go('2027-W02');
    expect(cordis.ranges).toHaveLength(5);
    expect(output('2027-W02').sources.grants).toMatchObject({ unchanged: true, added: 0, file: output().sources.grants.file });
    // A new month: the same rows once more, still one each.
    cordis.modified = 'Tue, 05 Jan 2027 10:00:00 GMT';
    h.clock.advance(7 * 86_400_000);
    await go('2027-W03');
    expect(output('2027-W03').sources.grants).toMatchObject({ companies: 5, added: 0 });
    expect(rows()).toHaveLength(5);
    expect(JSON.stringify(h.rows('SELECT output FROM agent_runs'))).not.toMatch(/ACTEON|MANCHESTER|HumAMI/);
  });

  it('no step result names a company, university or project; what waited for the import is gone', async () => {
    const step = new FakeStep();
    expect(await go('2027-W01', step)).toMatchObject({ outcome: 'done' });
    expect(rows()).toHaveLength(5);
    const all = JSON.stringify([...step.cache]);
    for (const r of rows()) for (const v of [r.company_name, r.event_name, r.domain]) if (v) expect(all).not.toContain(String(v));
    expect(step.cache.get('read-grants#1')).toEqual({ file: 'Fri, 04 Dec 2026 14:36:05 GMT FI,FR,GB,SE', modified: 'Fri, 04 Dec 2026 14:36:05 GMT', read: 6, more: false, projects: 3 });
    expect(h.rows('SELECT source, found FROM radar_staging')).toEqual([{ source: 'grants', found: null }]);
  });

  it('a small company without a known headcount waits; a university is not looked up, and two a week are enough', async () => {
    const at = '2027-01-04T00:00:00Z';
    await h.ports.db.insert('radar_companies', ['a', 'b', 'c'].map((n) => ({ source: 'grants', source_ref: '1', company_name: `University ${n}`, company_key: n, country: 'GB', domain: `${n}-university.ac.uk`, kind: 'university', event_name: 'X', event_on: '2026-12-01', created_at: at })));
    await go();
    expect(rows().filter((r) => r.kind === 'university').map((r) => r.status).sort()).toEqual(['new', 'new', 'new', 'shortlisted', 'shortlisted']);
    expect(rows().find((r) => r.company_name === 'ACTEON SARL')).toMatchObject({ status: 'new', status_reason: 'size_open' });
    expect(output()).toMatchObject({ shortlisted: 2, lookups: 0 });
    h.sqlite.exec("DELETE FROM agent_runs WHERE agent = 'lead_radar'");
    await go();
    expect(rows().filter((r) => r.status === 'shortlisted')).toHaveLength(2);
  });

  it('the mail to a university is the sentence about the project, without a model; it is not said twice', async () => {
    h.setFlag({ value: { countries: ['GB'] } });
    h.pages.set('www.manchester.ac.uk/', PAGE().replaceAll('DOMAIN', 'manchester.ac.uk'));
    h.pages.set('manchester.ac.uk/', PAGE().replaceAll('DOMAIN', 'manchester.ac.uk'));
    await go();
    h.clock.advance(30 * 60_000);
    await h.go();
    expect(h.mailbox.drafts.map((d) => d.to)).toEqual(['info@manchester.ac.uk']);
    const text = bodyOf(h.mailbox.drafts[0].raw);
    expect(text.split('According to CORDIS, the EU portal for research projects, THE UNIVERSITY OF MANCHESTER takes part in the project RIPPLE.')).toHaveLength(2);
    expect(h.prompts).toEqual([]);
    expect(String(h.rows('SELECT details FROM drafts')[0].details)).toContain('takes part in the EU research project RIPPLE (prototype), signed on 6 October 2026');
  });

  it('a file server that refuses: the run fails with a code; shadow stores neither rows nor the name of the file', async () => {
    cordis.status = 503;
    expect(await go()).toMatchObject({ outcome: 'failed' });
    expect(h.texts).toEqual(['Radar 2027-W01: run failed (cordis_http_503).']);
    cordis.status = 206;
    setRadar(['grants'], { mode: 'shadow' });
    await go('2027-W02');
    expect(rows()).toEqual([]);
    expect(output('2027-W02').sources.grants).not.toHaveProperty('file');
  });

  it('switched on alone, no other source is asked; off, nothing is', async () => {
    setRadar(['fairs']);
    expect(await go()).toMatchObject({ outcome: 'done' });
    setRadar(['grants'], { enabled: false });
    expect(await go('2027-W02')).toMatchObject({ outcome: 'flag_off' });
    expect(cordis.ranges).toEqual([]);
  });
});

describe('fairs', () => {
  beforeEach(() => setRadar(['fairs']));

  it('200 pasted names come in without duplicates, with counts, and a second paste adds nothing', async () => {
    const id = await create();
    const names = Array.from({ length: 170 }, (_, i) => `Macchine Prova ${i + 1} S.r.l.`);
    const twice = Array.from({ length: 30 }, (_, i) => `MACCHINE PROVA ${i + 1} SRL`);
    const text = [...names, ...twice].join('\n');
    expect(await paste(id, text)).toEqual({ added: 170, completed: 0, duplicates: 30, persons: 0, unusable: 0, competitors: 0 });
    expect(await paste(id, text)).toEqual({ added: 0, completed: 0, duplicates: 200, persons: 0, unusable: 0, competitors: 0 });
    expect(rows()).toHaveLength(170);
    expect(new Set(rows().map((r) => r.company_key)).size).toBe(170);
    expect(rows()[0]).toMatchObject({ source: 'fairs', source_ref: id, country: 'IT', event_name: 'MECSPE', place: 'Bologna', event_on: '2027-03-03' });
  });

  it('trade names without a legal form come in with their website or country; the rest is asked, and stored when the owner says so', async () => {
    const id = await create();
    const own = ['Bosch Rexroth;boschrexroth.example', 'Sandvik Coromant;sandvik.example', 'Prima Power;primapower.example', 'Yamazaki Mazak;mazak.example', 'Carl Zeiss;zeiss.example', 'Fanuc Italia;', 'Pilz Italia;', 'Kennametal Italia;', 'DMG MORI;', 'Trumpf;', 'Hexagon Technologies;'];
    const bare = ['Schunk Intec;', 'Hexagon Metrology;', 'Mario Rossi;'];
    expect(await paste(id, ['Exhibitor;Website', ...own, ...bare].join('\n'))).toEqual({ added: 11, completed: 0, duplicates: 0, persons: 3, unusable: 0, competitors: 0 });
    const send = async (entries: ExhibitorEntry[]) => (await (await call({ v: 1, op: 'import', fair_id: id, country: 'IT', entries })).json()) as FairsAnswer;
    // A category is no proof: a sole trader has one too.
    expect(await send([{ name: 'Alfa Macchine SRL' }, { name: 'Mario Rossi', category: 'Pumps' }, { name: 'Schunk Intec' }])).toMatchObject({ added: 1, persons: [1, 2] });
    expect(JSON.stringify(rows())).not.toMatch(/Rossi|Schunk/);
    expect(await send([{ name: 'Schunk Intec', company: true }])).toMatchObject({ added: 1, persons: [] });
    expect(await send([{ name: 'Schunk Intec' }])).toMatchObject({ added: 0, duplicates: 1, persons: [] });
  });

  it('a contact person, telephone number or street behind the name is stored neither from the page nor from a request', async () => {
    const id = await create();
    const lines = ['Rossi Srl, Via Roma 12, Bologna, Mario Rossi, Tel. +39 051 123456', 'Bianchi Macchine, Contact: Anna Bianchi, +39 333 1234567', 'Verdi Robotica SRL Tel. 051 123456 Luca Verdi'];
    await paste(id, lines.join('\n'));
    const names = ['Bianchi Macchine', 'Rossi Srl', 'Verdi Robotica SRL'];
    expect(rows().map((r) => r.company_name)).toEqual(names);
    h.sqlite.exec('DELETE FROM radar_companies');
    const a = (await (await call({ v: 1, op: 'import', fair_id: id, country: 'IT', entries: [...lines, 'Tel. +39 051 123456'].map((name) => ({ name, category: 'Pumps - Contact Anna Bianchi' })) })).json()) as FairsAnswer;
    expect(a).toMatchObject({ added: 3, unusable: 1 });
    expect(rows().map((r) => [r.company_name, r.title])).toEqual(names.map((n) => [n, 'Pumps']));
  });

  it('a second, better list fills what was missing and corrects the country; picked rows stay as they are', async () => {
    const id = await create();
    await h.ports.db.insert('company_profiles', [profile('papier-nord.example', { industry: 'packaging & containers' })]);
    expect(await paste(id, 'Company;Country\nDurand Presses SAS;\nPapier Nord SAS;France\nOfficina Alfa SRL;Italy\nBeta Macchine SRL;Italy')).toMatchObject({ added: 4 });
    expect(rows().map((r) => r.status_reason)).toEqual(['no_website', 'no_website', 'no_website', 'no_website']);
    h.sqlite.exec("UPDATE radar_companies SET status = 'dropped', status_reason = 'robots' WHERE company_name = 'Beta Macchine SRL'");
    const better = ['Company;Website;Country;Category', 'Durand Presses SAS;durand-presses.example;France;Machine tools', 'Papier Nord SAS;papier-nord.example;;', 'Officina Alfa SRL;;;Lavorazioni conto terzi', 'Beta Macchine SRL;beta-macchine.example;;'].join('\n');
    expect(await paste(id, better)).toEqual({ added: 0, completed: 3, duplicates: 1, persons: 0, unusable: 0, competitors: 1 });
    expect(rows().map((r) => [r.company_name, r.country, r.domain, r.title, r.status, r.status_reason])).toEqual([
      ['Beta Macchine SRL', 'IT', null, null, 'dropped', 'robots'],
      ['Durand Presses SAS', 'FR', 'durand-presses.example', 'Machine tools', 'new', null],
      ['Officina Alfa SRL', 'IT', null, 'Lavorazioni conto terzi', 'filtered', 'competitor'],
      ['Papier Nord SAS', 'FR', 'papier-nord.example', null, 'filtered', 'not_builder'],
    ]);
    expect(await paste(id, better)).toMatchObject({ added: 0, completed: 0, duplicates: 4 });
    // Twice in one list: the second line completes the first.
    expect(await paste(id, 'Company;Website\nGamma Robot SRL;\nGamma Robot S.r.l.;gamma-robot.example')).toMatchObject({ added: 1, duplicates: 1 });
    expect(rows().find((r) => r.company_name === 'Gamma Robot SRL')).toMatchObject({ domain: 'gamma-robot.example', status: 'new' });
  });

  it('Italian exhibitors are sorted into builders and others for the visits, never looked up, never proposed', async () => {
    const id = await create();
    await paste(id, ['Company;Website;Country;Category', 'Rossi Macchine SRL;rossi-macchine.example;Italy;', 'Papier Nord SRL;papier-nord.example;Italy;Office paper', 'Alfa Tre SRL;alfa-tre.example;Italy;', 'Gamma SRL;gamma.example;Italy;', 'Senza Sito Robotica SRL;;Italy;'].join('\n'));
    const state = () => Object.fromEntries(rows().map((r) => [String(r.company_name).split(' ')[0], [r.status, r.status_reason, r.is_builder === null ? null : Boolean(r.is_builder)]]));
    const before = { Alfa: ['new', null, null], Gamma: ['new', null, null], Papier: ['new', null, null], Rossi: ['new', null, true], Senza: ['filtered', 'no_website', true] };
    expect(state()).toEqual(before);
    await h.ports.db.insert('company_profiles', [profile('papier-nord.example', { industry: 'packaging & containers' }), profile('alfa-tre.example')]);
    await go();
    expect(state()).toEqual({ ...before, Alfa: ['new', null, true], Papier: ['filtered', 'not_builder', false] });
    expect(output()).toMatchObject({ shortlisted: 0, lookups: 0 });
  });

  it('values of the list are harmless: no markup, formula, address, person or second line is stored', async () => {
    const id = await create();
    const csv = [
      'Company;Contact;Country;Website;Category', '"=HYPERLINK(""http://evil.example"") Alfa Machines Ltd";Anna Smith;United Kingdom;https://www.alfa-machines.example;"<script>x()</script> +Pumps"',
      '<b>Beta</b> Robotics SAS;b@beta.example;Francia;beta-robotics.example;', 'Mario Rossi;;Italy;;', '@Gamma Systems AB;;Sverige;gamma-systems.example;"two\nlines"', ';nobody;;;',
    ].join('\n');
    expect(await paste(id, csv)).toEqual({ added: 3, completed: 0, duplicates: 0, persons: 1, unusable: 0, competitors: 0 });
    expect(rows().map((r) => [r.company_name, r.country, r.domain, r.title])).toEqual([
      ['Beta Robotics SAS', 'FR', 'beta-robotics.example', null], ['Gamma Systems AB', 'SE', 'gamma-systems.example', 'two lines'], ['HYPERLINK( ) Alfa Machines Ltd', 'GB', 'alfa-machines.example', 'x() +Pumps'],
    ]);
    expect(JSON.stringify(rows())).not.toMatch(/Anna|Rossi|beta\.example|[<>]|evil/);
    // The server does not rely on the page.
    const entries: ExhibitorEntry[] = [{ name: '=1+1 Delta Machines Ltd <img src=x>', category: '-cmd|x', website: 'javascript:alert(1)' }];
    await call({ v: 1, op: 'import', fair_id: id, country: 'GB', entries });
    expect(rows().find((r) => String(r.company_name).includes('Delta'))).toMatchObject({ company_name: '1+1 Delta Machines Ltd', title: 'cmd x', website: null });
  });

  it('proposes only eight to four weeks before the fair, only builders, never a competitor and never Italy', async () => {
    const id = await create({ name: 'Midest', place: 'Lyon', country: 'FR', starts_on: '2027-03-09', ends_on: '2027-03-12' });
    const line = (name: string, site: string, country: string, category = '') => [name, site, country, category].join(';');
    await paste(id, ['Company;Website;Country;Category', line('Presses Duval SAS', 'presses-duval.example', 'France', 'Hydraulic presses, machine tools'), line('Tourneurs Alpes SAS', 'tourneurs-alpes.example', 'France', 'Usinage de précision, sous-traitance'),
      line('Papier Nord SAS', 'papier-nord.example', 'France', 'Office paper'), line('Rossi Macchine SRL', 'rossi-macchine.example', 'Italy', 'Machine tools')].join('\n'), 'FR');
    await h.ports.db.insert('company_profiles', [profile('presses-duval.example'), profile('tourneurs-alpes.example'), profile('papier-nord.example', { industry: 'packaging & containers' }), profile('rossi-macchine.example')]);
    const state = () => Object.fromEntries(rows().map((r) => [String(r.company_name).split(' ')[0], [r.status, r.status_reason]]));
    expect(state().Tourneurs).toEqual(['filtered', 'competitor']);
    await go(); // 64 days before
    expect(output()).toMatchObject({ shortlisted: 0 });
    expect(state()).toMatchObject({ Presses: ['new', null], Papier: ['new', null], Rossi: ['new', null] });
    h.clock.advance(14 * 86_400_000);
    await go('2027-W03');
    expect(state()).toEqual({ Presses: ['shortlisted', null], Tourneurs: ['filtered', 'competitor'], Papier: ['filtered', 'not_builder'], Rossi: ['new', null] });
    expect(rows().find((r) => r.status === 'shortlisted')).toMatchObject({ reason: 'exhibits at Midest in Lyon from 9 March 2027' });
    h.pages.set('www.presses-duval.example/', PAGE({ lang: 'en' }).replaceAll('DOMAIN', 'presses-duval.example'));
    h.clock.advance(30 * 60_000);
    await h.go('2027-01-18');
    expect(h.mailbox.drafts.map((d) => d.to)).toEqual(['info@presses-duval.example']);
    expect(bodyOf(h.mailbox.drafts[0].raw)).toContain('Presses Duval SAS is on the list of exhibitors of Midest (Lyon, 9 March 2027).');
  });

  it('less than four weeks before: not picked any more, and a picked one gets no draft', async () => {
    const id = await create({ name: 'Midest', place: 'Lyon', country: 'FR', starts_on: '2027-02-01', ends_on: '2027-02-04' });
    await paste(id, 'Presses Duval SAS;presses-duval.example;FR\nPompes Durand SAS;pompes-durand.example;FR');
    await h.ports.db.insert('company_profiles', [profile('presses-duval.example'), profile('pompes-durand.example')]);
    h.sqlite.exec("UPDATE radar_companies SET status = 'new'");
    await go(); // exactly 28 days
    expect(rows().map((r) => r.status)).toEqual(['shortlisted', 'shortlisted']);
    h.sqlite.exec("UPDATE radar_companies SET status = 'new', shortlisted_at = NULL WHERE domain = 'pompes-durand.example'");
    h.clock.advance(7 * 86_400_000);
    await go('2027-W02');
    expect(rows().map((r) => [r.domain, r.status, r.status_reason])).toEqual([['pompes-durand.example', 'filtered', 'fair_late'], ['presses-duval.example', 'shortlisted', null]]);
    h.pages.set('www.presses-duval.example/', PAGE().replaceAll('DOMAIN', 'presses-duval.example'));
    await h.go('2027-01-11');
    expect(h.mailbox.drafts).toEqual([]);
  });

  it('importing writes to nobody and makes nothing but rows of its own tables', async () => {
    const other = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no request is allowed'));
    await paste(await create(), 'Alfa Macchine SRL\nBeta Robot SRL');
    expect(other).not.toHaveBeenCalled();
    expect([h.requests, h.prompts, h.texts, h.mailbox.drafts]).toEqual([[], [], [], []]);
    for (const t of ['drafts', 'outreach_prospects', 'marketing_subscribers', 'agent_runs']) expect(h.rows(`SELECT * FROM ${t}`), t).toEqual([]);
  });

  it('the route: staff only, one fair for the same name and day, and refusals', async () => {
    expect((await call({ v: 1, op: 'create', ...FAIR }, 'CUSTOMER')).status).toBe(403);
    expect(await create()).toBe(await create());
    expect(h.rows('SELECT name, place, starts_on FROM radar_fairs')).toEqual([{ name: 'MECSPE', place: 'Bologna', starts_on: '2027-03-03' }]);
    const status = async (b: unknown) => (await call(b)).status;
    expect(await status({ v: 1, op: 'create', ...FAIR, ends_on: '2027-03-01' })).toBe(400);
    expect(await status({ v: 1, op: 'create', ...FAIR, starts_on: '2026-03-03', ends_on: '2026-03-05' })).toBe(400);
    expect(await status({ v: 1, op: 'import', fair_id: '0a000000-0000-4000-8000-00000000000f', country: 'IT', entries: [{ name: 'A' }] })).toBe(404);
    expect(await status({ v: 1, op: 'import', fair_id: '0a000000-0000-4000-8000-00000000000f', country: 'IT', entries: [{ name: 'A', email: 'x' }] })).toBe(400);
    expect(await status('{')).toBe(400);
    expect(await status(JSON.stringify({ x: 'x'.repeat(70_000) }))).toBe(413);
  });
});

describe('rules for exhibitors', () => {
  it.each([
    ['Rossi Carpenteria Metallica SRL', true], ['Officina Meccanica Bianchi SRL Lavorazioni conto terzi', true], ['Taglio laser lamiera', true], ['CNC machining, subcontracting on machine tools', true], ['Lohnfertigung Müller GmbH', true],
    ['CNC machining of parts for medical and packaging machines', true], ['Tournage Alpes SAS, CNC machining of parts for medical and packaging machines', true], ['Precision turned parts for engines and pumps', true],
    ['Sheet metal working for medical equipment', true], ['Precision engineering, CNC milling', true], ['Rossi Engineering SRL, lavorazioni meccaniche di precisione', true], ['Tôlerie fine pour équipements', true], ['Sous traitance industrielle', true],
    ['Alfa Systems SRL, lavorazioni meccaniche', true], ['Your partner for CNC machining', true], ['CNC machining on 5-axis machine tools', true], ['CNC milling: medical, automation, vehicles', true], ['Machining of machine parts', true],
    ['Laser cutting systems', false], ['Press brakes, sheet metal working', false], ['CNC machining centres', false], ['Machines and equipment for sheet metal', false], ['Tools for machining', false], ['Utensili per lavorazioni meccaniche', false], ['Pumps, valves', false],
    ['Laser cutting machines', false], ['Macchine per la lavorazione della lamiera', false], ['Robot cells', false], ['Software', false],
  ])('%s: competitor %s', (text, yes) => {
    expect(isCompetitor(text)).toBe(yes);
    if (yes) expect(isBuilder({ company_name: 'Alfa SRL', title: text }, null)).toBe(false);
  });

  it('builders are told by their words or their industry; metals and plastics are no sign', () => {
    const none = { company_name: 'Alfa SRL', title: null };
    expect([isBuilder({ company_name: 'Alfa Macchine SRL', title: null }, null), isBuilder(none, 'machinery'), isBuilder(none, 'mining & metals'), isBuilder(none, 'plastics'), isBuilder(none, null)]).toEqual([true, true, false, false, false]);
  });

  it('the country comes from the list, else the website, else the page; an unknown name is nobody\'s', () => {
    expect([
      exhibitorCountry('Germania', 'x.it', 'IT'), exhibitorCountry('UK', null, 'IT'), exhibitorCountry(undefined, 'x.de', 'FR'), exhibitorCountry(undefined, 'x.co.uk', 'IT'), exhibitorCountry(undefined, 'x.io', 'IT'), exhibitorCountry(undefined, null, 'FR'), exhibitorCountry('Atlantis', 'x.fr', 'FR'),
    ]).toEqual(['DE', 'GB', 'DE', 'GB', 'IT', 'FR', 'ZZ']);
  });

  it('the window is 56 to 28 days', () => {
    const at = (d: string) => fairWindow({ event_on: '2027-03-03' }, new Date(`${d}T23:00:00Z`));
    expect([at('2027-01-05'), at('2027-01-06'), at('2027-02-03'), at('2027-02-04')]).toEqual(['early', 'open', 'open', 'late']);
  });

  it('the page names the countries the rules allow, and suggests MECSPE without storing it', () => {
    expect([...DRAFT_COUNTRIES]).toEqual(Object.keys(COUNTRY_RULES).filter((c) => COUNTRY_RULES[c].rule === 'opt_out').sort());
    expect(FAIR_SUGGESTIONS).toEqual([{ ...FAIR, source: 'https://mecspe.com/en/' }]);
    expect(h.rows('SELECT * FROM radar_fairs')).toEqual([]);
  });
});
