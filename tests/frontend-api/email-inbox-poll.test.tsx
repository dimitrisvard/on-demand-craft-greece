// /dashboard/email (src/pages/dashboard/EmailInbox.tsx, PHASE7_SPEC.md §4.15.2, D7-13): the same-origin data plane
// sends no Realtime events, so the page reads the open folder again every 30 s while the tab is visible. The poll
// stops on unmount and restarts for the new folder or user; the Realtime channel stays subscribed as before.
// Globals: describe/it/expect/vi (tests/frontend-api/vitest.config.mjs).
import { createElement } from 'react';
import { act, flush, render, type Mounted } from './helpers';

interface Read {
  user_id: unknown;
  folder: unknown;
}

const inbox = vi.hoisted(() => ({
  user: { id: 'user-a', email: 'staff-a@example.test' } as { id: string; email: string } | null,
  reads: [] as Read[],
  /** Answer of the next reads, by folder; a function may hold the answer back. */
  answer: null as null | ((read: Read) => Promise<{ data: unknown[] | null; error: unknown }>),
  channels: [] as string[],
  unsubscribed: 0,
  toast: null as unknown as ReturnType<typeof vi.fn>,
}));

vi.mock('@/integrations/supabase/client', () => {
  function emailsQuery(): Record<string, unknown> {
    const read: Read = { user_id: undefined, folder: undefined };
    const chain: Record<string, unknown> = {};
    chain.select = () => chain;
    chain.order = () => chain;
    chain.eq = (column: string, value: unknown) => {
      if (column === 'user_id') read.user_id = value;
      if (column === 'folder') read.folder = value;
      return chain;
    };
    chain.then = (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => {
      inbox.reads.push({ ...read });
      const answer = inbox.answer ? inbox.answer({ ...read }) : Promise.resolve({ data: [row(String(read.folder), 1)], error: null });
      return answer.then(ok, ko);
    };
    return chain;
  }
  function row(folder: string, n: number) {
    return {
      id: `${folder}-${n}`,
      sender: 'Sender <sender@example.test>',
      recipient: 'to@example.test',
      subject: `${folder} message ${n}`,
      content: 'Body',
      created_at: '2026-12-01T10:00:00+00:00',
      read: false,
      starred: false,
      folder,
      labels: [],
    };
  }
  return {
    supabase: {
      from: () => emailsQuery(),
      channel: (name: string) => {
        inbox.channels.push(name);
        const channel = {
          on: () => channel,
          subscribe: () => ({
            unsubscribe: () => {
              inbox.unsubscribed += 1;
            },
          }),
        };
        return channel;
      },
      functions: { invoke: async () => ({ data: {}, error: null }) },
    },
  };
});

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: inbox.user }) }));
// useToast() hands out one module-level toast function, so the page's effect does not re-run on every render.
vi.mock('@/hooks/use-toast', () => {
  const toast = (...args: unknown[]) => inbox.toast(...args);
  return { toast, useToast: () => ({ toast }) };
});
vi.mock('@/components/dashboard/PersistentDashboardLayout', async () => {
  const react = await import('react');
  return { default: ({ children }: { children: unknown }) => react.createElement('div', null, children as never) };
});
vi.mock('@/components/dashboard/email-inbox/EmailInboxSidebar', async () => {
  const react = await import('react');
  return {
    EmailInboxSidebar: ({ onFolderChange }: { onFolderChange: (f: string) => void }) =>
      react.createElement(
        'nav',
        null,
        ['inbox', 'sent'].map((f) => react.createElement('button', { key: f, 'data-folder': f, onClick: () => onFolderChange(f) }, f)),
      ),
  };
});
vi.mock('@/components/dashboard/email-inbox/EmailList', async () => {
  const react = await import('react');
  return {
    EmailList: ({ emails }: { emails: Array<{ id: string; subject: string }> }) =>
      react.createElement('ul', null, emails.map((e) => react.createElement('li', { key: e.id, 'data-email': e.id }, e.subject))),
  };
});
vi.mock('@/components/dashboard/email-inbox/EmailDetail', () => ({ EmailDetail: () => null }));
vi.mock('@/components/dashboard/email-inbox/ComposeEmail', () => ({ ComposeEmail: () => null }));

const { default: EmailInbox } = await import('@/pages/dashboard/EmailInbox');

const POLL_MS = 30_000;
let mounted: Mounted | null = null;
let visibility: DocumentVisibilityState = 'visible';

function readsOf(folder: string, user = 'user-a'): number {
  return inbox.reads.filter((r) => r.folder === folder && r.user_id === user).length;
}

function listed(): string[] {
  return Array.from(mounted?.container.querySelectorAll('[data-email]') ?? []).map((el) => el.getAttribute('data-email') ?? '');
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    vi.advanceTimersByTime(ms);
    await flush();
  });
}

async function mount(): Promise<Mounted> {
  mounted = await render(createElement(EmailInbox));
  await act(async () => {
    await flush();
  });
  return mounted;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  inbox.user = { id: 'user-a', email: 'staff-a@example.test' };
  inbox.reads = [];
  inbox.answer = null;
  inbox.channels = [];
  inbox.unsubscribed = 0;
  inbox.toast = vi.fn();
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  vi.useRealTimers();
});

describe('EmailInbox poll', () => {
  it('reads the open folder once on mount, keeps the Realtime channel, and again every 30 s while visible', async () => {
    await mount();
    expect(readsOf('inbox')).toBe(1);
    expect(inbox.channels).toEqual(['user_emails_changes']);
    expect(listed()).toEqual(['inbox-1']);

    await advance(POLL_MS - 1);
    expect(readsOf('inbox')).toBe(1);
    await advance(1);
    expect(readsOf('inbox')).toBe(2);
    await advance(POLL_MS);
    expect(readsOf('inbox')).toBe(3);
    expect(inbox.reads.every((r) => r.user_id === 'user-a')).toBe(true);
  });

  it('a hidden tab is not polled; polling resumes once the tab is visible again', async () => {
    await mount();
    visibility = 'hidden';
    await advance(POLL_MS * 3);
    expect(readsOf('inbox')).toBe(1);

    visibility = 'visible';
    await advance(POLL_MS);
    expect(readsOf('inbox')).toBe(2);
  });

  it('a poll shows new rows of the folder', async () => {
    await mount();
    inbox.answer = async (read) => ({ data: [1, 2].map((n) => ({ id: `${String(read.folder)}-${n}`, sender: 'S', subject: `m${n}`, content: '', created_at: '2026-12-01T10:00:00+00:00', read: true, starred: false, folder: read.folder, labels: [] })), error: null });
    await advance(POLL_MS);
    expect(listed()).toEqual(['inbox-1', 'inbox-2']);
  });

  it('unmount clears the poll and unsubscribes the channel', async () => {
    await mount();
    expect(vi.getTimerCount()).toBe(1);
    mounted?.unmount();
    mounted = null;
    expect(vi.getTimerCount()).toBe(0);
    expect(inbox.unsubscribed).toBe(1);
    await advance(POLL_MS * 2);
    expect(inbox.reads).toHaveLength(1);
  });

  it('a folder change restarts the poll for the new folder only', async () => {
    await mount();
    await advance(POLL_MS / 2);
    await act(async () => {
      (mounted?.container.querySelector('[data-folder="sent"]') as HTMLButtonElement).click();
      await flush();
    });
    expect(readsOf('sent')).toBe(1);
    expect(vi.getTimerCount()).toBe(1);

    // The inbox interval would have fired here; it was cleared with the folder change.
    await advance(POLL_MS / 2);
    expect(readsOf('inbox')).toBe(1);
    expect(readsOf('sent')).toBe(1);
    await advance(POLL_MS / 2);
    expect(readsOf('sent')).toBe(2);
    expect(readsOf('inbox')).toBe(1);
  });

  it('a user change restarts the poll for the new user only', async () => {
    await mount();
    inbox.user = { id: 'user-b', email: 'staff-b@example.test' };
    await act(async () => {
      mounted?.root.render(createElement(EmailInbox));
      await flush();
    });
    expect(readsOf('inbox', 'user-b')).toBe(1);
    expect(vi.getTimerCount()).toBe(1);
    await advance(POLL_MS);
    expect(readsOf('inbox', 'user-b')).toBe(2);
    expect(readsOf('inbox', 'user-a')).toBe(1);
  });

  it('no user, no read and no poll', async () => {
    inbox.user = null;
    await mount();
    expect(inbox.reads).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a poll answer that arrives after a folder change does not replace the new folder', async () => {
    await mount();
    let release: (v: { data: unknown[]; error: null }) => void = () => undefined;
    inbox.answer = (read) =>
      read.folder === 'inbox'
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve({ data: [{ id: 'sent-1', sender: 'S', recipient: 'r@example.test', subject: 's', content: '', created_at: '2026-12-01T10:00:00+00:00', read: true, starred: false, folder: 'sent', labels: [] }], error: null });
    await advance(POLL_MS);
    expect(readsOf('inbox')).toBe(2);
    await act(async () => {
      (mounted?.container.querySelector('[data-folder="sent"]') as HTMLButtonElement).click();
      await flush();
    });
    expect(listed()).toEqual(['sent-1']);
    await act(async () => {
      release({ data: [{ id: 'inbox-late', sender: 'S', subject: 'late', content: '', created_at: '2026-12-01T10:00:00+00:00', read: false, starred: false, folder: 'inbox', labels: [] }], error: null });
      await flush();
    });
    expect(listed()).toEqual(['sent-1']);
  });

  it('a failed poll is logged without a toast; a failed first load still shows the error toast', async () => {
    await mount();
    inbox.answer = async () => ({ data: null, error: new Error('Temporarily unavailable') });
    await advance(POLL_MS);
    expect(readsOf('inbox')).toBe(2);
    expect(inbox.toast).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();

    mounted?.unmount();
    mounted = null;
    await mount();
    expect(inbox.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Error', description: 'Failed to load emails.' }));
  });
});
