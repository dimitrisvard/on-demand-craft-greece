// Quote approval on the dashboard: the draft of a quote_workflows row (prices per line, shipping, the cover text)
// with optional edits, a preview of the stored PDF, and "Approve and send" / "Reject".
//
// Rules
//   - The editor reads the quote under staff RLS and never writes it: an approval is one decision
//     {verb: 'approve', edits} through /api/agent/decision, carrying only the values that changed. microns-ops checks
//     the edits again, re-prices from its own data and re-renders the PDF.
//   - Edits follow the limits decide() applies (validateQuoteEdits); refused values disable the approval.
//   - Totals here are for display only (quantity x unit price per line, up to the minimum order value, plus shipping).
//   - A line with a partner's cost shows cost, margin and price; the margin follows the price typed here (roadmap WP 4.2).
//     The approval names the revision of the prices shown: when a partner's cost changed them meanwhile, microns-ops sends
//     nothing and asks again with the new prices.
//   - A quote with choices (flag quote.options, roadmap WP 2.4) has a grid of quantities and speeds per line (QuoteChoices).
//   - Quality documents (flag quote.quality_docs, roadmap WP 4.5) stand in a block of their own (QuoteDocuments): which ones
//     are on the quote, and the price of each.
//   - Every text from the quote is rendered as text; the PDF is shown from an object URL that is revoked on close.
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { agentQueries, agentRetry, isNotInstalled } from '@/lib/agentDb';
import type { AgentRunRow, QuoteEdits, QuotePricingLine, QuoteWorkflowRow, SimilarQuoteHit } from '@/types/agent';
import { dashboardDecision, describeAgentError, validateQuoteEdits, type AgentApiClient, type PreviewTarget } from '@/utils/agentApi';
import { answerText, AskPartnerButton, usePartnerCostOn } from '@/components/partner-cost/PartnerCost';
import { marginOf, percentText } from '../../../../workers/shared/src/business/partner-cost';
import { roundMoney } from '../../../../workers/shared/src/business/quote-options';
import { choiceEdit, choiceProblem, lineAfter, QuoteChoices, type ChoiceDraft } from './QuoteChoices';
import { documentsAfter, QuoteDocuments, type DocumentsDraft } from './QuoteDocuments';
import { MONO, NUM_TD, NUM_TH, TABLE, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

/** A price as typed: a number with at most two decimals, '.' or ',' as separator; null when empty or not a number. */
function parsePrice(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '' || !/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Number(t);
}

function money(value: number | null | undefined, currency: string): string {
  return typeof value === 'number' && Number.isFinite(value) ? `${currency} ${value.toFixed(2)}` : 'open';
}

/** Why a line has no price, from its code (workers/ops/src/pricing/): 'cut_length_missing' reads "cut length missing". */
const reasonText = (code: string): string =>
  (code === 'flat_unchecked' ? 'the flat pattern was not checked: open it on the request page' : code.replace(/_/g, ' '));

/** The three past quote lines most like a line of this quote. */
function PastQuotes({ hits }: { hits: readonly SimilarQuoteHit[] }) {
  if (hits.length === 0) return null;
  const top = [...hits].sort((a, b) => b.score - a.score).slice(0, 3);
  return (
    <div className="mt-1 text-xs text-mh-muted">
      <span className="font-semibold text-mh-slate">Similar past quotes:</span>
      <ul className="m-0 list-none p-0">
        {top.map((h) => {
          const text = `EUR ${h.unit_price_eur.toFixed(2)}${h.qty ? ` at ${h.qty} pcs` : ''}, ${h.outcome.replace('_', ' ')}, ${Math.round(h.score * 100)} % alike`;
          return (
            <li key={`${h.quote_workflow_id}-${h.line_no}`}>
              {h.rfq_id ? (
                <Link className="text-mh-teal hover:underline" to={`/dashboard/requests/${h.rfq_id}`} target="_blank" rel="noopener noreferrer">
                  {text}
                </Link>
              ) : (
                text
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The edits a form state means: only values that differ from the stored draft. */
function editsFrom(
  lines: readonly QuotePricingLine[],
  prices: Readonly<Record<number, string>>,
  notes: Readonly<Record<number, string>>,
  shipping: { stored: number | null | undefined; text: string },
  drafts: { stored: { subject?: string; body_text?: string } | null | undefined; subject: string; body: string },
): { edits: QuoteEdits; invalid: string | null } {
  const overrides: NonNullable<QuoteEdits['overrides']> = [];
  for (const line of lines) {
    const text = prices[line.line_no] ?? '';
    const note = (notes[line.line_no] ?? '').trim();
    const stored = typeof line.unit_price === 'number' ? line.unit_price : null;
    if (text.trim() === '' && note === '') continue;
    const price = text.trim() === '' ? stored : parsePrice(text);
    if (price === null) return { edits: {}, invalid: `Line ${line.line_no}: enter a price like 12.50` };
    if (price !== stored || note !== '') overrides.push(note === '' ? { line_no: line.line_no, unit_price: price } : { line_no: line.line_no, unit_price: price, note });
  }
  const edits: QuoteEdits = {};
  if (overrides.length > 0) edits.overrides = overrides;
  if (shipping.text.trim() !== '') {
    const value = parsePrice(shipping.text);
    if (value === null) return { edits: {}, invalid: 'Shipping: enter an amount like 25.00' };
    if (value !== (shipping.stored ?? null)) edits.shipping = value;
  }
  const d: { subject?: string; body_text?: string } = {};
  if (drafts.stored && drafts.subject !== (drafts.stored.subject ?? '')) d.subject = drafts.subject;
  if (drafts.stored && drafts.body !== (drafts.stored.body_text ?? '')) d.body_text = drafts.body;
  if (d.subject !== undefined || d.body_text !== undefined) edits.drafts = d;
  return { edits, invalid: null };
}

/** The mails that go out later when the customer does not answer (read only): approving the quote covers them. */
function LaterMails({ drafts }: { drafts: NonNullable<QuoteWorkflowRow['drafts']> }) {
  const mails = [
    ...(drafts.followups ?? []).map((m, i) => ({ label: `Follow-up ${i + 1}`, ...m })),
    ...(drafts.closing ? [{ label: 'Closing question, with four answer links, when the quote is lost or expires', ...drafts.closing }] : []),
  ].filter((m) => m.body_text);
  if (mails.length === 0) return null;
  return (
    <details className="rounded-[10px] border border-mh-rule px-4 text-sm" data-testid="quote-later-mails">
      <summary className="flex min-h-[44px] cursor-pointer items-center font-semibold text-mh-graphite">Mails that follow when there is no answer ({mails.length})</summary>
      <div className="space-y-4 pb-4">
        <p className="m-0 text-mh-muted">Your approval covers these too, unless follow-ups are set to wait for a tap (Settings, Automation flags).</p>
        {mails.map((m) => (
          <div key={m.label}>
            <div className="text-xs text-mh-muted">{m.label}</div>
            <div className="font-semibold text-mh-graphite break-words">{m.subject}</div>
            <p className="m-0 mt-1 whitespace-pre-wrap break-words text-mh-slate">{m.body_text}</p>
          </div>
        ))}
      </div>
    </details>
  );
}

export interface QuoteApprovalEditorProps {
  run: AgentRunRow;
  api: AgentApiClient | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDecided: () => void;
}

export function QuoteApprovalEditor({ run, api, open, onOpenChange, onDecided }: QuoteApprovalEditorProps) {
  const output = run.output ?? {};
  const quoteId = typeof output.quote_workflow_id === 'string' ? output.quote_workflow_id : run.subject_type === 'quote_workflow' ? (run.subject_id ?? null) : null;
  const quote = useQuery({
    queryKey: ['agent-quote', quoteId],
    queryFn: () => agentQueries.getQuoteWorkflow(quoteId as string),
    enabled: open && quoteId !== null,
    retry: agentRetry,
  });
  const row: QuoteWorkflowRow | null = quote.data ?? null;
  // The quality documents have their own block (QuoteDocuments); everything else here is about the parts.
  const lines = useMemo(() => (row?.pricing?.lines ?? []).filter((l) => !l.document), [row]);
  const currency = row?.pricing?.currency ?? row?.currency ?? 'EUR';

  const [prices, setPrices] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [shipping, setShipping] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [choices, setChoices] = useState<Record<number, ChoiceDraft>>({});
  const [documents, setDocuments] = useState<DocumentsDraft>({});
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  useEffect(() => {
    if (!row) return;
    setPrices({});
    setNotes({});
    setChoices({});
    setDocuments({});
    setShipping('');
    setSubject(row.drafts?.subject ?? '');
    setBody(row.drafts?.body_text ?? '');
  }, [row]);

  useEffect(() => () => preview?.revoke(), [preview]);

  const { edits, invalid: refused } = editsFrom(lines, prices, notes, { stored: row?.pricing?.shipping, text: shipping }, { stored: row?.drafts, subject, body });
  const lineCount = row?.pricing?.lines?.length || (typeof output.line_count === 'number' ? output.line_count : 0);

  const priceOf = (line: QuotePricingLine): number | null => {
    const typed = prices[line.line_no];
    if (typed !== undefined && typed.trim() !== '') return parsePrice(typed);
    return typeof line.unit_price === 'number' ? line.unit_price : null;
  };
  const choiceEdits = lines.map((l) => choiceEdit(l, choices[l.line_no], parsePrice));
  const changedChoices = choiceEdits.flatMap((c) => (c.edit ? [c.edit] : []));
  if (changedChoices.length > 0) edits.options = changedChoices;
  const after = Object.fromEntries(lines.map((l, i) => [l.line_no, lineAfter(l, priceOf(l), choiceEdits[i].edit)]));
  const docs = documentsAfter(row?.pricing, documents, parsePrice);
  if (docs.edit) edits.documents = docs.edit;
  const invalid = refused ?? choiceEdits.find((c) => c.invalid)?.invalid ?? docs.invalid;
  const problem = invalid ?? validateQuoteEdits(edits, lineCount) ?? lines.map((l) => choiceProblem(after[l.line_no])).find((p) => p !== null) ?? null;
  const shippingValue = shipping.trim() !== '' ? parsePrice(shipping) : (row?.pricing?.shipping ?? null);
  const unpriced = lines.filter((l) => priceOf(l) === null).length + docs.prices.filter((p) => p === null).length;
  const subtotal = unpriced === 0 && lines.length > 0 ? lines.reduce((sum, l) => sum + roundMoney((priceOf(l) ?? 0) * (l.qty ?? 0)), 0) + docs.prices.reduce<number>((sum, p) => sum + (p ?? 0), 0) : null;
  const minimum = row?.pricing?.basis?.min_order_value ?? 0;
  const surcharge = subtotal === null ? 0 : Math.max(0, minimum - subtotal);
  const net = subtotal === null ? null : subtotal + surcharge + (shippingValue ?? 0);

  const decide = useMutation({
    mutationFn: (verb: 'approve' | 'reject') => {
      if (!api) throw new Error('Agent API unavailable');
      const revision = row?.pricing?.revision;
      return api.decide(verb === 'approve' ? dashboardDecision(run, 'approve', { edits: revision ? { ...edits, revision } : edits }) : dashboardDecision(run, 'reject'));
    },
    onSuccess: (result) => {
      toast.success(result.label);
      onDecided();
    },
    onError: (error) => {
      const message = describeAgentError(error);
      toast.error(message.title);
      if (message.refetch) onDecided();
    },
  });

  const openPreview = async () => {
    if (!api || !row?.quote_pdf_r2_key) return;
    try {
      setPreview(await api.previewFile(row.quote_pdf_r2_key));
    } catch (error) {
      toast.error(describeAgentError(error).title);
    }
  };

  const busy = decide.isPending;
  const partnerCostOn = usePartnerCostOn();
  const revision = row?.pricing?.revision ?? 0;
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto" data-testid="quote-editor">
          <DialogHeader>
            <DialogTitle>{output.card?.title ?? 'Quote approval'}</DialogTitle>
            <DialogDescription>
              Check the prices, change what needs changing, then approve. Only changed values are sent; the PDF is rebuilt from them.
            </DialogDescription>
          </DialogHeader>
          {quote.isLoading && <Skeleton className="h-40 w-full" />}
          {quote.isError && <p className="text-sm text-destructive">{isNotInstalled(quote.error) ? 'The agent layer is not installed yet (database).' : 'The quote could not be loaded.'}</p>}
          {!quote.isLoading && !quote.isError && quoteId === null && <p className="text-sm text-mh-muted">This card has no quote attached.</p>}
          {row && (
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge className={pill('slate')}>Version <span className="font-mono">{row.quote_version}</span></Badge>
                <Badge className={pill('blue')}>{row.status}</Badge>
                {unpriced > 0 && <Badge className={pill('red')}>{unpriced} line(s) without a price</Badge>}
                {row.quote_pdf_r2_key && (
                  <Button size="sm" variant="outline" onClick={openPreview} disabled={!api}>
                    Preview PDF
                  </Button>
                )}
                {partnerCostOn && api && <AskPartnerButton api={api} rfqId={row.rfq_id} />}
              </div>
              {revision > 0 && (
                <p className="m-0 rounded-lg border border-mh-rule bg-mh-paper px-3 py-2 text-sm text-mh-slate" data-testid="quote-repriced">
                  A partner's cost changed the prices after the first draft. Check them below: the PDF may still show the old ones. It is made again when you approve.
                </p>
              )}
              <div className="overflow-hidden rounded-[10px] border border-mh-rule">
              <Table className={TABLE}>
                <TableHeader>
                  <TableRow>
                    <TableHead className={TH}>#</TableHead>
                    <TableHead className={TH}>Part</TableHead>
                    <TableHead className={`${TH} ${NUM_TH}`}>Qty</TableHead>
                    <TableHead className={TH}>Suggested</TableHead>
                    <TableHead className={TH}>Unit price</TableHead>
                    <TableHead className={TH}>Note</TableHead>
                    <TableHead className={`${TH} ${NUM_TH}`}>Line total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line) => {
                    const price = priceOf(line);
                    const margin = line.partner_cost && price !== null ? marginOf(price, line.partner_cost.unit_cost) : null;
                    return (
                      <TableRow key={line.line_no}>
                        <TableCell className={`${TD} ${MONO} text-mh-muted`}>{line.line_no}</TableCell>
                        <TableCell className={`${TD} min-w-[10rem] max-w-[16rem]`}>
                          <div className="font-semibold text-mh-graphite break-words">{line.product_name || '-'}</div>
                          <div className="text-xs text-mh-muted break-words">{[line.material?.text, line.process].filter(Boolean).join(' · ')}</div>
                          {line.manual && line.manual_reasons && line.manual_reasons.length > 0 && <div className="text-xs text-destructive">{line.manual_reasons.map(reasonText).join(', ')}</div>}
                          {(partnerCostOn || line.partner_price) && line.partner_cost && (
                            <div className="mt-1 text-xs text-mh-slate" data-testid={`partner-cost-${line.line_no}`}>
                              <span className="font-semibold">Partner cost:</span> {answerText({ line_no: line.line_no, part_id: null, cannot_make: false, costs: [line.partner_cost], lead_time_days: line.partner_cost.lead_time_days, note: '' })}
                              {margin !== null && (
                                <div className={margin < 0 ? 'text-destructive' : ''}>
                                  <span className="font-semibold">Margin at this price:</span> {percentText(margin)}
                                  {margin < 0 && ' (below the cost)'}
                                </div>
                              )}
                              {line.partner_cost.note && <div className="whitespace-pre-line text-mh-muted [overflow-wrap:anywhere]">{line.partner_cost.note}</div>}
                            </div>
                          )}
                          <PastQuotes hits={row.pricing?.similar?.find((s) => s.line_no === line.line_no)?.hits ?? []} />
                        </TableCell>
                        <TableCell className={`${TD} ${NUM_TD}`}>{line.qty ?? '-'}</TableCell>
                        <TableCell className={`${TD} ${MONO} whitespace-nowrap`}>{money(line.partner_price?.unit_price ?? line.suggested_unit_price, currency)}
                          {line.partner_price && <div className="w-32 whitespace-normal font-sans text-xs text-mh-muted">from the cost, {percentText(line.partner_price.margin)} margin</div>}
                          {line.partner_price && typeof line.suggested_unit_price === 'number' && <div className="font-sans text-xs text-mh-muted">calculator {money(line.suggested_unit_price, currency)}</div>}
                        </TableCell>
                        <TableCell className={TD}>
                          <Input
                            aria-label={`Unit price of line ${line.line_no}`}
                            className="w-28 font-mono"
                            inputMode="decimal"
                            placeholder={typeof line.unit_price === 'number' ? line.unit_price.toFixed(2) : 'price'}
                            value={prices[line.line_no] ?? ''}
                            onChange={(e) => setPrices((p) => ({ ...p, [line.line_no]: e.target.value }))}
                          />
                        </TableCell>
                        <TableCell className={TD}>
                          <Input
                            aria-label={`Note of line ${line.line_no}`}
                            className="w-40"
                            maxLength={500}
                            value={notes[line.line_no] ?? ''}
                            onChange={(e) => setNotes((n) => ({ ...n, [line.line_no]: e.target.value }))}
                          />
                        </TableCell>
                        <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap font-semibold text-mh-graphite`}>{money(price !== null && typeof line.qty === 'number' ? price * line.qty : null, currency)}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
              <QuoteChoices lines={lines} after={after} drafts={choices} onChange={(n, d) => setChoices((c) => ({ ...c, [n]: d }))} money={(n) => money(n, currency)} />
              <QuoteDocuments pricing={row.pricing} draft={documents} onChange={setDocuments} money={(n) => money(n, currency)} />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="agent-quote-shipping">Shipping</Label>
                  <Input
                    id="agent-quote-shipping"
                    inputMode="decimal"
                    placeholder={typeof row.pricing?.shipping === 'number' ? row.pricing.shipping.toFixed(2) : 'amount'}
                    value={shipping}
                    onChange={(e) => setShipping(e.target.value)}
                  />
                </div>
                <div className="space-y-1 text-sm">
                  <div className="text-mh-graphite">Net total{lines.some((l) => l.options) ? ' as requested' : ''} (display only): <span className="font-mono font-semibold">{money(net, currency)}</span></div>
                  {surcharge > 0 && <div className="text-mh-muted">With {money(surcharge, currency)} up to the minimum order value of {money(minimum, currency)}.</div>}
                  <div className="text-mh-muted">VAT and the final total are set on the quote.</div>
                </div>
              </div>
              {row.drafts && (
                <div className="space-y-2">
                  <div className="space-y-1">
                    <Label htmlFor="agent-quote-subject">E-mail subject</Label>
                    <Input id="agent-quote-subject" maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="agent-quote-body">E-mail text</Label>
                    <Textarea id="agent-quote-body" rows={8} maxLength={10_000} value={body} onChange={(e) => setBody(e.target.value)} />
                  </div>
                  <LaterMails drafts={row.drafts} />
                </div>
              )}
              {problem && (
                <p className="text-sm text-destructive" data-testid="quote-edit-problem">
                  {problem}
                </p>
              )}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={!api || busy || !run.approval_token_sha256} onClick={() => decide.mutate('reject')}>
              Reject
            </Button>
            <Button disabled={!api || busy || !row || problem !== null || !run.approval_token_sha256} onClick={() => decide.mutate('approve')} data-testid="quote-approve">
              Approve and send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={preview !== null}
        onOpenChange={(o) => {
          if (!o) setPreview(null);
        }}
      >
        <DialogContent className="max-w-5xl h-[90vh]">
          <DialogHeader>
            <DialogTitle>Quote PDF</DialogTitle>
          </DialogHeader>
          {preview && <iframe title="Quote PDF" src={preview.href} className="w-full h-full min-h-[70vh] border-0" />}
        </DialogContent>
      </Dialog>
    </>
  );
}
