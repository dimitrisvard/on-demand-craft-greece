// "Ask partner for cost" on the dashboard (roadmap WP 4.1): the card on a request (PartnerCostCard), the button with its
// dialog (AskPartnerButton, also on the quote editor) and the costs that came back.
//
// Rules
//   - Nothing is shown while the flag quote.partner_cost_link is off, and nothing is sent before "Send to partner" is
//     pressed. The dialog shows every text, file and mail the partner gets; the texts are sent as they stand here.
//   - The customer's own words are shown to staff only. microns-ops refuses a text with the customer's name or a contact
//     and says in which line; the sentence is shown in the dialog.
//   - The id of a request is made here and kept while the form does not change, so a second press after a lost answer
//     cannot send a second mail.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { CARD, CARD_HEAD, CARD_TITLE, INPUT, MONO, pill, type PillTone } from '@/components/dashboard/orders/opsStyles';
import { agentQueries } from '@/lib/agentDb';
import { AgentApiRequestError, describeAgentError, useAgentApi, type AgentApiClient } from '@/utils/agentApi';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { QUALITY_DOC_NAMES } from '../../../workers/shared/src/business/quality-docs';
import {
  areQuantities,
  LIMITS,
  PARTNER_COST_FLAG,
  PARTNER_LANGUAGES,
  type OfferFile,
  type OfferLine,
  type PartnerAnswer,
  type PartnerAskBody,
  type PartnerCostState,
  type PartnerRequestView,
} from '../../../workers/shared/src/business/partner-cost';

const FIELD = `${INPUT} !h-11 w-full !text-base sm:!text-sm`;
const LABEL = 'flex min-w-0 flex-col gap-1 text-[12.5px] font-semibold text-mh-slate';
const LANGUAGE_NAMES = new Intl.DisplayNames(['en'], { type: 'language' });

/** True once the flag is known to be on. */
export function usePartnerCostOn(): boolean {
  const flags = useQuery({ queryKey: ['agent-flags'], queryFn: () => agentQueries.listFlags(), retry: false, staleTime: 60_000 });
  return flags.data?.some((f) => f.key === PARTNER_COST_FLAG && f.enabled) ?? false;
}

function usePartnerCosts(api: AgentApiClient | null, rfqId: string, enabled: boolean) {
  return useQuery({ queryKey: ['partner-costs', rfqId], queryFn: () => (api as AgentApiClient).partnerCosts(rfqId), enabled: enabled && api !== null, retry: false });
}

/** '10, 50, 200' as ascending numbers, or null. */
export function quantitiesOf(text: string): number[] | null {
  const parts = text.split(/[\s,;/]+/).filter(Boolean);
  if (!parts.every((p) => /^\d{1,7}$/.test(p))) return null;
  const list = [...new Set(parts.map(Number))].sort((a, b) => a - b);
  return areQuantities(list) ? list : null;
}

const eur = (n: number) => `€${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

/** One answered line in words. */
export function answerText(a: PartnerAnswer): string {
  if (a.cannot_make) return 'cannot make it';
  return `${a.costs.map((c) => `${c.quantity} pcs ${eur(c.unit_cost)} each`).join(', ')}; ${a.lead_time_days} working days`;
}

interface LineForm {
  on: boolean;
  name: string;
  material: string;
  thickness: string;
  finish: string;
  tolerance: string;
  note: string;
  quantities: string;
  files: Set<string>;
}

const formOf = (l: OfferLine): LineForm => ({
  on: true, name: l.name, material: l.material, thickness: l.thickness, finish: l.finish, tolerance: l.tolerance, note: l.note, quantities: l.quantities.join(', '), files: new Set(l.files.map((f) => f.id)),
});

function toggled(set: Set<string>, id: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

async function openFile(api: AgentApiClient, f: OfferFile): Promise<void> {
  if (f.path.startsWith('cad/')) return void (await api.openFile(f.path, f.label));
  const tab = window.open('', '_blank');
  const url = await getSignedUrl(f.path);
  if (tab) {
    tab.opener = null;
    tab.location.href = url;
  } else window.location.assign(url);
}

function FileChoice({ api, files, chosen, onToggle }: { api: AgentApiClient; files: OfferFile[]; chosen: Set<string>; onToggle: (id: string) => void }) {
  return (
    <ul className="m-0 list-none space-y-1 p-0">
      {files.map((f) => (
        <li key={f.id} className="flex items-center gap-2">
          <label className="flex min-h-[44px] min-w-0 flex-1 items-center gap-3 text-sm text-mh-slate">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={chosen.has(f.id)} onChange={() => onToggle(f.id)} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{f.label}</span>
          </label>
          <Button type="button" size="sm" variant="ghost" className="h-11 shrink-0" onClick={() => void openFile(api, f).catch(() => toast.error('The file could not be opened'))} aria-label={`Open ${f.label}`}>
            Open
          </Button>
        </li>
      ))}
    </ul>
  );
}

function AskForm({ api, rfqId, state, onSent }: { api: AgentApiClient; rfqId: string; state: PartnerCostState; onSent: () => void }) {
  const usable = state.partners.filter((p) => p.has_address);
  const first = usable.find((p) => p.id === state.suggested_partner_id) ?? usable[0];
  const [partnerId, setPartnerId] = useState(first?.id ?? '');
  const [language, setLanguage] = useState(first?.language ?? 'en');
  const [remind, setRemind] = useState(true);
  const [checked, setChecked] = useState(false);
  const [forms, setForms] = useState<Record<number, LineForm>>(() => Object.fromEntries(state.lines.map((l) => [l.line_no, formOf(l)])));
  const [shared, setShared] = useState(() => new Set(state.files.map((f) => f.id)));
  const [documents, setDocuments] = useState(() => new Set<string>(state.documents?.requested ?? []));
  const [problems, setProblems] = useState<string[]>([]);
  const attempt = useRef({ form: '', id: '' });

  const set = (no: number, patch: Partial<LineForm>) => setForms((all) => ({ ...all, [no]: { ...all[no], ...patch } }));
  const asked = state.lines.filter((l) => forms[l.line_no].on);
  const fileCount = shared.size + asked.reduce((n, l) => n + forms[l.line_no].files.size, 0);
  const mail = state.mails[language] ?? state.mails.en;

  const send = useMutation({
    mutationFn: (body: PartnerAskBody) => api.askPartner(body),
    onSuccess: (done) => {
      if (done.status === 'sent') {
        toast.success('Sent to the partner');
        onSent();
      } else setProblems(['The mail could not be sent. Nothing reached the partner; press "Send to partner" to try again.']);
    },
    onError: (error) => {
      if (error instanceof AgentApiRequestError && error.code === 'needs_first') setProblems([...error.needs]);
      else setProblems([describeAgentError(error).title]);
    },
  });

  const submit = () => {
    const wrong: string[] = [];
    if (!partnerId) wrong.push('Choose a partner.');
    if (asked.length === 0) wrong.push('Choose at least one line.');
    for (const l of asked) {
      if (forms[l.line_no].name.trim() === '') wrong.push(`Line ${l.line_no}: enter a name.`);
      if (!quantitiesOf(forms[l.line_no].quantities)) wrong.push(`Line ${l.line_no}: enter 1 to ${LIMITS.quantities} whole quantities, for example 10, 50, 200.`);
    }
    if (fileCount > 0 && !checked) wrong.push('Look at the files and confirm that they do not show the customer.');
    setProblems(wrong);
    if (wrong.length) return;
    const body = {
      v: 1 as const,
      op: 'ask' as const,
      rfq_id: rfqId,
      partner_id: partnerId,
      language,
      remind,
      files_checked: checked,
      lines: asked.map((l) => {
        const { on: _on, quantities, files, ...texts } = forms[l.line_no];
        return { line_no: l.line_no, ...texts, quantities: quantitiesOf(quantities) as number[], files: l.files.map((f) => f.id).filter((id) => files.has(id)) };
      }),
      files: state.files.map((f) => f.id).filter((id) => shared.has(id)),
      ...(state.documents && documents.size > 0 ? { documents: state.documents.available.filter((k) => documents.has(k)) } : {}),
    };
    const form = JSON.stringify(body);
    if (attempt.current.form !== form) attempt.current = { form, id: crypto.randomUUID() };
    send.mutate({ ...body, id: attempt.current.id });
  };

  if (usable.length === 0) return <p className="m-0 text-sm text-mh-slate">No active partner has an e-mail address yet. Add one on the production partners page first.</p>;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          Partner
          <select
            className={FIELD}
            value={partnerId}
            onChange={(e) => {
              setPartnerId(e.target.value);
              setLanguage(usable.find((p) => p.id === e.target.value)?.language ?? 'en');
            }}
          >
            {usable.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          Language of the page and the mail
          <select className={FIELD} value={language} onChange={(e) => setLanguage(e.target.value)}>
            {PARTNER_LANGUAGES.map((l) => (
              <option key={l} value={l}>{LANGUAGE_NAMES.of(l)}</option>
            ))}
          </select>
        </label>
      </div>

      <p className="m-0 text-sm text-mh-slate">The partner sees exactly the texts and files below, never the customer, your prices or your margin.</p>

      {state.lines.map((l) => {
        const f = forms[l.line_no];
        const text = (key: 'name' | 'material' | 'thickness' | 'finish' | 'tolerance', label: string) => (
          <label className={LABEL}>
            {label}
            <input className={FIELD} maxLength={LIMITS.text} value={f[key]} onChange={(e) => set(l.line_no, { [key]: e.target.value })} />
          </label>
        );
        return (
          <section key={l.line_no} className="rounded-[10px] border border-mh-rule p-3 sm:p-4" aria-label={`Line ${l.line_no}`}>
            <label className="flex min-h-[44px] items-center gap-3 text-[15px] font-bold text-mh-graphite">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={f.on} onChange={() => set(l.line_no, { on: !f.on })} />
              <span className="min-w-0 [overflow-wrap:anywhere]">Line {l.line_no}: {f.name || 'no name'}</span>
            </label>
            {f.on && (
              <div className="mt-2 space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  {text('name', 'Name')}
                  <label className={LABEL}>
                    Quantities (up to {LIMITS.quantities})
                    <input className={FIELD} value={f.quantities} onChange={(e) => set(l.line_no, { quantities: e.target.value })} />
                  </label>
                  {text('material', 'Material')}
                  {text('thickness', 'Thickness')}
                  {text('finish', 'Surface finish')}
                  {text('tolerance', 'Tolerance')}
                </div>
                <label className={LABEL}>
                  Remark for the partner
                  <textarea className={`${INPUT} !h-auto w-full py-2 !text-base sm:!text-sm`} rows={2} maxLength={LIMITS.lineNote} value={f.note} onChange={(e) => set(l.line_no, { note: e.target.value })} />
                </label>
                {l.customer_text && (
                  <details className="text-sm text-mh-slate">
                    <summary className="min-h-[44px] cursor-pointer py-2.5 font-semibold text-mh-teal">What the customer wrote (not sent)</summary>
                    <p className="m-0 whitespace-pre-line rounded-lg bg-mh-paper p-3 [overflow-wrap:anywhere]">{l.customer_text}</p>
                  </details>
                )}
                {l.files.length > 0 && <FileChoice api={api} files={l.files} chosen={f.files} onToggle={(id) => set(l.line_no, { files: toggled(f.files, id) })} />}
              </div>
            )}
          </section>
        );
      })}

      {state.files.length > 0 && (
        <section className="rounded-[10px] border border-mh-rule p-3 sm:p-4">
          <h3 className="m-0 text-[15px] font-bold text-mh-graphite">Files without a line</h3>
          <FileChoice api={api} files={state.files} chosen={shared} onToggle={(id) => setShared((s) => toggled(s, id))} />
        </section>
      )}

      {state.documents && (
        <fieldset className="m-0 min-w-0 rounded-[10px] border border-mh-rule p-3 sm:p-4" data-testid="partner-documents">
          <legend className="float-left m-0 w-full p-0 text-[15px] font-bold text-mh-graphite">Quality documents to supply with the parts</legend>
          <p className="clear-both m-0 text-sm text-mh-muted">
            {state.documents.requested.length > 0 ? 'Ticked: what the customer asked for.' : 'The customer asked for none.'} The partner sees the ticked names and is asked to note what a document costs.
          </p>
          {state.documents.available.map((k) => (
            <label key={k} className="flex min-h-[44px] items-center gap-3 text-sm text-mh-slate">
              <input type="checkbox" className="h-5 w-5 shrink-0" checked={documents.has(k)} onChange={() => setDocuments((s) => toggled(s, k))} />
              <span className="min-w-0 [overflow-wrap:anywhere]">{QUALITY_DOC_NAMES[k]}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="space-y-1">
        {fileCount > 0 && (
          <label className="flex min-h-[44px] items-center gap-3 text-sm text-mh-graphite">
            <input type="checkbox" className="h-5 w-5 shrink-0" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
            <span>I looked at the ticked files. They do not show the customer&apos;s name or contact.</span>
          </label>
        )}
        <label className="flex min-h-[44px] items-center gap-3 text-sm text-mh-graphite">
          <input type="checkbox" className="h-5 w-5 shrink-0" checked={remind} onChange={(e) => setRemind(e.target.checked)} />
          <span>Send one reminder if there is no answer after 24 hours</span>
        </label>
      </div>

      <details className="text-sm text-mh-slate">
        <summary className="min-h-[44px] cursor-pointer py-2.5 font-semibold text-mh-teal">Read the mail{remind ? ' and the reminder' : ''}</summary>
        <div className="space-y-3 rounded-lg bg-mh-paper p-3">
          <p className="m-0 font-semibold text-mh-graphite">{mail.subject}</p>
          <p className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{mail.text}</p>
          {remind && (
            <>
              <p className="m-0 border-t border-mh-rule pt-3 font-semibold text-mh-graphite">{mail.reminder_subject}</p>
              <p className="m-0 whitespace-pre-line [overflow-wrap:anywhere]">{mail.reminder_text}</p>
            </>
          )}
        </div>
      </details>

      {problems.length > 0 && (
        <ul role="alert" className="m-0 list-disc space-y-1 rounded-lg border border-red-200 bg-[#FEF2F2] py-3 pl-8 pr-3 text-sm text-[#B91C1C]">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <DialogFooter>
        <Button className="h-11" disabled={send.isPending} onClick={submit}>
          {send.isPending ? 'Sending…' : 'Send to partner'}
        </Button>
      </DialogFooter>
    </div>
  );
}

/** The button and its dialog. onSent runs after the mail went out. */
export function AskPartnerButton({ api, rfqId, size = 'sm', onSent }: { api: AgentApiClient; rfqId: string; size?: 'sm' | 'default'; onSent?: () => void }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const costs = usePartnerCosts(api, rfqId, open);
  return (
    <>
      <Button size={size} variant="outline" onClick={() => setOpen(true)}>
        Ask partner for cost
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto" data-testid="ask-partner">
          <DialogHeader>
            <DialogTitle>Ask partner for cost</DialogTitle>
            <DialogDescription>The partner gets a link by mail and enters his cost and lead time. He needs no login.</DialogDescription>
          </DialogHeader>
          {costs.isLoading && <Skeleton className="h-48 w-full" />}
          {costs.isError && <p className="m-0 text-sm text-[#B91C1C]">{describeAgentError(costs.error).title}</p>}
          {costs.data && (costs.data.lines.length > 0 ? (
            <AskForm
              api={api}
              rfqId={rfqId}
              state={costs.data}
              onSent={() => {
                setOpen(false);
                void client.invalidateQueries({ queryKey: ['partner-costs', rfqId] });
                onSent?.();
              }}
            />
          ) : (
            <p className="m-0 text-sm text-mh-slate">This request has no lines yet.</p>
          ))}
        </DialogContent>
      </Dialog>
    </>
  );
}

const STATUS: Record<PartnerRequestView['status'], [PillTone, string]> = {
  draft: ['amber', 'not sent'],
  failed: ['red', 'mail failed'],
  sent: ['blue', 'waiting for the partner'],
  answered: ['green', 'answered'],
  cancelled: ['slate', 'withdrawn'],
  expired: ['slate', 'expired'],
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function RequestRow({ r, busy, onCancel }: { r: PartnerRequestView; busy: boolean; onCancel: () => void }) {
  const [tone, word] = STATUS[r.status];
  const names = new Map(r.lines.map((l) => [l.line_no, l.name]));
  return (
    <li className="list-none space-y-2 border-b border-mh-rule px-4 py-3 last:border-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold text-mh-graphite [overflow-wrap:anywhere]">{r.partner ?? 'Deleted partner'}</span>
        <Badge className={pill(tone)}>{word}</Badge>
        <span className="text-[13px] text-mh-muted">
          {r.submitted_at ? `answered ${day(r.submitted_at)}` : r.sent_at ? `sent ${day(r.sent_at)}, open until ${day(r.expires_at)}` : ''}
          {r.reminded_at && !r.submitted_at ? (r.reminder_failed ? ', reminder could not be sent' : ', reminded') : ''}
        </span>
        {(r.status === 'sent' || r.status === 'answered' || r.status === 'failed' || r.status === 'draft') && (
          <Button size="sm" variant="ghost" className="ml-auto h-11" disabled={busy} onClick={onCancel}>
            Withdraw
          </Button>
        )}
      </div>
      {r.answers.length > 0 && (
        <ul className="m-0 list-none space-y-1.5 p-0 text-sm text-mh-slate">
          {r.answers.map((a) => (
            <li key={a.line_no}>
              <span className="font-semibold">{a.line_no}. {names.get(a.line_no)}</span>: <span className={MONO}>{answerText(a)}</span>
              {a.note && <p className="m-0 whitespace-pre-line text-[13px] text-mh-muted [overflow-wrap:anywhere]">{a.note}</p>}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The card on the page of a request; nothing while the flag is off. */
export function PartnerCostCard({ rfqId }: { rfqId: string }) {
  const on = usePartnerCostOn();
  return on ? <PartnerCostCardOn rfqId={rfqId} /> : null;
}

function PartnerCostCardOn({ rfqId }: { rfqId: string }) {
  const probe = useAgentApi();
  const api = probe.data?.available ? probe.data.client : null;
  const client = useQueryClient();
  const costs = usePartnerCosts(api, rfqId, true);
  const cancel = useMutation({
    mutationFn: (id: string) => (api as AgentApiClient).cancelPartnerCost(id),
    onSuccess: () => toast.success('The link is closed'),
    onError: (error) => toast.error(describeAgentError(error).title),
    onSettled: () => client.invalidateQueries({ queryKey: ['partner-costs', rfqId] }),
  });
  if (!api) return null;
  const requests = costs.data?.requests ?? [];
  return (
    <section className={`${CARD} min-w-0`} data-testid="partner-costs">
      <div className={CARD_HEAD}>
        <h2 className={CARD_TITLE}>Partner costs</h2>
        <AskPartnerButton api={api} rfqId={rfqId} />
      </div>
      {costs.isLoading ? (
        <Skeleton className="m-4 h-10" />
      ) : costs.isError ? (
        <p className="m-0 px-4 py-3 text-sm text-[#B91C1C]">The partner costs could not be loaded.</p>
      ) : requests.length === 0 ? (
        <p className="m-0 px-4 py-3 text-sm text-mh-muted">No partner was asked yet.</p>
      ) : (
        <ul className="m-0 p-0">
          {requests.map((r) => (
            <RequestRow key={r.id} r={r} busy={cancel.isPending} onCancel={() => window.confirm('Close this link? The partner can no longer open it, and his cost no longer counts.') && cancel.mutate(r.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The address of the page with invented data, on the card of the switch (ADMIN). */
export function PartnerSampleLink({ api }: { api: AgentApiClient }) {
  const [url, setUrl] = useState('');
  const [language, setLanguage] = useState('el');
  const field = useRef<HTMLInputElement>(null);
  const load = useMutation({ mutationFn: () => api.partnerSampleUrl(), onSuccess: setUrl, onError: (error) => toast.error(describeAgentError(error).title) });
  const address = useMemo(() => (url ? `${url}?lang=${language}` : ''), [url, language]);
  useEffect(() => field.current?.select(), [url]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      toast.success('Address copied');
    } catch {
      field.current?.select();
      toast.error('Copy the marked address yourself');
    }
  };
  return (
    <div className="mt-3 rounded-lg border border-mh-rule bg-mh-paper px-3 py-2.5 text-sm text-mh-slate" data-testid="partner-sample">
      <p className="m-0">See the page your partner would get, with invented parts. It works while this switch is off, saves nothing, and you can send the address to your partner to show him.</p>
      {url === '' ? (
        <Button type="button" variant="outline" className="mt-2 h-11" disabled={load.isPending} onClick={() => load.mutate()}>
          Show the example address
        </Button>
      ) : (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className={LABEL}>
            Language
            <select className={`${INPUT} !h-11 !text-base sm:!text-sm`} value={language} onChange={(e) => setLanguage(e.target.value)}>
              {PARTNER_LANGUAGES.map((l) => (
                <option key={l} value={l}>{LANGUAGE_NAMES.of(l)}</option>
              ))}
            </select>
          </label>
          <label className={`${LABEL} flex-1 basis-48`}>
            Address
            <input ref={field} readOnly className={`${FIELD} font-mono`} value={address} />
          </label>
          <Button type="button" className="h-11" onClick={() => void copy()}>
            Copy
          </Button>
          <a href={address} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center px-2 font-semibold text-mh-teal hover:underline">
            Open
          </a>
        </div>
      )}
    </div>
  );
}
