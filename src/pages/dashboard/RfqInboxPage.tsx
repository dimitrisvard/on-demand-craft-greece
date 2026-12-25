// /dashboard/rfq-inbox (Phase 4 agent layer): the e-mails received by the RFQ and reply mailboxes, what the intake
// agent made of them, and the decisions waiting on them. Staff only (the user_roles staff roles, isAdmin()).
//
// Rules (the page ships to production before the agent layer exists)
//   - Reads go through supabase-js under staff RLS (src/lib/agentDb.ts); missing tables show "not installed" and stop
//     all reads (no retry, no polling). The list polls every 60 s, only after its first read succeeded.
//   - Sender addresses are masked in the list; subjects, the excerpt and every parsed value render as text, never as
//     HTML. The excerpt is read only when one message is opened.
//   - Actions (decision, "Run intake again", downloads) are enabled only after GET /api/agent/status answered as
//     specified (src/utils/agentApi.ts).
//   - "Handle this mail as" gives a mail another route (roadmap WP 1.5) while nothing was created from it; an admin may
//     keep the choice for every later mail of the sender. The server checks all of it again.
//   - The calls of the phone assistant are a list of their own above the mails (components/rfq/PhoneCallList.tsx).
//   - ?email=<id> (the "Open" button of an intake card) opens that message; &file=<n> also shows attachment n beside what
//     the agent read ("Open drawing", roadmap WP 2.2).
import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, MailOpen } from 'lucide-react';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { Toaster } from '@/components/ui/sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/AuthContext';
import { agentQueries, agentRetry, INBOX_PAGE_SIZE, isNotInstalled, maskEmail, pollAfterSuccess, type InboxFilter } from '@/lib/agentDb';
import { INBOUND_KINDS, INBOUND_MAILBOXES, INBOUND_STATUSES, RERUNNABLE_INBOUND, type InboundEmailRow } from '@/types/agent';
import { describeAgentError, useAgentApi, type AgentApiClient } from '@/utils/agentApi';
import { useApiUnauthorized } from '@/utils/apiAuth';
import { INTAKE_ROUTE_KEYS, INTAKE_ROUTES, isIntakeRoute, REROUTABLE_STATUSES, type IntakeRoute } from '../../../workers/shared/src/business/intake-routes';
import { platformReading } from '../../../workers/shared/src/business/marketplaces';
import { MailFitBlock } from '@/components/rfq/FitBlock';
import PhoneCallList from '@/components/rfq/PhoneCallList';
import { ApprovalCard } from './agent/ApprovalCard';
import { DrawingPreview, isReading, LOW_CONFIDENCE, previewType, ReadingTable } from './agent/ReadingTable';
import { MarketplaceReading } from './agent/MarketplaceReading';
import { ApiStateNotice, NotInstalled, SignInAgain } from './agent/NotInstalled';
import { CARD, ICON_TILE, MONO, PAGE_H1, PAGE_HEAD, PAGE_LEAD, TABLE, TAG, TD, TH, pill, type PillTone } from '@/components/dashboard/orders/opsStyles';

const INBOX_POLL_MS = 60_000;
const VALUE_PREVIEW_CHARS = 400;
/** Codes of inbound_emails.error of a mail with its own route. */
const ROUTE_ERRORS: Record<string, string> = {
  route_not_readable: 'This mail does not look as expected, so nothing was taken from it.',
  route_partly_read: 'Some entries of this mail could not be read; the others were added.',
};

function numberOf(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN;
  return Number.isFinite(n) ? n : null;
}

function textOf(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const json = JSON.stringify(value);
  return json.length > VALUE_PREVIEW_CHARS ? `${json.slice(0, VALUE_PREVIEW_CHARS)}…` : json;
}

// Pill colour per inbound status (visual only; the status word is shown as before).
const STATUS_TONE: Record<string, PillTone> = {
  received: 'blue', parsed: 'violet', needs_review: 'amber', rfq_created: 'green', attached: 'green', matched: 'green',
  rejected: 'red', failed: 'red', duplicate: 'slate', spam: 'slate',
};

function ConfidenceBadge({ value }: { value: unknown }) {
  const n = numberOf(value);
  if (n === null) return null;
  return <Badge className={`${pill(n < LOW_CONFIDENCE ? 'red' : 'slate')} font-mono`}>{`${Math.round(n * 100)}%`}</Badge>;
}

function RowBadges({ row }: { row: InboundEmailRow }) {
  const dmarc = row.auth_results?.dmarc;
  const injection = row.parsed && (row.parsed as Record<string, unknown>).injection_suspected === true;
  return (
    <div className="flex flex-wrap gap-1">
      <Badge className={pill(STATUS_TONE[row.status] ?? 'slate')}>{row.status}</Badge>
      {row.kind && <Badge variant="outline" className={TAG}>{row.kind}</Badge>}
      {isIntakeRoute(row.classification?.route) && <Badge className={pill('violet')}>{INTAKE_ROUTES[row.classification.route]}</Badge>}
      <ConfidenceBadge value={row.parse_confidence} />
      {row.classification?.process && <Badge variant="outline" className={TAG}>{row.classification.process}</Badge>}
      {dmarc && <Badge className={pill(dmarc === 'pass' ? 'green' : 'red')}>{`DMARC ${dmarc}`}</Badge>}
      {injection && <Badge className={pill('red')}>Injection suspected</Badge>}
    </div>
  );
}

/** Staff choose where a mail goes; the intake then runs again with that route. */
function RouteForm({ row, api, onChanged }: { row: InboundEmailRow; api: AgentApiClient | null; onChanged: () => void }) {
  const current = isIntakeRoute(row.classification?.route) ? row.classification.route : null;
  const [route, setRoute] = useState<IntakeRoute | ''>('');
  const [remember, setRemember] = useState(false);
  const start = useMutation({
    mutationFn: () => {
      if (!api || !route) throw new Error('Agent API unavailable');
      return api.start({ v: 1, kind: 'rfq_intake', inbound_email_id: row.id, route, ...(remember ? { remember: true as const } : {}) });
    },
    onSuccess: () => {
      toast.success(`Started again as: ${route ? INTAKE_ROUTES[route] : ''}`);
      setRoute('');
      setRemember(false);
      onChanged();
    },
    onError: (error) => {
      const message = describeAgentError(error);
      toast.error(message.title);
      if (message.refetch) onChanged();
    },
  });
  return (
    <div className="space-y-2 rounded-[10px] border border-mh-rule bg-white p-3" data-testid="route-form">
      <h3 className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">Handle this mail as</h3>
      <div className="flex flex-wrap gap-2">
        <Select value={route} onValueChange={(v) => setRoute(v as IntakeRoute)}>
          <SelectTrigger className="h-11 w-full rounded-lg border-mh-control sm:w-60" aria-label="Handle this mail as">
            <SelectValue placeholder={current ? `Now: ${INTAKE_ROUTES[current]}` : 'Choose'} />
          </SelectTrigger>
          <SelectContent>
            {INTAKE_ROUTE_KEYS.map((key) => (
              <SelectItem key={key} value={key}>
                {INTAKE_ROUTES[key]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button className="h-11" disabled={!api || !route || start.isPending} onClick={() => start.mutate()} data-testid="route-apply">
          Start again
        </Button>
      </div>
      {api?.canEditFlags && (
        <label className="flex min-h-[44px] items-center gap-2 text-sm text-mh-slate">
          <input type="checkbox" className="h-5 w-5" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          Do this for every later mail from this address
        </label>
      )}
    </div>
  );
}

interface InboundDetailProps {
  id: string;
  listed: InboundEmailRow | null;
  api: AgentApiClient | null;
  /** Number of the attachment shown as a preview. */
  file: number | null;
  onFile: (n: number | null) => void;
  onChanged: () => void;
}

export function InboundDetail({ id, listed, api, file, onFile, onChanged }: InboundDetailProps) {
  const queryClient = useQueryClient();
  const single = useQuery({ queryKey: ['agent-inbound', id], queryFn: () => agentQueries.getInbound(id), retry: agentRetry, enabled: listed === null });
  const row = listed ?? single.data ?? null;
  const excerpt = useQuery({ queryKey: ['agent-inbound-excerpt', id], queryFn: () => agentQueries.inboundExcerpt(id), retry: agentRetry });
  const pending = useQuery({ queryKey: ['agent-inbound-pending', id], queryFn: () => agentQueries.pendingIntakeRun(id), retry: agentRetry });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['agent-inbound-pending', id] });
    onChanged();
  };

  const rerun = useMutation({
    mutationFn: () => {
      if (!api) throw new Error('Agent API unavailable');
      return api.start({ v: 1, kind: 'rfq_intake', inbound_email_id: id });
    },
    onSuccess: (result) => {
      toast.success(result.created ? 'Intake started' : 'Intake started again');
      refresh();
    },
    onError: (error) => {
      const message = describeAgentError(error);
      toast.error(message.title);
      if (message.refetch) refresh();
    },
  });

  const download = async (key: string, filename: string) => {
    if (!api) return;
    try {
      await api.downloadFile(key, filename);
    } catch (error) {
      toast.error(describeAgentError(error).title);
    }
  };

  if (!row) {
    if (single.isLoading) return <Skeleton className="h-40 w-full" />;
    return <p className="text-sm text-mh-muted">This message could not be found.</p>;
  }
  const parsed = (row.parsed ?? {}) as Record<string, unknown>;
  const marketplace = platformReading(row.parsed);
  const confidences = (typeof parsed.field_confidence === 'object' && parsed.field_confidence !== null ? parsed.field_confidence : {}) as Record<string, unknown>;
  const shown = file === null ? null : ((row.attachments ?? []).find((a) => a.n === file) ?? null);
  const canRoute = row.mailbox === 'rfq' && !row.rfq_id && (REROUTABLE_STATUSES as readonly string[]).includes(row.status) && pending.isSuccess && pending.data === null;
  const canRerun = row.mailbox === 'rfq' && RERUNNABLE_INBOUND.includes(row.status) && pending.isSuccess && pending.data === null;

  return (
    <div className="space-y-4" data-testid="inbound-detail">
      <div className="space-y-1.5 rounded-[10px] border border-mh-rule bg-mh-paper p-3 text-sm text-mh-slate">
        <div className="[overflow-wrap:anywhere]">
          <span className="text-mh-muted">From: </span>
          {row.from_name ? `${row.from_name} <${row.from_email ?? ''}>` : (row.from_email ?? '')}
        </div>
        <div>
          <span className="text-mh-muted">Received: </span>
          <span className={MONO}>{new Date(row.received_at).toLocaleString()}</span>
        </div>
        <RowBadges row={row} />
        {row.rfq_id && (
          <div>
            <Link to={`/dashboard/requests/${row.rfq_id}`} className="font-semibold text-mh-teal underline underline-offset-2 hover:text-[#075985]">
              Open the RFQ
            </Link>
          </div>
        )}
        {row.error && <div className="text-[#B91C1C]">{ROUTE_ERRORS[row.error] ?? row.error}</div>}
      </div>

      {pending.data && <ApprovalCard run={pending.data} api={api} onChanged={refresh} />}
      {canRerun && (
        <Button size="sm" disabled={!api || rerun.isPending} onClick={() => rerun.mutate()} data-testid="rerun-intake">
          Run intake again
        </Button>
      )}

      {canRoute && <RouteForm key={row.id} row={row} api={api} onChanged={refresh} />}

      <MailFitBlock parsed={parsed} attachments={row.attachments ?? []} process={row.classification?.process ?? null} />

      <div className={shown ? 'grid grid-cols-1 gap-4 lg:grid-cols-2' : ''}>
      {shown && <DrawingPreview attachment={shown} api={api} onClose={() => onFile(null)} />}
      {Object.keys(parsed).length > 0 && (
        <div className="min-w-0">
          <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">What the agent read</h3>
          {isReading(parsed) ? <ReadingTable parsed={parsed} /> : marketplace ? <MarketplaceReading reading={marketplace} /> : <dl className="grid grid-cols-[max-content_1fr_max-content] gap-x-3 gap-y-1.5 rounded-[10px] border border-mh-rule bg-white p-3 text-sm">
            {Object.entries(parsed)
              .filter(([key]) => key !== 'field_confidence')
              .map(([key, value]) => (
                <div key={key} className="contents">
                  <dt className="font-mono text-[12.5px] text-mh-muted">{key}</dt>
                  <dd className="break-words text-mh-graphite">{textOf(value)}</dd>
                  <dd>
                    <ConfidenceBadge value={confidences[key]} />
                  </dd>
                </div>
              ))}
          </dl>}
        </div>
      )}
      </div>

      <div>
        <h3 className="mb-2 text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">Original text</h3>
        {excerpt.isLoading && <Skeleton className="h-24 w-full" />}
        {excerpt.data ? (
          <pre className="whitespace-pre-wrap break-words rounded-[10px] border border-mh-rule bg-mh-paper p-3 font-mono text-xs text-mh-slate" data-testid="inbound-excerpt">
            {excerpt.data}
          </pre>
        ) : (
          !excerpt.isLoading && <p className="text-sm text-mh-muted">No text stored.</p>
        )}
      </div>

      <div className="space-y-1">
        <h3 className="mb-1 text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">Attachments</h3>
        {(row.attachments ?? []).length === 0 && <p className="text-sm text-mh-muted">None.</p>}
        {(row.attachments ?? []).map((a) => (
          <div key={`${a.n}-${a.r2_key}`} className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-mh-rule bg-white px-3 py-1.5 text-sm">
            <span className="break-all font-mono text-[13px] text-mh-graphite">
              {a.filename}
              {a.size_bytes ? ` (${Math.ceil(a.size_bytes / 1024)} KB)` : ''}
              {a.kind ? ` · ${a.kind}` : ''}
            </span>
            <span className="flex shrink-0 gap-2">
              {previewType(a) && (
                <Button size="sm" variant="outline" className="h-11 sm:h-9" disabled={!api} onClick={() => onFile(a.n)}>
                  Show
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-11 sm:h-9" disabled={!api} aria-label={`Download ${a.filename}`} onClick={() => void download(a.r2_key, a.filename)}>
                <Download className="h-4 w-4" />
              </Button>
            </span>
          </div>
        ))}
        {row.raw_r2_key && (
          <Button size="sm" variant="outline" disabled={!api} onClick={() => void download(row.raw_r2_key as string, 'original.eml')}>
            Original e-mail (.eml)
          </Button>
        )}
      </div>
    </div>
  );
}

function InboxContent() {
  const [params, setParams] = useSearchParams();
  const selected = params.get('email');
  const fileParam = params.get('file');
  const file = fileParam && /^\d{1,3}$/.test(fileParam) ? Number(fileParam) : null;
  const [filter, setFilter] = useState<InboxFilter>({ status: 'all', mailbox: 'all', kind: 'all', page: 0 });
  const queryClient = useQueryClient();
  const apiUnauthorized = useApiUnauthorized();
  const probe = useAgentApi();
  const api = probe.data?.available ? probe.data.client : null;

  const inbox = useQuery({
    queryKey: ['agent-inbox', filter],
    queryFn: () => agentQueries.listInbound(filter),
    retry: agentRetry,
    refetchInterval: pollAfterSuccess(INBOX_POLL_MS),
  });
  const notInstalled = isNotInstalled(inbox.error);
  const rows = inbox.data ?? [];
  const page = filter.page ?? 0;

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('email', id);
    else next.delete('email');
    next.delete('file');
    setParams(next, { replace: true });
  };
  const showFile = (n: number | null) => {
    const next = new URLSearchParams(params);
    if (n !== null) next.set('file', String(n));
    else next.delete('file');
    setParams(next, { replace: true });
  };
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['agent-inbox'] });
  const setField = (field: 'status' | 'mailbox' | 'kind', value: string) => setFilter((f) => ({ ...f, [field]: value, page: 0 }));

  return (
    <div className="space-y-4">
      <div className={PAGE_HEAD}>
        <div>
        <h1 className={`${PAGE_H1} flex items-center gap-3`}>
          <span className={ICON_TILE}><MailOpen className="h-5 w-5" aria-hidden="true" /></span>
          RFQ Inbox
        </h1>
        <p className={PAGE_LEAD}>E-mails received by the RFQ and reply mailboxes, and what the intake agent made of them.</p>
        </div>
      </div>

      {apiUnauthorized ? <SignInAgain /> : <ApiStateNotice probe={probe.data} loading={probe.isLoading} />}

      {/* Calls of the phone assistant; nothing without one */}
      <PhoneCallList />

      {notInstalled ? (
        <NotInstalled />
      ) : (
        <>
          <div className={`${CARD} flex flex-wrap gap-2 p-3`}>
            <Select value={filter.status ?? 'all'} onValueChange={(v) => setField('status', v)}>
              <SelectTrigger className="h-10 w-44 rounded-lg border-mh-control" aria-label="Status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {INBOUND_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filter.mailbox ?? 'all'} onValueChange={(v) => setField('mailbox', v)}>
              <SelectTrigger className="h-10 w-40 rounded-lg border-mh-control" aria-label="Mailbox">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All mailboxes</SelectItem>
                {INBOUND_MAILBOXES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filter.kind ?? 'all'} onValueChange={(v) => setField('kind', v)}>
              <SelectTrigger className="h-10 w-40 rounded-lg border-mh-control" aria-label="Kind">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All kinds</SelectItem>
                {INBOUND_KINDS.map((k) => (
                  <SelectItem key={k} value={k}>
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {inbox.isLoading && <Skeleton className="h-64 w-full rounded-[10px]" />}
          {inbox.isError && <p className="rounded-[10px] border border-red-200 bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">The inbox could not be loaded.</p>}
          {inbox.data && (
            <div className={`${CARD} overflow-hidden`}>
            <Table data-testid="rfq-inbox" className={TABLE}>
              <TableHeader>
                <TableRow>
                  <TableHead className={TH}>Received</TableHead>
                  <TableHead className={TH}>From</TableHead>
                  <TableHead className={TH}>Subject</TableHead>
                  <TableHead className={TH}>State</TableHead>
                  <TableHead className={TH}>RFQ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.id} className="cursor-pointer" onClick={() => open(row.id)} data-inbound-id={row.id}>
                    <TableCell className={`${TD} ${MONO} whitespace-nowrap text-[12.5px]`}>{new Date(row.received_at).toLocaleString()}</TableCell>
                    <TableCell className={`${TD} text-sm`}>
                      <div className="font-semibold text-mh-graphite">{row.from_name ?? ''}</div>
                      <div className="font-mono text-xs text-mh-muted">{maskEmail(row.from_email)}</div>
                    </TableCell>
                    <TableCell className={`${TD} min-w-[12rem] max-w-[20rem] break-words text-sm text-mh-graphite`}>{row.subject ?? ''}</TableCell>
                    <TableCell className={TD}>
                      <RowBadges row={row} />
                    </TableCell>
                    <TableCell className={TD}>
                      {row.rfq_id && (
                        <Link to={`/dashboard/requests/${row.rfq_id}`} className="text-sm font-semibold text-mh-teal underline underline-offset-2 hover:text-[#075985]" onClick={(e) => e.stopPropagation()}>
                          RFQ
                        </Link>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className={`${TD} !py-10 !text-center text-sm text-mh-muted`}>
                      No e-mails.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            </div>
          )}
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setFilter((f) => ({ ...f, page: Math.max(0, (f.page ?? 0) - 1) }))}>
              Previous
            </Button>
            <span className="text-sm text-mh-muted">Page <span className={MONO}>{page + 1}</span></span>
            <Button size="sm" variant="outline" disabled={rows.length < INBOX_PAGE_SIZE} onClick={() => setFilter((f) => ({ ...f, page: (f.page ?? 0) + 1 }))}>
              Next
            </Button>
          </div>
        </>
      )}

      <Sheet open={selected !== null && !notInstalled} onOpenChange={(o) => !o && open(null)}>
        <SheetContent className={`w-full overflow-y-auto ${file !== null ? 'sm:max-w-xl lg:max-w-6xl' : 'sm:max-w-xl'}`}>
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle className="break-words">{rows.find((r) => r.id === selected)?.subject ?? 'E-mail'}</SheetTitle>
                <SheetDescription>Shown as received; links and markup are not followed.</SheetDescription>
              </SheetHeader>
              <div className="mt-4">
                <InboundDetail id={selected} listed={rows.find((r) => r.id === selected) ?? null} api={api} file={file} onFile={showFile} onChanged={refresh} />
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
      <Toaster />
    </div>
  );
}

export default function RfqInboxPage() {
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
      <InboxContent />
    </PersistentDashboardLayout>
  );
}
