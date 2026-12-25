// The bend data page in React (roadmap WP 10.5): the 404 page while off, the values from the page or from the download, a
// failed request with a second try, the menu link, and no example value in the bundle. Example numbers only.
import { spawnSync } from 'node:child_process';
import { createElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import { act, jsonResponse, render, stubFetch, type Mounted } from './helpers';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ i18n: { language: 'en' }, t: (_k: string, d?: string) => d ?? _k }),
}));
vi.mock('@/pages/NotFound', () => ({ default: () => createElement('p', { id: 'nf' }, 'not found') }));

import { resetTools, toolLinks } from '@/lib/tools';
import ToolPage from '@/pages/ToolPage';
import { bendDataText } from '../../middleware/bend-data/i18n';
import { bendDataView } from '../../middleware/bend-data/view';
import { testBendData } from '../../workers/shared/test/helpers/bend-data';

const data = testBendData();
const t = bendDataText('en');
let mounted: Mounted | null = null;
let asked: string[];

const meta = (name: string, content: string): void => {
  const m = document.createElement('meta');
  Object.assign(m, { name, content });
  document.head.append(m);
};
beforeEach(() => resetTools());
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  document.querySelectorAll('meta[name^="mh-bend"]').forEach((m) => m.remove());
});
const settle = async (): Promise<void> => {
  for (let i = 0; i < 100 && (i < 10 || document.querySelector('main[aria-busy]')); i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
};
async function open(answer: () => Response): Promise<HTMLElement> {
  asked = [];
  stubFetch((call) => {
    if (!call.url.startsWith('/api/bend-data')) return jsonResponse(200, { v: 1, live: [], rates: [], flags: {} });
    asked.push(call.url);
    return answer();
  });
  mounted = await render(createElement(HelmetProvider, null, createElement(MemoryRouter, { initialEntries: ['/en/tools/bend-data'] }, createElement(Routes, null,
    createElement(Route, { path: '/:lang/tools/:slug', element: createElement(ToolPage) })))));
  await settle();
  return mounted.container;
}

it('off: the 404 page, no menu link', async () => {
  const c = await open(() => jsonResponse(404, { error: 'not_found' }));
  expect(c.querySelector('#nf')).not.toBeNull();
  expect(toolLinks('en')).toEqual([]);
});

it('shows every value and every download, from the page itself without a request', async () => {
  meta('mh-bend-data', 'on');
  meta('mh-bend-rules', JSON.stringify(data));
  const c = await open(() => jsonResponse(500, {}));
  expect(asked).toEqual([]);
  const view = bendDataView('en', data, t);
  expect(c.querySelector('h1')?.textContent).toBe(t.ui.h1);
  expect(c.textContent).toContain('Version 3, 2026-12-24');
  expect([...c.querySelectorAll('#files a')].map((a) => a.getAttribute('href'))).toEqual(view.files.flatMap((f) => f.links.map((l) => l.href)));
  expect([...c.querySelectorAll('#table tbody tr')].map((r) => [...r.children].map((x) => x.textContent))).toEqual(view.rows);
  for (const s of [...t.notes, t.ui.solidworks, t.ui.inventor, t.ui.freecad]) expect(c.textContent).toContain(s);
  expect(toolLinks('en')).toEqual([{ path: '/tools/bend-data', key: 'mh_nav_bend_data', label: 'Bend data' }]);
});

it('after in-app navigation: asks for the JSON download', async () => {
  const c = await open(() => jsonResponse(200, data));
  expect(asked).toEqual(['/api/bend-data/microns-hub-bend-data.json']);
  expect(c.querySelector('#table')).not.toBeNull();
});

it('an example is never shown; a failure offers another try', async () => {
  let answer = (): Response => jsonResponse(200, { ...data, status: 'example' });
  const c = await open(() => answer());
  expect(c.querySelector('#table')).toBeNull();
  expect(c.querySelector('[role="alert"]')).not.toBeNull();
  answer = () => jsonResponse(200, data);
  await act(async () => { (c.querySelector('main button') as HTMLElement).click(); });
  await settle();
  expect(c.querySelector('#table')).not.toBeNull();
});

it('no React file imports the source file', () => {
  // git grep ends with 1 when nothing matches
  expect(spawnSync('git', ['grep', '--untracked', '-nE', "from .*(bend-rules|bend-data/(source|files))", '--', 'src'], { encoding: 'utf8' })).toMatchObject({ status: 1, stdout: '' });
});
