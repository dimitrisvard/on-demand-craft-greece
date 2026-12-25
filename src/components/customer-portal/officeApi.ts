// Calls of the pages of a design office (roadmap WP 10.8): the function design-office, which decides what the account may see and
// answers 404 while portal.design_office is off. Names of clients stay in this component tree: no store, address or log.
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { useSiteFlag } from '@/lib/siteFlags';
import { apiAuthHeaders } from '@/utils/apiAuth';
import { DESIGN_OFFICE_FLAG, DESIGN_OFFICE_URL, type OfficeState, type ProjectInput } from '../../../workers/shared/src/business/design-office';

/** `code`: the word the function answers (not_found, too_many, nda, …), or null. */
export class OfficeError extends Error {
  constructor(public readonly status: number, public readonly code: string | null) {
    super(`design office: ${status}`);
  }
}

async function ask(path: string, body?: unknown): Promise<Response> {
  const res = await fetch(`${DESIGN_OFFICE_URL}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: (supabase as unknown as { supabaseKey: string }).supabaseKey, ...(await apiAuthHeaders()), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (res.ok) return res;
  const said = (await res.json().catch(() => null)) as { error?: unknown } | null;
  throw new OfficeError(res.status, typeof said?.error === 'string' ? said.error : null);
}

export const fetchOffice = async (): Promise<OfficeState> => (await ask('')).json();
export const createProject = async (p: ProjectInput): Promise<void> => void (await ask('/project', p));
export const updateProject = async (id: string, p: ProjectInput): Promise<void> => void (await ask('/project-update', { id, ...p }));
export const deleteProject = async (id: string): Promise<void> => void (await ask('/project-delete', { id }));
export const assignRequest = async (rfq_id: string, project_id: string | null): Promise<void> => void (await ask('/assign', { rfq_id, project_id }));

/** Saves the quote as a PDF for the client, in the language of the portal. */
export async function savePdf(rfqId: string, number: string | null, language: string): Promise<void> {
  const blob = await (await ask(`/quote?rfq=${encodeURIComponent(rfqId)}&lang=${encodeURIComponent(language.slice(0, 2))}`)).blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Microns-Hub-${number ?? 'quote'}.pdf`; // i18n-ignore: a file name
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

let known: { user: string; office: Promise<boolean> } | null = null;

/** Whether the signed-in account is an approved design office, for the menu: asked once per account and page load, and only
 *  while the switch is on. */
export function useIsOffice(): boolean {
  const { user } = useAuth();
  const { on } = useSiteFlag(DESIGN_OFFICE_FLAG);
  const [office, setOffice] = useState(false);
  const id = on ? user?.id : undefined;
  useEffect(() => {
    setOffice(false);
    if (!id) return;
    let live = true;
    if (known?.user !== id) known = { user: id, office: fetchOffice().then((s) => s.office !== null) };
    const asked = known;
    asked.office.then((yes) => { if (live) setOffice(yes); }, () => { if (known === asked) known = null; });
    return () => { live = false; };
  }, [id]);
  return office;
}
