// "Share this quote with a colleague" on the portal quote page (flag portal.quote_share, roadmap WP 9.4): makes and ends the
// read-only link. What the link shows and when it ends: workers/shared/src/business/quote-share.ts.
//
// Rules
//   - The block says that prices are visible before the button that makes the link.
//   - The link is shown once, right after it was made: the server keeps only its hash. It stays in this component, never in
//     a store, an address or a log.
//   - Nothing is shown while the flag is off, for a quote that cannot be shared, or when the state could not be read.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useSiteFlag } from '@/lib/siteFlags';
import { formatDay } from './portalQuote';

interface ShareState {
  available: boolean;
  reason: 'nda' | 'not_open' | null;
  last_day: string;
  active: boolean;
}

type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

/** The row of one of the quote_share_* functions, or null for none. */
async function call<T>(name: 'quote_share_state' | 'quote_share_create' | 'quote_share_revoke', args: Record<string, unknown>): Promise<T | null> {
  const { data, error } = await (supabase as unknown as { rpc: Rpc }).rpc(name, args);
  if (error) throw new Error(error.message);
  return ((Array.isArray(data) ? data[0] : data) as T | undefined) ?? null;
}

export function ShareQuote({ rfqId }: { rfqId: string }) {
  const on = useSiteFlag('portal.quote_share').on;
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const [state, setState] = useState<ShareState | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const read = useCallback(async () => setState(await call<ShareState>('quote_share_state', { p_rfq_id: rfqId })), [rfqId]);

  useEffect(() => {
    setState(null);
    setLink(null);
    if (on) read().catch(() => undefined);
  }, [on, read]);

  useEffect(() => { if (link) field.current?.focus(); }, [link]);

  if (!on || !state || (!state.available && state.reason !== 'nda')) return null;

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    setFailed(false);
    try {
      await work();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const create = () => run(async () => {
    const made = await call<{ path: string }>('quote_share_create', { p_rfq_id: rfqId, p_language: lang.slice(0, 2) });
    if (!made) throw new Error('off');
    setLink(`${window.location.origin}${made.path}`);
    await read();
  });
  const revoke = () => run(async () => {
    await call('quote_share_revoke', { p_rfq_id: rfqId });
    setLink(null);
    await read();
    setNote(t('mh_share_off_done', 'The link is switched off.'));
  });
  const copy = async () => {
    field.current?.select();
    try {
      await navigator.clipboard.writeText(link ?? '');
      setNote(t('mh_share_copied', 'Copied.'));
    } catch {
      setNote(null); // selected: the visitor copies it by hand
    }
  };

  return (
    <section className="rounded-[10px] bg-white border border-mh-rule p-5 md:p-6" aria-labelledby="mh-portal-share" data-testid="share-quote">
      <h2 id="mh-portal-share" className="m-0 font-bold text-[17px] text-mh-graphite">{t('mh_share_title', 'Share this quote with a colleague')}</h2>
      {!state.available ? (
        <p className="m-0 mt-1 mh-muted">{t('mh_share_nda', 'This request has a non-disclosure agreement, so there is no link to share it.')}</p>
      ) : (
        <>
          <p className="m-0 mt-1 mh-muted">{t('mh_share_body', 'The link shows the parts, quantities and all prices of this quote. Everyone who has the link can see them. Nobody can accept or change the quote with it.')}</p>
          {link && (
            <div className="mt-4">
              <label htmlFor="mh-share-link" className="block text-[14px] font-semibold text-mh-graphite">{t('mh_share_link', 'Link for your colleague')}</label>
              <div className="mt-1.5 flex flex-col gap-2 sm:flex-row">
                <input ref={field} id="mh-share-link" readOnly value={link} onFocus={(e) => e.target.select()} aria-describedby="mh-share-once" className="block w-full min-w-0 min-h-[44px] rounded-[8px] border border-mh-control bg-mh-paper px-3 font-mono text-[14px]" />
                <button type="button" className="mh-btn mh-btn-outline mh-btn-sm shrink-0" onClick={() => void copy()}>{t('mh_share_copy', 'Copy')}</button>
              </div>
              <p id="mh-share-once" className="m-0 mt-2 mh-small mh-muted">{t('mh_share_once', 'Copy it now. We do not keep the link, so we cannot show it again.')}</p>
            </div>
          )}
          <p className="m-0 mt-3 mh-small">
            {state.active
              ? t('mh_share_active', 'A link is switched on. It works until {{date}}.', { date: formatDay(state.last_day, lang) })
              : t('mh_share_until', 'A link works until {{date}} at the latest. You can switch it off at any time.', { date: formatDay(state.last_day, lang) })}
            {state.active && !link && <> {t('mh_share_new_note', 'A new link ends the old one.')}</>}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            {!link && (
              <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" disabled={busy} onClick={() => void create()}>
                <Link2 className="w-4 h-4" aria-hidden="true" />{state.active ? t('mh_share_new', 'Create a new link') : t('mh_share_create', 'Create a link')}
              </button>
            )}
            {state.active && <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" disabled={busy} onClick={() => void revoke()}>{t('mh_share_off', 'Switch the link off')}</button>}
          </div>
        </>
      )}
      <p className="m-0 mt-2 mh-small empty:hidden" role="status">{note}</p>
      {failed && <p className="m-0 mt-2 mh-small font-semibold text-mh-problem" role="alert">{t('mh_share_error', 'That did not work. Please try again.')}</p>}
    </section>
  );
}
