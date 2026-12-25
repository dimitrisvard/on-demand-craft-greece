// Nothing on the channel "drafts to new companies" can send (PLAN section 2, rules 5 and 6; roadmap WP 6.2). Google's
// permission for drafts allows sending as well, so this is proved here: by the source of everything the job loads itself,
// by the client that refuses any other address, by the channel, and by the requests of a whole run.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DRAFT_CHANNELS, draftChannelInfo } from '../../../shared/src/business/drafts';
import { DRAFT_SENDERS, senderFor } from '../../src/drafts/senders';
import { GMAIL_WRITES, OutreachMailbox } from '../../src/outreach/mailbox';
import { lead, outreachHarness, type Harness } from './harness';

const SRC = resolve(import.meta.dirname, '../../src');
const files = [...['outreach', 'radar'].flatMap((d) => readdirSync(join(SRC, d)).map((f) => join(SRC, d, f))), join(SRC, 'workflows/outreach.ts'), join(SRC, 'workflows/lead-radar.ts')];
const code = (f: string) => readFileSync(f, 'utf8').replace(/^\s*(?:\/\/|\/?\*).*$/gm, '');

describe('source', () => {
  it('names no way to send', () => {
    expect(files.length).toBeGreaterThan(8);
    for (const f of files) {
      const text = code(f);
      expect(text, f).not.toMatch(/\/send\b|\bgmailSend\b|\bsendVia\w*|\bresend\b|\bmailer\b(?!-daemon)|(?<!\.\.)\.mail\b|sendMail|sendEmail|OUTBOUND_MAIL|\bEMAIL\b|\bsmtp\b|messages\/import|DRAFT_SENDERS/);
      // Prospects never enter the campaign list.
      expect(text, f).not.toMatch(/(?:insert|update)\(\s*'marketing_/);
    }
  });

  it('only one file talks to Gmail, and it can write to one address', () => {
    expect(files.filter((f) => /gmail\.googleapis\.com|GMAIL_API_BASE/.test(code(f))).map((f) => f.split('/').at(-1))).toEqual(['mailbox.ts']);
    expect(GMAIL_WRITES).toEqual(['/users/me/drafts']);
    expect(code(join(SRC, 'outreach/mailbox.ts')).match(/'POST'/g)).toHaveLength(4); // the list and its type, call() and its one user
  });

  it('imports no module that sends mail', () => {
    const banned = /(?:mail-out|marketing\/send-|ports\/p5-gmail|queues\/outbound-mail|replies\/send|drafts\/senders)/;
    for (const f of files) {
      const own = [...readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)].map((m) => resolve(dirname(f), m[1]));
      for (const path of own) {
        expect(path, f).not.toMatch(banned);
        expect(['.ts', '.md', '.json', '', '.js'].some((x) => existsSync(path + x)), path).toBe(true);
      }
    }
  });

  it('the job gets only the text messages of the port bundle that can send mail', () => {
    const wf = code(join(SRC, 'workflows/outreach.ts'));
    expect(wf.match(/makeP5Ports\(/g)).toHaveLength(1);
    expect(wf).toContain('const { telegramText } = makeP5Ports(this.env)');
  });
});

describe('the client', () => {
  it('refuses every other address before a request is made', async () => {
    const fetchImpl = vi.fn(async () => Response.json({}));
    const box = new OutreachMailbox('a', 'owner@office.example', 'value', { fetch: fetchImpl as never });
    const call = (box as unknown as { call(m: string, p: string, q: null, b?: unknown): Promise<unknown> }).call.bind(box);
    for (const [method, path] of [
      ['POST', '/users/me/messages/send'], ['POST', '/users/me/drafts/send'], ['POST', '/users/me/drafts/'], ['POST', '/users/me/messages'], ['POST', '/users/me/messages/import'],
      ['PUT', '/users/me/drafts/1'], ['DELETE', '/users/me/drafts/1'], ['POST', '/users/me/drafts/../messages/send'], ['GET', '/users/me/messages/a/../../drafts'], ['POST', '/upload/users/me/drafts'],
    ]) await expect(call(method, path, null, {})).rejects.toMatchObject({ state: 'draft_refused' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('the channel', () => {
  it('is hand-over only and has no sender, even when one is registered', () => {
    expect(DRAFT_CHANNELS).toHaveProperty('outreach_email');
    expect(draftChannelInfo('outreach_email')).toMatchObject({ hand_over_only: true });
    expect(senderFor('outreach_email', DRAFT_SENDERS)).toBeNull();
    expect(senderFor('outreach_email', { outreach_email: { send: async () => ({ ok: true }) } } as never)).toBeNull();
  });
});

describe('a whole run, first mails and follow-ups', () => {
  let h: Harness;
  beforeEach(async () => { h = await outreachHarness(); });
  afterEach(() => h.sqlite.close());

  it('writes to Google only at users.drafts.create, and uses no other mail port or queue', async () => {
    const globalFetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no other request is allowed'));
    for (let n = 1; n <= 3; n++) await h.addLead(n);
    await h.go();
    h.mailbox.sent.push({ id: 's1', thread: 't1', to: h.mailbox.drafts[0].to, at: h.clock.now().toISOString() });
    h.mailbox.drafts.length = 0;
    h.clock.advance(8 * 86_400_000);
    await h.go();
    expect(h.mailbox.drafts).toHaveLength(1);
    const writes = h.requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.url.href}`);
    expect(new Set(writes)).toEqual(new Set(['POST https://gmail.googleapis.com/gmail/v1/users/me/drafts']));
    expect(h.requests.some((r) => /send|resend/i.test(r.url.pathname + r.url.hostname))).toBe(false);
    expect(globalFetch).not.toHaveBeenCalled();
    globalFetch.mockRestore();
    expect((h.ports.mailer as unknown as { sent: unknown[] }).sent).toEqual([]);
    expect(h.rows('SELECT id FROM marketing_subscribers')).toEqual([]);
    expect(h.rows('SELECT id FROM company_leads WHERE id = ?', lead(1))).toHaveLength(1);
  });
});
