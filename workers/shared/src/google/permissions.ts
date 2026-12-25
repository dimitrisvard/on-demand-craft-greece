// The one list of Google permissions this system asks for (roadmap WP 7.2). The sign-in of the dashboard
// (workers/ops/src/routes/google-auth.ts) builds its request from it, and Settings shows from it what a stored
// connection may do. Pure and without imports, so the dashboard loads it as well.
//
// Rules
//   - A new permission = one entry here (WP 6.2: the drafts of a mailbox). Then the owner presses Connect Google once:
//     Google never widens a stored connection by itself, and permissionsOf() shows the new line as missing until then.
//   - Ask for the narrowest scope that does the work; `use` says in plain words what for.
//   - covers: wider scopes that include this one, for connections made elsewhere.
//   - Google lets the person untick single permissions, so what counts is the scope list of its answer, never the list
//     that was asked for (developers.google.com/identity/protocols/oauth2/web-server, read 24 Dec 2026).

export type GoogleService = 'gmail' | 'search_console';

export interface GooglePermission {
  key: string;
  service: GoogleService;
  scope: string;
  covers: readonly string[];
  label: string;
  use: string;
}

const AUTH = 'https://www.googleapis.com/auth/';

export const GOOGLE_PERMISSIONS: readonly GooglePermission[] = Object.freeze([
  {
    key: 'gmail_send', service: 'gmail', scope: `${AUTH}gmail.send`, covers: [`${AUTH}gmail.compose`, `${AUTH}gmail.modify`, 'https://mail.google.com/'],
    label: 'Send mail', use: 'Sends mails that were approved or started in the dashboard from this mailbox.',
  },
  {
    key: 'gmail_read', service: 'gmail', scope: `${AUTH}gmail.readonly`, covers: [`${AUTH}gmail.modify`, 'https://mail.google.com/'],
    label: 'Read mail', use: 'Finds answers to our quotes and campaigns. Nothing is moved or deleted.',
  },
  {
    // Not webmasters.readonly: the sitemap buttons of the SEO Console and the MCP tool gsc_submit_sitemap write.
    key: 'search_console', service: 'search_console', scope: `${AUTH}webmasters`, covers: [],
    label: 'Search Console', use: 'Reads search queries, positions and which pages Google has in its index. Sends or removes a sitemap when somebody presses that button in the SEO Console.',
  },
] satisfies GooglePermission[]);

/** What a sign-in asks for: one mailbox (Email marketing) or everything (Settings). */
export type GoogleConnectTarget = 'mailbox' | 'all';

/** The `scope` parameter of the sign-in. */
export function requestedScopes(target: GoogleConnectTarget): string {
  return GOOGLE_PERMISSIONS.filter((p) => target === 'all' || p.service === 'gmail').map((p) => p.scope).join(' ');
}

/** The granted scopes of a stored or received list; null when nothing was recorded. */
export function scopeList(v: unknown): string[] | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  return v.trim().split(/\s+/);
}

export interface PermissionState {
  key: string;
  label: string;
  use: string;
  granted: boolean;
}

/** Every permission of a service against the recorded scopes; null when the connection never recorded any. */
export function permissionsOf(service: GoogleService, scopes: unknown): PermissionState[] | null {
  const list = scopeList(scopes);
  if (!list) return null;
  return GOOGLE_PERMISSIONS.filter((p) => p.service === service).map(({ key, label, use, scope, covers }) => ({
    key, label, use, granted: list.includes(scope) || covers.some((s) => list.includes(s)),
  }));
}

/** True when the scopes hold every permission of the service. */
export function allows(service: GoogleService, scopes: unknown): boolean {
  return permissionsOf(service, scopes)?.every((p) => p.granted) ?? false;
}

/** Answer of /api/marketing?action=google-auth&step=status (administrators only; never a token). */
export interface GoogleStatus {
  /** False when the background worker has no Google client yet: the button cannot work. */
  ready: boolean;
  mailboxes: Array<{ email: string; active: boolean; connected: boolean; permissions: PermissionState[] | null }>;
  search_console: { connected: boolean; site: string | null; account: string | null; changed_at: string | null; permissions: PermissionState[] | null };
  /** Newest weekly report: the last time the connection was used by itself. */
  last_report: { iso_week: string; state: string; at: string } | null;
}
