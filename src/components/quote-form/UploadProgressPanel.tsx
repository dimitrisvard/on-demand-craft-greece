import React from 'react';
import { useTranslation } from 'react-i18next';

export interface UploadItem {
  id: string;
  file: File;
  partId: string;
  partName: string;
  prefix: string;
  status: 'waiting' | 'uploading' | 'done' | 'failed';
  progress: number;
  error?: string;
}

interface Props {
  rfqNumber: string;
  items: UploadItem[];
  onRetry: (item: UploadItem) => void;
  onFinish: () => void;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Shown after the request has been created: every attached file with its own progress bar and state. A failed file
 * stays visible with a retry; the visitor can only leave with failed files by choosing to, and is told how to send
 * them later.
 */
const UploadProgressPanel: React.FC<Props> = ({ rfqNumber, items, onRetry, onFinish }) => {
  const { t } = useTranslation();
  // The panel replaces the form: move focus to its heading so screen readers announce the new state.
  React.useEffect(() => { document.getElementById('upload-panel-title')?.focus({ preventScroll: true }); }, []);
  const busy = items.some((u) => u.status === 'waiting' || u.status === 'uploading');
  const failed = items.filter((u) => u.status === 'failed');
  const done = items.filter((u) => u.status === 'done').length;

  return (
    <section aria-labelledby="upload-panel-title" className="rounded-[10px] border border-mh-rule bg-white p-5 text-mh-graphite md:p-8">
      <h2 id="upload-panel-title" tabIndex={-1} className="mh-h2 !text-[28px] md:!text-[32px] mb-2 outline-none">
        {t('quote_upload_title', 'Request {{number}} received', { number: rfqNumber })}
      </h2>
      <p className="mb-5 text-[16px] text-mh-slate" aria-live="polite">
        {busy
          ? t('quote_upload_busy', 'Your files are being uploaded. Please keep this page open.')
          : failed.length
            ? t('quote_upload_some_failed', 'Some files could not be uploaded. Try again, or continue and send them by e-mail.')
            : t('quote_upload_all_done', 'All files are stored with your request.')}
      </p>

      <ul className="m-0 list-none divide-y divide-mh-rule overflow-hidden rounded-[10px] border border-mh-rule p-0">
        {items.map((u) => (
          <li key={u.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
            <div className="flex-1 min-w-0">
              <p className="m-0 truncate font-mono text-[14px] font-semibold">{u.file.name}</p>
              <p className="m-0 text-[14px] text-mh-muted">
                {u.partName}, {formatSize(u.file.size)}
              </p>
              {u.status === 'uploading' || u.status === 'waiting' ? (
                <div
                  className="mt-2 h-1.5 w-full rounded-full bg-mh-desk"
                  role="progressbar"
                  aria-label={u.file.name}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(u.progress * 100)}
                >
                  <div className="h-1.5 rounded-full bg-mh-teal transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${Math.round(u.progress * 100)}%` }} />
                </div>
              ) : null}
              {u.status === 'failed' && u.error ? <p className="m-0 mt-1 text-[14px] font-semibold text-mh-problem">{u.error}</p> : null}
            </div>
            <div className="flex items-center gap-3 sm:justify-end">
              <span
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12.5px] font-bold"
                style={
                  u.status === 'done' ? { background: '#ECFDF5', color: '#047857' }
                    : u.status === 'failed' ? { background: '#FEF2F2', color: '#B91C1C' }
                      : u.status === 'uploading' ? { background: '#E0F2FE', color: '#0369A1' }
                        : { background: '#F1F5F9', color: '#334155' }
                }
              >
                <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-current" />
                {u.status === 'done'
                  ? t('quote_upload_state_done', 'Stored')
                  : u.status === 'failed'
                    ? t('quote_upload_state_failed', 'Failed')
                    : u.status === 'uploading'
                      ? t('quote_upload_state_uploading', 'Uploading {{percent}}%', { percent: Math.round(u.progress * 100) })
                      : t('quote_upload_state_waiting', 'Waiting')}
              </span>
              {u.status === 'failed' ? (
                <button type="button" onClick={() => onRetry(u)} className="mh-btn mh-btn-outline mh-btn-sm min-h-[44px]">
                  {t('quote_upload_retry', 'Try again')}
                  <span className="sr-only"> {u.file.name}</span>
                </button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="m-0 font-mono text-[13px] text-mh-muted">
          {t('quote_upload_count', '{{done}} of {{total}} files stored', { done, total: items.length })}
        </p>
        <button type="button" disabled={busy} onClick={onFinish} className="mh-btn mh-btn-action disabled:cursor-wait disabled:opacity-60">
          {failed.length
            ? t('quote_upload_continue_without', 'Continue without the failed files')
            : t('quote_upload_continue', 'Continue')}
        </button>
      </div>
    </section>
  );
};

export default UploadProgressPanel;
