// The non-disclosure agreement beside the upload box of the quote form (roadmap WP 2.5, flag quote.nda): one line with
// a link, and a dialog in which the visitor enters name, company and e-mail, reads the approved text and ticks to
// accept. The server (/api/nda) stores the acceptance and mails the PDF copies.
//
// Rules
//   - Rendered only while the flag is on. The confidentiality sentence is a separate promise: only with
//     value.confidential_line (FACTS.md F-20). No deletion period is named anywhere (decision D-6).
//   - The accepted agreement lives in memory for this visit (page load): nothing new is kept in the browser. Every
//     request sent afterwards in the visit carries its id (ndaVisit.ts).
//   - One id per set of entries: a second click or a lost answer repeats the same acceptance and sends no second mail.
//   - The text comes from the server and is rendered as text only.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import TurnstileWidget, { type TurnstileWidgetHandle } from '@/components/security/TurnstileWidget';
import { useLanguage } from '@/contexts/LanguageContext';
import { useSiteFlag } from '@/lib/siteFlags';
import { fetchWithTurnstile } from '@/utils/turnstile';
import { cleanNdaEmail, cleanPartyText, isNdaAccepted, isNdaText, NDA_LIMITS, NDA_PATH, ndaParagraphs, type NdaText } from '../../../workers/shared/src/business/nda';
import { controlClass, describedBy, Field, FieldError } from './fields';
import { acceptedNda, setAcceptedNda, type VisitNda } from './ndaVisit';

export interface NdaParty {
  name: string;
  company: string;
  email: string;
}

type Errors = Partial<Record<keyof NdaParty | 'tick', string>>;

export default function NdaBox({ prefill, onAccepted }: { prefill: NdaParty; onAccepted?: (p: NdaParty) => void }) {
  const { t } = useTranslation();
  const flag = useSiteFlag('quote.nda');
  const [accepted, setAccepted] = useState<VisitNda | null>(acceptedNda);
  const [open, setOpen] = useState(false);
  if (!flag.on) return null;
  return (
    <div className="flex flex-col gap-1.5 text-[14px] leading-[1.6] text-mh-slate" data-testid="nda-box">
      {flag.value.confidential_line === true && <p className="m-0">{t('mh_nda_confidential', 'We treat your files as confidential.')}</p>}
      {accepted ? (
        <p className="m-0 font-semibold [overflow-wrap:anywhere]" role="status">
          {t('mh_nda_done', 'Agreement accepted (version {{version}}). We are sending a PDF copy to {{email}}. The request you send now will be linked to it.', { version: accepted.version, email: accepted.email })}
        </p>
      ) : (
        <p className="m-0">
          {t('mh_nda_line', 'Confidential parts? You can accept our non-disclosure agreement before you upload.')}{' '}
          <button type="button" className="mh-link inline-flex min-h-[44px] cursor-pointer items-center border-0 bg-transparent p-0 text-left" onClick={() => setOpen(true)}>
            {t('mh_nda_open', 'Request an NDA first')}
          </button>
        </p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="mh max-h-[84dvh] max-w-2xl overflow-y-auto bg-white p-5 md:p-7">
          {open && (
            <NdaForm
              prefill={prefill}
              onDone={(a, party) => {
                setAcceptedNda(a);
                setAccepted(a);
                setOpen(false);
                onAccepted?.(party);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function NdaForm({ prefill, onDone }: { prefill: NdaParty; onDone: (a: VisitNda, party: NdaParty) => void }) {
  const { t } = useTranslation();
  const { currentLanguage } = useLanguage();
  const id = useId();
  const checkVisitor = useSiteFlag('quote.turnstile_enforce').on;
  const turnstile = useRef<TurnstileWidgetHandle>(null);
  const attempt = useRef<{ key: string; id: string } | null>(null);
  const [text, setText] = useState<NdaText | null>(null);
  const [party, setParty] = useState<NdaParty>(prefill);
  const [ticked, setTicked] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const failed = t('mh_nda_failed', 'Your acceptance was not saved. Please try again later, or write to info@micronshub.eu.');

  const load = async () => {
    try {
      const res = await fetch(`${NDA_PATH}?lang=${encodeURIComponent(currentLanguage)}`, { headers: { Accept: 'application/json' }, credentials: 'omit' });
      const body: unknown = res.ok ? await res.json() : null;
      if (isNdaText(body)) setText(body);
      else setProblem(failed);
    } catch {
      setProblem(failed);
    }
  };
  // Once per opened dialog.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // React hands events of a portal to the form around it in the tree: this must not send the quote request.
    e.stopPropagation();
    if (!text || busy) return;
    const name = cleanPartyText(party.name, NDA_LIMITS.name);
    const company = cleanPartyText(party.company, NDA_LIMITS.company);
    const email = cleanNdaEmail(party.email);
    const next: Errors = {
      ...(name ? {} : { name: t('mh_nda_err_name', 'Enter your name, without links or special characters.') }),
      ...(company ? {} : { company: t('mh_nda_err_company', 'Enter your company, without links or special characters.') }),
      ...(email ? {} : { email: t('mh_q_err_email_format', 'Enter an e-mail address like name@company.com.') }),
      ...(ticked ? {} : { tick: t('mh_nda_err_tick', 'Tick the box to accept the agreement.') }),
    };
    setErrors(next);
    setProblem('');
    const first = (['name', 'company', 'email', 'tick'] as const).find((k) => next[k]);
    if (first || !name || !company || !email) {
      document.getElementById(`${id}-${first}`)?.focus();
      return;
    }
    const entries = { name, company, email, text_version: text.text_version };
    const key = JSON.stringify(entries);
    if (attempt.current?.key !== key) attempt.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const res = await fetchWithTurnstile(NDA_PATH, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ id: attempt.current.id, ...entries, accepted: true }),
      }, checkVisitor ? async () => (await turnstile.current?.getToken()) ?? null : undefined);
      const body: unknown = await res.json().catch(() => null);
      if (res.ok && isNdaAccepted(body)) {
        onDone({ id: body.id, version: body.text_version, email }, { name, company, email });
        return;
      }
      if (res.status === 409) {
        attempt.current = null;
        setTicked(false);
        setText(null);
        setProblem(t('mh_nda_changed', 'The agreement has changed. Please read the new text and tick the box again.'));
        await load();
      } else setProblem(failed);
    } catch {
      setProblem(failed);
    } finally {
      turnstile.current?.reset();
      setBusy(false);
    }
  };

  const input = (field: keyof NdaParty, label: string, extra: { type: string; autoComplete: string; maxLength: number }) => (
    <Field id={`${id}-${field}`} label={label} required error={errors[field]}>
      <input
        id={`${id}-${field}`}
        {...extra}
        value={party[field]}
        onChange={(e) => {
          setParty((p) => ({ ...p, [field]: e.target.value }));
          setErrors((x) => ({ ...x, [field]: undefined }));
        }}
        aria-required
        aria-invalid={!!errors[field]}
        aria-describedby={describedBy(`${id}-${field}`, undefined, errors[field])}
        className={controlClass(!!errors[field])}
      />
    </Field>
  );

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-4">
      <DialogHeader className="pr-8 text-left">
        <DialogTitle className="mh-h3">{t('mh_nda_title', 'Non-disclosure agreement')}</DialogTitle>
        <DialogDescription className="text-[15px] leading-[1.55] text-mh-slate">
          {t('mh_nda_intro', 'Enter your details, read the agreement and tick the box. We send you a PDF copy by e-mail.')}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 md:grid-cols-2">
        {input('name', t('mh_q_name', 'Name'), { type: 'text', autoComplete: 'name', maxLength: NDA_LIMITS.name })}
        {input('company', t('mh_q_company', 'Company'), { type: 'text', autoComplete: 'organization', maxLength: NDA_LIMITS.company })}
      </div>
      {input('email', t('mh_q_email', 'Work e-mail'), { type: 'email', autoComplete: 'email', maxLength: NDA_LIMITS.email })}
      {text ? (
        <>
          <div>
            {text.language !== currentLanguage && <p className="m-0 mb-2 text-[14px] text-mh-muted">{t('mh_nda_english', 'The agreement is available in English.')}</p>}
            <div lang={text.language} tabIndex={0} role="region" aria-label={text.title} className="max-h-[38vh] overflow-y-auto rounded-[8px] border border-mh-rule bg-mh-paper p-4 text-[14px] leading-[1.6] text-mh-graphite [overflow-wrap:anywhere]">
              <h3 className="m-0 mb-2 text-[16px] font-bold">{text.title}</h3>
              {ndaParagraphs(text.body).map((p, i) => (p.heading
                ? <h4 key={i} className="m-0 mb-1 mt-3 text-[14px] font-bold">{p.text}</h4>
                : <p key={i} className="m-0 mb-2 whitespace-pre-line">{p.text}</p>))}
            </div>
          </div>
          <div>
            <label htmlFor={`${id}-tick`} className="flex min-h-[44px] cursor-pointer items-start gap-3 text-[15px] leading-[1.5] text-mh-graphite">
              <input
                id={`${id}-tick`}
                type="checkbox"
                checked={ticked}
                onChange={(e) => {
                  setTicked(e.target.checked);
                  setErrors((x) => ({ ...x, tick: undefined }));
                }}
                aria-invalid={!!errors.tick}
                aria-describedby={describedBy(`${id}-tick`, undefined, errors.tick)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#0369A1]"
              />
              <span lang={text.language}>{text.accept_label}</span>
            </label>
            <FieldError id={`${id}-tick`} error={errors.tick} />
          </div>
        </>
      ) : !problem && <p className="m-0 text-[14px] text-mh-muted" role="status">{t('mh_nda_loading', 'Loading the agreement…')}</p>}
      {checkVisitor && <TurnstileWidget ref={turnstile} action="quote" />}
      {problem && <p role="alert" className="m-0 text-[14px] font-semibold text-mh-problem">{problem}</p>}
      <button type="submit" disabled={!text || busy} aria-busy={busy} className="mh-btn mh-btn-action self-start disabled:cursor-not-allowed disabled:opacity-60">
        {t('mh_nda_accept', 'Accept the agreement')}
      </button>
    </form>
  );
}
