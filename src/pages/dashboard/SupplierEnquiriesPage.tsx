// Supplier enquiries of the website (roadmap WP 9.5), for staff, under Suppliers: the list, the details, and the two
// decisions. Accepting only says "we want to talk"; the company becomes a partner by a second step, in which staff confirm
// what "Add New Partner" asks for, password included.
//
// Rules
//   - Everything goes through /functions/v1/supplier-enquiries. Works while the form is off, so nothing gets stuck.
//   - Every text here was typed by a stranger: shown as plain text; the certificates always as "claimed, not checked".
//   - A company that may be there already (same domain) is marked; nothing is merged or refused because of it.
//   - No button sends a mail. Staff write from their own mailbox.
//   - English, like the rest of the dashboard.
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Inbox } from 'lucide-react';
import PersistentDashboardLayout from '@/components/dashboard/PersistentDashboardLayout';
import { CARD, DT, EMPTY, ICON_TILE, INPUT_FULL, PAGE_H1, PAGE_HEAD, PAGE_LEAD, pill, SPINNER, TAG } from '@/components/dashboard/orders/opsStyles';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { createAuthUserForPartner } from '@/utils/partnerAuthUtils';
import { britishMetal } from '../../../workers/shared/src/business/part-text';
import { SUPPLIER_KEEP_MONTHS, type SupplierItem, type SupplierList, type SupplierState } from '../../../workers/shared/src/business/supplier-enquiry';

const URL_BASE = '/functions/v1/supplier-enquiries';
const STATE: Record<SupplierState, { label: string; tone: Parameters<typeof pill>[0] }> = {
  new: { label: 'No decision yet', tone: 'amber' }, accepted: { label: 'Accepted, not a partner yet', tone: 'blue' }, rejected: { label: 'Rejected', tone: 'slate' }, partner: { label: 'Partner', tone: 'green' },
};
const ERRORS: Record<string, string> = {
  not_found: 'This enquiry is no longer there.', is_partner: 'This company is a partner already.', not_accepted: 'Accept the enquiry first.', address_taken: 'Another partner has this e-mail address already.',
  invalid: 'Company, contact and a valid e-mail address are needed; the phone number may hold digits only.',
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB');
const MIN_PASSWORD = 6;

async function call(body?: Record<string, unknown>): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  return fetch(URL_BASE, {
    method: body ? 'POST' : 'GET',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, Authorization: `Bearer ${data?.session?.access_token ?? ''}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
const problemOf = async (r: Response): Promise<string> => ERRORS[((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? ''] ?? 'That did not work. Please try again.';

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className={DT}>{label}</dt>
      <dd className="m-0 mt-0.5 whitespace-pre-wrap text-sm text-mh-graphite [overflow-wrap:anywhere]">{children || '-'}</dd>
    </div>
  );
}

/** The second decision. */
function MakePartner({ item, onDone, onCancel }: { item: SupplierItem; onDone: (message: string) => void; onCancel: () => void }) {
  const [f, setF] = useState({ company_name: item.company, contact_name: item.contact, email: item.email, phone: item.phone ?? '', country: item.country ?? '', specializations: item.processes.join(', '), password: '', active: true });
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const field = (name: 'company_name' | 'contact_name' | 'email' | 'phone' | 'country' | 'specializations' | 'password', label: string, type = 'text') => (
    <div className="min-w-0">
      <label htmlFor={`mp-${name}`} className="mb-1 block text-sm font-semibold text-mh-graphite">{label}</label>
      <input id={`mp-${name}`} type={type} className={INPUT_FULL} value={f[name]} autoComplete={name === 'password' ? 'new-password' : 'off'} onChange={(e) => setF({ ...f, [name]: e.target.value })} />
    </div>
  );
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (f.password.length < MIN_PASSWORD) return setProblem(`The password needs at least ${MIN_PASSWORD} characters.`);
    if (!checked) return setProblem('Please confirm that you have been in touch with this company.');
    setBusy(true);
    setProblem('');
    try {
      const { password, specializations, ...rest } = f;
      const r = await call({ id: item.id, action: 'make_partner', partner: { ...rest, specializations: specializations.split(',').map((s) => s.trim()).filter(Boolean) } });
      if (!r.ok) return setProblem(await problemOf(r));
      const { partner_id } = (await r.json()) as { partner_id: string };
      onDone(await createAuthUserForPartner(partner_id, password)
        ? 'The company is a partner now and can sign in. Give it the password yourself; no mail was sent.'
        : 'The company is a partner now, but its login could not be made. Open it under Suppliers and create the login there; an address that already has an account cannot get a second one.');
    } catch {
      setProblem('That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="mt-4 rounded-lg border border-mh-rule bg-mh-paper p-4" aria-label="Make this company a partner">
      <h3 className="m-0 text-[15px] font-bold text-mh-graphite">Make this company a partner</h3>
      <p className="mb-3 mt-1 text-sm text-mh-muted">From then on it can be chosen for orders and cost requests and can sign in. Check every field: the company typed them itself.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {field('company_name', 'Company')}{field('contact_name', 'Contact person')}{field('email', 'E-mail', 'email')}{field('phone', 'Phone', 'tel')}{field('country', 'Country')}
        {field('specializations', 'Specializations (separated by commas)')}{field('password', 'Password for the login', 'password')}
      </div>
      <label className="mt-3 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />Active: may be chosen for orders and cost requests</label>
      <label className="mt-2 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={checked} onChange={(e) => setChecked(e.target.checked)} />We have been in touch with this company and the e-mail address is theirs (nobody has checked it so far)</label>
      <div role="alert">{problem && <p className="mb-0 mt-3 text-sm font-semibold text-mh-problem">{problem}</p>}</div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>Make partner</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function Enquiry({ item, onChange }: { item: SupplierItem; onChange: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'partner' | 'delete' | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const act = async (action: 'accept' | 'reject' | 'delete', done: string) => {
    setBusy(true);
    setProblem('');
    try {
      const r = await call({ id: item.id, action });
      if (r.ok) onChange(done);
      else setProblem(await problemOf(r));
    } catch {
      setProblem('That did not work. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const state = STATE[item.state];
  return (
    <li className={`${CARD} p-4`}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-3 text-left">
        <span className="min-w-0">
          <span className="block font-bold text-mh-graphite [overflow-wrap:anywhere]">{item.company}</span>
          <span className="block text-sm text-mh-muted">{[item.country, `received ${day(item.created_at)}`].filter(Boolean).join(', ')}</span>
        </span>
        <span className="flex flex-wrap gap-2">
          {item.same_count > 0 && <span className={pill('amber')}>Possible duplicate</span>}
          <span className={pill(state.tone)}>{state.label}</span>
        </span>
      </button>
      {open && (
        <div className="mt-3 border-t border-mh-rule pt-4">
          {item.same_count > 0 && (
            <div className="mb-4 rounded-lg border border-mh-rule bg-mh-paper p-4 text-sm">
              <p className="m-0 font-semibold">May be the same company as:</p>
              <ul className="my-1 list-disc pl-5 [overflow-wrap:anywhere]">
                {item.same.map((s, i) => <li key={i}>{s.company} ({s.partner ? 'partner' : 'another enquiry'}, same domain {s.domain})</li>)}
                {item.same_count > item.same.length && <li>and {item.same_count - item.same.length} more</li>}
              </ul>
              <p className="m-0 text-mh-muted">Nobody has checked who owns the domain: anybody can type a website or an e-mail address. Find out which enquiry is real before you decide.</p>
            </div>
          )}
          <dl className="m-0 grid gap-4 sm:grid-cols-2">
            <Row label="Contact person">{item.contact}</Row>
            <Row label="E-mail (not checked)">{item.email}</Row>
            <Row label="Phone">{item.phone}</Row>
            <Row label="Website">{item.website && <a href={item.website} target="_blank" rel="noopener noreferrer nofollow" className="text-mh-teal underline">{item.website}</a>}</Row>
            <Row label="Processes">{item.processes.map((p) => <span key={p} className={`${TAG} mr-1 inline-block`}>{p}</span>)}</Row>
            <Row label="Materials">{item.materials.length > 0 && item.materials.map((m) => <span key={m} className={`${TAG} mr-1 inline-block`}>{britishMetal(m)}</span>)}</Row>
            <Row label="Machines and largest part size">{item.machine_sizes}</Row>
            <Row label="Free capacity">{item.capacity}</Row>
            <Row label="Certificates: claimed, not checked">{item.certificates_claimed}</Row>
            <Row label="Page language">{item.language}</Row>
          </dl>
          <dl className="mb-0 mt-4"><Row label="Message">{item.message}</Row></dl>
          <div role="alert">{problem && <p className="mb-0 mt-3 text-sm font-semibold text-mh-problem">{problem}</p>}</div>
          {step === 'partner' ? <MakePartner item={item} onDone={onChange} onCancel={() => setStep(null)} /> : step === 'delete' ? (
            <div className="mt-4 rounded-lg border border-mh-rule bg-mh-paper p-4">
              <p className="m-0 text-sm">{item.state === 'partner' ? 'Delete this enquiry? The partner stays.' : 'Delete this enquiry and the company with it? This cannot be undone.'}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="destructive" disabled={busy} onClick={() => void act('delete', 'The enquiry was deleted.')}>Delete for good</Button>
                <Button variant="outline" disabled={busy} onClick={() => setStep(null)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap gap-2">
              {(item.state === 'new' || item.state === 'rejected') && <Button disabled={busy} onClick={() => void act('accept', 'Accepted. The company is not a partner yet, and no mail was sent: write to it yourself.')}>Accept</Button>}
              {item.state === 'accepted' && <Button disabled={busy} onClick={() => setStep('partner')}>Make partner</Button>}
              {(item.state === 'new' || item.state === 'accepted') && <Button variant="outline" disabled={busy} onClick={() => void act('reject', 'Rejected. No mail was sent.')}>Reject</Button>}
              <Button variant="outline" disabled={busy} onClick={() => setStep('delete')}>Delete</Button>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

export default function SupplierEnquiriesPage() {
  const [list, setList] = useState<SupplierList | null>(null);
  const [failed, setFailed] = useState(false);
  const [message, setMessage] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await call();
      if (!r.ok) throw new Error('refused');
      setList((await r.json()) as SupplierList);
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
            <span className={ICON_TILE}><Inbox className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <h1 className={PAGE_H1}>Supplier enquiries</h1>
              <p className={PAGE_LEAD}>Companies that introduced themselves on the website. None of them is a partner until you say so twice.</p>
            </div>
          </div>
          <Link to="/dashboard/suppliers" className="inline-flex min-h-[40px] items-center font-semibold text-mh-teal underline">All partners</Link>
        </div>
        <p className="m-0 text-sm text-mh-muted">
          {list && !list.enabled ? 'The form on the website is switched off (switch "Supplier enquiry form"). ' : ''}
          An enquiry is deleted by itself {SUPPLIER_KEEP_MONTHS} months after your decision, or {SUPPLIER_KEEP_MONTHS} months after it arrived when nobody decided.
        </p>
        <div role="status">{message && <p className={`${CARD} m-0 p-4 text-sm font-semibold text-mh-graphite`}>{message}</p>}</div>
        {failed ? (
          <div className={EMPTY} role="alert"><p className="m-0">The enquiries could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => void load()}>Try again</Button></div>
        ) : list === null ? (
          <div className={EMPTY}><span className={SPINNER} aria-label="Loading" role="img" /></div>
        ) : list.items.length === 0 ? (
          <div className={EMPTY}><p className="m-0">No enquiries.</p></div>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {list.items.map((item) => <Enquiry key={`${item.id}-${item.state}`} item={item} onChange={(text) => { setMessage(text); void load(); }} />)}
          </ul>
        )}
        {list?.more && <p className="m-0 text-sm text-mh-muted">Older decided enquiries are not shown.</p>}
      </div>
    </PersistentDashboardLayout>
  );
}
