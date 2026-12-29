// The file list of the request page: a file that arrives while the page is open is added to the list, and a 3D view that was
// opened from the list stays open (review of the release of 29 Dec 2026).
import { createElement } from 'react';
import RfqFileList from '@/components/rfq/RfqFileList';
import { act, flush, render, type Mounted } from './helpers';

const store = vi.hoisted(() => ({ files: [] as unknown[] }));
vi.mock('@/utils/rfqFileStorage', async (original) => ({ ...(await original<object>()), getRfqFiles: vi.fn(async () => [...store.files]) }));
vi.mock('@/utils/awsS3Storage', async (original) => ({ ...(await original<object>()), getSignedUrl: vi.fn(async (p: string) => `https://files.test/${p}`) }));
vi.mock('@/components/ThreeDViewerModal', () => ({ default: () => createElement('div', { 'data-testid': 'viewer' }) }));

const file = (n: number, name: string) => ({ id: `f${n}`, file_name: name, file_path: `x/${n}`, file_type: 'x', file_size: 1, created_at: '2026-12-29T10:00:00Z' });
let mounted: Mounted | null = null;
afterEach(async () => { await mounted?.unmount(); mounted = null; });

it('another number reads the list again without closing the 3D view', async () => {
  store.files = [file(1, 'bracket.step')];
  mounted = await render(createElement(RfqFileList, { rfqId: 'r', refresh: 0 }));
  await flush();
  await act(async () => mounted!.container.querySelector<HTMLButtonElement>('button[title="View 3D"]')!.click());
  await flush();
  expect(document.querySelector('[data-testid="viewer"]')).not.toBeNull();
  store.files.push(file(2, 'plate.dxf'));
  await act(async () => mounted!.root.render(createElement(RfqFileList, { rfqId: 'r', refresh: 1 })));
  await flush();
  expect(mounted.container.textContent).toContain('plate.dxf');
  expect(document.querySelector('[data-testid="viewer"]')).not.toBeNull();
});
