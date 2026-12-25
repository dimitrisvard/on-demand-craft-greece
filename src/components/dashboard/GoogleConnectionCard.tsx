// Google in Settings, Integrations (roadmap WP 7.2): which permissions the stored connections have, and the button that
// renews them (workers/ops/src/routes/google-auth.ts). Administrators only; for everybody else the card is not there.
//
// Rules
//   - No token reaches this page: the status answer holds addresses, permissions and dates.
//   - The list of permissions comes from workers/shared/src/google/permissions.ts, as does the request to Google.
//   - Only a message from this site's own origins counts as the result of the sign-in window.

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle, CircleAlert, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { fetchWithAuth, isTrustedMessageOrigin, openAuthorizedPopup } from '@/utils/apiAuth';
import { GOOGLE_PERMISSIONS, type GoogleStatus, type PermissionState } from '../../../workers/shared/src/google/permissions';
import { reportStateText } from '../../../workers/shared/src/business/search-report';

const STATUS_URL = '/api/marketing?action=google-auth&step=status';
const CONNECT_URL = '/api/marketing?action=google-auth&step=authorize&connect=all';

const RESULT_TEXT: Readonly<Record<string, string>> = {
  permission_missing: 'A permission was not ticked on the Google page. Press the button again and tick all of them.',
  no_property: 'This Google account cannot open the website in Search Console. Use the account that can.',
  other_provider: 'This address already sends through another service; it was not changed.',
  google_unavailable: 'Google did not answer. Try again in a few minutes.',
  invalid_state: 'The sign-in took too long or was started in another browser. Press the button again.',
  state_used: 'This sign-in was used already. Press the button again.',
  access_denied: 'The sign-in was cancelled on the Google page.',
};
const resultText = (code: string): string => RESULT_TEXT[code] ?? `Google could not be connected (${code.replace(/[^a-z_]/g, '')}).`;

/** What the sign-in window reported. */
export function resultLines(data: Record<string, unknown>): Array<{ ok: boolean; text: string }> {
  if (data.type === 'google-oauth-error') return [{ ok: false, text: resultText(String(data.error ?? 'unknown')) }];
  const line = (name: string, v: unknown) => (v === 'connected' ? { ok: true, text: `${name}: connected` } : { ok: false, text: `${name}: ${resultText(String(v))}` });
  return [...(data.search_console ? [line('Search Console', data.search_console)] : []), ...(data.mailbox ? [line('Gmail', data.mailbox)] : [])];
}

const day = (iso: string | null): string => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

function Permissions({ items, connected }: { items: PermissionState[] | null; connected: boolean }) {
  if (!connected) return <p className="mt-1 text-sm text-mh-muted">Not connected yet.</p>;
  if (!items) return <p className="mt-1 text-sm text-mh-muted">Connected before permissions were recorded. Press "Connect Google" to renew it and see them here.</p>;
  return (
    <ul className="mt-2 space-y-1.5">
      {items.map((p) => (
        <li key={p.key} className="flex items-start gap-2 text-sm text-mh-slate">
          {p.granted ? <CheckCircle className="mt-0.5 h-4 w-4 shrink-0 text-mh-teal" aria-hidden="true" /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B45309]" aria-hidden="true" />}
          <span><span className="font-semibold text-mh-graphite">{p.label}</span>{p.granted ? ': allowed. ' : ': not allowed. '}{p.use}</span>
        </li>
      ))}
    </ul>
  );
}

export default function GoogleConnectionCard() {
  const [status, setStatus] = useState<GoogleStatus | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'hidden' | 'error'>('loading');
  const [result, setResult] = useState<Array<{ ok: boolean; text: string }>>([]);

  const load = useCallback(async () => {
    try {
      const res = await fetchWithAuth(STATUS_URL);
      if (res.status === 401 || res.status === 403) return setState('hidden');
      if (!res.ok) throw new Error(String(res.status));
      setStatus((await res.json()) as GoogleStatus);
      setState('ready');
    } catch {
      setState('error');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isTrustedMessageOrigin(event.origin)) return;
      const data = event.data as Record<string, unknown> | null;
      if (data?.type !== 'google-oauth-success' && data?.type !== 'google-oauth-error') return;
      setResult(resultLines(data));
      void load();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [load]);

  const connect = () => {
    setResult([]);
    // Opened inside the click; the address of Google's page comes from the server.
    if (!openAuthorizedPopup(CONNECT_URL, CONNECT_URL, 'google-oauth', 'width=600,height=700,scrollbars=yes')) {
      setResult([{ ok: false, text: 'The browser blocked the window. Allow pop-ups for this site and press the button again.' }]);
    }
  };

  if (state === 'hidden') return null;
  const sc = status?.search_console;
  return (
    <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none" data-testid="google-connection">
      <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
        <CardTitle className="flex items-center gap-2.5 text-base font-bold text-mh-graphite">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal" aria-hidden="true"><Search className="h-4 w-4" /></span>
          Google
        </CardTitle>
        <CardDescription>Search Console for the weekly search report, Gmail for mails of the dashboard.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4 sm:p-5">
        {state === 'loading' && <p className="flex items-center gap-2 text-sm text-mh-muted"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Loading</p>}
        {state === 'error' && <p role="alert" className="text-sm text-mh-slate">The connection could not be read. <button type="button" className="min-h-[44px] font-semibold text-mh-teal underline" onClick={() => void load()}>Try again</button></p>}
        {status && sc && (
          <>
            <div>
              <h3 className="text-sm font-bold text-mh-graphite">Search Console</h3>
              {sc.connected && <p className="break-words text-sm text-mh-muted">{[sc.site?.replace('sc-domain:', ''), sc.account, sc.changed_at && `since ${day(sc.changed_at)}`].filter(Boolean).join(', ')}</p>}
              <Permissions items={sc.permissions} connected={sc.connected} />
              {status.last_report && <p className="mt-2 text-sm text-mh-muted">Last weekly report, {status.last_report.iso_week}: {reportStateText(status.last_report.state)}</p>}
            </div>
            <div>
              <h3 className="text-sm font-bold text-mh-graphite">Gmail</h3>
              {status.mailboxes.length === 0 && <Permissions items={null} connected={false} />}
              {status.mailboxes.map((m) => (
                <div key={m.email} className="mt-1">
                  <p className="break-words text-sm text-mh-muted">{m.email}{m.active ? '' : ' (not used for campaigns: switched off in Email marketing)'}</p>
                  <Permissions items={m.permissions} connected={m.connected} />
                </div>
              ))}
            </div>
            <div className="border-t border-mh-rule pt-4">
              <p className="text-sm text-mh-slate">Google will ask for: {GOOGLE_PERMISSIONS.map((p) => p.label).join(', ')}. Sign in with the account that owns the website in Search Console, and tick every box.</p>
              <Button onClick={connect} disabled={!status.ready} className="mt-3 h-11 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]">Connect Google</Button>
              {!status.ready && <p className="mt-2 text-sm text-mh-muted">The button works as soon as the background worker has the Google client.</p>}
            </div>
          </>
        )}
        {result.length > 0 && <ul role="status" className="space-y-1 text-sm">{result.map((r) => <li key={r.text} className={r.ok ? 'font-semibold text-mh-teal' : 'font-semibold text-[#B45309]'}>{r.text}</li>)}</ul>}
      </CardContent>
    </Card>
  );
}
