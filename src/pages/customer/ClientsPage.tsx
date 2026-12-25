// The clients of a design office (/customer/clients; roadmap WP 10.8, flag portal.design_office): one project per client with the
// office's own reference, the requests in it, and what the office can pass on: the quote as a PDF and the link of WP 9.4.
// An account that is no approved office gets the "not found" text, whatever the reason.
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Download, Link2 } from 'lucide-react';
import { LoadFailed } from '@/components/customer-portal/AreaPage';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import { assignRequest, createProject, deleteProject, fetchOffice, OfficeError, savePdf, updateProject } from '@/components/customer-portal/officeApi';
import { formatDay } from '@/components/customer-portal/portalQuote';
import { ShareQuote } from '@/components/customer-portal/ShareQuote';
import { useSiteFlag } from '@/lib/siteFlags';
import { notFoundCopy } from '../../../middleware/labels/notFoundLabels';
import { LANGUAGES, type Lang } from '../../../middleware/types';
import { OFFICE_LIMITS, OFFICE_PROJECTS_MAX, projectInput, type OfficeProject, type OfficeRequest, type OfficeState, type ProjectInput } from '../../../workers/shared/src/business/design-office';

const CARD = 'rounded-[10px] bg-white border border-mh-rule p-5 md:p-6';
const INPUT = 'block w-full min-w-0 min-h-[44px] rounded-[8px] border border-mh-control bg-white px-3 text-[16px]';
type Run = (work: () => Promise<void>) => Promise<boolean>;

function useErrorText(): (e: unknown) => string {
  const { t } = useTranslation();
  return (e) => {
    const code = e instanceof OfficeError ? e.code : null;
    if (code === 'nda') return t('mh_office_pdf_nda', 'This request has a non-disclosure agreement, so there is no PDF to pass on.');
    if (code === 'not_open') return t('mh_office_pdf_closed', 'This request has no open quote at the moment.');
    if (code === 'invalid') return t('mh_office_invalid', 'Please check client and reference.');
    if (code === 'too_many') return t('mh_office_too_many', 'You have reached the largest number of projects ({{max}}). Delete one to make room.', { max: OFFICE_PROJECTS_MAX });
    return t('mh_share_error', 'That did not work. Please try again.');
  };
}

/** Client and reference, for a new project and for a changed one. */
function ProjectForm({ id, start, label, onSave, onCancel }: { id: string; start?: ProjectInput; label: string; onSave: (p: ProjectInput) => Promise<boolean>; onCancel?: () => void }) {
  const { t } = useTranslation();
  const [client, setClient] = useState(start?.client_name ?? '');
  const [reference, setReference] = useState(start?.reference ?? '');
  const [wrong, setWrong] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const p = projectInput({ client_name: client, reference });
    setWrong(p === null);
    if (!p || busy) return;
    setBusy(true);
    const saved = await onSave(p);
    setBusy(false);
    if (saved && !start) {
      setClient('');
      setReference('');
    }
  };
  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="mt-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-client`} className="mb-1.5 block text-[14px] font-semibold text-mh-graphite">{t('mh_office_client', 'Client')}</label>
          <input id={`${id}-client`} className={INPUT} value={client} maxLength={OFFICE_LIMITS.client_name} required autoComplete="off" aria-invalid={wrong || undefined} aria-describedby={`${id}-hint`} onChange={(e) => setClient(e.target.value)} />
          <p id={`${id}-hint`} className="m-0 mt-1.5 mh-small mh-muted">{t('mh_office_client_hint', 'A company name or a short name is enough. Please enter no other personal data.')}</p>
        </div>
        <div>
          <label htmlFor={`${id}-ref`} className="mb-1.5 block text-[14px] font-semibold text-mh-graphite">{t('mh_office_reference', 'Your reference (optional)')}</label>
          <input id={`${id}-ref`} className={INPUT} value={reference} maxLength={OFFICE_LIMITS.reference} autoComplete="off" onChange={(e) => setReference(e.target.value)} />
        </div>
      </div>
      {wrong && <p role="alert" className="m-0 mt-3 mh-small font-semibold text-mh-problem">{t('mh_office_invalid', 'Please check client and reference.')}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="submit" className="mh-btn mh-btn-action mh-btn-sm" disabled={busy}>{label}</button>
        {onCancel && <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" onClick={onCancel}>{t('mh_office_cancel', 'Cancel')}</button>}
      </div>
    </form>
  );
}

function RequestRow({ request, project, projects, run }: { request: OfficeRequest; project: string | null; projects: readonly OfficeProject[]; run: Run }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const shareOn = useSiteFlag('portal.quote_share').on;
  const errorText = useErrorText();
  const [share, setShare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const name = request.number ?? t('mh_portal_view_request', 'View request');
  const pdf = async () => {
    setBusy(true);
    setProblem('');
    try {
      await savePdf(request.id, request.number, lang);
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="border-t border-mh-rule py-4 first:border-t-0">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <Link to={`/customer/quotes/${request.id}`} className="mh-link inline-flex min-h-[44px] items-center font-mono text-[15px] font-semibold [overflow-wrap:anywhere]">{name}</Link>
          <p className="m-0 mh-small mh-muted [overflow-wrap:anywhere]">{[request.title, request.created_at && formatDay(request.created_at, lang)].filter(Boolean).join(', ')}</p>
        </div>
        {projects.length > 0 && (
          <label className="block w-full sm:w-[260px]">
            <span className="mb-1.5 block text-[14px] font-semibold text-mh-graphite">{t('mh_office_project', 'Project')}<span className="sr-only"> {name}</span></span>
            <select className={INPUT} value={project ?? ''} disabled={busy} onChange={(e) => { const to = e.target.value || null; void run(() => assignRequest(request.id, to)); }}>
              <option value="">{t('mh_office_no_project', 'No project')}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{[p.client_name, p.reference].filter(Boolean).join(', ')}</option>)}
            </select>
          </label>
        )}
      </div>
      {request.quote && project && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" disabled={busy} onClick={() => void pdf()}>
            <Download className="w-4 h-4" aria-hidden="true" />{t('mh_office_pdf', 'PDF to pass on')}<span className="sr-only"> {name}</span>
          </button>
          {shareOn && (
            <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" aria-expanded={share} onClick={() => setShare(!share)}>
              <Link2 className="w-4 h-4" aria-hidden="true" />{t('mh_office_share', 'Link to the quote')}<span className="sr-only"> {name}</span>
            </button>
          )}
        </div>
      )}
      <div role="alert">{problem && <p className="m-0 mt-2 mh-small font-semibold text-mh-problem">{problem}</p>}</div>
      {share && <div className="mt-3"><ShareQuote rfqId={request.id} /></div>}
    </li>
  );
}

function Project({ project, projects, run }: { project: OfficeProject; projects: readonly OfficeProject[]; run: Run }) {
  const { t } = useTranslation();
  const [step, setStep] = useState<'edit' | 'delete' | null>(null);
  return (
    <li className={CARD}>
      <h2 className="m-0 text-[19px] font-bold text-mh-graphite [overflow-wrap:anywhere]">{project.client_name}</h2>
      {project.reference && <p className="m-0 mt-0.5 font-mono text-[14px] text-mh-muted [overflow-wrap:anywhere]">{project.reference}</p>}
      {step === 'edit' ? (
        <ProjectForm id={`p-${project.id}`} start={project} label={t('mh_office_save', 'Save')} onSave={(p) => run(() => updateProject(project.id, p))} onCancel={() => setStep(null)} />
      ) : step === 'delete' ? (
        <div className="mt-3">
          <p className="m-0">{t('mh_office_delete_sure', 'Delete this project? The requests in it stay in your account.')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="mh-btn mh-btn-action mh-btn-sm" onClick={() => void run(() => deleteProject(project.id))}>{t('mh_office_delete_yes', 'Delete')}</button>
            <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" onClick={() => setStep(null)}>{t('mh_office_cancel', 'Cancel')}</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-x-5">
          {([{ next: 'edit', key: 'mh_office_edit', label: 'Edit' }, { next: 'delete', key: 'mh_office_delete', label: 'Delete project' }] as const).map(({ next, key, label }) => (
            <button key={next} type="button" className="mh-link min-h-[44px] cursor-pointer border-0 bg-transparent p-0 mh-small" onClick={() => setStep(next)}>{t(key, label)}<span className="sr-only"> {project.client_name}</span></button>
          ))}
        </div>
      )}
      {project.requests.length === 0
        ? <p className="m-0 mt-2 mh-muted">{t('mh_office_empty', 'No requests in this project yet')}</p>
        : <ul className="m-0 mt-2 list-none p-0">{project.requests.map((r) => <RequestRow key={r.id} request={r} project={project.id} projects={projects} run={run} />)}</ul>}
    </li>
  );
}

export default function ClientsPage() {
  const { t, i18n } = useTranslation();
  const lang = (i18n.language || 'en').slice(0, 2);
  const errorText = useErrorText();
  const [state, setState] = useState<OfficeState | null>(null);
  const [failed, setFailed] = useState(false);
  const [problem, setProblem] = useState('');
  const load = useCallback(() => {
    setFailed(false);
    fetchOffice().then(setState, () => setFailed(true));
  }, []);
  useEffect(load, [load]);

  const run: Run = async (work) => {
    setProblem('');
    try {
      await work();
      setState(await fetchOffice());
      return true;
    } catch (e) {
      setProblem(errorText(e));
      return false;
    }
  };

  if (failed) return <LoadFailed onRetry={load} />;
  if (!state) return <p className="mt-6 mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>;
  if (!('projects' in state)) return <><h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{notFoundCopy((LANGUAGES as readonly string[]).includes(lang) ? (lang as Lang) : 'en').h1}</h1><PortalHelp /></>;
  const { projects, ungrouped } = state;
  return (
    <div>
      <h1 className="mh-h1 !text-[clamp(28px,3vw,36px)]">{t('mh_office_title', 'Clients')}</h1>
      <p className="mh-intro !mt-2 !text-[16px] mh-muted">{t('mh_office_lead', 'Group your quote requests by client. Only you and our staff see the names you enter here.')}</p>
      <p className="m-0 mt-2">{t('mh_office_note', 'The order is between Microns Hub and whoever accepts the quote: you or your client.')}</p>
      <p className="m-0 mt-2 mh-small mh-muted">{t('mh_office_pdf_note', 'The PDF shows the parts, quantities and all prices of the quote, but not your name or contact details.')}</p>
      <section className={`${CARD} mt-6`} aria-labelledby="mh-office-new">
        <h2 id="mh-office-new" className="m-0 text-[17px] font-bold text-mh-graphite">{t('mh_office_new', 'New project')}</h2>
        <ProjectForm id="new" label={t('mh_office_create', 'Create project')} onSave={(p) => run(() => createProject(p))} />
      </section>
      <div role="alert">{problem && <p className="m-0 mt-4 font-semibold text-mh-problem">{problem}</p>}</div>
      {projects.length === 0
        ? <p className="mt-6 mh-muted">{t('mh_office_none', 'No projects yet')}</p>
        : <ul className="m-0 mt-6 list-none space-y-4 p-0">{projects.map((p) => <Project key={`${p.id}-${p.client_name}-${p.reference}`} project={p} projects={projects} run={run} />)}</ul>}
      {ungrouped.length > 0 && (
        <section className={`${CARD} mt-6`} aria-labelledby="mh-office-rest">
          <h2 id="mh-office-rest" className="m-0 text-[17px] font-bold text-mh-graphite">{t('mh_office_ungrouped', 'Requests without a project')}</h2>
          <ul className="m-0 mt-2 list-none p-0">{ungrouped.map((r) => <RequestRow key={r.id} request={r} project={null} projects={projects} run={run} />)}</ul>
        </section>
      )}
      <PortalHelp />
    </div>
  );
}
