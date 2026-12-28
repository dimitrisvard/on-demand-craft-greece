// "Lost reasons by month" on the Analytics page (roadmap WP 2.3): what customers answered and what the team recorded,
// and below it the quotes that ended without an order, each with a select for the reason. Its own period (the last
// twelve months); the range of the page does not apply. Reads and rules: src/lib/lostReasons.ts.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { agentRetry, isNotInstalled } from '@/lib/agentDb';
import { loadLostReasons, saveLostReason, type EndedQuote } from '@/lib/lostReasons';
import { isLostReason, LOST_REASON_KEYS, LOST_REASONS, reasonsByMonth, type LostReason } from '../../../workers/shared/src/business/quote-outcomes';
import { INPUT, TAG } from '@/components/dashboard/orders/opsStyles';

const SHOWN = 8;
const KEY = ['lost-reasons'];
const SOURCE: Readonly<Record<string, string>> = { staff: 'recorded by the team', link: 'answered by the customer', reply: "from the customer's e-mail" };

const monthName = (month: string): string => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function LostReasonsCard() {
  const client = useQueryClient();
  const [all, setAll] = useState(false);
  const query = useQuery({ queryKey: KEY, queryFn: () => loadLostReasons(), retry: agentRetry });
  const save = useMutation({
    mutationFn: ({ quote, reason }: { quote: EndedQuote; reason: LostReason }) => saveLostReason(quote, reason),
    onSuccess: () => {
      toast.success('Reason saved');
      return client.invalidateQueries({ queryKey: KEY });
    },
    onError: () => {
      toast.error('The reason could not be saved');
    },
  });

  const months = reasonsByMonth(query.data?.outcomes ?? []);
  const ended = query.data?.ended ?? [];
  const max = Math.max(1, ...months.map((m) => m.total));

  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none" data-testid="lost-reasons">
      <CardHeader className="border-b border-mh-rule px-4 py-3.5 sm:px-5">
        <CardTitle className="text-[15px] font-bold tracking-normal text-mh-graphite">Lost reasons by month</CardTitle>
        <CardDescription className="text-[13px] text-[#64748B]">Why quotes were not ordered, last twelve months</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 p-4 pt-4 sm:p-5">
        {query.isLoading && <Skeleton className="h-24 w-full" />}
        {query.isError && <p className="text-sm text-mh-muted">{isNotInstalled(query.error) ? 'Not set up yet (database).' : 'The reasons could not be loaded.'}</p>}
        {query.data && (
          <>
            {months.length === 0 && <p className="text-sm text-mh-muted">No reason recorded yet.</p>}
            {months.length > 0 && (
              <ul className="m-0 list-none space-y-3 p-0">
                {months.map((m) => (
                  <li key={m.month} data-testid="lost-month">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-semibold text-mh-graphite">{monthName(m.month)}</span>
                      <span className="font-mono tabular-nums text-mh-graphite">{m.total}</span>
                    </div>
                    <div className="mt-1 h-2 rounded bg-mh-desk" aria-hidden="true">
                      <div className="h-2 rounded bg-mh-teal" style={{ width: `${(m.total / max) * 100}%` }} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {LOST_REASON_KEYS.filter((k) => m.counts[k] > 0).sort((a, b) => m.counts[b] - m.counts[a]).map((k) => (
                        <span key={k} className={TAG}>
                          {LOST_REASONS[k]} <span className="font-mono tabular-nums">{m.counts[k]}</span>
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {ended.length > 0 && (
              <div>
                <h3 className="m-0 text-[13px] font-bold text-mh-graphite">Quotes that ended without an order</h3>
                <ul className="m-0 mt-2 list-none divide-y divide-mh-rule p-0">
                  {ended.slice(0, all ? undefined : SHOWN).map((q) => {
                    const label = q.rfq_number ?? 'Request without a number';
                    return (
                      <li key={`${q.rfq_id}:${q.quote_version}`} className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:justify-between" data-testid="ended-quote">
                        <div className="min-w-0 text-sm">
                          <div className="font-mono font-semibold text-mh-graphite [overflow-wrap:anywhere]">
                            {label}
                            {q.quote_version > 1 ? ` v${q.quote_version}` : ''}
                          </div>
                          <div className="text-xs text-mh-muted [overflow-wrap:anywhere]">
                            {[q.company_name, q.status, q.known ? SOURCE[q.known.source] : null].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                        <select
                          aria-label={`Reason for ${label}`}
                          className={`${INPUT} min-h-[44px] w-full sm:w-48`}
                          value={q.known ? (isLostReason(q.known.reason) ? q.known.reason : 'other') : ''}
                          disabled={save.isPending}
                          onChange={(e) => {
                            if (isLostReason(e.target.value)) save.mutate({ quote: q, reason: e.target.value });
                          }}
                        >
                          <option value="" disabled>
                            Reason unknown
                          </option>
                          {LOST_REASON_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {LOST_REASONS[k]}
                            </option>
                          ))}
                        </select>
                      </li>
                    );
                  })}
                </ul>
                {ended.length > SHOWN && !all && (
                  <Button variant="outline" className="mt-2 min-h-[44px]" onClick={() => setAll(true)}>
                    Show all {ended.length}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
