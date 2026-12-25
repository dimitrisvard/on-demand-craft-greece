// "Start over" on a restored request (roadmap WP 10.1): the old parts go, the drawing just brought from the free check
// stays, with its values and its token. The whole form is mounted.
import { createElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { act, jsonResponse, render, stubFetch } from './helpers';

const t = (_k: string, d?: string) => d ?? _k;
vi.mock('react-i18next', async (importOriginal) => ({ ...(await importOriginal<typeof import('react-i18next')>()), useTranslation: () => ({ i18n: { language: 'en' }, t }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));

import MultiStepQuoteForm from '@/components/quote-form/MultiStepQuoteForm';
import { checkTokenFor, setCheckedDrawing } from '@/components/quote-form/drawingVisit';
import { emptyPart, parseDraft, serializeDraft } from '@/components/quote-form/quoteOptions';
import type { FormValues } from '@/components/quote-form/types';

const KEY = 'mh_quote_draft_v1';

it('keeps the drawing of the check and drops the restored parts', async () => {
  stubFetch(() => jsonResponse(200, { v: 1, flags: {} }));
  const old = { address: {}, contact: {}, delivery: {}, parts: [emptyPart('Old bracket', { comments: 'old part' })] } as unknown as FormValues;
  localStorage.setItem(KEY, serializeDraft(old, Date.now()));
  const file = new File(['%PDF-1.7'], 'checked.pdf', { type: 'application/pdf' });
  setCheckedDrawing({ file, check: { token: 'T'.repeat(43), prefill: { material: null, quantity: 12, thickness_mm: null, tolerance: null }, comment: 'Threads: M8' } });
  const m = await render(createElement(MemoryRouter, null, createElement(MultiStepQuoteForm)));
  const wait = async (ms: number) => { await act(async () => { await new Promise((r) => setTimeout(r, ms)); }); };
  /** What the form holds, as its draft says. */
  const parts = async () => {
    await wait(700);
    return (parseDraft(localStorage.getItem(KEY), old, Date.now())?.parts ?? []).map((p) => [p.comments, p.quantity, p.draftFileNames]);
  };
  for (let i = 0; i < 40 && !m.container.textContent?.includes('checked.pdf'); i++) await wait(50);
  expect((await parts()).map((p) => p[0])).toEqual(['old part', 'Threads: M8']);
  const button = [...m.container.querySelectorAll('button')].find((b) => b.textContent === 'Start over');
  await act(async () => button!.click());
  for (let i = 0; i < 40 && !m.container.textContent?.includes('checked.pdf'); i++) await wait(50);
  expect(await parts()).toEqual([['Threads: M8', 12, ['checked.pdf']]]);
  expect(checkTokenFor([file])).toBe('T'.repeat(43));
  await m.unmount();
  localStorage.clear();
}, 30_000);
