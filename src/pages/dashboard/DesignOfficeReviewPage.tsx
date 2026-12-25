// Design offices (roadmap WP 10.8), for staff, under Customers: applications of the website, the decision, what was agreed.
//
// Rules
//   - Everything goes through /functions/v1/design-office-review. Works while the page on the website is off.
//   - Every text here was typed by a stranger: shown as plain text.
//   - No button sends a mail. Staff write from their own mailbox; the note below an approval says what the office must do.
//   - "What we agreed" is for staff only, and nothing calculates with it.
//   - English, like the rest of the dashboard.
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { CARD, DT, EMPTY, ICON_TILE, INPUT_FULL, PAGE_H1, PAGE_HEAD, PAGE_LEAD, pill, SPINNER } from '@/components/dashboard/orders/opsStyles';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { DESIGN_OFFICE_KEEP_MONTHS, DESIGN_OFFICE_REVIEW_URL, OFFICE_LIMITS, OFFICE_STEPS, type OfficeItem, type OfficeList, type OfficeStatus } from '../../../workers/shared/src/business/design-office';

const STATE: Record<OfficeStatus, { label: string; tone: Parameters<typeof pill>[0] }> = {
  applied: { label: 'No decision yet', tone: 'amber' }, approved: { label: 'Approved', tone: 'green' }, declined: { label: 'Declined', tone: 'slate' }, ended: { label: 'Ended', tone: 'slate' },
};
const STEP: Record<OfficeStatus, { button: string; done: string }> = {
  applied: { button: '', done: '' },
  approved: { button: 'Approve', done: 'Approved. No mail was sent: write to the office yourself. It must open one link in an e-mail before the approval works (see the entry).' },
  declined: { button: 'Decline', done: 'Declined. No mail was sent.' },
  ended: { button: 'End', done: 'Ended. The office no longer sees its clients; its requests and orders stay.' },
};
const ERRORS: Record<string, string> = {
  not_found: 'This office is no longer there.', changed_meanwhile: 'Somebody else has decided meanwhile. Please load the page again.', invalid: 'This text is too long.',
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB');

async function call(body?: Record<string, unknown>): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(DESIGN_OFFICE_REVIEW_URL, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, Authorization: `Bearer ${data?.session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={DT}>{label}</dt>
      <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm text-mh-graphite [overflow-wrap:anywhere]">{children || '-'}</dd>
    </div>
  );
}

function Office({ item, onChange }: { item: OfficeItem; onChange: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [note, setNote] = useState(item.terms_note ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    setProblem('');
    try {
      const r = await call({ id: item.id, ...body });
      if (r.ok) return onChange(done);
      setProblem(ERRORS[((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? ''] ?? 'That did not work. Please try again.');
    } catch {
      setProblem('That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const state = STATE[item.status];
  return (
    <li className={`${CARD} p-4`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block font-bold text-mh-graphite [overflow-wrap:anywhere]">{item.company}</span>
          <span className="block text-sm text-mh-muted">{item.country}, received {day(item.created_at)}{item.decided_at ? `, decided ${day(item.decided_at)}` : ''}</span>
        </span>
        <span className={pill(state.tone)}>{state.label}{item.status === 'approved' && !item.connected ? ', not signed in yet' : ''}</span>
      </button>
      {open && (
        <div className="mt-3 border-t border-mh-rule pt-4">
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <Row label="Contact person">{item.contact}</Row>
            <Row label={item.connected ? 'E-mail (proven by signing in)' : 'E-mail (not proven)'}><a href={`mailto:${item.email}`} className="text-mh-teal underline">{item.email}</a></Row>
            <Row label="Website">{item.website && <a href={item.website} target="_blank" rel="noopener noreferrer nofollow" className="text-mh-teal underline">{item.website}</a>}</Row>
            <Row label="Page language">{item.language}</Row>
            <Row label="Client projects">{String(item.projects)}</Row>
          </dl>
          <dl className="mb-0 mt-4"><Row label="Message">{item.message}</Row></dl>
          {item.status === 'approved' && !item.connected && (
            <p className="mb-0 mt-4 rounded-lg border border-mh-rule bg-mh-paper p-3 text-sm">
              The approval works once the office has proven this address on the sign-in page: with "E-mail me a link", or by setting a new password through "Forgot password". Signing in with a password alone is not enough. Without a customer account it registers with this address first.
            </p>
          )}
          <label htmlFor={`note-${item.id}`} className="mb-1 mt-4 block text-sm font-semibold text-mh-graphite">What we agreed (only staff see this; no price is calculated from it)</label>
          <textarea id={`note-${item.id}`} className={INPUT_FULL} rows={3} maxLength={OFFICE_LIMITS.terms_note} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="outline" className="mt-2" disabled={busy || note === (item.terms_note ?? '')} onClick={() => void act({ action: 'note', terms_note: note }, 'The note was saved.')}>Save note</Button>
          <div role="alert">{problem && <p className="mb-0 mt-3 text-sm font-semibold text-mh-problem">{problem}</p>}</div>
          {sure ? (
            <div className="mt-4 rounded-lg border border-mh-rule bg-mh-paper p-4">
              <p className="m-0 text-sm">Delete this office with its client projects? Its requests and orders stay. This cannot be undone.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="destructive" disabled={busy} onClick={() => void act({ action: 'delete' }, 'The office was deleted.')}>Delete for good</Button>
                <Button variant="outline" disabled={busy} onClick={() => setSure(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {OFFICE_STEPS[item.status].map((next) => (
                <Button key={next} variant={next === 'approved' ? 'default' : 'outline'} disabled={busy} onClick={() => void act({ action: 'status', status: next, from: item.status }, STEP[next].done)}>{STEP[next].button}</Button>
              ))}
              <Button variant="outline" disabled={busy} onClick={() => setSure(true)}>Delete</Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export default function DesignOfficeReviewPage() {
  const [list, setList] = useState<OfficeList | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await call();
      if (!r.ok) throw new Error('refused');
      setList((await r.json()) as OfficeList);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4">
        <div className={PAGE_HEAD}>
          <div className="flex items-center gap-3">
            <span className={ICON_TILE}><Compass className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h1 className={PAGE_H1}>Design offices</h1>
              <p className={PAGE_LEAD}>Engineering and design offices that applied on the website. An approved one can group its requests by client and pass on quotes.</p>
            </div>
          </div>
          <Link to="/dashboard/customers" className="inline-flex min-h-[40px] items-center font-semibold text-mh-teal underline">All customers</Link>
        </div>
        <p className="m-0 text-sm text-mh-muted">
          {list && !list.enabled ? 'The page on the website and the client projects are switched off (switch "Design offices"). ' : ''}
          An application without a decision, a declined one, an approval nobody used and an ended office are deleted by themselves after {DESIGN_OFFICE_KEEP_MONTHS} months.
        </p>
        <div role="status">{message && <p className={`${CARD} m-0 p-4 text-sm font-semibold text-mh-graphite`}>{message}</p>}</div>
        {failed ? (
          <div className={EMPTY} role="alert"><p className="m-0">The design offices could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => void load()}>Try again</Button></div>
        ) : list === null ? (
          <div className={EMPTY}><span className={SPINNER} aria-label="Loading" role="img" /></div>
        ) : list.items.length === 0 ? (
          <div className={EMPTY}><p className="m-0">No design offices.</p></div>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {list.items.map((item) => <Office key={`${item.id}-${item.status}-${item.terms_note ?? ''}`} item={item} onChange={(text) => { setMessage(text); void load(); }} />)}
          </ul>
        )}
        {list?.more && <p className="m-0 text-sm text-mh-muted">Older ended or declined offices are not shown.</p>}
      </div>
    </PersistentDashboardLayout>
  );
}
