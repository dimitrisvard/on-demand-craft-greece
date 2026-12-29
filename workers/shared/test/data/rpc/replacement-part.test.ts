// "Part no longer available?" at create_public_rfq (roadmap WP 10.7): off = refused and nothing stored; the safety
// question and the confirmation are enforced here; only an e-mail address is needed; the mark cannot be set elsewhere.
import { describe, expect, it } from 'vitest';
import { FILES_MAX, isReplacementPart, MACHINE_MAX, needsPerson, NOTE_MAX, replacementOf, RIGHTS_VERSION } from '../../../src/business/replacement-part';
import { factsOfRequest } from '../../../src/business/request-facts';
import { missingPoints } from '../../../src/business/missing-info';
import { ANON, makeWorld, type World } from './harness';

const PART = 'd6000000-0000-4000-8000-000000000001';
type Row = Record<string, unknown>;
const switchOn = (w: World) => w.exec(`UPDATE "feature_flags" SET "enabled" = 1 WHERE "key" = 'site.replacement_parts'`);
const send = (w: World, replacement: unknown, more: Row = {}) => w.rpc('create_public_rfq', { p_payload: { contact_email: 'ada@example.test', language: 'de', replacement, ...more } }, w.ctx(ANON), 'rest') as Promise<Row[]>;
const GOOD = { part_id: PART, safety: 'no', rights: true, files: ['a.jpg'] };
const world = () => { const w = makeWorld(); switchOn(w); return w; };
const nothing = (w: World) => expect([w.rows('rfqs'), w.rows('replacement_requests')]).toEqual([[], []]);

it('is seeded off, and then such a request is refused and nothing is stored', async () => {
  const w = makeWorld();
  expect(w.rows('feature_flags', '"key" = ?', 'site.replacement_parts')[0]).toMatchObject({ enabled: false, value: {} });
  await expect(send(w, GOOD)).rejects.toMatchObject({ status: 400 });
  nothing(w);
});

describe('refused, nothing stored', () => {
  it.each([
    ['the safety question unanswered', { ...GOOD, safety: undefined }],
    ['an unknown answer', { ...GOOD, safety: 'maybe' }],
    ['an answer that is a name of every object', { ...GOOD, safety: 'constructor' }],
    ['the confirmation not ticked', { ...GOOD, rights: false }],
    ['the confirmation as text', { ...GOOD, rights: 'true' }],
    ['no object', 'x'],
    ['null', null],
  ])('%s', async (_n, replacement) => {
    const w = world();
    await expect(send(w, replacement)).rejects.toMatchObject({ status: 400 });
    nothing(w);
  });
  it.each([undefined, '', 'nobody', 'a@b', 5])('e-mail address %j', async (contact_email) => {
    const w = world();
    await expect(send(w, GOOD, { contact_email })).rejects.toMatchObject({ status: 400 });
    nothing(w);
  });
});

it('photos and an e-mail address are enough: one part with the id of the browser, the answers in their row', async () => {
  const w = world();
  const [r] = await send(w, { ...GOOD, safety: 'unsure' });
  expect(Object.keys(r).sort()).toEqual(['id', 'rfq_number']);
  const parts = w.rows('rfqs')[0].parts_details as Row[];
  expect(parts).toHaveLength(1);
  expect(parts[0]).toMatchObject({ id: PART, original_values: { source: 'replacement_part', files: ['a.jpg'], language: 'de' } });
  expect(w.rows('rfqs')[0]).toMatchObject({ contact_email: 'ada@example.test', source: 'web', delivery_speed: null });
  expect(w.rows('replacement_requests')).toMatchObject([{ rfq_id: r.id, safety: 'unsure', urgency: null, can_post: null, rights_version: RIGHTS_VERSION }]);
});

it('keeps what the visitor wrote as cut text, drops what the page does not send, and deletes the row with the request', async () => {
  const w = world();
  const machine = `Presse\u202e 200\n${'x'.repeat(400)}`;
  const [r] = await send(w, { ...GOOD, machine, note: `a\r\nb\u0000${'y'.repeat(3000)}`, quantity: 3, urgency: 'stopped', can_post: true }, { parts: [{ quantity: 9 }], status: 'accepted', company_name: 'Forged', delivery_speed: 'urgent', quality_docs: ['dimensional_report'] });
  const rfq = w.rows('rfqs')[0];
  const [part, ...others] = rfq.parts_details as Row[];
  expect(others).toEqual([]);
  expect(part.quantity).toBe(3);
  expect(rfq).toMatchObject({ company_name: 'ada@example.test', delivery_speed: null });
  expect(rfq.status).not.toBe('accepted');
  const comments = (part.original_values as Row).comments as string;
  expect(comments).toMatch(/^Machine: Presse 200 x+\na\nb y+$/);
  expect(comments.length).toBeLessThanOrEqual(MACHINE_MAX + NOTE_MAX + 20);
  expect(w.rows('replacement_requests')[0]).toMatchObject({ urgency: 'stopped', can_post: true });
  w.exec(`DELETE FROM "rfqs" WHERE "id" = '${r.id as string}'`);
  expect(w.rows('replacement_requests')).toEqual([]);
});

it('the ordinary form cannot set the mark, with the flag on or off', async () => {
  for (const w of [makeWorld(), world()]) {
    await w.rpc('create_public_rfq', { p_payload: { company_name: 'Example', contact_email: 'ada@example.test', parts: [{ quantity: 1, original_values: { source: 'replacement_part', process: 'cnc-milling' } }] } }, w.ctx(ANON), 'rest');
    const parts = w.rows('rfqs')[0].parts_details as Row[];
    expect(parts.map(isReplacementPart)).toEqual([false]);
    expect(parts[0].original_values).toEqual({ process: 'cnc-milling' });
    expect(w.rows('replacement_requests')).toEqual([]);
  }
});

it('limits and unknown values: broken details never refuse a request', () => {
  const r = replacementOf({ ...GOOD, quantity: 1.5, urgency: 'toString', can_post: 'yes', files: [...Array(20).fill('x.jpg'), 5] });
  expect(r).toMatchObject({ ok: true, value: { quantity: null, urgency: null, can_post: null, machine: '', note: '' } });
  expect(r.ok && r.value.files).toHaveLength(FILES_MAX);
  expect(['yes', 'unsure', 'no', undefined, null, 'x'].map(needsPerson)).toEqual([true, true, false, true, true, true]);
});

it('the missing-information rules ask neither for a drawing nor for what the page asked', async () => {
  const w = world();
  await send(w, GOOD);
  const facts = factsOfRequest(w.rows('rfqs')[0], [{ id: 'f1', name: 'a.jpg', part_id: PART }]);
  expect(facts.parts[0]).toMatchObject({ drawing: null, material_open: true, quantity: null });
  expect(missingPoints(facts).map((p) => p.code)).toEqual(['country']);
  // A photo that never arrived is asked for.
  expect(missingPoints(factsOfRequest(w.rows('rfqs')[0])).map((p) => p.code)).toEqual(['files', 'country']);
});
