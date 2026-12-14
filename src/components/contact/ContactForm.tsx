import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import TurnstileWidget, { type TurnstileWidgetHandle } from '@/components/security/TurnstileWidget';
import { fetchWithTurnstile } from '@/utils/turnstile';
import { MhButton } from '@/design';
import { legalPath } from '../../../middleware/legal';

// Contact form (rebuild Phase 4, mockup Contact.dc.html): four fields (name, e-mail, message, optional file).
// Submission path unchanged: POST /api/emails with action "email" through fetchWithTurnstile, so the gate keeps
// its JSON / field-length / e-mail rules, the Turnstile check and the per-IP and per-recipient rate limits
// (workers/site/src/auth/gate.ts, body.ts). The endpoint takes text fields only (no attachments): the chosen
// file's name and size go into the message, and the person is asked to reply to the confirmation e-mail with
// the file attached. No reply-time promise (FACTS F-13, unconfirmed).

interface FormState {
  name: string;
  email: string;
  message: string;
  website: string;
}

const EMPTY: FormState = { name: '', email: '', message: '', website: '' };

const MIN_MESSAGE = 20;
/** The gate caps `message` at 5,000 characters; the file note needs room. */
const MAX_MESSAGE = 4800;
const MAILTO = 'info@micronshub.eu';
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function messageWithFile(message: string, file: { name: string; size: number } | null): string {
  if (!file) return message;
  return `${message}\n\n[File chosen on the contact form, to follow by e-mail: ${file.name.slice(0, 120)} (${formatSize(file.size)})]`;
}

function buildMailto(state: FormState, file: File | null): string {
  const subject = `Inquiry — ${state.name || 'New inquiry'}`;
  const body = [`Name: ${state.name}`, `Email: ${state.email}`, '', messageWithFile(state.message, file)].join('\n');
  return `mailto:${MAILTO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

type FieldErrors = Partial<Record<'name' | 'email' | 'message', string>>;

const inputCls =
  'block w-full min-h-[48px] px-3 py-2.5 rounded-[4px] border border-mh-control bg-white text-[17px] text-mh-graphite ' +
  'focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mh-teal aria-[invalid=true]:border-[#C0362C]';

const ContactForm: React.FC = () => {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'en').split('-')[0];
  const [state, setState] = useState<FormState>(EMPTY);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [sentFile, setSentFile] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const turnstileRef = useRef<TurnstileWidgetHandle>(null);

  // One contact form per page: plain ids (the form tests address the fields by id).
  const id = (k: string) => k;

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setState((p) => ({ ...p, [name]: value }));
    if (errors[name as keyof FieldErrors]) setErrors((p) => ({ ...p, [name]: undefined }));
  };

  const validate = (): FieldErrors => {
    const next: FieldErrors = {};
    if (!state.name.trim()) next.name = t('mh_contact_error_name', 'Please enter your name.') as string;
    if (!EMAIL_RE.test(state.email.trim())) next.email = t('mh_contact_error_email', 'Please enter a valid e-mail address.') as string;
    if (state.message.trim().length < MIN_MESSAGE) {
      next.message = t('mh_contact_error_message', 'Please write at least {{min}} characters.', { min: MIN_MESSAGE }) as string;
    }
    return next;
  };

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    // Honeypot: bots often fill every field. Real users never touch this one.
    if (state.website.trim() !== '') {
      setSuccess(true);
      setState(EMPTY);
      return;
    }

    const found = validate();
    setErrors(found);
    const firstBad = (['name', 'email', 'message'] as const).find((k) => found[k]);
    if (firstBad) {
      document.getElementById(id(firstBad))?.focus();
      return;
    }

    setError(null);
    setSubmitting(true);
    const widget = turnstileRef.current;

    try {
      // The Turnstile token (when there is one) is read right before the request.
      const res = await fetchWithTurnstile(
        '/api/emails',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: state.name.trim(),
            email: state.email.trim(),
            message: messageWithFile(state.message, file),
            action: 'email',
            // The auto-reply is written in the page language (api/emails.js, rebuild step i18n-emails).
            language: lang,
          }),
        },
        widget ? () => widget.getToken() : undefined,
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      setSentFile(file ? file.name : null);
      setSuccess(true);
      setState(EMPTY);
      setFile(null);
      try {
        (window as unknown as { gtag?: (...a: unknown[]) => void }).gtag?.('event', 'contact_form_submit_success');
      } catch {
        /* analytics optional */
      }
    } catch {
      // Fall back to the visitor's mail program so the message still reaches us.
      setError(t('mh_contact_error_send', 'The message could not be sent. Your e-mail program opens with the message so you can send it directly.') as string);
      if (typeof window !== 'undefined') window.location.href = buildMailto(state, file);
    } finally {
      widget?.reset();
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div role="status" className="border-t-[1.5px] border-mh-graphite pt-6">
        <p className="mh-status m-0 font-semibold" style={{ ['--mh-status' as string]: '#2F7D4F' } as React.CSSProperties}>
          {t('mh_contact_success_title', 'Message sent')}
        </p>
        <p className="m-0 mt-3 text-[17px] leading-[28px]">{t('mh_contact_success_text', 'Thank you. Your message has reached us, and we answer by e-mail.')}</p>
        {sentFile && (
          <p className="m-0 mt-3 text-[17px] leading-[28px]">
            {t('mh_contact_file_followup', 'Please reply to the confirmation e-mail and attach {{name}}.', { name: sentFile })}
          </p>
        )}
        <button type="button" onClick={() => { setSuccess(false); setSentFile(null); }} className="mh-link mt-6 bg-transparent border-0 p-0 cursor-pointer text-[16px]">
          {t('mh_contact_send_another', 'Send another message')}
        </button>
      </div>
    );
  }

  const label = 'block font-semibold text-[16px] mb-1.5';
  const errorText = (k: keyof FieldErrors) => errors[k] && (
    <p id={id(`${k}-error`)} className="m-0 mt-1.5 mh-small text-[#C0362C]">{errors[k]}</p>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="relative grid gap-6">
      {error && (
        <p role="alert" className="mh-status m-0" style={{ ['--mh-status' as string]: '#C0362C' } as React.CSSProperties}>{error}</p>
      )}

      {/* Honeypot: off-screen, hidden from assistive technology, skipped by the keyboard. */}
      <div aria-hidden="true" className="absolute left-[-9999px] top-[-9999px]">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" value={state.website} onChange={onChange} />
        </label>
      </div>

      <div>
        <label htmlFor={id('name')} className={label}>{t('contact_form_name', 'Full name')}</label>
        <input id={id('name')} name="name" type="text" autoComplete="name" required maxLength={200}
          value={state.name} onChange={onChange} className={inputCls}
          aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? id('name-error') : undefined} />
        {errorText('name')}
      </div>

      <div>
        <label htmlFor={id('email')} className={label}>{t('contact_form_email', 'Email')}</label>
        <input id={id('email')} name="email" type="email" autoComplete="email" required maxLength={254}
          value={state.email} onChange={onChange} className={inputCls}
          aria-invalid={errors.email ? true : undefined} aria-describedby={errors.email ? id('email-error') : undefined} />
        {errorText('email')}
      </div>

      <div>
        <label htmlFor={id('message')} className={label}>{t('contact_form_message', 'Message')}</label>
        <textarea id={id('message')} name="message" required minLength={MIN_MESSAGE} maxLength={MAX_MESSAGE} rows={6}
          value={state.message} onChange={onChange} className={`${inputCls} resize-y`}
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={errors.message ? id('message-error') : undefined} />
        {errorText('message')}
      </div>

      <div>
        <label htmlFor={id('file')} className={label}>{t('mh_contact_file', 'Attach a file (optional)')}</label>
        <input id={id('file')} name="file" type="file" aria-describedby={id('file-hint')}
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="block w-full text-[16px] file:mr-4 file:min-h-[40px] file:px-4 file:rounded-[4px] file:border-[1.5px] file:border-solid file:border-mh-graphite file:bg-white file:font-semibold file:text-mh-graphite file:cursor-pointer hover:file:bg-mh-desk focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mh-teal" />
        <p id={id('file-hint')} className="m-0 mt-1.5 mh-small mh-muted">
          {t('mh_contact_file_hint', 'Drawings, photos or models. After sending, reply to our confirmation e-mail with the file attached.')}
        </p>
      </div>

      <TurnstileWidget ref={turnstileRef} action="contact" />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <MhButton type="submit" variant="outline" disabled={submitting}>
          {submitting ? t('mh_contact_sending', 'Sending…') : t('contact_form_submit', 'Send message')}
        </MhButton>
        <p className="m-0 mh-small mh-muted">
          {t('mh_contact_privacy', 'We use these details only to answer your message.')}{' '}
          <a href={legalPath(lang, 'privacy-policy')} className="mh-link font-normal">{t('mh_footer_privacy', 'Privacy policy')}</a>
        </p>
      </div>
    </form>
  );
};

export default ContactForm;
