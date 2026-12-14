import { useCallback, useEffect, useState } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { Loader2, RefreshCw } from 'lucide-react';

import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { supabase } from '@/integrations/supabase/client';
import type { PartFileRef, XometryOfferRow, XometryOfferStatus } from '@/types/xometry';

// Redesign table look: #F8FAFC uppercase header, 44px hairline rows with hover. The ! utilities override the global
// !important table rules of src/styles/blog-content.css (boxed cells, striping) for this table only.
const DASH_TABLE = "!m-0 !text-sm [&_th]:min-w-0 [&_td]:min-w-0 [&_th]:!h-9 [&_th]:!border-0 [&_th]:!border-b [&_th]:!border-solid [&_th]:!border-mh-rule [&_th]:!bg-mh-paper [&_th]:!px-4 [&_th]:!py-0 [&_th]:!align-middle [&_th]:!text-[11.5px] [&_th]:!font-bold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:!text-mh-muted [&_td]:!border-0 [&_td]:!border-b [&_td]:!border-solid [&_td]:!border-mh-rule [&_td]:!px-4 [&_td]:!py-2.5 [&_td]:!align-middle [&_td]:text-mh-slate [&_tr:nth-child(n)]:!bg-white [&_tbody_tr:nth-child(n):hover]:!bg-mh-paper [&_tbody_tr:last-child_td]:!border-b-0";

// Review page for the xometry-bot counteroffer queue (see xometry-bot/README.md).
// All data flows through the xometry-review edge function: the xometry_offers
// table is RLS-locked against the anon key, and the Hetzner review API token
// never reaches the browser. Nothing is sent to Xometry without the Submit
// click below — the bot itself stops at status `ready`.

async function invokeReview<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('xometry-review', { body });
  if (error) {
    let detail = error.message;
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = (await error.context.json()) as { detail?: unknown };
        if (typeof payload?.detail === 'string') detail = payload.detail;
        else if (payload?.detail != null) detail = JSON.stringify(payload.detail);
      } catch {
        // keep the generic message
      }
    }
    throw new Error(detail);
  }
  return data as T;
}

interface RowEdit {
  price: string;
  leadtime: string;
}

const STATUS_STYLES: Record<XometryOfferStatus, string> = {
  new: 'bg-mh-desk text-mh-slate',
  priced: 'bg-mh-tint text-mh-teal',
  ready: 'bg-[#ECFDF5] text-mh-ok',
  needs_manual: 'bg-[#FFFBEB] text-[#92400E]',
  needs_review: 'bg-[#FFFBEB] text-[#92400E]',
  excluded_secondary_ops: 'bg-mh-desk text-[#64748B]',
  submitting: 'bg-[#F5F3FF] text-[#5B21B6]',
  submitted: 'bg-[#ECFDF5] text-mh-ok',
  skipped: 'bg-mh-desk text-[#64748B]',
  error: 'bg-[#FEF2F2] text-mh-problem',
};

// Anything not terminal/transient/excluded can be counter-offered. Unpriced rows
// (`new`, `needs_manual`) require the operator to type a price — the edge function's
// guard still enforces the cost and counteroffer floors before anything is sent.
const SUBMITTABLE: ReadonlySet<XometryOfferStatus> = new Set([
  'new',
  'priced',
  'ready',
  'needs_review',
  'needs_manual',
]);
const TERMINAL: ReadonlySet<XometryOfferStatus> = new Set(['submitted', 'skipped']);

function eur(n: number | null): string {
  return n == null ? '—' : `${n.toFixed(2)} €`;
}

// Default lead-time hint for rows the scanner never priced: today + 21 calendar
// days clears the "today + 10 business days" floor comfortably. The operator can
// always change it; the guard re-checks on submit.
function defaultLeadtime(): string {
  const d = new Date();
  d.setDate(d.getDate() + 21);
  return d.toISOString().slice(0, 10);
}

const XometryQueuePage = () => {
  const [rows, setRows] = useState<XometryOfferRow[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setRefreshing(true);
    setLoadError('');
    try {
      setRows(await invokeReview<XometryOfferRow[]>({ action: 'pending' }));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <PersistentDashboardLayout>
      <div className="mx-auto max-w-screen-2xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-[-0.02em] text-mh-graphite">Xometry counteroffer queue</h1>
            <p className="mt-1 max-w-3xl text-mh-muted">
              Sorted by expiry. Suggested price = max(buyer × 0.80, cost × 1.15); lead time ≥
              today + 10 business days. Nothing is sent to Xometry without the Submit click.
            </p>
          </div>
          <button
            type="button"
            className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-mh-rule-strong bg-white px-3.5 text-sm font-bold text-mh-graphite transition-colors hover:border-mh-graphite disabled:opacity-40"
            disabled={refreshing}
            onClick={() => void load()}
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
        {loadError ? (
          <div className="mt-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-sm text-mh-problem">
            {loadError}
          </div>
        ) : null}
        {rows === null && !loadError ? (
          <div className="mt-12 flex justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-mh-teal" aria-hidden="true" />
          </div>
        ) : (
          <div className="mt-4 overflow-hidden rounded-[10px] border border-mh-rule bg-white">
            <OfferTable rows={rows ?? []} setRows={setRows} />
          </div>
        )}
      </div>
    </PersistentDashboardLayout>
  );
};

function OfferTable({
  rows,
  setRows,
}: {
  rows: XometryOfferRow[];
  setRows: React.Dispatch<React.SetStateAction<XometryOfferRow[] | null>>;
}) {
  const [edits, setEdits] = useState<Record<string, RowEdit>>({});
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const editFor = (row: XometryOfferRow): RowEdit =>
    edits[row.code] ?? {
      price: row.suggested_price != null ? String(row.suggested_price) : '',
      leadtime: row.suggested_leadtime ?? defaultLeadtime(),
    };

  const setEdit = (code: string, patch: Partial<RowEdit>, row: XometryOfferRow) =>
    setEdits((e) => ({ ...e, [code]: { ...editFor(row), ...e[code], ...patch } }));

  async function act(row: XometryOfferRow, action: 'submit' | 'skip') {
    const edit = editFor(row);
    if (action === 'submit') {
      if (edit.price === '' || edit.leadtime === '') {
        setErrors((e) => ({ ...e, [row.code]: 'Enter a price and lead time before submitting.' }));
        return;
      }
      const confirmed = window.confirm(
        `Send counteroffer for ${row.code}: ${edit.price} €, lead time ${edit.leadtime}?\n` +
          'This places a real counteroffer on Xometry.',
      );
      if (!confirmed) return;
    }
    setBusyCode(row.code);
    setErrors((e) => ({ ...e, [row.code]: '' }));
    try {
      // accept_review_row widens the server-side claim to non-`ready` rows (manual
      // pricing of new/needs_review/needs_manual). The guard still applies.
      const payload =
        action === 'submit'
          ? {
              action,
              code: row.code,
              price: edit.price === '' ? null : Number(edit.price),
              leadtime: edit.leadtime === '' ? null : edit.leadtime,
              accept_review_row: row.status !== 'ready',
            }
          : { action, code: row.code };
      await invokeReview(payload);
      const next: XometryOfferStatus = action === 'submit' ? 'submitted' : 'skipped';
      setRows((rs) =>
        (rs ?? []).map((r) => (r.code === row.code ? { ...r, status: next } : r)),
      );
    } catch (err) {
      setErrors((e) => ({ ...e, [row.code]: err instanceof Error ? err.message : String(err) }));
    } finally {
      setBusyCode(null);
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className={`w-full border-collapse ${DASH_TABLE}`}>
        <thead>
          <tr className="text-left">
            <th>PO</th>
            <th>Process / Material</th>
            <th className="!text-right">Qty</th>
            <th className="!text-right">Partner cost</th>
            <th className="!text-right">Buyer price</th>
            <th>Suggested €</th>
            <th>Lead time</th>
            <th>Expires</th>
            <th>Status / flags</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const edit = editFor(row);
            const busy = busyCode === row.code;
            const open = openCode === row.code;
            return (
              <OfferRow
                key={row.code}
                row={row}
                edit={edit}
                busy={busy}
                open={open}
                error={errors[row.code] ?? ''}
                onToggle={() => setOpenCode(open ? null : row.code)}
                onEdit={(patch) => setEdit(row.code, patch, row)}
                onAct={(action) => void act(row, action)}
              />
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={10} className="!py-10 text-center !text-mh-muted">
                Queue is empty. Offers appear after the scanner runs — trigger the{' '}
                <span className="font-mono">xometry-scan</span> GitHub Action (or wait for its
                schedule). See xometry-bot/README.md.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function OfferRow({
  row,
  edit,
  busy,
  open,
  error,
  onToggle,
  onEdit,
  onAct,
}: {
  row: XometryOfferRow;
  edit: RowEdit;
  busy: boolean;
  open: boolean;
  error: string;
  onToggle: () => void;
  onEdit: (patch: Partial<RowEdit>) => void;
  onAct: (action: 'submit' | 'skip') => void;
}) {
  const submittable = SUBMITTABLE.has(row.status);
  const terminal = TERMINAL.has(row.status);
  return (
    <>
      <tr className={`${terminal ? 'opacity-50' : ''}`}>
        <td className="font-mono">
          <button className="font-semibold text-mh-teal underline decoration-dotted underline-offset-2 hover:text-[#075985]" onClick={onToggle} type="button">
            {row.code}
          </button>
          {row.is_urgent ? (
            <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-[#FEF2F2] px-2 py-0.5 font-sans text-xs font-bold text-mh-problem before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-['']">urgent</span>
          ) : null}
        </td>
        <td>
          <div className="font-semibold text-mh-graphite">{row.process_type ?? '—'}</div>
          <div className="text-xs text-mh-muted">{row.material ?? ''}</div>
        </td>
        <td className="!text-right font-mono tabular-nums">{row.quantity ?? '—'}</td>
        <td className="!text-right font-mono tabular-nums">{eur(row.partner_cost)}</td>
        <td className="!text-right font-mono tabular-nums">
          {eur(row.buyer_price)}
          {row.buyer_quote_id ? (
            <a
              className="ml-1 block text-xs text-mh-teal underline"
              href={`https://get.xometry.eu/quotes/${row.buyer_quote_id}`}
              target="_blank"
              rel="noreferrer"
            >
              {row.buyer_quote_id}
            </a>
          ) : null}
        </td>
        <td>
          <input
            className="h-9 w-24 rounded-lg border border-mh-control bg-white px-2 font-mono text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mh-teal disabled:bg-mh-paper"
            type="number"
            step="0.01"
            value={edit.price}
            disabled={terminal || busy}
            onChange={(e) => onEdit({ price: e.target.value })}
          />
        </td>
        <td>
          <input
            className="h-9 rounded-lg border border-mh-control bg-white px-2 font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mh-teal disabled:bg-mh-paper"
            type="date"
            value={edit.leadtime}
            disabled={terminal || busy}
            onChange={(e) => onEdit({ leadtime: e.target.value })}
          />
        </td>
        <td className="font-mono text-xs">
          {row.publication_end ? new Date(row.publication_end).toLocaleString() : '—'}
        </td>
        <td>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${STATUS_STYLES[row.status]}`}>
            {row.status}
          </span>
          {row.excluded_reason ? (
            <div className="mt-1 text-xs text-mh-muted">excluded: {row.excluded_reason}</div>
          ) : null}
          <div className="mt-1 flex max-w-56 flex-wrap gap-1">
            {(row.flags ?? []).map((f) => (
              <span key={f} className="rounded-md bg-mh-desk px-1.5 py-0.5 font-mono text-[11px] text-mh-slate">
                {f}
              </span>
            ))}
          </div>
        </td>
        <td className="whitespace-nowrap">
          <button
            type="button"
            className="min-h-[36px] rounded-lg bg-mh-teal px-3 text-xs font-bold text-white transition-colors hover:bg-[#075985] disabled:opacity-40"
            disabled={!submittable || busy}
            onClick={() => onAct('submit')}
          >
            {busy ? '…' : row.status === 'ready' ? 'Submit' : 'Submit (override)'}
          </button>
          <button
            type="button"
            className="ml-1.5 min-h-[36px] rounded-lg border border-mh-rule-strong bg-white px-3 text-xs font-bold text-mh-graphite transition-colors hover:border-mh-graphite disabled:opacity-40"
            disabled={terminal || busy}
            onClick={() => onAct('skip')}
          >
            Skip
          </button>
          {error ? <div className="mt-1 max-w-48 text-xs text-mh-problem">{error}</div> : null}
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={10} className="!bg-mh-paper !px-4 !py-4">
            <div className="grid gap-3 md:grid-cols-2">
              <PartViewer files={row.part_files ?? []} localPaths={row.local_files ?? []} />
              <div className="text-sm">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-[10px] border border-mh-rule bg-white p-3">
                  <dt className="font-semibold text-mh-muted">Dimensions</dt>
                  <dd className="font-mono text-mh-graphite">{row.dimensions ?? '—'}</dd>
                  <dt className="font-semibold text-mh-muted">Tolerance</dt>
                  <dd className="font-mono text-mh-graphite">{row.tolerance ?? '—'}</dd>
                  <dt className="font-semibold text-mh-muted">Roughness</dt>
                  <dd className="font-mono text-mh-graphite">{row.roughness ?? '—'}</dd>
                  <dt className="font-semibold text-mh-muted">Finish</dt>
                  <dd className="font-mono text-mh-graphite">{row.finish || 'none'}</dd>
                  <dt className="font-semibold text-mh-muted">Threads</dt>
                  <dd className="font-mono text-mh-graphite">
                    {row.threads_present == null ? '—' : row.threads_present ? 'yes' : 'no'}
                  </dd>
                  <dt className="font-semibold text-mh-muted">Inspection</dt>
                  <dd className="font-mono text-mh-graphite">{row.inspection_needed ? 'measurement protocol required' : 'no'}</dd>
                  <dt className="font-semibold text-mh-muted">Xometry lead</dt>
                  <dd className="font-mono text-mh-graphite">{row.xo_leadtime ?? '—'}</dd>
                  <dt className="font-semibold text-mh-muted">Counter floor</dt>
                  <dd className="font-mono text-mh-graphite">{eur(row.allow_counter_from)}</dd>
                </dl>
                {row.production_remark ? (
                  <p className="mt-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-2.5 text-xs text-[#92400E]">
                    {row.production_remark}
                  </p>
                ) : null}
                <p className="mt-2 text-xs">
                  <a
                    className="text-mh-teal underline"
                    href={`https://partner.xometry.eu/offers/${row.offer_id}?gsh=true&source=jobs`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    open on partner portal
                  </a>
                </p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {(row.tags ?? []).map((t) => (
                    <span key={t} className="rounded-full bg-mh-desk px-2 py-0.5 text-xs font-semibold text-mh-slate">
                      {t}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}

/**
 * Placeholder slot for the STEP→GLB Three.js viewer (§2 of the build spec) —
 * src/components/ThreeDViewerModal.tsx is the swap-in candidate. `files[].downloadUrl`
 * are Xometry-hosted CAD/drawing links, `localPaths` are the worker's copies.
 */
function PartViewer({ files, localPaths }: { files: PartFileRef[]; localPaths: string[] }) {
  return (
    <div className="rounded-[10px] border border-dashed border-mh-rule-strong bg-white p-3 text-sm">
      <p className="font-medium text-mh-slate">
        Part files{' '}
        <span className="font-normal text-[#64748B]">
          (TODO: mount the Microns Hub STEP viewer here)
        </span>
      </p>
      <ul className="mt-2 list-inside list-disc text-mh-slate">
        {files.map((f) => (
          <li key={f.name}>
            {f.downloadUrl ? (
              <a
                className="text-mh-teal underline"
                href={f.downloadUrl}
                target="_blank"
                rel="noreferrer"
              >
                {f.name}
              </a>
            ) : (
              f.name
            )}
          </li>
        ))}
        {files.length === 0 && <li>no files on this offer</li>}
      </ul>
      {localPaths.length > 0 && (
        <p className="mt-2 text-xs text-[#64748B]">worker copies: {localPaths.join(', ')}</p>
      )}
    </div>
  );
}

export default XometryQueuePage;
