// /functions/v1/send-user-email (PHASE7_SPEC.md §4.11 row 28): staff only; one recipient; from fixed to
// AUTH_MAIL_FROM with the caller as reply-to; the HTML body plus a text part; a user_emails 'sent' row of the caller;
// the answer carries the provider id the inbox page reads.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { handleSendUserEmail, htmlToText, isSingleAddress, sendUserEmail } from '../../../src/data-plane/functions/send-user-email';
import { RecordingLogger, RecordingMailer, assertNoSecretsLogged } from '../../helpers/recorders';
import { ANON, customerCaller, harness, partnerCaller, post, seedUser, STAFF_UID, staffCaller, type Harness } from './helpers-8b';

let h: Harness;
let mailer: RecordingMailer;
let logger: RecordingLogger;
let restore: () => void;

beforeEach(() => {
  h = harness();
  mailer = new RecordingMailer();
  logger = new RecordingLogger();
  restore = logger.start();
});

afterEach(() => {
  restore();
  assertNoSecretsLogged(logger.lines, []);
  h.db.close();
});

const MAIL = { to: 'someone@client.example.test', subject: 'Your drawing', content: '<p>Hello &amp; welcome</p><p>Line two<br>three</p>' };

function send(payload: unknown = MAIL, caller = staffCaller()) {
  return handleSendUserEmail(post('send-user-email', payload), h.fc(caller), { mailer: () => mailer });
}

describe('send-user-email', () => {
  it('sends from AUTH_MAIL_FROM with the caller as reply-to, records the sent row and answers the provider id', async () => {
    await seedUser(h.db, { id: STAFF_UID, email: 'sales@example.test', password: ['pw', 'staff', 'synthetic'].join('-'), roles: ['sales_rep'] });
    const res = await send();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, message: 'Email sent successfully', id: 'resend-1' });
    expect(mailer.sent).toHaveLength(1);
    const m = mailer.sent[0];
    expect(m.from).toBe('Microns Hub <info@micronshub.eu>');
    expect(m.to).toEqual(['someone@client.example.test']);
    expect(m.reply_to).toBe('sales@example.test');
    expect(m.subject).toBe('Your drawing');
    expect(m.html).toBe(MAIL.content);
    expect(m.text).toBe('Hello & welcome\nLine two\nthree');
    expect(m.idempotency_key).toMatch(/^send-user-email:/);

    const rows = h.db.rows('SELECT user_id, sender, recipient, subject, content, folder, read, sent_at FROM user_emails');
    expect(rows).toEqual([
      {
        user_id: STAFF_UID,
        sender: 'sales@example.test',
        recipient: 'someone@client.example.test',
        subject: 'Your drawing',
        content: MAIL.content,
        folder: 'sent',
        read: 1,
        sent_at: '2026-12-07T10:30:00+00:00',
      },
    ]);
  });

  it('staff only: 401 without a session, 403 for a customer or a partner; nothing is sent', async () => {
    const anon = await send(MAIL, ANON);
    expect(anon.status).toBe(401);
    expect(await anon.json()).toEqual({ error: 'Unauthorized' });
    for (const caller of [customerCaller(), partnerCaller()]) {
      const res = await send(MAIL, caller);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: 'Staff access required' });
    }
    expect(mailer.sent).toHaveLength(0);
    expect(h.db.rows('SELECT count(*) AS n FROM user_emails')).toEqual([{ n: 0 }]);
  });

  it('validates the request: missing fields, one recipient only, a one-line subject, JSON body, POST', async () => {
    const missing = await send({ to: 'a@example.test', subject: 'x' });
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: 'Missing required fields: to, subject, content' });
    for (const to of ['a@example.test, b@example.test', 'Name <a@example.test>', 'not-an-address', 'a@b', 'a b@example.test']) {
      const res = await send({ ...MAIL, to });
      expect(res.status, to).toBe(400);
      expect(await res.json()).toEqual({ error: 'Invalid recipient address' });
    }
    const header = await send({ ...MAIL, subject: 'Hi\r\nBcc: x@example.test' });
    expect(header.status).toBe(400);
    expect((await send('{not json')).status).toBe(400);
    const get = await sendUserEmail(new Request('https://www.micronshub.eu/functions/v1/send-user-email'), '', h.fc(staffCaller()));
    expect(get.status).toBe(405);
    expect(mailer.sent).toHaveLength(0);
  });

  it('a refused send answers 502 and records nothing; missing AUTH_MAIL_FROM answers 503', async () => {
    mailer.failWith = { status: 422, retryable: false, message: 'resend: 422 validation_error' };
    const refused = await send();
    expect(refused.status).toBe(502);
    expect(await refused.json()).toEqual({ error: 'E-mail could not be sent' });
    expect(h.db.rows('SELECT count(*) AS n FROM user_emails')).toEqual([{ n: 0 }]);

    mailer.failWith = undefined;
    const noFrom = await handleSendUserEmail(post('send-user-email', MAIL), h.fc(staffCaller(), { env: { ...h.env, AUTH_MAIL_FROM: undefined } }), { mailer: () => mailer });
    expect(noFrom.status).toBe(503);
    expect(mailer.sent).toHaveLength(0);
  });

  it('the default mailer posts to Resend with the API key and fails closed (503) without one', async () => {
    const noKey = await sendUserEmail(post('send-user-email', MAIL), '', h.fc(staffCaller(), { env: { ...h.env, RESEND_API_KEY: '' } }));
    expect(noKey.status).toBe(503);
    expect(await noKey.json()).toEqual({ error: 'Temporarily unavailable' });
  });

  it('the mail is kept when the user_emails insert fails (logged, still 200)', async () => {
    const fc = h.fc(staffCaller());
    const failing = { ...fc, driver: { ...fc.driver, all: async () => { throw new Error('D1_ERROR: overloaded'); } } };
    const res = await handleSendUserEmail(post('send-user-email', MAIL), failing, { mailer: () => mailer });
    expect(res.status).toBe(200);
    expect(mailer.sent).toHaveLength(1);
    expect(logger.lines.some((l) => l.includes('fn send-user-email record failed'))).toBe(true);
  });
});

describe('helpers', () => {
  it('isSingleAddress accepts one plain address only', () => {
    expect(isSingleAddress('x.y+z@sub.example.test')).toBe(true);
    expect(isSingleAddress('x@example.test;y@example.test')).toBe(false);
    expect(isSingleAddress(`${'a'.repeat(250)}@example.test`)).toBe(false);
  });

  it('htmlToText drops tags, scripts and styles and decodes entities', () => {
    expect(htmlToText('<style>p{}</style><p>A&nbsp;&lt;b&gt; &#8364;5 &#x41;</p><script>x()</script>')).toBe('A <b> \u20ac5 A');
  });
});
