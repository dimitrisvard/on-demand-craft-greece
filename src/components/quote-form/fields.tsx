// Form controls of the quote form v2 (rebuild Phase 5): native inputs and selects in the design-system look
// (4 px radius, 48 px tall, #8A9498 border, teal focus from the global :focus-visible rule), each with a visible
// label, an optional hint and its own error message wired up through aria-describedby.
import React from 'react';
import { useTranslation } from 'react-i18next';

export const controlClass = (invalid?: boolean) =>
  `block w-full min-h-[48px] rounded-[4px] border bg-white px-3 py-2.5 text-[16px] text-mh-graphite placeholder:text-mh-muted ${
    invalid ? 'border-mh-problem border-2' : 'border-mh-control'
  } disabled:bg-[#F3F6F6] disabled:text-mh-muted`;

/** aria-describedby for a control with an optional hint and error. */
export function describedBy(id: string, hint?: React.ReactNode, error?: string): string | undefined {
  const ids = [hint ? `${id}-hint` : '', error ? `${id}-error` : ''].filter(Boolean);
  return ids.length ? ids.join(' ') : undefined;
}

interface FieldProps {
  id: string;
  label: React.ReactNode;
  required?: boolean;
  optional?: boolean;
  hint?: React.ReactNode;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

/** Label above the control, hint and error below. The required mark is text, not colour alone. */
export function Field({ id, label, required, optional, hint, error, className = '', children }: FieldProps) {
  const { t } = useTranslation();
  return (
    <div className={`flex flex-col gap-1.5 min-w-0 ${className}`}>
      <label htmlFor={id} className="text-[14px] font-semibold leading-[1.4] text-mh-graphite">
        {label}
        {required ? <span className="text-mh-muted font-normal"> ({t('mh_q_required', 'required')})</span> : null}
        {optional ? <span className="text-mh-muted font-normal"> ({t('mh_q_optional', 'optional')})</span> : null}
      </label>
      {children}
      {hint ? <p id={`${id}-hint`} className="m-0 text-[14px] leading-[1.5] text-mh-muted">{hint}</p> : null}
      <FieldError id={id} error={error} />
    </div>
  );
}

export function FieldError({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} className="m-0 flex items-start gap-2 text-[14px] font-semibold leading-[1.5] text-mh-problem">
      <span aria-hidden="true" className="mt-[6px] inline-block h-[9px] w-[9px] shrink-0 bg-mh-problem" />
      <span>{error}</span>
    </p>
  );
}

/** Small square icon button with a text label for screen readers (44 px target). */
export function IconButton({ label, onClick, children, expanded, controls }: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  expanded?: boolean;
  controls?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      aria-expanded={expanded}
      aria-controls={controls}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] border border-mh-control bg-white text-mh-graphite hover:bg-mh-desk"
    >
      {children}
    </button>
  );
}
