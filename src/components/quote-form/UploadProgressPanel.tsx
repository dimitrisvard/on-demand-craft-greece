import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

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
  const busy = items.some((u) => u.status === 'waiting' || u.status === 'uploading');
  const failed = items.filter((u) => u.status === 'failed');
  const done = items.filter((u) => u.status === 'done').length;

  return (
    <section aria-labelledby="upload-panel-title" className="bg-slate-900 rounded-xl border border-slate-700/60 p-5 text-slate-100">
      <h2 id="upload-panel-title" className="text-lg font-bold mb-1">
        {t('quote_upload_title', 'Request {{number}} received', { number: rfqNumber })}
      </h2>
      <p className="text-sm text-slate-300 mb-4">
        {busy
          ? t('quote_upload_busy', 'Your files are being uploaded. Please keep this page open.')
          : failed.length
            ? t('quote_upload_some_failed', 'Some files could not be uploaded. Try again, or continue and send them by e-mail.')
            : t('quote_upload_all_done', 'All files are stored with your request.')}
      </p>

      <ul className="divide-y divide-slate-700/60 border-y border-slate-700/60" aria-live="polite">
        {items.map((u) => (
          <li key={u.id} className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{u.file.name}</p>
              <p className="text-xs text-slate-400">
                {u.partName}, {formatSize(u.file.size)}
              </p>
              {u.status === 'uploading' || u.status === 'waiting' ? (
                <div
                  className="mt-2 h-1.5 w-full bg-slate-700 rounded"
                  role="progressbar"
                  aria-label={u.file.name}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(u.progress * 100)}
                >
                  <div className="h-1.5 bg-teal-400 rounded" style={{ width: `${Math.round(u.progress * 100)}%` }} />
                </div>
              ) : null}
              {u.status === 'failed' && u.error ? <p className="mt-1 text-xs text-red-300">{u.error}</p> : null}
            </div>
            <div className="flex items-center gap-3 sm:justify-end">
              <span className="flex items-center gap-2 text-xs">
                <span
                  aria-hidden="true"
                  className="inline-block w-[9px] h-[9px]"
                  style={{
                    background:
                      u.status === 'done' ? '#2F7D4F' : u.status === 'failed' ? '#C0362C' : u.status === 'uploading' ? '#2B6CB0' : '#8A9498',
                  }}
                />
                {u.status === 'done'
                  ? t('quote_upload_state_done', 'Stored')
                  : u.status === 'failed'
                    ? t('quote_upload_state_failed', 'Failed')
                    : u.status === 'uploading'
                      ? t('quote_upload_state_uploading', 'Uploading {{percent}}%', { percent: Math.round(u.progress * 100) })
                      : t('quote_upload_state_waiting', 'Waiting')}
              </span>
              {u.status === 'failed' ? (
                <Button type="button" size="sm" variant="outline" onClick={() => onRetry(u)} className="bg-slate-800 border-slate-600 text-slate-100">
                  {t('quote_upload_retry', 'Try again')}
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-slate-400">
          {t('quote_upload_count', '{{done}} of {{total}} files stored', { done, total: items.length })}
        </p>
        <Button type="button" disabled={busy} onClick={onFinish} className="bg-[#FF5722] hover:bg-[#e64a19] text-[#23282B] font-semibold">
          {failed.length
            ? t('quote_upload_continue_without', 'Continue without the failed files')
            : t('quote_upload_continue', 'Continue')}
        </Button>
      </div>
    </section>
  );
};

export default UploadProgressPanel;
