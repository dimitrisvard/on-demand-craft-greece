import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Upload } from 'lucide-react';
import PagePlaceholder from '@/components/PagePlaceholder';
import SEOMeta from '@/components/SEOMeta';
import { HERO_CLS, HeroGrid } from '@/components/content/HeroGrid';
import { controlClass, describedBy, Field } from '@/components/quote-form/fields';
import { setCheckedDrawing } from '@/components/quote-form/drawingVisit';
import TurnstileWidget, { type TurnstileWidgetHandle } from '@/components/security/TurnstileWidget';
import { Breadcrumbs, MhButton, SectionHeading } from '@/design';
import { checkDrawing, drawingCheckOnPage, fileForForm, mailResult, OFFER_FORM, preparedFile, useDrawingCheckText } from '@/lib/drawingCheck';
import { useSiteFlag } from '@/lib/siteFlags';
import { MISSING_CODES, PRICE_CODES, type CheckAnswer } from '../../workers/shared/src/business/drawing-check';
import { cleanNdaEmail } from '../../workers/shared/src/business/nda';
import { drawingCheckPath } from '../../middleware/drawing-check/slugs';
import type { DrawingCheckText, ErrorKey, PointCode } from '../../middleware/drawing-check/types';
import { shownResult, type ShownPoint } from '../../middleware/drawing-check/view';
import { localizedPath } from '../../middleware/slugs';
import { withBrand } from '../../middleware/titles';
import { LANGUAGES, type Lang } from '../../middleware/types';
import NotFound from './NotFound';

const SITE_BASE_URL = 'https://www.micronshub.eu';
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic';

/**
 * Free drawing check (/{lang}/tools/<slug>, roadmap WP 10.1): one file in, two lists out. The judgement comes as codes
 * from microns-ops and the sentences from middleware/drawing-check/i18n; read values are shown as plain text. The
 * Worker prints the same heads and texts (middleware/renderers/drawingCheck.ts). While site.drawing_check is off: the
 * 404 page.
 */
export default function DrawingCheckPage({ lang }: { lang: Lang }) {
  const flag = useSiteFlag('site.drawing_check');
  const on = flag.on || (!flag.ready && drawingCheckOnPage());
  const text = useDrawingCheckText(on ? lang : null);
  if (flag.ready && !on) return <NotFound />;
  if (!on || !text) return <PagePlaceholder><main id="main" className="mh min-h-[60vh]" aria-busy="true" /></PagePlaceholder>;
  return <Check key={lang} lang={lang} text={text} />;
}

type Checked = { file: File; answer: CheckAnswer };

const Check: React.FC<{ lang: Lang; text: DrawingCheckText }> = ({ lang, text }) => {
  const { t } = useTranslation();
  const { ui } = text;
  const navigate = useNavigate();
  const turnstile = useRef<TurnstileWidgetHandle>(null);
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<{ key: ErrorKey; file: File | null } | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);

  useEffect(() => { if (checked) heading.current?.focus(); }, [checked]);

  const start = async (chosen: File | undefined) => {
    if (!chosen || busy) return;
    setBusy(true);
    setError(null);
    setChecked(null);
    try {
      const ready = await preparedFile(chosen);
      if ('error' in ready) return setError({ key: ready.error, file: null });
      const answer = await checkDrawing(ready.file, lang, async () => (await turnstile.current?.getToken()) ?? null);
      if ('error' in answer) setError({ key: answer.error, file: ready.file });
      else setChecked({ file: ready.file, answer });
    } finally {
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  const toForm = async (file: File | null, done?: CheckAnswer) => {
    if (file) {
      const rows = done ? shownResult(done.result, text, lang).read.map((v) => `${v.label}: ${v.value}${v.note ? ` (${v.note})` : ''}`) : [];
      setCheckedDrawing({
        file: await fileForForm(file),
        check: done ? { token: done.token, prefill: done.result.prefill, comment: rows.length ? [`${ui.nav}:`, ...rows].join('\n') : '' } : null,
      });
    }
    navigate(localizedPath(lang, 'quote'));
  };

  const path = drawingCheckPath(lang);
  const list = (codes: readonly PointCode[]) => (
    <dl className="mh-card m-0 px-6 py-2 divide-y divide-mh-rule">
      {codes.map((c) => (
        <div key={c} className="py-4">
          <dt className="font-semibold text-mh-graphite">{text.labels[c]}</dt>
          <dd className="m-0 mt-1 text-[16px] leading-[26px] text-mh-slate">{text.points[c]}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <main id="main" className="mh">
      <SEOMeta
        title={withBrand(ui.title)}
        description={ui.description}
        canonicalUrl={`${SITE_BASE_URL}${path}`}
        hreflangLinks={[...LANGUAGES.map((l) => ({ lang: l as string, url: `${SITE_BASE_URL}${drawingCheckPath(l)}` })), { lang: 'x-default', url: `${SITE_BASE_URL}${drawingCheckPath('en')}` }]}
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
        <div className="mh-wrap flex flex-col gap-6">
          <form noValidate onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-3">
            {!checked && (
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); void start(e.dataTransfer.files[0]); }}
                className={`flex flex-wrap items-center gap-4 rounded-[10px] border-[1.5px] border-dashed px-5 py-10 md:py-14 transition-colors duration-200 ${dragging ? 'border-mh-teal bg-mh-tint' : 'border-[#7DB9DE] bg-[#F5FAFE] hover:border-mh-teal'}`}
              >
                <span aria-hidden="true" className="inline-flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[10px] bg-mh-tint text-mh-teal"><Upload className="h-[22px] w-[22px]" /></span>
                <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-0.5">
                  <span className="text-[16px] font-bold text-mh-graphite">{ui.drop}</span>
                  <span id="check-formats" className="text-[14.5px] leading-[1.5] text-mh-slate">{ui.formats}</span>
                </div>
                <input ref={input} id="check-file" type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-label={ui.choose} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void start(f); }} />
                <MhButton type="button" disabled={busy} aria-describedby="check-formats" onClick={() => input.current?.click()} className="w-full sm:w-auto">{ui.choose}</MhButton>
              </div>
            )}
            <div aria-live="polite">{busy && <p className="m-0 py-3 text-[16px] font-semibold text-mh-graphite">{ui.checking}</p>}</div>
            {error && (
              <div role="alert" className="mh-card p-5 border-mh-problem">
                <p className="m-0 text-[16px] font-semibold text-mh-graphite">{text.errors[error.key]}</p>
                {OFFER_FORM.has(error.key) && <MhButton type="button" onClick={() => void toForm(error.file)} className="mt-4 w-full sm:w-auto !whitespace-normal text-center">{ui.normalForm}</MhButton>}
              </div>
            )}
            <TurnstileWidget ref={turnstile} action="drawing_check" />
            <p className="mh-small mh-muted m-0 max-w-[76ch]">{ui.privacy}</p>
          </form>

          {checked && (
            <Result
              lang={lang} text={text} answer={checked.answer} heading={heading}
              onQuote={() => void toForm(checked.file, checked.answer)}
              onAgain={() => { setChecked(null); setError(null); }}
            />
          )}
        </div>
      </section>

      <section aria-labelledby="h-how" className="mh-section mh-desk">
        <div className="mh-wrap">
          <SectionHeading id="h-how" title={ui.howTitle} />
          <ol className="mh-card m-0 px-6 py-2 list-none divide-y divide-mh-rule max-w-[80ch]">
            {[ui.how1, ui.how2, ui.how3].map((x, i) => (
              <li key={x} className="flex gap-4 py-4 text-[16px] leading-[27px] text-mh-slate"><span aria-hidden="true" className="mh-mono font-semibold text-mh-teal">{i + 1}</span><span>{x}</span></li>
            ))}
          </ol>
          <p className="mt-5 mb-0"><Link to={localizedPath(lang, 'quote')} className="mh-link">{ui.normalForm}</Link></p>
        </div>
      </section>

      <section aria-labelledby="h-what" className="mh-section">
        <div className="mh-wrap">
          <SectionHeading id="h-what" title={ui.whatTitle} />
          <div className="grid gap-6 lg:grid-cols-2 items-start">
            <div className="min-w-0"><h3 className="mh-h3 !mt-0 !mb-4">{ui.missingTitle}</h3>{list(MISSING_CODES)}</div>
            <div className="min-w-0"><h3 className="mh-h3 !mt-0 !mb-4">{ui.priceTitle}</h3>{list(PRICE_CODES)}</div>
          </div>
        </div>
      </section>
    </main>
  );
};

const Note: React.FC<{ children: string }> = ({ children }) => (
  <span className="inline-block rounded-md bg-mh-tint px-2 py-0.5 text-[13.5px] font-semibold text-mh-graphite">{children}</span>
);

const Points: React.FC<{ id: string; title: string; none: string; points: ShownPoint[]; heading?: React.Ref<HTMLHeadingElement> }> = ({ id, title, none, points, heading }) => (
  <section aria-labelledby={id} className="mh-card p-5 sm:p-8 min-w-0">
    <h2 id={id} ref={heading} tabIndex={heading ? -1 : undefined} className="mh-h3 !m-0 outline-none">{title}</h2>
    {points.length === 0
      ? <p className="mt-4 mb-0 flex items-start gap-2 text-[16px] leading-[26px] text-mh-slate"><CheckCircle2 aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-mh-teal" />{none}</p>
      : (
        <ul className="m-0 mt-2 list-none divide-y divide-mh-rule p-0">
          {points.map((p) => (
            <li key={p.code} className="py-4">
              <p className="m-0 flex flex-wrap items-center gap-2 font-semibold text-mh-graphite">{p.label}{p.note && <Note>{p.note}</Note>}</p>
              <p className="m-0 mt-1 text-[16px] leading-[26px] text-mh-slate">{p.text}</p>
            </li>
          ))}
        </ul>
      )}
  </section>
);

const Result: React.FC<{ lang: Lang; text: DrawingCheckText; answer: CheckAnswer; heading: React.Ref<HTMLHeadingElement>; onQuote: () => void; onAgain: () => void }> = ({ lang, text, answer, heading, onQuote, onAgain }) => {
  const { ui } = text;
  const again = <MhButton type="button" variant="outline" onClick={onAgain} className="w-full sm:w-auto">{ui.again}</MhButton>;
  if (!answer.result.is_drawing) {
    return (
      <div className="mh-card p-5 sm:p-8">
        <h2 ref={heading} tabIndex={-1} className="mh-h3 !m-0 !mb-5 outline-none">{ui.notDrawing}</h2>
        {again}
      </div>
    );
  }
  const shown = shownResult(answer.result, text, lang);
  return (
    <div id="result" className="flex flex-col gap-6">
      <p className="m-0 flex max-w-[76ch] items-start gap-2 text-[16px] leading-[26px] text-mh-graphite"><AlertTriangle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-mh-teal" />{ui.firstCheck}</p>
      <div className="grid gap-6 lg:grid-cols-2 items-start">
        <Points id="h-missing" title={ui.missingTitle} none={ui.missingNone} points={shown.missing} heading={heading} />
        <Points id="h-price" title={ui.priceTitle} none={ui.priceNone} points={shown.price} />
      </div>
      {shown.read.length > 0 && (
        <section aria-labelledby="h-read" className="mh-card p-5 sm:p-8">
          <h2 id="h-read" className="mh-h3 !m-0 !mb-2">{ui.readTitle}</h2>
          <dl className="m-0 divide-y divide-mh-rule">
            {shown.read.map((v) => (
              <div key={v.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3">
                <dt className="text-[15px] text-mh-muted">{v.label}</dt>
                <dd className="m-0 flex min-w-0 flex-wrap items-center gap-2 font-semibold text-mh-graphite [overflow-wrap:anywhere]">{v.value}{v.note && <Note>{v.note}</Note>}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <div className="grid gap-6 lg:grid-cols-2 items-start">
        <div className="mh-card p-5 sm:p-8 flex flex-col items-start gap-4">
          <MhButton type="button" onClick={onQuote} className="w-full sm:w-auto !whitespace-normal text-center">{ui.quote}</MhButton>
          <p className="mh-small mh-muted m-0">{ui.quoteHint}</p>
          {again}
        </div>
        <MailForm text={text} token={answer.token} />
      </div>
    </div>
  );
};

const MailForm: React.FC<{ text: DrawingCheckText; token: string }> = ({ text, token }) => {
  const { ui } = text;
  const turnstile = useRef<TurnstileWidgetHandle>(null);
  const [email, setEmail] = useState('');
  // Never ticked for the visitor.
  const [marketing, setMarketing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<'open' | 'sent' | ErrorKey>('open');
  const error = state === 'open' || state === 'sent' ? undefined : text.errors[state];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const address = cleanNdaEmail(email);
    if (!address) return setState('email');
    setBusy(true);
    setState('open');
    try {
      setState((await mailResult({ token, email: address, marketing }, async () => (await turnstile.current?.getToken()) ?? null)) ?? 'sent');
    } finally {
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="mh-card p-5 sm:p-8 flex flex-col gap-4" aria-labelledby="h-mail">
      <h2 id="h-mail" className="mh-h3 !m-0">{ui.mailTitle}</h2>
      {state === 'sent' ? <p role="status" className="m-0 text-[16px] font-semibold text-mh-graphite">{ui.mailSent}</p> : (
        <>
          <Field id="check-email" label={ui.email} hint={ui.mailHint} error={error}>
            <input
              id="check-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)}
              className={controlClass(state === 'email')} aria-invalid={state === 'email' || undefined} aria-describedby={describedBy('check-email', ui.mailHint, error)}
            />
          </Field>
          <label className="flex items-start gap-3 text-[15px] leading-[24px] text-mh-slate">
            <input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-mh-teal" />
            <span>{ui.marketing}</span>
          </label>
          <TurnstileWidget ref={turnstile} action="drawing_check" />
          <MhButton type="submit" disabled={busy} className="w-full sm:w-auto self-start">{ui.send}</MhButton>
        </>
      )}
    </form>
  );
};
