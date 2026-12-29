// Sketches and photos in the browser (roadmap WP 2.6, quote.sketch_upload): with the switch off the quote form is as
// before; with it on it takes WebP and HEIC, prepares photos and shows them as pictures, never in the 3D preview.
import { createElement, type ReactNode } from 'react';
import { Formik } from 'formik';
import { act, flush, jsonResponse, render, stubFetch, type Mounted } from './helpers';

vi.mock('@/components/quote-form/PartPreview', () => ({ default: ({ files }: { files: File[] }) => createElement('div', { 'data-testid': '3d' }, files.map((f) => f.name).join()) }));

vi.mock('@/contexts/LanguageContext', () => ({ useLanguage: () => ({ currentLanguage: 'en', getLocalizedPath: (p: string) => p }) }));

import { resetSiteFlags } from '@/lib/siteFlags';
import { isPicture, preparedForUpload, uniqueNames } from '@/lib/pictures';
import { drawnSize, MAX_DRAWN_PIXELS, MAX_SIDE, pictureName, preparePicture } from '@/lib/preparePicture';
import StepPartDetails, { ACCEPTED_EXTENSIONS } from '@/components/quote-form/steps/StepPartDetails';
import NdaBox from '@/components/quote-form/NdaBox';
import RfqFileUpload from '@/components/rfq/RfqFileUpload';
import PictureThumb, { firstPicture } from '@/components/rfq/PictureThumb';
import { uploadRfqFile, UploadError } from '@/utils/awsS3Storage';
import { supabaseMock } from './mocks/supabase-client';
import { sample } from '../../workers/shared/test/helpers/pictures';

let mounted: Mounted | null = null;
beforeEach(() => {
  resetSiteFlags();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => undefined }));
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = null;
  supabaseMock.reset();
  vi.unstubAllGlobals();
});

const flags = (on: boolean, answer: (url: string) => Response = () => jsonResponse(200, {})) =>
  stubFetch((call) => (call.url === '/api/site-flags' ? jsonResponse(200, { v: 1, flags: on ? { 'quote.sketch_upload': {} } : {} }) : answer(call.url)));
const file = (name: string, bytes: Uint8Array | string = 'x', type = '') => new File([bytes as BlobPart], name, { type });
const text = async (f: File) => new TextDecoder('latin1').decode(await f.arrayBuffer());

async function form(underUpload?: ReactNode): Promise<HTMLElement> {
  mounted = await render(createElement(Formik as never, { initialValues: { parts: [] }, onSubmit: () => undefined } as never, ((formikProps: unknown) => createElement(StepPartDetails, { formikProps, underUpload } as never)) as never));
  await flush();
  return mounted.container;
}
async function choose(c: HTMLElement, files: File[]): Promise<void> {
  const input = c.querySelector('input[type="file"]') as HTMLInputElement;
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
}
const settle = async () => {
  for (let i = 0; i < 20; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
};

describe('the quote form', () => {
  it('flag off: the same list, no invitation, WebP and HEIC refused, a photo unchanged in the usual preview', async () => {
    flags(false);
    const c = await form();
    const input = c.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe(ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(','));
    expect(input.accept).not.toMatch(/heic|webp/);
    expect(c.textContent).not.toMatch(/sketch|HEIC/i);
    await choose(c, [file('a.heic'), file('b.webp'), file('c.jpg', sample('jpeg'))]);
    expect(c.querySelector('[data-testid="photo-preview"]')).toBeNull();
    expect(c.querySelector('[data-testid="3d"]')?.textContent).toBe('c.jpg');
    expect(c.textContent?.split('this file type is not accepted').length).toBe(3);
  });

  it('two files with the same name in one part: the second gets a number, also with the flag off', async () => {
    flags(false);
    const c = await form();
    await choose(c, [file('drawing.pdf')]);
    const own = [...c.querySelectorAll<HTMLInputElement>('input[type="file"]')].at(-1)!;
    Object.defineProperty(own, 'files', { value: [file('drawing.pdf', 'y')], configurable: true });
    await act(async () => void own.dispatchEvent(new Event('change', { bubbles: true })));
    expect(c.textContent).toContain('drawing-2.pdf');
  });

  it('flag on: invites, takes photos, shows them as pictures and refuses a page named like a photo', async () => {
    flags(true);
    const c = await form();
    expect((c.querySelector('input[type="file"]') as HTMLInputElement).accept).toMatch(/\.webp,\.heic$/);
    expect(c.textContent).toContain('No CAD file? Send a sketch or a photo');
    expect(c.textContent).toContain('JPG, WebP, HEIC');
    await choose(c, [file('photo.png', sample('png')), file('page.jpg', '<html></html>'), file('x.svg', '<svg/>')]);
    await settle();
    expect(c.querySelector('[data-testid="photo-preview"] img')?.getAttribute('alt')).toBe('photo.png');
    expect(c.querySelector('[data-testid="3d"]')).toBeNull();
    expect(c.textContent).toContain('we cannot read this file as a photo');
  });

  it('with the agreement of WP 2.5: upload box, refused files, confidentiality sentence, agreement, parts; both off = nothing new', async () => {
    const nda = () => createElement(NdaBox, { prefill: { name: '', company: '', email: '' } });
    stubFetch(() => jsonResponse(200, { v: 1, flags: { 'quote.sketch_upload': {}, 'quote.nda': { confidential_line: true } } }));
    const both = await form(nda());
    await choose(both, [file('photo.png', sample('png')), file('x.svg', '<svg/>')]);
    await settle();
    const shown = both.textContent ?? '';
    const at = ['No CAD file? Send a sketch or a photo', 'this file type is not accepted', 'We treat your files as confidential', 'Request an NDA first', 'Quantity'].map((s) => shown.indexOf(s));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(both.querySelector('[data-testid="photo-preview"]')).not.toBeNull();
    await mounted?.unmount();

    resetSiteFlags();
    flags(false);
    const off = (await form(nda())).innerHTML;
    await mounted?.unmount();
    expect((await form()).innerHTML).toBe(off);
    expect(off).not.toMatch(/nda|sketch|confidential/i);
  });

  it('flag on: two photos ready at the same time are both added, to the list and to one part', async () => {
    flags(true);
    const c = await form();
    const input = c.querySelector('input[type="file"]') as HTMLInputElement;
    const add = (target: HTMLInputElement, name: string) => {
      Object.defineProperty(target, 'files', { value: [file(name, sample('png'))], configurable: true });
      target.dispatchEvent(new Event('change', { bubbles: true }));
    };
    await act(async () => {
      add(input, 'one.png');
      add(input, 'two.png');
    });
    await settle();
    expect(c.querySelectorAll('article').length).toBe(2);
    expect(c.textContent).toContain('one.png');
    expect(c.textContent).toContain('two.png');
    const part = c.querySelector('article input[type="file"]') as HTMLInputElement;
    await act(async () => {
      add(part, 'image.png');
      add(part, 'image.png');
    });
    await settle();
    expect(c.textContent).toContain('image.png');
    expect(c.textContent).toContain('image-2.png');
  });

  it('flag on: a CAD file keeps the 3D preview', async () => {
    flags(true);
    const c = await form();
    await choose(c, [file('part.step')]);
    expect(c.querySelector('[data-testid="3d"]')?.textContent).toBe('part.step');
  });
});

describe('preparing a photo', () => {
  it('takes hidden data out, names it by its content and refuses what is no picture', async () => {
    const png = (await preparePicture(file('IMG_1.jpg', sample('png')))) as File;
    expect([png.name, png.type]).toEqual(['IMG_1.png', 'image/png']);
    expect(await text(png)).not.toContain('HIDDEN');
    expect(await preparePicture(file('a.jpg', '<svg/>'))).toBeNull();
    // No decoder here, as in Chrome: HEIC stays HEIC, cleaned.
    const heic = (await preparePicture(file('IMG_2.HEIC', sample('heic')))) as File;
    expect([heic.name, heic.type, (await text(heic)).includes('HIDDEN')]).toEqual(['IMG_2.HEIC', 'image/heic', false]);
    expect(await preparedForUpload([file('a.step'), file('b.png', 'no')])).toMatchObject({ files: [{ name: 'a.step' }], refused: ['b.png'] });
  });

  it('sizes and names', () => {
    expect(drawnSize(4000, 3000)).toEqual({ width: 4000, height: 3000 });
    const big = drawnSize(12_000, 9000);
    expect(Math.max(big.width, big.height)).toBeLessThanOrEqual(MAX_SIDE);
    expect(big.width * big.height).toBeLessThanOrEqual(MAX_DRAWN_PIXELS);
    expect([pictureName('a.heic', 'jpeg'), pictureName('a.JPEG', 'jpeg'), pictureName('.heic', 'jpeg')]).toEqual(['a.jpg', 'a.JPEG', 'photo.jpg']);
    expect(uniqueNames([file('image.jpg'), file('image.jpg')], ['Image.jpg']).map((f) => f.name)).toEqual(['image-2.jpg', 'image-3.jpg']);
    // Both are stored as "_.jpg".
    expect(uniqueNames([file('\u00e4.jpg'), file('\u00f6.jpg')], []).map((f) => f.name)).toEqual(['\u00e4.jpg', '\u00f6-2.jpg']);
    expect(['a.JPG', 'a.heic'].every(isPicture) && !isPicture('a.svg') && !isPicture('a.tif')).toBe(true);
  });

  it('a refusal by the server says why', async () => {
    stubFetch((call) => (call.url.startsWith('/api/upload/') ? jsonResponse(415, { error: 'content_not_accepted' }) : jsonResponse(200, { uploadUrl: '/api/upload/t', fallbackUrl: '/api/upload/t', key: 'k' })));
    await expect(uploadRfqFile(file('a.jpg'), 'p')).rejects.toMatchObject({ reason: 'content' } satisfies Partial<UploadError>);
  });
});

describe('the upload box for staff', () => {
  it('flag on: a photo never takes the name of a stored one', async () => {
    supabaseMock.tableRows = [{ file_name: 'image.png' }];
    const { calls } = flags(true, (url) => {
      if (url.startsWith('/api/upload/')) return jsonResponse(200, {});
      return jsonResponse(200, { uploadUrl: '/api/upload/t', fallbackUrl: '/api/upload/t', key: 'k' });
    });
    mounted = await render(createElement(RfqFileUpload, { rfqId: 'r1' }));
    await flush();
    await choose(mounted.container, [file('image.png', sample('png')), file('image.png', sample('png'))]);
    await settle();
    const sent = JSON.stringify(calls);
    expect(sent).toContain('image-2.png');
    expect(sent).toContain('image-3.png');
    expect(sent).not.toContain('image.png');
  });
});

describe('PictureThumb', () => {
  const thumb = async (name: string) => {
    mounted = await render(createElement(PictureThumb, { file: { file_name: name, file_path: `RFQ-1/${name}` }, fallback: createElement('i', null, 'none') }));
    await settle();
    return mounted.container;
  };

  it('flag on: a photo; HEIC and CAD files get the placeholder', async () => {
    const { calls } = flags(true, () => jsonResponse(200, { url: 'https://www.micronshub.eu/api/picture/t' }));
    expect((await thumb('a.jpg')).querySelector('img')?.getAttribute('src')).toBe('https://www.micronshub.eu/api/picture/t');
    await mounted?.unmount();
    const before = calls.length;
    expect((await thumb('a.heic')).textContent).toBe('none');
    await mounted?.unmount();
    expect((await thumb('a.step')).textContent).toBe('none');
    expect(calls.length).toBe(before);
    expect(firstPicture([{ file_name: 'a.step', file_path: '' }, { file_name: 'b.PNG', file_path: '' }])?.file_name).toBe('b.PNG');
  });

  it('flag off: the placeholder, and no address is asked for', async () => {
    const { calls } = flags(false);
    expect((await thumb('a.jpg')).textContent).toBe('none');
    expect(calls.map((x) => x.url)).toEqual(['/api/site-flags']);
  });
});
