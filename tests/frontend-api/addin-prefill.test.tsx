// The files of the Fusion add-in in the quote form (roadmap WP 10.6): fetched once with the pair in the state of the tab,
// added as one part, again after a reload or "Start over", and never after the request. Without the pair nothing happens.
import { createElement } from 'react';
import { Formik, useFormikContext } from 'formik';
import { act, jsonResponse, render, stubFetch, type Mounted } from './helpers';
import AddinPrefill from '@/components/quote-form/AddinPrefill';
import { addinPairFor, addinVisit, dropAddin, offerAddinAgain } from '@/components/quote-form/addinVisit';
import { emptyPart, parseDraft, serializeDraft } from '@/components/quote-form/quoteOptions';
import type { FormValues } from '@/components/quote-form/types';
import { encodeFiles, FILES_HEADER } from '../../workers/shared/src/business/addin-handover';

const TOKEN = 'T'.repeat(43);
const KEY = 'K'.repeat(43);
const FILES = [{ name: 'Halter Größe.step', size: 4 }, { name: 'Halter Größe.dxf', size: 2 }];
const answer = (body = 'STEPDX') => new Response(body, { status: 200, headers: { [FILES_HEADER]: encodeFiles(FILES) } });

let mounted: Mounted | null = null;
let parts: FormValues['parts'] = [];
let setParts: (p: FormValues['parts']) => void;
let bodies: unknown[];
const arrive = (pair: string = `${TOKEN}.${KEY}`) => window.history.replaceState({ idx: 0, mhAddin: pair }, '', '/en/quote');
const serve = (make: () => Response) => {
  bodies = [];
  stubFetch((call) => { bodies.push([call.url, JSON.parse(String((call as unknown as { body: unknown }).body))]); return make(); });
};
/** Until the files are there or refused, then ten more turns: no fixed time, a slow machine needs more turns than a fast one. */
const settle = async () => {
  for (let quiet = 0, turns = 0; quiet < 10 && turns < 2000; turns++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)); });
    quiet = mounted?.container.textContent?.includes('Loading your part') ? 0 : quiet + 1;
  }
};
const Spy = () => {
  const f = useFormikContext<FormValues>();
  parts = f.values.parts;
  setParts = (p) => void f.setFieldValue('parts', p);
  return null;
};
async function form(initial: FormValues['parts'] = []): Promise<HTMLElement> {
  mounted = await render(createElement(Formik as never, { initialValues: { parts: initial }, onSubmit: () => undefined } as never, createElement('div', null, createElement(AddinPrefill), createElement(Spy))));
  await settle();
  return mounted.container;
}
const leave = async () => { await mounted?.unmount(); mounted = null; };

beforeEach(() => { dropAddin(); window.history.replaceState(null, '', '/en/quote'); });
afterEach(async () => { await leave(); vi.unstubAllGlobals(); });

it('without the pair, or with a malformed one, there is no visit', () => {
  expect(addinVisit()).toBeNull();
  for (const bad of ['x', TOKEN, `${TOKEN}.${KEY}x`]) {
    arrive(bad);
    expect(addinVisit()).toBeNull();
  }
});

it('adds one part with both files and sends the pair only with them', async () => {
  arrive();
  serve(answer);
  const c = await form();
  expect(bodies).toEqual([['/api/addin-handover/open', { token: TOKEN, key: KEY }]]);
  expect(parts).toHaveLength(1);
  expect(parts[0].files.map((f) => [f.name, f.size])).toEqual(FILES.map((f) => [f.name, f.size]));
  expect(await parts[0].files[1].text()).toBe('DX');
  expect(parts[0].process).toBe('sheet-metal');
  expect(c.querySelector('[role="status"]')?.textContent).toContain('is attached');
  expect(addinPairFor(parts[0].files)).toBe(`${TOKEN}.${KEY}`);
  expect(addinPairFor([new File(['x'], 'Halter Größe.step')])).toBeNull();
  // Nothing of it in the browser's storage.
  expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain(TOKEN);
  expect(serializeDraft({ parts } as FormValues, 0)).not.toContain(TOKEN.slice(0, 8));
});

it('a reload: the part of the draft gets its files back and keeps what was typed', async () => {
  arrive();
  serve(answer);
  await form([emptyPart('Part 1', { uid: 'other', quantity: 7 })]);
  setParts(parts.map((p) => ({ ...p, comments: `note ${p.uid === 'other' ? 1 : 2}` })));
  await settle();
  const draft = parseDraft(serializeDraft({ parts, address: {}, contact: {}, delivery: {} } as unknown as FormValues, 1), { address: {}, contact: {}, delivery: {} } as unknown as FormValues, 2) as FormValues;
  await leave();
  dropAddin(); // the page is loaded anew: memory is empty, the state of the tab is not
  arrive();
  await form(draft.parts);
  expect(parts.map((p) => [p.comments, p.files.length, p.draftFileNames])).toEqual([['note 1', 0, []], ['note 2', 2, []]]);
});

it('"Start over" or another language: the files come from memory, unless the visitor took them out', async () => {
  arrive();
  serve(answer);
  await form();
  offerAddinAgain(parts[0].files);
  await leave();
  await form();
  expect([parts.length, bodies.length]).toEqual([1, 1]);
  setParts([]);
  await settle();
  await leave();
  const c = await form();
  expect([parts.length, bodies.length, c.textContent]).toEqual([0, 1, '']);
});

it('an expired token says so and is forgotten; a failure can be tried again', async () => {
  arrive();
  serve(() => jsonResponse(410, { error: 'expired' }));
  const c = await form();
  expect(c.textContent).toContain('expired or was already used');
  expect(c.querySelector('button')).toBeNull();
  expect((window.history.state as Record<string, unknown>)).toEqual({ idx: 0 });
  await leave();

  arrive();
  let n = 0;
  serve(() => [jsonResponse(503, { error: 'unavailable' }), answer('short'), answer()][n++]);
  const again = await form();
  for (const files of [0, 0]) {
    expect(parts).toHaveLength(files);
    await act(async () => (again.querySelector('button') as HTMLButtonElement).click());
    await settle();
  }
  expect(parts[0].files).toHaveLength(2);
});

it('after the request the pair is gone and the state of the router stays', async () => {
  arrive();
  serve(answer);
  await form();
  const { files } = parts[0];
  dropAddin();
  expect([addinPairFor(files), addinVisit(), window.history.state]).toEqual([null, null, { idx: 0 }]);
});
