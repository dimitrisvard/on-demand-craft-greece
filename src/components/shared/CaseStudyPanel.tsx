// "Case study" of one order (roadmap WP 7.4), for staff on the order page: whether the customer was asked, what he
// allowed, his photos, the article, and "Withdraw consent", which takes everything offline.
//
// Rules
//   - Everything goes through /functions/v1/case-study. While agent.case_studies is off and nothing was asked about this
//     order it renders nothing; a study that exists stays visible, so a consent can always be taken back.
//   - The approvals themselves (ask the customer, publish) are on the Approvals page and in Telegram.
//   - English, like the rest of the dashboard.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { supabase } from '@/integrations/supabase/client';
import { CASE_STUDY_SCOPES, NO_PERMISSIONS, type CaseStudyPermissions, type CaseStudyScope, type CaseStudyState } from '../../../workers/shared/src/business/case-studies';

const URL_BASE = '/functions/v1/case-study';
type Study = NonNullable<CaseStudyState['study']>;

const SCOPE: Record<CaseStudyScope, string> = { name: 'Company name', logo: 'Logo', photos: 'Photos', quantity: 'Quantity', lead_time: 'Time from order to delivery' };
const REASONS: Record<string, string> = {
  cancelled: 'the order was cancelled',
  no_recipient: 'there is no e-mail address',
  nda: 'a non-disclosure agreement belongs to the request',
  no_facts: 'neither the material nor the process is known',
  low_rating: 'the customer gave three stars or fewer',
  mail_trouble: 'a mail about this order came back or was reported',
  no_consent: 'the customer wants no such mails',
  unsubscribed: 'the customer has unsubscribed',
  asked_before: 'the customer was asked about another order before and did not agree',
  no_usable_text: 'the drafted text did not pass the checks twice',
  draft_failed: 'the text could not be drafted',
};
const ERRORS: Record<string, string> = {
  switched_off: 'Case studies are switched off.',
  already_asked: 'The customer has been asked already.',
  not_asked: 'The customer has not been asked.',
  draft_waits: 'A draft is still waiting for your decision.',
  not_stored: 'The consent could not be stored. Nothing was changed. Please try again.',
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB');

async function send(path: string, body?: Record<string, unknown>): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(`${URL_BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, Authorization: `Bearer ${data?.session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function Photo({ orderId, id, label }: { orderId: string; id: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    void send(`/photo?order=${orderId}&photo=${id}`).then(async (r) => {
      if (!r.ok) return;
      const blob = await r.blob();
      if (gone) return;
      url = URL.createObjectURL(blob);
      setSrc(url);
    }).catch(() => undefined);
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [orderId, id]);
  return src
    ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={label} className="h-28 w-28 rounded-lg border border-mh-rule object-cover" /></a>
    : <div className="h-28 w-28 rounded-lg border border-mh-rule bg-mh-tint" />;
}

const isOver = (s: Study) => !s.draft || !['pending', 'approved', 'sent'].includes(s.draft.status);

/** One sentence: where it stands. */
function standing(s: Study): string {
  const why = s.reason ? REASONS[s.reason] ?? s.reason.replace(/_/g, ' ') : '';
  switch (s.status) {
    case 'proposed': return isOver(s) ? 'The question was not sent: its card was rejected or ran out. It is not shown again.' : 'A card asks you whether this customer may be asked.';
    case 'skipped': return `The customer is not asked${why ? `: ${why}` : ''}.`;
    case 'blocked': return 'The customer is not asked about this order.';
    case 'asked': return `Asked on ${s.asked_at ? day(s.asked_at) : ''}. No answer yet.`;
    case 'declined': return 'The customer said no. Nothing is published and he is not asked again.';
    case 'agreed':
      if (why) return `The customer agreed, but there is no article: ${why}.`;
      if (s.photos.length > 0 || s.without_photos) return 'The customer agreed. The article is being drafted.';
      return s.permissions.photos ? 'The customer agreed. His photos are missing; he adds them with the link in our mail.' : 'The customer agreed, but not to photos.';
    case 'drafted': return isOver(s) ? 'The drafted article was not published: its card was rejected or ran out.' : 'The drafted article waits for your approval.';
    case 'published': return `Published${s.published_at ? ` on ${day(s.published_at)}` : ''}.`;
    case 'withdrawn': return `The consent was taken back${s.withdrawn_at ? ` on ${day(s.withdrawn_at)}` : ''}. The article and the photos are offline.`;
  }
}

export default function CaseStudyPanel({ orderId }: { orderId: string }) {
  const [state, setState] = useState<CaseStudyState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [scope, setScope] = useState<CaseStudyPermissions>({ ...NO_PERMISSIONS });

  useEffect(() => {
    let gone = false;
    setState(null);
    setRecording(false);
    setScope({ ...NO_PERMISSIONS });
    void send(`?order=${encodeURIComponent(orderId)}`)
      .then(async (r) => (r.ok ? ((await r.json()) as CaseStudyState) : null))
      .catch(() => null)
      .then((s) => { if (!gone) setState(s); });
    return () => { gone = true; };
  }, [orderId]);

  const act = useCallback(async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      const r = await send('', { order_id: orderId, action, ...extra });
      const body = (await r.json().catch(() => null)) as (CaseStudyState & { error?: string }) | null;
      if (r.ok && body) {
        setState(body);
        setRecording(false);
      } else setError(ERRORS[body?.error ?? ''] ?? 'That did not work. Please load the page again.');
    } catch {
      setError('That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  }, [orderId]);

  if (!state || (!state.enabled && !state.study)) return null;
  const s = state.study;
  const live = s !== null && ['agreed', 'drafted', 'published'].includes(s.status);
  const scopes = CASE_STUDY_SCOPES.filter((x) => x !== 'name' || s?.customer_name);
  const on = state.enabled;

  return (
    <Card className="min-w-0 rounded-[10px] border-mh-rule shadow-none" data-case-study="">
      <CardHeader className="border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Case study</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 px-4 pt-4 text-sm text-mh-graphite">
        <p>{s ? standing(s) : 'The customer has not been asked. You get a card some days after the delivery.'}</p>
        {!on && <p className="text-mh-muted">Case studies are switched off. You can still withdraw the consent.</p>}

        {live && s && (
          <>
            <div>
              <p className="font-semibold">The customer allows</p>
              <ul className="mt-1 list-disc pl-5 text-mh-muted">
                <li>Material and process</li>
                {CASE_STUDY_SCOPES.filter((x) => s.permissions[x]).map((x) => <li key={x}>{SCOPE[x]}{x === 'name' && s.customer_name ? `: ${s.customer_name}` : ''}</li>)}
              </ul>
              {!s.permissions.name && <p className="mt-1 font-semibold">Do not name this customer.</p>}
              {s.permissions.logo && <p className="mt-1 text-mh-muted">The logo is not added by the system.</p>}
              {s.text_version && <p className="mt-1 text-mh-muted">Text: {s.text_version}{s.answered_at ? `, ${day(s.answered_at)}` : ''}</p>}
            </div>
            {s.photos.length > 0 && (
              <ul className="flex flex-wrap gap-3">
                {s.photos.map((p, i) => <li key={p.id}><Photo orderId={orderId} id={p.id} label={`Photo ${i + 1} from the customer`} /></li>)}
              </ul>
            )}
          </>
        )}

        <div className="flex flex-wrap gap-2">
          {s?.draft?.run_id && <Button asChild variant="outline" className="min-h-[44px]"><Link to={`/dashboard/approvals?run=${s.draft.run_id}`}>Open the approval</Link></Button>}
          {s?.article && <Button asChild variant="outline" className="min-h-[44px]"><a href={`/en/blog/${s.article.slug}`} target="_blank" rel="noreferrer">Open the article</a></Button>}
          {on && (!s || s.status === 'proposed') && <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => void act('block')}>Do not ask this customer</Button>}
          {on && s?.status === 'asked' && !recording && <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => setRecording(true)}>Record an answer</Button>}
          {on && s?.status === 'agreed' && !s.without_photos && s.photos.length === 0 && <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => void act('without_photos')}>Draft without photos</Button>}
          {on && s && ((s.status === 'agreed' && s.reason) || (s.status === 'drafted' && isOver(s))) && <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => void act('redraft')}>Draft again</Button>}
          {live && (
            <Button variant="outline" className="min-h-[44px] border-[#B91C1C] text-[#B91C1C]" disabled={busy} onClick={() => { if (confirm('Withdraw the consent of this customer? His case studies go offline in every language and his photos are deleted. Only a new question can bring a consent back.')) void act('withdraw'); }}>
              Withdraw consent
            </Button>
          )}
        </div>

        {recording && s?.status === 'asked' && (
          <div className="space-y-3 rounded-lg bg-mh-tint p-3">
            <p>Only when the customer has answered clearly in writing. Tick what he named himself; everything else stays out. He sends photos with the link in our mail.</p>
            {scopes.map((x) => (
              <label key={x} className="flex min-h-[32px] items-center gap-3">
                <Checkbox checked={scope[x]} onCheckedChange={(v) => setScope((old) => ({ ...old, [x]: v === true }))} />
                <span>{SCOPE[x]}{x === 'name' ? `: ${s.customer_name}` : ''}</span>
              </label>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-[44px]" disabled={busy} onClick={() => void act('record_yes', { ...scope })}>He agreed</Button>
              <Button variant="outline" className="min-h-[44px]" disabled={busy} onClick={() => void act('record_no')}>He said no</Button>
              <Button variant="ghost" className="min-h-[44px]" disabled={busy} onClick={() => setRecording(false)}>Cancel</Button>
            </div>
          </div>
        )}
        {error && <p role="alert" className="font-semibold text-[#B91C1C]">{error}</p>}
      </CardContent>
    </Card>
  );
}
