// /dashboard/approvals (Phase 4 agent layer): the cards waiting for a human decision, RFQs that can get a quote,
// the agent switches and the agent activity. Staff only (the user_roles staff roles, isAdmin()).
//
// Rules (the page ships to production before the agent layer exists)
//   - Reads go through supabase-js under staff RLS (src/lib/agentDb.ts); missing tables show "not installed" and stop
//     all reads (no retry, no polling).
//   - Actions (decisions, starts, switches, test card, PDF preview) are enabled only after GET /api/agent/status
//     answered as specified (src/utils/agentApi.ts); otherwise the data stays readable and a hint explains why.
//   - The pending list polls every 30 s, only after its first read succeeded.
//   - One list, newest first; ?channel=<key> (the chips) narrows it to one channel (agent/channels.ts). The texts of
//     draft cards are read from the table drafts whenever a card changes; until the text that belongs to the card's
//     token is there, the card has no text and no active buttons.
//   - ?run=<id> (the "Open" button of a Telegram card) highlights that card.
import { useEffect, useRef } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { ClipboardCheck, Send } from 'lucide-react';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/contexts/AuthContext';
import { agentQueries, agentRetry, isNotInstalled, pollAfterSuccess } from '@/lib/agentDb';
import type { StartBody } from '@/types/agent';
import { describeAgentError, isCurrentText, useAgentApi } from '@/utils/agentApi';
import { useApiUnauthorized } from '@/utils/apiAuth';
import { AgentActivity } from './agent/AgentActivity';
import { AgentSwitches, FLAGS_QUERY_KEY } from './agent/AgentSwitches';
import { ApprovalCard } from './agent/ApprovalCard';
import { channelCounts, channelOf } from './agent/channels';
import { DraftCard } from './agent/DraftCard';
import { ApiStateNotice, NotInstalled, SignInAgain } from './agent/NotInstalled';
import { CARD, CARD_TITLE, ICON_TILE, PAGE_H1, PAGE_HEAD, PAGE_LEAD, TABLE, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

const PENDING_KEY = ['agent-pending-approvals'] as const;
const DRAFTS_KEY = 'agent-drafts';
const RFQS_KEY = ['agent-rfqs-without-quote'] as const;
const PENDING_POLL_MS = 30_000;

function ApprovalsContent() {
  const [params, setParams] = useSearchParams();
  const runParam = params.get('run');
  // ?tab=switches opens the agent switches (menu: Settings, Automation flags).
  const tabParam = params.get('tab');
  const tab = tabParam === 'switches' || tabParam === 'activity' ? tabParam : 'pending';
  const setTab = (v: string) => {
    const next = new URLSearchParams(params);
    if (v === 'pending') next.delete('tab');
    else next.set('tab', v);
    setParams(next, { replace: true });
  };
  const queryClient = useQueryClient();
  const apiUnauthorized = useApiUnauthorized();
  const probe = useAgentApi();
  const api = probe.data?.available ? probe.data.client : null;
  const highlightRef = useRef<HTMLDivElement | null>(null);

  const pending = useQuery({
    queryKey: PENDING_KEY,
    queryFn: () => agentQueries.listPendingApprovals(),
    retry: agentRetry,
    refetchInterval: pollAfterSuccess(PENDING_POLL_MS),
  });
  const notInstalled = isNotInstalled(pending.error);
  const rfqs = useQuery({
    queryKey: RFQS_KEY,
    queryFn: () => agentQueries.listRfqsWithoutQuote(),
    retry: agentRetry,
    enabled: pending.isSuccess,
  });

  // "Start quote" answers 409 while the switch "Prepare quotes" is off; then the page says so and leads to the switch.
  const flags = useQuery({ queryKey: FLAGS_QUERY_KEY, queryFn: () => agentQueries.listFlags(), retry: agentRetry, enabled: pending.isSuccess });
  const quotesOff = flags.data ? !flags.data.some((f) => f.key === 'agent.quote' && f.enabled) : false;

  const runs = pending.data ?? [];
  const draftIds = runs.flatMap((r) => (r.output?.draft_id ? [r.output.draft_id] : []));
  const drafts = useQuery({
    queryKey: [DRAFTS_KEY, runs.filter((r) => r.output?.draft_id).map((r) => `${r.id}@${r.updated_at}`)],
    queryFn: () => agentQueries.listDrafts(draftIds),
    retry: agentRetry,
    enabled: draftIds.length > 0,
    placeholderData: keepPreviousData,
  });
  const channels = channelCounts(runs);
  // A channel without a waiting card falls back to the whole list.
  const channel = channels.find((c) => c.key === params.get('channel'))?.key ?? null;
  const shown = channel ? runs.filter((r) => channelOf(r) === channel) : runs;
  const setChannel = (key: string | null) => {
    const next = new URLSearchParams(params);
    if (key) next.set('channel', key);
    else next.delete('channel');
    setParams(next, { replace: true });
  };

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: PENDING_KEY });
    void queryClient.invalidateQueries({ queryKey: RFQS_KEY });
  };

  const start = useMutation({
    mutationFn: (body: StartBody) => {
      if (!api) throw new Error('Agent API unavailable');
      return api.start(body);
    },
    onSuccess: (result, body) => {
      if (body.kind === 'test_card') toast.success('Test card sent; tap Dismiss on Telegram');
      else if (body.kind === 'test_draft') toast.success('Test draft created');
      else toast.success(result.created ? 'Quote started' : 'This quote has started already. It may wait for the monthly AI cost cap.');
      refresh();
    },
    onError: (error) => {
      const message = describeAgentError(error);
      toast.error(message.title);
      if (message.refetch) refresh();
    },
  });

  const highlighted = runParam && pending.data?.some((r) => r.id === runParam) ? runParam : null;
  useEffect(() => {
    if (highlighted) highlightRef.current?.scrollIntoView({ block: 'center' });
  }, [highlighted]);

  return (
    <div className="space-y-4">
      <div className={PAGE_HEAD}>
        <div>
          <h1 className={`${PAGE_H1} flex items-center gap-3`}>
            <span className={ICON_TILE}><ClipboardCheck className="h-5 w-5" aria-hidden="true" /></span>
            Approvals
          </h1>
          <p className={PAGE_LEAD}>Agent cards waiting for a decision, agent switches and activity.</p>
        </div>
        {api?.status.principal === 'ADMIN' && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="h-11 sm:h-9" disabled={start.isPending} onClick={() => start.mutate({ v: 1, kind: 'test_card' })} data-testid="send-test-card">
              <Send className="h-4 w-4 mr-2" aria-hidden="true" />
              Send test card
            </Button>
            <Button variant="outline" size="sm" className="h-11 sm:h-9" disabled={start.isPending} onClick={() => start.mutate({ v: 1, kind: 'test_draft' })} data-testid="send-test-draft">
              Send test draft
            </Button>
          </div>
        )}
      </div>

      {apiUnauthorized ? <SignInAgain /> : <ApiStateNotice probe={probe.data} loading={probe.isLoading} />}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="h-auto rounded-lg border border-mh-rule-strong bg-white p-[3px]">
          <TabsTrigger value="pending">Pending</TabsTrigger>
          <TabsTrigger value="switches">Agent switches</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="pending" className="space-y-4">
          {pending.isLoading && <Skeleton className="h-40 w-full rounded-[10px]" />}
          {notInstalled && <NotInstalled />}
          {pending.isError && !notInstalled && <p className="rounded-[10px] border border-red-200 bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">The pending approvals could not be loaded.</p>}
          {runParam && pending.isSuccess && !highlighted && <p className="text-sm text-mh-muted">The linked card is not waiting any more (decided, or replaced by a reminder).</p>}
          {pending.data && pending.data.length === 0 && <p className="rounded-[10px] border border-dashed border-mh-rule-strong bg-white px-4 py-8 text-center text-sm text-mh-muted" data-testid="no-pending">Nothing is waiting for a decision.</p>}
          {channels.length > 1 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by channel" data-testid="channel-filter">
              {[{ key: null, label: 'All', count: runs.length }, ...channels].map((c) => (
                <button
                  key={c.key ?? 'all'}
                  type="button"
                  aria-pressed={channel === c.key}
                  onClick={() => setChannel(c.key)}
                  className={`h-11 rounded-full border px-4 text-sm font-semibold sm:h-9 ${channel === c.key ? 'border-mh-graphite bg-mh-graphite text-white' : 'border-mh-rule-strong bg-white text-mh-slate hover:bg-mh-desk'}`}
                >
                  {c.label} <span className="font-mono text-[12.5px]">{c.count}</span>
                </button>
              ))}
            </div>
          )}
          {drafts.isError && <p className="rounded-[10px] border border-red-200 bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">The texts of the drafts could not be loaded.</p>}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {shown.map((run) => {
              const draftId = run.output?.draft_id;
              const row = draftId ? drafts.data?.find((d) => d.id === draftId) : undefined;
              const draft = row && isCurrentText(run, row) ? row : undefined;
              // The text was deleted with its request: the card can only be closed.
              const deleted = Boolean(draftId) && !row && drafts.isSuccess && !drafts.isPlaceholderData;
              const active = run.id === highlighted;
              return (
                <div key={run.id} ref={active ? highlightRef : undefined} className="min-w-0">
                  {draft ? (
                    <DraftCard key={`${draft.id}:${draft.version}`} run={run} draft={draft} api={api} highlighted={active} onChanged={refresh} />
                  ) : (
                    // A draft whose text is not there yet cannot be decided here.
                    <ApprovalCard run={deleted ? { ...run, output: { ...run.output, allowed_verbs: ['reject'] } } : run} api={draftId && !deleted ? null : api} highlighted={active} onChanged={refresh} />
                  )}
                </div>
              );
            })}
          </div>

          {pending.isSuccess && (
            <Card className={`${CARD} overflow-hidden shadow-none`}>
              <CardHeader className="space-y-0.5 border-b border-mh-rule px-4 py-3.5">
                <CardTitle className={CARD_TITLE}>RFQs without a quote</CardTitle>
                <CardDescription className="text-[12.5px] text-mh-muted">Received requests, and those under review, that have no running quote.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {quotesOff && (
                  <p className="m-0 border-b border-mh-rule bg-mh-paper px-4 py-3 text-sm text-mh-slate" data-testid="quotes-off">
                    Automatic quotes are off. They need your price rules first, then the switch "Prepare quotes".{' '}
                    <button type="button" className="font-semibold text-mh-action underline" onClick={() => setTab('switches')}>
                      Open the switch and see what is missing
                    </button>
                    . Until then, open a request to write its quote yourself.
                  </p>
                )}
                {rfqs.isLoading && <Skeleton className="m-4 h-20" />}
                {rfqs.isError && <p className="px-4 py-3 text-sm text-[#B91C1C]">The RFQs could not be loaded.</p>}
                {rfqs.data && rfqs.data.length === 0 && <p className="px-4 py-4 text-sm text-mh-muted">None.</p>}
                {rfqs.data && rfqs.data.length > 0 && (
                  <Table className={TABLE}>
                    <TableHeader>
                      <TableRow>
                        <TableHead className={TH}>RFQ</TableHead>
                        <TableHead className={TH}>Company</TableHead>
                        <TableHead className={TH}>Status</TableHead>
                        <TableHead className={TH} />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rfqs.data.map((rfq) => (
                        <TableRow key={rfq.id}>
                          <TableCell className={TD}>
                            <Link to={`/dashboard/requests/${rfq.id}`} className="font-mono text-[13px] font-semibold text-mh-teal hover:text-[#075985] hover:underline">
                              {rfq.rfq_number ?? rfq.id.slice(0, 8)}
                            </Link>
                          </TableCell>
                          <TableCell className={TD}>{rfq.company_name ?? ''}</TableCell>
                          <TableCell className={TD}>{rfq.status ? <span className={pill(rfq.status === 'received' ? 'amber' : 'slate')}>{rfq.status === 'draft' ? 'received' : rfq.status === 'received' ? 'under review' : rfq.status}</span> : ''}</TableCell>
                          <TableCell className={`${TD} !text-right`}>
                            <Button size="sm" disabled={!api || quotesOff || start.isPending} title={quotesOff ? 'The switch "Prepare quotes" is off' : undefined} onClick={() => start.mutate({ v: 1, kind: 'quote', rfq_id: rfq.id })}>
                              Start quote
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="switches">
          <AgentSwitches api={api} />
        </TabsContent>

        <TabsContent value="activity">
          <AgentActivity />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function ApprovalsPage() {
  const { user, loading, isAdmin } = useAuth();
  if (loading) {
    return (
      <PersistentDashboardLayout>
        <div>
          <Skeleton className="h-8 w-64 mb-4" />
          <Skeleton className="h-[400px] w-full rounded-[10px]" />
        </div>
      </PersistentDashboardLayout>
    );
  }
  if (!user || !isAdmin()) return <Navigate to="/login" replace />;
  return (
    <PersistentDashboardLayout>
      <ApprovalsContent />
    </PersistentDashboardLayout>
  );
}
