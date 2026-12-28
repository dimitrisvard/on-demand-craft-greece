// One drafted text that waits for the owner (card kind 'draft', roadmap WP 1.2) on the Approvals page.
//
// Rules
//   - The text comes from the drafts row (staff RLS), never from agent_runs; it is shown and sent as plain text.
//   - Waiting: the subject and text are edited in place. "Save text" stores a version and keeps the card open;
//     approving with unsaved changes sends them along, so what is on the screen is what is approved.
//   - Approved and hand-over: the text is fixed; "Copy text and open" copies it and opens the target in a new tab,
//     then "Mark as posted" (or "Not posted"). A web address among the details has a copy button of its own.
//     A draft that already lies at its target (hand_over of the channel, e.g. "Open in Gmail") is only opened.
//   - Made for a phone: one column, 44 px controls, 16 px text in the fields (iOS does not zoom in).
import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/lib/toast';
import { Copy, ExternalLink } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { CARD, pill } from '@/components/dashboard/orders/opsStyles';
import { VERB_LABELS, type AgentRunRow, type DraftCardRow } from '@/types/agent';
import { dashboardDecision, describeAgentError, draftEdits, type AgentApiClient } from '@/utils/agentApi';
import { DRAFT_SUBJECT_MAX, draftChannelInfo, draftChannelLabel, draftTextProblem, handOverWords, isDraftChannel, safeTargetUrl } from '../../../../workers/shared/src/business/drafts';

const TOUCH = 'h-11 px-4';

function formatDay(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Must run inside the click (browsers allow clipboard writes only there). */
async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast.success('Copied');
  } catch {
    toast.error('Copying is blocked; select the text and copy it');
  }
}

export interface DraftCardProps {
  run: AgentRunRow;
  draft: DraftCardRow;
  /** The agent API client, or null while it is not available (buttons disabled). */
  api: AgentApiClient | null;
  highlighted?: boolean;
  onChanged: () => void;
}

/** Mount with key = draft id and version: a new version replaces what is in the fields. */
export function DraftCard({ run, draft, api, highlighted = false, onChanged }: DraftCardProps) {
  const navigate = useNavigate();
  const [subject, setSubject] = useState(draft.subject ?? '');
  const [body, setBody] = useState(draft.body);
  const output = run.output ?? {};
  const verbs = output.allowed_verbs ?? [];
  const labels = output.card?.verb_labels ?? {};
  const label = (verb: string) => labels[verb] ?? VERB_LABELS[verb] ?? verb;
  const waiting = verbs.includes('edit');
  const edits = waiting ? draftEdits(draft, subject, body) : undefined;
  const problem = draftTextProblem({ subject, body });
  const url = safeTargetUrl(draft.target_url);
  const words = handOverWords(draft.channel);
  // The text already lies at the target (a draft in the owner's mailbox): nothing to paste.
  const inPlace = isDraftChannel(draft.channel) && draftChannelInfo(draft.channel).hand_over !== undefined;
  const note = output.card?.lines?.find((l) => l.label === 'Note')?.value;

  const decide = useMutation({
    mutationFn: (verb: string) => {
      if (!api) throw new Error('Agent API unavailable');
      return api.decide(dashboardDecision(run, verb, { edits: verb === 'approve' || verb === 'edit' ? edits : undefined }));
    },
    onSuccess: (result) => {
      toast.success(result.label);
      onChanged();
    },
    onError: (error) => {
      const message = describeAgentError(error);
      toast.error(message.title);
      if (message.refetch) onChanged();
    },
  });
  // A card of a marketplace: its request is made once, then partners can be asked for their cost there.
  const askCost = useMutation({
    mutationFn: () => {
      if (!api) throw new Error('Agent API unavailable');
      return api.start({ v: 1, kind: 'marketplace_request', draft_id: draft.id });
    },
    onSuccess: (result) => navigate(`/dashboard/requests/${result.instance_id}`),
    onError: (error) => toast.error(describeAgentError(error).title),
  });
  const disabled = !api || decide.isPending || !run.approval_token_sha256;

  const byHand = isDraftChannel(draft.channel) && draftChannelInfo(draft.channel).by_hand !== undefined;
  const openLabel = ((isDraftChannel(draft.channel) && draftChannelInfo(draft.channel).open) || 'Open').toLowerCase();
  const verbButton = (verb: string) => (
    <Button
      key={verb}
      variant={verb === 'approve' || verb === 'posted' ? 'default' : 'outline'}
      className={`${TOUCH} ${verb === 'approve' || verb === 'posted' ? 'flex-1' : ''}`}
      disabled={disabled || (verb === 'approve' && problem !== null) || (verb === 'edit' && (!edits || problem !== null))}
      onClick={() => decide.mutate(verb)}
      data-testid={`verb-${verb}`}
    >
      {label(verb)}
    </Button>
  );

  return (
    <article data-testid="draft-card" data-run-id={run.id} className={`${CARD} ${highlighted ? 'border-mh-teal ring-2 ring-mh-teal/40' : ''}`}>
      <header className="space-y-1.5 border-b border-mh-rule px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className={pill('violet')}>{draftChannelLabel(draft.channel)}</Badge>
          {!waiting && <Badge className={pill('amber')}>{words.open}</Badge>}
          {draft.language && <Badge className={pill('slate')}>{draft.language.toUpperCase()}</Badge>}
        </div>
        <h2 className="m-0 break-words text-[15px] font-bold text-mh-graphite">{draft.title}</h2>
        <p className="m-0 text-[12.5px] text-mh-muted">
          {output.draft_mode === 'send' ? 'Approving sends this text.' : waiting ? 'Nothing is sent. After approval you paste the text yourself.' : inPlace ? 'This draft is in your mailbox. Read it there, change what you like and send it yourself; the system does not send it.' : `Approved. Paste the text, then mark it as ${byHand ? 'submitted' : 'posted'}.`} Closes on {formatDay(draft.expires_at)}.
        </p>
      </header>
      <div className="space-y-3 px-4 py-3.5">
        {note && <p className="m-0 rounded-lg border border-red-200 bg-[#FEF2F2] px-3 py-2 text-sm text-[#B91C1C]">{note}</p>}
        {(draft.target || url || draft.details.length > 0) && (
          <dl className="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
            {draft.target && (<><dt className="text-mh-muted">For</dt><dd className="m-0 break-words text-mh-graphite">{draft.target}</dd></>)}
            {url && (
              <>
                <dt className="text-mh-muted">Link</dt>
                <dd className="m-0 min-w-0"><a href={url} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full truncate align-bottom text-mh-teal hover:underline">{url}</a></dd>
              </>
            )}
            {draft.details.map((line, i) => (
              <div key={`${line.label}-${i}`} className="contents">
                <dt className="text-mh-muted">{line.label}</dt>
                {/^https:\/\/\S+$/.test(line.value) ? (
                  <dd className="m-0 flex min-w-0 items-center gap-2 text-mh-graphite">
                    <span className="min-w-0 break-all">{line.value}</span>
                    <Button variant="outline" className="h-11 w-11 shrink-0 p-0" onClick={() => void copy(line.value)} aria-label={`Copy ${line.label.toLowerCase()}`}><Copy className="h-4 w-4" aria-hidden="true" /></Button>
                  </dd>
                ) : (
                  <dd className="m-0 break-words text-mh-graphite">{line.value}</dd>
                )}
              </div>
            ))}
          </dl>
        )}
        {draft.subject !== null && (
          <div className="flex gap-2">
            <Input value={subject} readOnly={!waiting} maxLength={DRAFT_SUBJECT_MAX} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" className="h-11 text-base md:text-base" />
            <Button variant="outline" className="h-11 w-11 shrink-0 p-0" onClick={() => void copy(subject)} aria-label="Copy subject"><Copy className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        )}
        <Textarea
          value={body}
          readOnly={!waiting}
          onChange={(e) => setBody(e.target.value)}
          aria-label="Text"
          rows={Math.min(16, Math.max(6, Math.ceil(body.length / 42) + (body.match(/\n/g)?.length ?? 0)))}
          className="text-base leading-relaxed md:text-base"
          data-testid="draft-text"
        />
        {problem && <p className="m-0 text-sm text-[#B91C1C]">{problem}</p>}
        <div className="flex flex-wrap gap-2">
          {!waiting && url ? (
            <Button asChild className={`${TOUCH} w-full`}>
              <a href={url} target="_blank" rel="noopener noreferrer" onClick={inPlace ? undefined : () => void copy(body)} data-testid="copy-open">
                <ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />
                {inPlace ? words.open : `Copy text and ${openLabel}`}
              </a>
            </Button>
          ) : (
            <Button variant="outline" className={TOUCH} onClick={() => void copy(body)} data-testid="copy-text">
              <Copy className="mr-2 h-4 w-4" aria-hidden="true" />
              Copy text
            </Button>
          )}
          {waiting && verbButton('edit')}
          {waiting && isDraftChannel(draft.channel) && draftChannelInfo(draft.channel).partner_cost && (
            <Button variant="outline" className={TOUCH} disabled={!api || askCost.isPending} onClick={() => askCost.mutate()} data-testid="ask-cost">
              Ask partners for cost
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-mh-rule pt-3">{verbs.filter((v) => v !== 'edit').map(verbButton)}</div>
      </div>
    </article>
  );
}
