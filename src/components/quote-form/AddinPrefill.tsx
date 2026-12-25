// Fetches the files of the Fusion add-in and adds them to the quote form as one part (roadmap WP 10.6). Mounted only when
// the add-in opened this tab (addinVisit.ts). A draft that already has this part keeps what the visitor typed there.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFormikContext } from 'formik';
import { useTranslation } from 'react-i18next';
import { ADDIN_OPEN_PATH, decodeFiles, FILES_HEADER } from '../../../workers/shared/src/business/addin-handover';
import { addinVisit, dropAddin, offerAddinAgain } from './addinVisit';
import { emptyPart, renumberParts, type Translate } from './quoteOptions';
import type { FormValues } from './types';

type State = 'loading' | 'added' | 'expired' | 'failed';

/** The files, 'expired' when the token gives nothing (any more), 'failed' when another try may help. */
async function fetchFiles(pair: string): Promise<File[] | 'expired' | 'failed'> {
  try {
    const [token, key] = pair.split('.');
    const res = await fetch(ADDIN_OPEN_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, key }) });
    if ([400, 404, 410].includes(res.status)) return 'expired';
    const list = res.ok ? decodeFiles(res.headers.get(FILES_HEADER)) : null;
    if (!list) return 'failed';
    const bytes = await res.arrayBuffer();
    if (bytes.byteLength !== list.reduce((n, f) => n + f.size, 0)) return 'failed';
    let at = 0;
    return list.map((f) => new File([bytes.slice(at, (at += f.size))], f.name));
  } catch {
    return 'failed';
  }
}

/** Name of the part of one visit: the same after a reload, and nothing of the token can be read from it. */
function partId(pair: string): string {
  let h = 5381;
  for (let i = 0; i < pair.length; i++) h = (Math.imul(h, 33) ^ pair.charCodeAt(i)) >>> 0;
  return `addin-${h.toString(36)}`;
}

export default function AddinPrefill() {
  const { values, setFieldValue } = useFormikContext<FormValues>();
  const { t } = useTranslation();
  const [state, setState] = useState<State | null>(() => (addinVisit() ? 'loading' : null));
  const latest = useRef(values);
  latest.current = values;

  const load = useCallback(async (on: () => boolean) => {
    const visit = addinVisit();
    if (!visit) return;
    setState('loading');
    if (visit.files.length === 0) {
      const got = await fetchFiles(visit.pair);
      if (typeof got === 'string') {
        if (got === 'expired') dropAddin();
        if (on()) setState(got);
        return;
      }
      visit.files = got;
    }
    if (!on() || visit.added) return;
    visit.added = true;
    const uid = partId(visit.pair);
    const { files } = visit;
    const parts = latest.current.parts;
    const own = parts.find((p) => p.uid === uid);
    const names = files.map((f) => f.name);
    const next = own
      ? parts.map((p) => (p === own ? { ...own, files: [...files, ...own.files], draftFileNames: (own.draftFileNames ?? []).filter((n) => !names.includes(n)) } : p))
      // A flat pattern only comes from a sheet metal part.
      : [...parts, emptyPart('', { uid, files, process: files.length > 1 ? 'sheet-metal' : '' })];
    void setFieldValue('parts', renumberParts(t as unknown as Translate, next));
    setState('added');
  }, [setFieldValue, t]);

  useEffect(() => {
    let on = true;
    void load(() => on);
    return () => {
      on = false;
      // The form goes away (another language, another page): its files go with it.
      offerAddinAgain(latest.current.parts.flatMap((p) => p.files ?? []));
    };
    // Once per form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Built again after the visitor took the files out.
  if (state === null) return null;
  const text = {
    loading: t('mh_q_addin_loading', 'Loading your part from Fusion.'),
    added: t('mh_q_addin_added', 'Your part from Fusion is attached. Please check the details below.'),
    expired: t('mh_q_addin_expired', 'The link from Fusion has expired or was already used. Please add your files here, or send the part again from Fusion.'),
    failed: t('mh_q_addin_failed', 'We could not load your part from Fusion.'),
  }[state];
  const bad = state === 'expired' || state === 'failed';
  return (
    <div role="status" className={`mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-l-4 px-4 py-3 text-[15px] text-mh-slate ${bad ? 'border-[#FDE68A] border-l-mh-warn bg-[#FFFBEB]' : 'border-[#BAE6FD] border-l-mh-info bg-[#F0F9FF]'}`}>
      <span>{text}</span>
      {state === 'failed' && (
        <button type="button" onClick={() => void load(() => true)} className="mh-link min-h-[44px] bg-transparent">{t('quote_upload_retry', 'Try again')}</button>
      )}
    </div>
  );
}
