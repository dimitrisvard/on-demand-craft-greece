import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Camera, FileText, Paperclip, X } from 'lucide-react';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import { controlClass, describedBy, Field, FieldError, IconButton } from '@/components/quote-form/fields';
import { acceptedNda } from '@/components/quote-form/ndaVisit';
import UploadProgressPanel, { type UploadItem } from '@/components/quote-form/UploadProgressPanel';
import SecurityCheck, { type SecurityCheckHandle } from '@/components/security/SecurityCheck';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage } from '@/contexts/LanguageContext';
import { Breadcrumbs, MhButton, SectionHeading } from '@/design';
import { supabase } from '@/integrations/supabase/client';
import { uploadsEnded } from '@/lib/uploadsEnded';
import { isPicture, preparedForUpload, uniqueNames } from '@/lib/pictures';
import { replacementOnPage, sendReplacement, useReplacementText } from '@/lib/replacementParts';
import { useSiteFlag } from '@/lib/siteFlags';
import { countRequest, isStaffRole, trackFormError } from '@/utils/analytics';
import { uploadRfqFile, type UploadError } from '@/utils/awsS3Storage';
import { cleanNdaEmail } from '../../workers/shared/src/business/nda';
import { FILES_MAX, MACHINE_MAX, needsPerson, NOTE_MAX, QUANTITY_MAX, REPLACEMENT_FOLDER, type SafetyAnswer, type Urgency } from '../../workers/shared/src/business/replacement-part';
import { replacementPath } from '../../middleware/replacement-parts/slugs';
import type { ErrorKey, ReplacementText } from '../../middleware/replacement-parts/types';
import { localizedPath } from '../../middleware/slugs';
import { withBrand } from '../../middleware/titles';
import { LANGUAGES, type Lang } from '../../middleware/types';
import NotFound from './NotFound';

const SITE_BASE_URL = 'https://www.micronshub.eu';
const ACCEPT = '.jpg,.jpeg,.png,.webp,.heic,.pdf';
const FILE_MAX_BYTES = 50 * 1024 * 1024;

/**
 * "Part no longer available?" (/{lang}/<slug>, roadmap WP 10.7): photos of a broken part and an e-mail address become a
 * request. The safety question and the confirmation about protected parts have no preset answer; the server asks for both
 * again (create_public_rfq). Photos are cleaned in the browser and sent like those of the quote form (WP 2.6). The Worker
 * prints the same heads (middleware/renderers/replacementParts.ts). While site.replacement_parts is off: the 404 page.
 */
export default function ReplacementPartsPage({ lang }: { lang: Lang }) {
  const flag = useSiteFlag('site.replacement_parts');
  const on = flag.on || (!flag.ready && replacementOnPage());
  const text = useReplacementText(on ? lang : null);
  if (flag.ready && !on) return <NotFound />;
  if (!on || !text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  return <Page key={lang} lang={lang} text={text} />;
}

const Page: React.FC<{ lang: Lang; text: ReplacementText }> = ({ lang, text }) => {
  const { t } = useTranslation();
  const { ui } = text;
  return (
    <main id="main" className="mh">
      <SEOMeta
        title={withBrand(ui.title)}
        description={ui.description}
        canonicalUrl={`${SITE_BASE_URL}${replacementPath(lang)}`}
        hreflangLinks={[...LANGUAGES.map((l) => ({ lang: l as string, url: `${SITE_BASE_URL}${replacementPath(l)}` })), { lang: 'x-default', url: `${SITE_BASE_URL}${replacementPath('en')}` }]}
      />
      <section className={HERO_CLS}>
        <HeroGrid />
        <div className="mh-wrap relative pt-6 pb-10 md:pb-14">
          <Breadcrumbs label={t('mh_breadcrumb', 'Breadcrumb')} items={[{ label: t('home', 'Home'), to: localizedPath(lang, 'homepage') }, { label: ui.nav }]} />
          <h1 className="mh-h1 !mt-8 md:!mt-10 max-w-[22ch]">{ui.h1}</h1>
          <p className="mh-lead mt-5 mb-0 max-w-[60ch]">{ui.lead}</p>
        </div>
      </section>

      <section className="mh-section !pt-10">
        <div className="mh-wrap"><div className="max-w-[780px]"><RequestForm lang={lang} text={text} /></div></div>
      </section>

      <section aria-labelledby="h-how" className="mh-section mh-desk">
        <div className="mh-wrap">
          <SectionHeading id="h-how" title={ui.howTitle} />
          <ol className="mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]">
            {[ui.how1, ui.how2, ui.how3].map((x, i) => (
              <li key={x} className="flex gap-4 py-4 text-[16px] leading-[27px] text-mh-slate"><span aria-hidden="true" className="mh-mono font-semibold text-mh-teal">{i + 1}</span><span>{x}</span></li>
            ))}
          </ol>
        </div>
      </section>

      <section aria-labelledby="h-limits" className="mh-section">
        <div className="mh-wrap">
          <SectionHeading id="h-limits" title={ui.limitsTitle} />
          <ul className="mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]">
            {[ui.limit1, ui.limit2, ui.limit3].map((x) => <li key={x} className="py-4 text-[16px] leading-[27px] text-mh-slate">{x}</li>)}
          </ul>
        </div>
      </section>
    </main>
  );
};

type FieldKey = 'photos' | 'safety' | 'rights' | 'email';
type FieldErrors = Partial<Record<FieldKey, string>>;
/** The control that gets the focus when its field is wrong, in the order of the page. */
const FOCUS: ReadonlyArray<[FieldKey, string]> = [['photos', 'rp-choose'], ['safety', 'rp-safety-yes'], ['rights', 'rp-rights'], ['email', 'rp-email']];

const RequestForm: React.FC<{ lang: Lang; text: ReplacementText }> = ({ lang, text }) => {
  const { t } = useTranslation();
  const { ui, errors: messages } = text;
  const { user } = useAuth();
  const { getLocalizedPath } = useLanguage();
  const navigate = useNavigate();
  const checkVisitor = useSiteFlag('quote.turnstile_enforce').on && !user;
  const turnstile = useRef<SecurityCheckHandle>(null);
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const top = useRef<HTMLDivElement>(null);

  const [files, setFiles] = useState<File[]>([]);
  const [reading, setReading] = useState(false);
  const [machine, setMachine] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [urgency, setUrgency] = useState<Urgency | null>(null);
  const [canPost, setCanPost] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  // Neither answered nor ticked for the visitor.
  const [safety, setSafety] = useState<SafetyAnswer | null>(null);
  const [rights, setRights] = useState(false);
  const [email, setEmail] = useState(user?.email ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<{ rfqId: string; rfqNumber: string } | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);

  const settle = (key: FieldKey) => setErrors((e) => ({ ...e, [key]: undefined }));

  const addFiles = async (chosen: File[]) => {
    if (chosen.length === 0 || reading) return;
    setReading(true);
    try {
      const fits = chosen.filter((f) => (isPicture(f.name) || /\.pdf$/i.test(f.name)) && f.size > 0 && f.size <= FILE_MAX_BYTES);
      const { files: ready, refused } = await preparedForUpload(fits);
      const bad = [...chosen.filter((f) => !fits.includes(f)).map((f) => f.name), ...refused];
      const room = FILES_MAX - files.length;
      setFiles([...files, ...uniqueNames(ready.slice(0, room), files.map((f) => f.name))]);
      const problems = [...bad.map((name) => messages.file_type.replace('{name}', () => name)), ...(ready.length > room ? [messages.too_many] : [])];
      setErrors((e) => ({ ...e, photos: problems.length ? problems.join(' ') : undefined }));
    } finally {
      setReading(false);
    }
  };

  const updateUpload = (id: string, patch: Partial<UploadItem>) => setUploads((prev) => prev.map((u) => (u.id === id ? { ...u, ...patch } : u)));

  /** Uploads one file to the request and records it in rfq_files, as the quote form does; never throws. */
  const uploadOne = async ({ rfqId, rfqNumber }: { rfqId: string; rfqNumber: string }, item: UploadItem) => {
    updateUpload(item.id, { status: 'uploading', progress: 0, error: undefined });
    try {
      const path = await uploadRfqFile(item.file, item.prefix, (f) => updateUpload(item.id, { progress: f }));
      const { error } = await supabase.from('rfq_files').insert({
        rfq_id: rfqId, part_id: item.partId, file_name: item.file.name, file_path: path, file_type: item.file.type, file_size: item.file.size,
      });
      if (error) throw new Error('reference');
      updateUpload(item.id, { status: 'done', progress: 1 });
      countRequest({ rfqNumber, partCount: 1, form: 'replacement_part_form', staff: isStaffRole(user?.role) });
    } catch (err) {
      const refused = err instanceof Error && err.name === 'UploadError' && (err as UploadError).reason === 'content';
      updateUpload(item.id, { status: 'failed', error: refused ? messages.file_type.replace('{name}', () => item.file.name) : t('quote_upload_failed_generic', 'The file could not be stored.') });
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || reading) return;
    const address = cleanNdaEmail(email);
    const next: FieldErrors = {
      ...(files.some((f) => isPicture(f.name)) ? {} : { photos: messages.photos }),
      ...(safety ? {} : { safety: messages.safety }),
      ...(rights ? {} : { rights: messages.rights }),
      ...(address ? {} : { email: messages.email }),
    };
    setErrors(next);
    setFailure(null);
    const first = FOCUS.find(([key]) => next[key]);
    if (first || !safety || !address) {
      const el = first && document.getElementById(first[1]);
      el?.focus();
      el?.scrollIntoView?.({ block: 'center' });
      return;
    }
    setBusy(true);
    try {
      const q = Number(quantity);
      const result = await sendReplacement(lang, {
        email: address, safety, machine: machine.trim(), note: note.trim(), quantity: Number.isInteger(q) && q > 0 && q <= QUANTITY_MAX ? q : null,
        urgency, can_post: canPost, files: files.map((f) => f.name),
      }, async () => (checkVisitor ? (await turnstile.current?.getToken()) ?? null : null));
      if ('error' in result) {
        trackFormError('replacement_part_form');
        return setFailure(result.error);
      }
      const items = files.map((file, i): UploadItem => ({ id: String(i), file, partId: result.partId, partName: ui.nav, prefix: `${result.rfqNumber}/${REPLACEMENT_FOLDER}`, status: 'waiting', progress: 0 }));
      setUploads(items);
      setSent(result);
      setTimeout(() => top.current?.scrollIntoView?.({ block: 'start' }), 0);
      for (const item of items) await uploadOne(result, item);
    } finally {
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  if (sent) {
    const names = (done: boolean) => uploads.filter((u) => (u.status === 'done') === done).map((u) => u.file.name);
    const nda = acceptedNda();
    return (
      <div ref={top} className="scroll-mt-6">
        <UploadProgressPanel
          rfqNumber={sent.rfqNumber} items={uploads} onRetry={(item) => void uploadOne(sent, item)}
          onFinish={() => {
            if (names(false).length) uploadsEnded(sent.rfqId);
            navigate(getLocalizedPath('/quote/success'), { state: { rfqNumber: sent.rfqNumber, partCount: 1, stored: names(true), missing: names(false), ...(nda ? { ndaVersion: nda.version } : {}) } });
          }}
        />
      </div>
    );
  }

  const optional = <span className="text-mh-muted font-normal"> ({t('mh_q_optional', 'optional')})</span>;
  const required = <span className="text-mh-muted font-normal"> ({t('mh_q_required', 'required')})</span>;

  return (
    <div ref={top}>
      <form noValidate onSubmit={(e) => void submit(e)} aria-labelledby="h-form" className="mh-card p-5 sm:p-8 flex flex-col gap-7">
        <h2 id="h-form" className="mh-h3 !m-0">{ui.form}</h2>

        <div role="group" aria-labelledby="rp-photos-label" aria-describedby={describedBy('rp-photos', true, errors.photos)} className="flex flex-col gap-3 min-w-0">
          <p id="rp-photos-label" className="m-0 text-[14px] font-semibold leading-[1.4] text-mh-graphite">{ui.photos}{required}</p>
          <p id="rp-photos-hint" className="m-0 text-[15px] leading-[1.55] text-mh-slate">{ui.photosHint}</p>
          <div className="flex flex-col gap-3 sm:flex-row">
            {/* The camera opens at once on a phone; elsewhere the button would only repeat the other one. */}
            <input ref={camera} data-testid="rp-camera" type="file" accept="image/*" capture="environment" className="hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void addFiles(f); }} />
            <MhButton type="button" disabled={reading} onClick={() => camera.current?.click()} className="w-full md:!hidden"><Camera aria-hidden="true" className="h-5 w-5" />{ui.take}</MhButton>
            <input ref={picker} data-testid="rp-files" type="file" multiple accept={ACCEPT} className="hidden" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void addFiles(f); }} />
            <button id="rp-choose" type="button" disabled={reading} aria-describedby="rp-formats" onClick={() => picker.current?.click()} className="mh-btn mh-btn-outline w-full sm:w-auto"><Paperclip aria-hidden="true" className="h-5 w-5" />{ui.choose}</button>
          </div>
          <p id="rp-formats" className="m-0 text-[14px] leading-[1.5] text-mh-muted">{ui.formats}</p>
          {files.length > 0 && (
            <ul className="m-0 list-none divide-y divide-mh-rule overflow-hidden rounded-[10px] border border-mh-rule p-0">
              {files.map((f) => (
                <li key={f.name} className="flex items-center gap-3 px-3 py-2">
                  <Thumb file={f} />
                  <span className="min-w-0 flex-1 font-mono text-[14px] [overflow-wrap:anywhere]">{f.name}</span>
                  <IconButton label={ui.remove.replace('{name}', () => f.name)} onClick={() => { setFiles(files.filter((x) => x !== f)); document.getElementById('rp-choose')?.focus(); }}><X className="h-5 w-5" aria-hidden="true" /></IconButton>
                </li>
              ))}
            </ul>
          )}
          <div aria-live="polite"><FieldError id="rp-photos" error={errors.photos} /></div>
        </div>

        <Field id="rp-machine" label={ui.machine} optional hint={ui.machineHint}>
          <input id="rp-machine" type="text" maxLength={MACHINE_MAX} value={machine} onChange={(e) => setMachine(e.target.value)} className={controlClass()} aria-describedby={describedBy('rp-machine', true)} />
        </Field>
        <Field id="rp-quantity" label={ui.quantity} optional className="max-w-[260px]">
          <input id="rp-quantity" type="number" inputMode="numeric" min={1} max={QUANTITY_MAX} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} className={controlClass()} />
        </Field>
        <Choices name="rp-urgency" legend={<>{ui.urgency}{optional}</>} value={urgency} onChange={(v) => setUrgency(v)} options={[['stopped', ui.stopped], ['soon', ui.soon], ['spare', ui.spare]]} />
        <Choices name="rp-post" legend={<>{ui.post}{optional}</>} hint={ui.postHint} value={canPost === null ? null : canPost ? 'yes' : 'no'} onChange={(v) => setCanPost(v === 'yes')} options={[['yes', ui.yes], ['no', ui.no]]} />
        <Field id="rp-note" label={ui.note} optional hint={ui.noteHint}>
          <textarea id="rp-note" rows={3} maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} className={controlClass()} aria-describedby={describedBy('rp-note', true)} />
        </Field>

        <div className="flex flex-col gap-3">
          <Choices
            name="rp-safety" legend={<>{ui.safety}{required}</>} hint={ui.safetyHint} error={errors.safety} required value={safety}
            onChange={(v) => { setSafety(v); settle('safety'); }} options={[['yes', ui.yes], ['no', ui.no], ['unsure', ui.unsure]]}
          />
          <div aria-live="polite">
            {safety !== null && needsPerson(safety) && (
              <p className="m-0 flex items-start gap-2 rounded-[8px] bg-mh-tint px-4 py-3 text-[15px] leading-[24px] text-mh-graphite"><AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-mh-teal" />{ui.safetyMarked}</p>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="flex items-start gap-3 text-[15px] leading-[24px] text-mh-slate">
            <input
              id="rp-rights" type="checkbox" checked={rights} onChange={(e) => { setRights(e.target.checked); settle('rights'); }} required
              aria-invalid={errors.rights ? true : undefined} aria-describedby={describedBy('rp-rights', undefined, errors.rights)} className="mt-0.5 h-6 w-6 shrink-0 accent-mh-teal"
            />
            <span>{ui.rights}</span>
          </label>
          <FieldError id="rp-rights" error={errors.rights} />
        </div>

        <Field id="rp-email" label={ui.email} required hint={ui.emailHint} error={errors.email}>
          <input
            id="rp-email" type="email" autoComplete="email" inputMode="email" maxLength={254} required value={email} onChange={(e) => { setEmail(e.target.value); settle('email'); }}
            className={controlClass(Boolean(errors.email))} aria-invalid={errors.email ? true : undefined} aria-describedby={describedBy('rp-email', true, errors.email)}
          />
        </Field>

        {checkVisitor && <SecurityCheck ref={turnstile} action="quote" />}
        {failure && <p role="alert" className="m-0 rounded-[8px] border border-mh-problem px-4 py-3 text-[16px] font-semibold text-mh-graphite">{messages[failure]}</p>}
        <div className="flex flex-col items-start gap-4">
          <MhButton type="submit" disabled={busy || reading} className="w-full sm:w-auto">{busy ? ui.sending : ui.send}</MhButton>
          <p className="mh-small mh-muted m-0">{ui.privacy}</p>
          <Link to={localizedPath(lang, 'quote')} className="mh-link">{ui.quoteForm}</Link>
        </div>
      </form>
    </div>
  );
};

/** A small picture of a chosen photo; a paper sign for a PDF and for a photo this browser cannot show. */
const Thumb: React.FC<{ file: File }> = ({ file }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!isPicture(file.name)) return undefined;
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url
    ? <img src={url} alt="" onError={() => setUrl(null)} className="h-12 w-12 shrink-0 rounded-md object-cover" />
    : <span aria-hidden="true" className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-mh-tint text-mh-teal"><FileText className="h-5 w-5" /></span>;
};

function Choices<T extends string>({ name, legend, hint, error, required, value, onChange, options }: {
  name: string;
  legend: React.ReactNode;
  hint?: string;
  error?: string;
  required?: boolean;
  value: T | null;
  onChange: (v: T) => void;
  options: ReadonlyArray<readonly [T, string]>;
}) {
  return (
    <fieldset role="radiogroup" aria-required={required} aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, hint, error)} className="m-0 min-w-0 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[14px] font-semibold leading-[1.4] text-mh-graphite">{legend}</legend>
      {hint && <p id={`${name}-hint`} className="m-0 mb-2 text-[14px] leading-[1.5] text-mh-muted">{hint}</p>}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {options.map(([id, label]) => (
          <label key={id} className={`flex min-h-[48px] cursor-pointer items-center gap-3 rounded-[8px] border bg-white px-4 py-2.5 text-[16px] leading-[1.4] text-mh-graphite ${error ? 'border-mh-problem' : value === id ? 'border-mh-teal' : 'border-mh-control hover:border-mh-slate'}`}>
            <input id={`${name}-${id}`} type="radio" name={name} value={id} checked={value === id} onChange={() => onChange(id)} className="h-5 w-5 shrink-0 accent-mh-teal" />
            {label}
          </label>
        ))}
      </div>
      <div className="mt-1.5"><FieldError id={name} error={error} /></div>
    </fieldset>
  );
}
