// Form controls of the quote form v2 (rebuild Phase 5): native inputs and selects in the design-system look
// (8 px radius, 48 px tall, control border, blue border and soft blue ring on focus), each with a visible
// label, an optional hint and its own error message wired up through aria-describedby.
import React from 'react';
import { useTranslation } from 'react-i18next';

export const controlClass = (invalid?: boolean) =>
  `block w-full min-h-[48px] rounded-[8px] border bg-white px-3 py-2.5 text-[16px] text-mh-graphite placeholder:text-mh-muted transition-[border-color,box-shadow] duration-150 focus:outline-none focus-visible:outline-none focus:ring-[3px] ${
    invalid ? 'border-mh-problem border-2 focus:ring-mh-problem/20' : 'border-mh-control hover:border-mh-slate focus:border-mh-teal focus:ring-mh-teal/30'
  } disabled:bg-mh-desk disabled:text-mh-muted`;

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
      <span aria-hidden="true" className="mt-[7px] inline-block h-2 w-2 shrink-0 rounded-full bg-mh-problem" />
      <span>{error}</span>
    </p>
  );
}

/** Small icon button with a text label for screen readers (44 px target). */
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
      className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-mh-rule-strong bg-white text-mh-slate transition-colors duration-150 hover:border-mh-teal hover:text-mh-teal"
    >
      {children}
    </button>
  );
}
