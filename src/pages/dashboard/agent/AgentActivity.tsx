// "Activity" tab of the Approvals page: the newest agent_runs rows (all agents or one), with status, cost and the
// run's summary output as compact JSON (outputs hold ids and counts, never e-mail text).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { agentQueries, agentRetry, isNotInstalled } from '@/lib/agentDb';
import type { AgentRunRow } from '@/types/agent';
import { NotInstalled } from './NotInstalled';
import { CARD, MONO, NUM_TD, NUM_TH, TABLE, TD, TH, pill, type PillTone } from '@/components/dashboard/orders/opsStyles';

/** Agents written by Phase 4 (agent_runs.agent); 'all' shows every agent. */
const AGENTS = ['all', 'rfq_intake', 'rfq_intake.ack', 'rfq_suggest', 'quote', 'post_order', 'post_order.stock', 'quote.reply_poller', 'cad', 'mcp', 'flags', 'eval', 'growth.scrapers', 'growth.reddit_reply', 'case_studies', 'drafts', 'order_status'] as const;
const OUTPUT_PREVIEW_CHARS = 300;

function costText(run: AgentRunRow): string {
  const cents = Number(run.cost_cents ?? 0);
  return Number.isFinite(cents) && cents > 0 ? `$${(cents / 100).toFixed(4)}` : '-';
}

function statusTone(status: string): PillTone {
  if (status === 'failed') return 'red';
  if (status === 'waiting_human') return 'amber';
  if (status === 'succeeded') return 'green';
  return 'slate';
}

function compactJson(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = JSON.stringify(value);
  return text.length > OUTPUT_PREVIEW_CHARS ? `${text.slice(0, OUTPUT_PREVIEW_CHARS)}…` : text;
}

export function AgentActivity() {
  const [agent, setAgent] = useState<(typeof AGENTS)[number]>('all');
  const runs = useQuery({
    queryKey: ['agent-activity', agent],
    queryFn: () => agentQueries.listAgentRuns(agent === 'all' ? null : agent),
    retry: agentRetry,
  });

  return (
    <div className="space-y-3">
      <Select value={agent} onValueChange={(v) => setAgent(v as (typeof AGENTS)[number])}>
        <SelectTrigger className="h-10 w-56 rounded-lg border-mh-control bg-white" aria-label="Agent">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {AGENTS.map((a) => (
            <SelectItem key={a} value={a}>
              {a === 'all' ? 'All agents' : a}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {runs.isLoading && <Skeleton className="h-48 w-full rounded-[10px]" />}
      {runs.isError && (isNotInstalled(runs.error) ? <NotInstalled /> : <p className="rounded-[10px] border border-red-200 bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">The activity could not be loaded.</p>)}
      {runs.data && (
        <div className={`${CARD} overflow-hidden`}>
        <Table data-testid="agent-activity" className={TABLE}>
          <TableHeader>
            <TableRow>
              <TableHead className={TH}>Started</TableHead>
              <TableHead className={TH}>Agent</TableHead>
              <TableHead className={TH}>Trigger</TableHead>
              <TableHead className={TH}>Status</TableHead>
              <TableHead className={`${TH} ${NUM_TH}`}>LLM calls</TableHead>
              <TableHead className={`${TH} ${NUM_TH}`}>Cost</TableHead>
              <TableHead className={TH}>Error</TableHead>
              <TableHead className={TH}>Output</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.data.map((run) => (
              <TableRow key={run.id}>
                <TableCell className={`${TD} ${MONO} whitespace-nowrap text-[12.5px]`}>{run.started_at ? new Date(run.started_at).toLocaleString() : ''}</TableCell>
                <TableCell className={`${TD} font-mono text-xs text-mh-graphite`}>{run.agent}</TableCell>
                <TableCell className={`${TD} text-xs`}>{run.trigger}</TableCell>
                <TableCell className={TD}>
                  <Badge className={pill(statusTone(run.status))}>{run.parked_reason ? `${run.status} (${run.parked_reason})` : run.status}</Badge>
                </TableCell>
                <TableCell className={`${TD} ${NUM_TD}`}>{run.llm_calls ?? 0}</TableCell>
                <TableCell className={`${TD} ${NUM_TD}`}>{costText(run)}</TableCell>
                <TableCell className={`${TD} max-w-[12rem] break-words text-xs text-[#B91C1C]`}>{run.error ?? ''}</TableCell>
                <TableCell className={`${TD} min-w-[14rem] max-w-[24rem]`}>
                  <code className="block break-all font-mono text-xs text-mh-muted">{compactJson(run.output)}</code>
                </TableCell>
              </TableRow>
            ))}
            {runs.data.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className={`${TD} !py-10 !text-center text-sm text-mh-muted`}>
                  No runs yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        </div>
      )}
    </div>
  );
}
