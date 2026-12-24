// What the intake read of a mail, field by field with its confidence, and the drawing beside it (roadmap WP 2.2).
//
// Rules
//   - Every value comes from an outside person: rendered as text, never as HTML or as a link.
//   - A field below LOW_CONFIDENCE says "check".
//   - DrawingPreview shows PDF, PNG and JPEG only. The type of the picture or document is set here from the kind the
//     server found in the bytes, never taken from the mail, so a disguised HTML or SVG file is not run.
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { pill } from '@/components/dashboard/orders/opsStyles';
import type { InboundAttachment } from '@/types/agent';
import { describeAgentError, type AgentApiClient } from '@/utils/agentApi';

export const LOW_CONFIDENCE = 0.7;

export interface Field {
  value: string | number | null;
  confidence: number;
}

export function asField(x: unknown): Field | null {
  if (!x || typeof x !== 'object' || !('value' in x) || !('confidence' in x)) return null;
  const { value, confidence } = x as { value: unknown; confidence: unknown };
  const c = Number(confidence);
  return { value: typeof value === 'string' || typeof value === 'number' ? value : null, confidence: Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0 };
}

export function FieldValue({ field, unit = '' }: { field: Field | null; unit?: string }) {
  if (!field || field.value === null || field.value === '') return <span className="text-mh-muted">not found</span>;
  const low = field.confidence < LOW_CONFIDENCE;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="text-mh-graphite [overflow-wrap:anywhere]">{`${field.value}${unit}`}</span>
      <Badge className={`${pill(low ? 'red' : 'slate')} font-mono`}>{`${Math.round(field.confidence * 100)}%${low ? ' check' : ''}`}</Badge>
    </span>
  );
}

const REQUEST_FIELDS: ReadonlyArray<[string, string]> = [
  ['company', 'Company'],
  ['contact_first_name', 'First name'],
  ['contact_last_name', 'Last name'],
  ['contact_email', 'E-mail'],
  ['phone', 'Phone'],
  ['vat_id', 'VAT number'],
  ['country', 'Country'],
  ['deadline', 'Deadline'],
];

export const PART_FIELDS: ReadonlyArray<[string, string, string]> = [
  ['quantity', 'Quantity', ''],
  ['material', 'Material', ''],
  ['thickness_mm', 'Thickness', ' mm'],
  ['finish', 'Finish', ''],
  ['tolerance', 'Tolerance', ''],
];

type Raw = Record<string, unknown>;

/** True when a stored result is the reading of an RFQ mail (other routes store other shapes). */
export function isReading(parsed: Raw): boolean {
  return Array.isArray(parsed.parts) && asField(parsed.company) !== null;
}

const DL = 'grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm';

export function ReadingTable({ parsed }: { parsed: Raw }) {
  const parts = parsed.parts as Raw[];
  return (
    <div className="space-y-3" data-testid="reading">
      <dl className={`${DL} rounded-[10px] border border-mh-rule bg-white p-3`}>
        {REQUEST_FIELDS.map(([key, label]) => (
          <div key={key} className="contents">
            <dt className="text-mh-muted">{label}</dt>
            <dd><FieldValue field={asField(parsed[key])} /></dd>
          </div>
        ))}
        {typeof parsed.language === 'string' && (
          <div className="contents">
            <dt className="text-mh-muted">Language</dt>
            <dd className="text-mh-graphite">{parsed.language}</dd>
          </div>
        )}
      </dl>
      {parts.map((p, i) => (
        <div key={i} className="rounded-[10px] border border-mh-rule bg-white p-3">
          <h4 className="mb-1.5 text-sm font-bold text-mh-graphite [overflow-wrap:anywhere]">{`Part ${i + 1}${typeof p?.name === 'string' && p.name ? `: ${p.name}` : ''}`}</h4>
          <dl className={DL}>
            {PART_FIELDS.map(([key, label, unit]) => (
              <div key={key} className="contents">
                <dt className="text-mh-muted">{label}</dt>
                <dd><FieldValue field={asField(p?.[key])} unit={unit} /></dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      {typeof parsed.notes === 'string' && parsed.notes && <p className="text-sm text-mh-slate [overflow-wrap:anywhere]">{`Note of the agent: ${parsed.notes}`}</p>}
    </div>
  );
}

/** The type a preview may have, or null when the file is only offered as a download. */
export function previewType(a: Pick<InboundAttachment, 'kind' | 'filename'>): 'application/pdf' | 'image/png' | 'image/jpeg' | null {
  if (a.kind === 'pdf') return 'application/pdf';
  if (a.kind !== 'image') return null;
  return /\.png$/i.test(a.filename) ? 'image/png' : 'image/jpeg';
}

export function DrawingPreview({ attachment, api, onClose }: { attachment: InboundAttachment; api: AgentApiClient | null; onClose: () => void }) {
  const type = previewType(attachment);
  const key = attachment.r2_key;
  const [href, setHref] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setHref(null);
    setError(null);
    if (!api || !type) return;
    let revoke: (() => void) | null = null;
    let gone = false;
    api.previewFile(key, type).then(
      (p) => {
        if (gone) return p.revoke();
        revoke = p.revoke;
        setHref(p.href);
      },
      (e) => {
        if (!gone) setError(describeAgentError(e).title);
      },
    );
    return () => {
      gone = true;
      revoke?.();
    };
  }, [api, key, type]);
  return (
    <div className="space-y-2" data-testid="drawing-preview">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 font-mono text-[13px] text-mh-graphite [overflow-wrap:anywhere]">{attachment.filename}</h3>
        <div className="flex gap-2">
          {href && (
            <Button asChild size="sm" variant="outline" className="h-11 sm:h-9">
              <a href={href} target="_blank" rel="noopener noreferrer">Open in a new tab</a>
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-11 sm:h-9" onClick={onClose}>Close</Button>
        </div>
      </div>
      {!type && <p className="text-sm text-mh-muted">No preview for this file type. Download it below.</p>}
      {error && <p className="text-sm text-[#B91C1C]">{error}</p>}
      {type && !href && !error && <Skeleton className="h-60 w-full" />}
      {href && type === 'application/pdf' && <iframe title="Drawing" src={href} className="h-[60vh] w-full rounded-[10px] border border-mh-rule bg-white lg:h-[75vh]" />}
      {href && type !== 'application/pdf' && <img src={href} alt="Drawing from the e-mail" className="max-h-[75vh] w-full rounded-[10px] border border-mh-rule bg-white object-contain" />}
    </div>
  );
}
