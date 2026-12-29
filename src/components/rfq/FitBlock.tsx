// Fit score and missing information of a request (roadmap WP 4.3) for the dashboard: on the page of a request
// (RequestFitCard) and on a mail in the RFQ inbox (MailFitBlock).
//
// Rules
//   - The rules are the shared ones of the server (workers/shared/src/business/fit-score.ts, missing-info.ts); this
//     file only shows their answers. No model takes part.
//   - The limits are the settings of the switch "Ask for missing information"; an empty one shows as "not checked".
//   - Sizes come from the CAD analysis and are read only when a size limit is set.
//   - Nothing here is stored: both answers are worked out from the request and its stored files (storedFiles.ts) each time
//     the page shows them, so a file that arrives later, and an old request, need no recalculation.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { agentDb, agentQueries, agentRetry } from '@/lib/agentDb';
import { DT, MONO, pill, type PillTone } from '@/components/dashboard/orders/opsStyles';
import { factsOfMail, factsOfRequest, type FileSize, type MailAttachment, type RequestFacts } from '../../../workers/shared/src/business/request-facts';
import { FIT_LIMITS_FLAG, fitScore, limitsOf, NO_LIMITS, type FitLimits, type FitResult } from '../../../workers/shared/src/business/fit-score';
import { MISSING_POINTS, missingPoints, openChoices } from '../../../workers/shared/src/business/missing-info';
import { useStoredFiles } from './storedFiles';

const RESULT: Record<FitResult, { text: string; tone: PillTone }> = {
  yes: { text: 'ok', tone: 'green' },
  partly: { text: 'partly', tone: 'amber' },
  no: { text: 'no', tone: 'red' },
  not_checked: { text: 'not checked', tone: 'slate' },
};

function useFitLimits() {
  const q = useQuery({ queryKey: ['agent-flags'], queryFn: () => agentQueries.listFlags(), retry: agentRetry, staleTime: 60_000 });
  const limits: FitLimits = q.data ? limitsOf(q.data.find((f) => f.key === FIT_LIMITS_FLAG)?.value) : NO_LIMITS;
  return { limits, failed: q.isError, ready: !q.isLoading };
}

export function FitBlock({ facts, limits, limitsFailed = false }: { facts: RequestFacts; limits: FitLimits; limitsFailed?: boolean }) {
  const fit = fitScore(facts, limits);
  const missing = missingPoints(facts);
  const open = openChoices(facts);
  const partsText = (list: readonly number[]): string => (facts.parts.length < 2 ? '' : list.length === facts.parts.length ? ' (all parts)' : ` (part ${list.join(', ')})`);
  return (
    <div className="space-y-3 text-sm" data-testid="fit-block">
      <p className="m-0 flex flex-wrap items-baseline gap-x-2 text-mh-slate">
        <span className={`${MONO} text-[22px] font-semibold text-mh-graphite`} data-testid="fit-score">{fit.score === null ? 'not checked' : fit.score}</span>
        {fit.score !== null && <span>of 100</span>}
        <span className="text-mh-muted">{fit.checked} of {fit.rules.length} rules checked</span>
      </p>
      <ul className="m-0 list-none divide-y divide-mh-rule p-0">
        {fit.rules.map((r) => (
          <li key={r.rule} className="flex items-start justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="font-semibold text-mh-graphite">{r.label}</div>
              <div className="text-[13px] text-mh-muted [overflow-wrap:anywhere]">{r.reason}</div>
            </div>
            <span className={`${pill(RESULT[r.result].tone)} shrink-0`}>{RESULT[r.result].text}</span>
          </li>
        ))}
      </ul>
      <div>
        <h3 className={`${DT} mb-1`}>Missing information</h3>
        {missing.length === 0 ? (
          <p className="m-0 text-mh-slate">{open.length ? 'Nothing to ask the customer for.' : 'Nothing.'}</p>
        ) : (
          <ul className="m-0 list-disc space-y-0.5 pl-5 text-mh-graphite" data-testid="fit-missing">
            {missing.map((m) => (
              <li key={m.code}>
                {MISSING_POINTS[m.code]}
                {m.files && <span className="[overflow-wrap:anywhere]">: {m.files.join(', ')}</span>}
                {m.parts.length > 0 && <span className="text-mh-muted">{partsText(m.parts)}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {open.length > 0 && (
        <div>
          <h3 className={`${DT} mb-1`}>For you to decide</h3>
          <p className="m-0 mb-1 text-[13px] text-mh-muted">The customer chose nothing here, or asked for a recommendation.</p>
          <ul className="m-0 list-disc space-y-0.5 pl-5 text-mh-graphite" data-testid="fit-open">
            {open.map((c) => <li key={c.label}>{c.label}<span className="text-mh-muted">{partsText(c.parts)}</span></li>)}
          </ul>
        </div>
      )}
      {limitsFailed && <p role="alert" className="m-0 text-[13px] text-[#92400E]">Your limits could not be read, so size, quantity, tolerance and country are not checked.</p>}
      <p className="m-0 text-[13px] text-mh-muted">
        A rule that is not checked does not lower the score. Set your limits under{' '}
        <Link to="/dashboard/approvals" className="font-semibold text-mh-teal underline underline-offset-2">Approvals</Link>, Agent switches, "Ask for missing information".
      </p>
    </div>
  );
}

/** A mail the intake has read. */
export function MailFitBlock({ parsed, attachments, process }: { parsed: Record<string, unknown>; attachments: readonly MailAttachment[]; process: string | null }) {
  const { limits, failed, ready } = useFitLimits();
  if (!Array.isArray(parsed.parts) || !ready) return null;
  return (
    <div>
      <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">Fit</h3>
      <div className="rounded-[10px] border border-mh-rule bg-white p-3">
        <FitBlock facts={factsOfMail(parsed, attachments, process)} limits={limits} limitsFailed={failed} />
      </div>
    </div>
  );
}

async function readSizes(rfqId: string): Promise<FileSize[]> {
  const { data, error } = await agentDb.from('cad_jobs').select('rfq_file_id, result').eq('rfq_id', rfqId).limit(100);
  if (error) throw error;
  return ((data ?? []) as Array<{ rfq_file_id: string | null; result: { bbox_mm?: { x: number; y: number; z: number } | null } | null }>).flatMap((j) => {
    const b = j.result?.bbox_mm;
    const size = b ? [b.x, b.y, b.z].map(Number) : [];
    return size.length === 3 && size.every((n) => Number.isFinite(n)) ? [{ file_id: j.rfq_file_id, size_mm: size }] : [];
  });
}

/** A stored request. */
export function RequestFitCard({ rfq }: { rfq: { id: string; country?: unknown; parts_details?: unknown; created_at?: string | null } | null }) {
  const id = rfq?.id ?? '';
  const { limits, failed, ready } = useFitLimits();
  const { files, arriving } = useStoredFiles(rfq);
  const wantSizes = limits.max_size_sheet_mm !== null || limits.max_size_cnc_mm !== null;
  const sizes = useQuery({ queryKey: ['fit-sizes', id], queryFn: () => readSizes(id), enabled: id !== '' && wantSizes, retry: 1 });
  if (!rfq) return null;
  return (
    <Card className="h-fit rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Fit</CardTitle>
      </CardHeader>
      <CardContent className="px-4 pt-4">
        {files.isError ? (
          <p role="alert" className="m-0 text-sm text-[#B91C1C]">The files of this request could not be read, so the fit is not shown.</p>
        ) : files.data && ready && !sizes.isLoading ? (
          <>
            {arriving && <p role="status" className="m-0 mb-3 text-[13px] text-[#92400E]">The request is new and files may still be on their way. This updates by itself.</p>}
            <FitBlock facts={factsOfRequest(rfq, files.data, sizes.data ?? [])} limits={limits} limitsFailed={failed} />
            {sizes.isError && <p role="alert" className="m-0 mt-2 text-[13px] text-[#92400E]">The sizes of the CAD files could not be read.</p>}
          </>
        ) : (
          <p className="m-0 text-sm text-mh-muted">Checking…</p>
        )}
      </CardContent>
    </Card>
  );
}
