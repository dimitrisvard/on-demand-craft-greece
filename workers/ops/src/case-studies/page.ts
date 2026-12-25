// The answer page of a case study (roadmap WP 7.4): <CASE_STUDY_PATH><token>, signed, without a login (links.ts).
//
//   GET, HEAD   the state: the question with its text and the form; what was agreed; or a short sentence. Nothing is
//               written: mail scanners and link previews open every link of a mail.
//   POST        a form of this page, field 'do':
//     yes       the consent with its ticks and up to two photos. Photos need the tick that he holds the rights; sent
//               with it they are allowed (that sentence says so)
//     no        nothing is published, nobody asks again
//     photos    more photos after a yes to photos, until the article is drafted
//     withdraw  takes the consent back and everything offline (offline.ts); also after the link has run out
//   A malformed or forged link, one without a question and an unanswered one that has run out answer 404 with one page
//   that says nothing about the order.
// Rules
//   - microns-site is the door (site src/api/case-study.ts): limit by address, no post from another site, size.
//   - Works while the flag is off: whoever was asked may answer, and may take it back.
//   - Photos go through the checked upload (shared/src/storage/checked-upload.ts): the kind comes from the bytes and the
//     hidden data is removed before the file is stored, in the private bucket. When one of them cannot be used, or the
//     answer cannot be stored, none is kept. An upload takes minutes: when the consent was taken back meanwhile, or the
//     article was drafted, the photos are not kept either.
//   - The text is the approved row of case_study_texts, written as text. The ticks are never set beforehand.
//   - Never cached or indexed, no scripts, no referrer (the address carries the token), form only to itself.
//   - Log lines carry the outcome only, never the token.

import type { Context, Hono } from 'hono';
import {
  CASE_STUDY_FORM_BYTES, CASE_STUDY_PATH, CASE_STUDY_PHOTO_BYTES, CASE_STUDY_PHOTOS_MAX, CASE_STUDY_SCOPES, CASE_STUDY_SIZE_HEADER, NO_PERMISSIONS, type CaseStudyPermissions, type CaseStudyScope,
} from '../../../shared/src/business/case-studies';
import { formatLogLine } from '../../../shared/src/http/log';
import { describeError } from '../../../shared/src/compat/vercel-node';
import { customerLanguage, customerText, type CustomerKey } from '../../../shared/src/mail/customer-messages.js';
import { storeChecked } from '../../../shared/src/storage/checked-upload';
import type { ContentKind } from '../../../shared/src/storage/pictures';
import { readBody, takeMemory } from '../../../shared/src/storage/picture-memory';
import { LOG_PREFIX, type OpsEnv, type OpsHono } from '../env';
import { orderFacts } from '../orders/facts';
import { makePorts, type Ports } from '../ports/index';
import { recordNo, recordYes, tellOwner } from './answer';
import { readCaseStudyToken } from './links';
import { withdrawConsent } from './offline';
import { LIVE_STATUSES, permissionsOf, photoFolder, photosOf, studyById, textByVersion, type CaseStudyRow, type CaseStudyText } from './rows';

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const STYLE = 'body{margin:0;background:#f4f7f8;color:#1f2933;font:16px/1.5 Arial,Helvetica,sans-serif;overflow-wrap:anywhere}main{max-width:38rem;margin:3rem auto;padding:1.75rem 1.5rem;background:#fff;border:1px solid #dbe3e6;border-radius:10px;box-sizing:border-box}@media(max-width:42rem){main{margin:1rem}}h1{font-size:1.35rem;line-height:1.3;margin:0 0 1rem}h2{font-size:1.05rem;line-height:1.35;margin:1.5rem 0 .5rem}p{margin:0 0 1rem}ul{margin:0 0 1rem;padding-left:1.25rem}.text{border:1px solid #dbe3e6;border-radius:8px;padding:0 1rem;margin:0 0 1rem}.text p,.text h2{margin:1rem 0}label{display:flex;gap:.75rem;align-items:flex-start;padding:.6rem 0;min-height:24px}input[type=checkbox]{flex:none;width:22px;height:22px;margin:1px 0 0}.file{display:block}input[type=file]{display:block;width:100%;margin-top:.4rem;font:inherit;min-height:44px;box-sizing:border-box}button{width:100%;min-height:48px;padding:.7rem 1rem;border:1px solid #0f6b73;border-radius:8px;background:#0f6b73;color:#fff;font:bold 1rem Arial,Helvetica,sans-serif;cursor:pointer}button.plain{background:#fff;color:#0f6b73}button:focus-visible,input:focus-visible{outline:3px solid #7cc4cb;outline-offset:2px}form+form{margin-top:.75rem}.error{border-left:4px solid #b42318;padding:.5rem .9rem;background:#fef3f2}small{display:block;margin-top:1.25rem;color:#52606d}';

const ACCEPT: readonly ContentKind[] = ['jpeg', 'png', 'webp'];
const EXTENSION: Readonly<Partial<Record<ContentKind, string>>> = { jpeg: 'jpg', png: 'png', webp: 'webp' };

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The approved text: '# ' is a heading, an empty line a paragraph. */
function textHtml(text: string): string {
  return text.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean)
    .map((b) => (b.startsWith('# ') ? `<h2>${escapeHtml(b.slice(2))}</h2>` : `<p>${escapeHtml(b).replace(/\n/g, '<br>')}</p>`)).join('');
}

type Key = CustomerKey<'case_study_page'>;
interface View {
  lang: string;
  /** Escaped. */
  t: (key: Key, vars?: Record<string, string | number>) => string;
}
const viewOf = (lang: string): View => ({ lang, t: (key, vars) => escapeHtml(customerText(lang, 'case_study_page', key, vars)) });

/** `title` and `body` are markup built here from escaped texts. */
function page(v: View, status: number, title: string, body: string, error?: Key): Response {
  const html = `<!DOCTYPE html><html lang="${v.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${title} - Microns Hub</title><style>${STYLE}</style></head><body><main><h1>${title}</h1>${error ? `<p class="error" role="alert">${v.t(error)}</p>` : ''}${body}<small>Microns Hub</small></main></body></html>`;
  return new Response(html, { status, headers: HEADERS });
}

const say = (v: View, title: Key, text: Key, status = 200): Response => page(v, status, v.t(title), `<p>${v.t(text)}</p>`);

function photoFields(v: View, text: CaseStudyText, count: number, required: boolean): string {
  const inputs = Array.from({ length: count }, (_, i) => `<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" aria-label="${v.t('files', { count })} ${i + 1}"${required && i === 0 ? ' required' : ''}>`).join('');
  return `<div class="file"><p>${v.t('files', { count })}</p>${inputs}</div><label><input type="checkbox" name="rights" value="1"${required ? ' required' : ''}><span>${escapeHtml(text.rights_label)}</span></label>`;
}

const scopeLabel = (v: View, s: CaseStudyScope, name: string | null): string => v.t(s, { name: name ?? '' });

function questionPage(v: View, study: CaseStudyRow, text: CaseStudyText, number: string, error?: Key): Response {
  const ticks = CASE_STUDY_SCOPES.filter((s) => s !== 'name' || study.customer_name)
    .map((s) => `<label><input type="checkbox" name="${s}" value="1"><span>${scopeLabel(v, s, study.customer_name)}</span></label>`).join('');
  const body = `<p>${v.t('lead')}</p><div class="text" lang="${escapeHtml(text.language)}"><h2>${escapeHtml(text.title)}</h2>${textHtml(text.body)}</div>`
    + `<form method="post" enctype="multipart/form-data"><h2>${v.t('choose')}</h2>${ticks}${photoFields(v, text, CASE_STUDY_PHOTOS_MAX, false)}<p>${v.t('always')}</p><p>${escapeHtml(text.accept_label)}</p><button type="submit" name="do" value="yes">${v.t('yes')}</button></form>`
    + `<form method="post" enctype="multipart/form-data"><button class="plain" type="submit" name="do" value="no">${v.t('no')}</button></form>`;
  return page(v, error ? 400 : 200, v.t('title', { number }), body, error);
}

async function agreedPage(v: View, ports: Ports, study: CaseStudyRow, text: CaseStudyText | null, expired: boolean, error?: Key): Promise<Response> {
  const allowed = permissionsOf(study);
  const photos = await photosOf(ports.db, study.id);
  const items = CASE_STUDY_SCOPES.filter((s) => allowed[s]).map((s) => `<li>${scopeLabel(v, s, study.customer_name)}</li>`).join('');
  const free = CASE_STUDY_PHOTOS_MAX - photos.length;
  const more = text && allowed.photos && !expired && study.status === 'agreed' && free > 0
    ? `<form method="post" enctype="multipart/form-data">${photoFields(v, text, free, true)}<button type="submit" name="do" value="photos">${v.t('add_photos')}</button></form>` : '';
  const body = `<p>${v.t('always')}</p>${items ? `<p>${v.t('agreed')}</p><ul>${items}</ul>` : ''}${allowed.photos ? `<p>${v.t('received', { count: photos.length })}</p>` : ''}${more}`
    + `<h2>${v.t('withdraw')}</h2><p>${v.t('withdraw_info')}</p><form method="post" enctype="multipart/form-data"><button class="plain" type="submit" name="do" value="withdraw">${v.t('withdraw')}</button></form>`;
  return page(v, error ? 400 : 200, v.t('agreed_title'), body, error);
}

interface Form {
  what: string;
  ticked: CaseStudyPermissions;
  rights: boolean;
  files: File[];
  /** A chosen file that is larger than allowed. */
  too_large: boolean;
}

/** null: not a form of this page, or larger than allowed. */
async function readForm(request: Request): Promise<Form | null> {
  const type = request.headers.get('content-type') ?? '';
  const size = Number(request.headers.get(CASE_STUDY_SIZE_HEADER) ?? '');
  if (!/^multipart\/form-data\b/i.test(type) || !request.body || !Number.isSafeInteger(size) || size < 1 || size > CASE_STUDY_FORM_BYTES) return null;
  const bytes = await readBody(request.body, size);
  if (!bytes) return null;
  let form: FormData;
  try {
    form = await new Response(bytes as unknown as BodyInit, { headers: { 'content-type': type } }).formData();
  } catch {
    return null;
  }
  const files = (form.getAll('photo') as unknown[]).filter((f): f is File => f instanceof File && f.size > 0);
  return {
    what: String(form.get('do') ?? ''),
    ticked: Object.fromEntries(CASE_STUDY_SCOPES.map((s) => [s, form.get(s) === '1'])) as CaseStudyPermissions,
    rights: form.get('rights') === '1',
    files,
    too_large: files.some((f) => f.size > CASE_STUDY_PHOTO_BYTES),
  };
}

interface Stored { id: string; file_key: string; content_type: string; size: number }

/** All of them, or null and none is kept. */
async function storePhotos(bucket: R2Bucket, studyId: string, files: readonly File[]): Promise<Stored[] | null> {
  const stored: Stored[] = [];
  try {
    for (const f of files) {
      const id = crypto.randomUUID();
      const objectName = `${photoFolder(studyId)}${id}`;
      const r = await storeChecked(bucket, { key: objectName, bytes: new Uint8Array(await f.arrayBuffer()), accept: ACCEPT });
      if (!r.ok || !EXTENSION[r.kind]) {
        await dropFiles(bucket, stored);
        return null;
      }
      stored.push({ id, file_key: objectName, content_type: r.type, size: r.size });
    }
  } catch (error) {
    await dropFiles(bucket, stored);
    throw error;
  }
  return stored;
}

async function dropFiles(bucket: R2Bucket, stored: readonly Stored[]): Promise<void> {
  for (const s of stored) await bucket.delete(s.file_key);
}

const saveRows = (ports: Ports, study: CaseStudyRow, stored: readonly Stored[]): Promise<unknown> =>
  stored.length === 0 ? Promise.resolve() : ports.db.insert('case_study_photos', stored.map((s) => ({ ...s, case_study_id: study.id, rights_version: study.text_version ?? '', created_at: ports.clock.now().toISOString() })));

/** The rows of stored photos, while the study still takes some; false: it does not, and nothing of them is kept. */
async function keepPhotos(ports: Ports, bucket: R2Bucket | undefined, study: CaseStudyRow, stored: readonly Stored[]): Promise<boolean> {
  if (stored.length === 0 || !bucket) return true;
  const { db } = ports;
  const drop = async (): Promise<false> => {
    await dropFiles(bucket, stored);
    await db.update('case_study_photos', { deleted_at: ports.clock.now().toISOString() }, { filters: [['id', 'in', stored.map((s) => s.id)]] });
    return false;
  };
  if ((await studyById(db, study.id))?.status !== 'agreed') return drop();
  try {
    await saveRows(ports, study, stored);
  } catch (error) {
    await drop();
    throw error;
  }
  // A withdrawal between the two lines above has emptied the folder before the rows were there.
  const now = await studyById(db, study.id);
  return now && LIVE_STATUSES.includes(now.status) ? true : drop();
}

const scopeWords = (p: CaseStudyPermissions): string => [p.name ? 'company name' : 'without the name', ...(p.logo ? ['logo'] : []), ...(p.photos ? ['photos'] : []), ...(p.quantity ? ['quantity'] : []), ...(p.lead_time ? ['time to delivery'] : [])].join(', ');
const LATER = 'The article is drafted when his photos are here.';
const NO_PHOTOS = 'He allowed no photos. "Draft without photos" on the order page starts the article.';

export function createCaseStudyHandler(portsFor: (env: OpsEnv) => Ports = (env) => makePorts(env)) {
  return async function handleCaseStudyPage(c: Context<OpsHono>): Promise<Response> {
    const method = c.req.method;
    if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' } });
    let v = viewOf(customerLanguage((c.req.header('accept-language') ?? '').split(/[,;]/)[0]));
    const done = (outcome: string, response: Response): Response => {
      console.log(formatLogLine(LOG_PREFIX, 'case study page', { method, outcome }));
      return response;
    };
    const invalid = (): Response => done('invalid', say(v, 'invalid_title', 'invalid', 404));

    const secret = c.env.AGENT_APPROVAL_SECRET;
    if (!secret) return invalid();
    const ports = portsFor(c.env);
    const link = await readCaseStudyToken(secret, new URL(c.req.url).pathname.slice(CASE_STUDY_PATH.length), ports.clock.now());
    if (!link) return invalid();
    let release: (() => void) | null = null;
    try {
      const { db } = ports;
      const study = await studyById(db, link.study_id);
      if (!study || !study.asked_at || !study.order_id) return invalid();
      v = viewOf(customerLanguage(study.language));
      const live = LIVE_STATUSES.includes(study.status);
      if (study.status === 'withdrawn') return done('withdrawn', say(v, 'withdrawn_title', 'withdrawn'));
      if (study.status === 'declined') return done('declined', say(v, 'declined_title', 'declined'));
      if (!live && (study.status !== 'asked' || link.expired)) return invalid();
      const text = await textByVersion(db, study.text_version);
      const number = (await orderFacts(db, study.order_id))?.number;
      if (!number || (!live && !text)) return invalid();
      const again = async (error?: Key): Promise<Response> => {
        const now = await studyById(db, study.id);
        if (!now) return invalid();
        if (now.status === 'asked' && text) return questionPage(v, now, text, number, error);
        if (now.status === 'declined') return say(v, 'declined_title', 'declined');
        return LIVE_STATUSES.includes(now.status) ? agreedPage(v, ports, now, text, link.expired, error) : say(v, 'withdrawn_title', 'withdrawn');
      };
      if (method !== 'POST') return done('shown', await again());

      release = await takeMemory(Math.max(1, Math.min(CASE_STUDY_FORM_BYTES, Number(c.req.header(CASE_STUDY_SIZE_HEADER)) || 1)));
      if (!release) return done('busy', say(v, 'invalid_title', 'retry', 503));
      const form = await readForm(c.req.raw);
      if (!form) return done('bad_form', await again('bad_photo'));

      if (form.what === 'withdraw' && live) {
        if (!(await withdrawConsent(c.env, ports, study, 'page'))) return done('not_stored', failed(v));
        await tellOwner(c.env, ports, study, 'the customer took his consent back. The article and the photos are offline.', 'withdrawn');
        return done('withdraw', say(v, 'withdrawn_title', 'withdrawn'));
      }
      if (form.what === 'no' && study.status === 'asked') {
        if ((await recordNo(ports, study)) === 'recorded') await tellOwner(c.env, ports, study, 'the customer said no. He is not asked again.', 'answer');
        return done('no', await again());
      }
      const adding = form.what === 'photos' && study.status === 'agreed' && study.allow_photos && !link.expired;
      if (!adding && !(form.what === 'yes' && study.status === 'asked')) return done('nothing', await again());

      // Photos first: when one is no use, nothing else is written and he can try again.
      const room = CASE_STUDY_PHOTOS_MAX - (adding ? (await photosOf(db, study.id)).length : 0);
      if (form.files.length > room) return done('too_many', await again('too_many'));
      if (form.files.length > 0 && !form.rights) return done('rights', await again('rights_missing'));
      if (form.too_large || (adding && form.files.length === 0)) return done('bad_photo', await again('bad_photo'));
      const bucket = c.env.PRIVATE_FILES;
      if (form.files.length > 0 && !bucket) throw new Error('PRIVATE_FILES binding missing');
      const stored = form.files.length > 0 && bucket ? await storePhotos(bucket, study.id, form.files) : [];
      if (!stored) return done('bad_photo', await again('bad_photo'));
      if (adding) {
        if (!(await keepPhotos(ports, bucket, study, stored))) return done('changed_meanwhile', await again());
        await tellOwner(c.env, ports, study, `${stored.length === 1 ? 'a photo' : `${stored.length} photos`} arrived.`, `photos-${stored[0].id}`);
        return done('photos', await again());
      }
      const wanted: CaseStudyPermissions = { ...NO_PERMISSIONS, ...form.ticked, photos: form.ticked.photos || stored.length > 0 };
      const answered = await recordYes(ports, study, wanted, 'page');
      if (answered !== 'recorded') {
        if (bucket) await dropFiles(bucket, stored);
        return answered === 'already' ? done('already', await again()) : done('not_stored', failed(v));
      }
      if (!(await keepPhotos(ports, bucket, study, stored))) return done('changed_meanwhile', await again());
      await tellOwner(c.env, ports, study, `the customer said yes (${scopeWords({ ...wanted, name: wanted.name && study.customer_name !== null })}). ${stored.length > 0 ? `${stored.length} photo${stored.length === 1 ? '' : 's'} arrived; the article is drafted for your approval.` : wanted.photos ? LATER : NO_PHOTOS}`, 'answer');
      return done('yes', await again());
    } catch (error) {
      console.error(formatLogLine(LOG_PREFIX, 'case study page failed', { method }), describeError(error));
      return done('error', failed(v));
    } finally {
      release?.();
    }
  };
}

const failed = (v: View): Response => page(v, 503, 'Microns Hub', `<p>${v.t('retry')}</p>`);

export function register(app: Hono<OpsHono>): void {
  app.all(`${CASE_STUDY_PATH}*`, createCaseStudyHandler());
}
