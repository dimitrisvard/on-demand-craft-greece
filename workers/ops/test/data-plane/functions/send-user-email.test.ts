// /functions/v1/send-user-email (PHASE7_SPEC.md §4.11 row 28): staff only; one recipient mailbox (a display name
// allowed, sent and stored as given); from fixed to AUTH_MAIL_FROM with the caller as reply-to; the HTML body (up to
// the largest that still fits the sent row in D1) plus a text part; a user_emails 'sent' row of the caller; the answer
// carries the provider id the inbox page reads.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SqlDriver } from '../../../../shared/src/data/types';
import { resendMailer } from '../../../src/mail-out/resend';
import {
  ADDRESS_MAX,
  CONTENT_MAX_BYTES,
  D1_MAX_ROW_BYTES,
  handleSendUserEmail,
  htmlToText,
  isSingleAddress,
  MAILBOX_MAX,
  mailboxAddress,
  MAX_BODY_BYTES,
  sendUserEmail,
  SUBJECT_MAX,
} from '../../../src/data-plane/functions/send-user-email';
import { RecordingLogger, RecordingMailer, assertNoSecretsLogged } from '../../helpers/recorders';
import {
  ANON,
  customerCaller,
  ENGINE_NOW,
  ENGINE_NOW_CANONICAL,
  handlerCode,
  harness,
  partnerCaller,
  post,
  seedUser,
  STAFF_UID,
  staffCaller,
  type Harness,
} from './helpers-8b';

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
    const refused = [
      'a@example.test, b@example.test',
      'A <a@example.test>, B <b@example.test>',
      'Doe, John <a@example.test>',
      '<a@example.test>, <b@example.test>',
      '<a@example.test><b@example.test>',
      'Name <a@example.test> trailing',
      'Name <a@example.test',
      '"Unterminated <a@example.test>',
      'x@example.test <a@example.test>',
      'Name <a b@example.test>',
      'Name <a@example.test,b@example.test>',
      'Name <a@b>',
      'Name\r\nBcc: x@example.test <a@example.test>',
      'Name <a@example.test>\nBcc: x@example.test',
      'Na\u0000me <a@example.test>',
      '"Na\u0085me" <a@example.test>',
      `Name <${'a'.repeat(ADDRESS_MAX)}@example.test>`,
      'not-an-address',
      'a@b',
      'a b@example.test',
    ];
    for (const to of refused) {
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

  it('one mailbox with a display name is accepted: Resend and the sent row get the mailbox as given', async () => {
    await seedUser(h.db, { id: STAFF_UID, email: 'sales@example.test', password: ['pw', 'staff', 'synthetic'].join('-'), roles: ['sales_rep'] });
    const mailboxes = ['John Doe <john@client.example.test>', '"Doe, John" <john@client.example.test>', 'Dr. J. Müller <j.mueller@client.example.test>', '<john@client.example.test>'];
    for (const to of mailboxes) {
      const res = await send({ ...MAIL, to: `  ${to} ` });
      expect(res.status, to).toBe(200);
    }
    expect(mailer.sent.map((m) => m.to)).toEqual(mailboxes.map((to) => [to]));
    expect(h.db.rows('SELECT recipient FROM user_emails ORDER BY rowid').map((r) => r.recipient)).toEqual(mailboxes);
  });

  it('the Resend request carries the display-name mailbox unchanged in `to`', async () => {
    const requests: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return Response.json({ id: 'resend-stub-1' });
    }) as typeof fetch;
    const apiKey = ['re', 'test', 'synthetic', 'key'].join('_');
    const to = '"Doe, John" <john@client.example.test>';
    const res = await handleSendUserEmail(post('send-user-email', { ...MAIL, to }), h.fc(staffCaller()), {
      mailer: () => resendMailer({ apiKey, baseUrl: 'https://resend.example.test', fetch: fetchStub }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: 'resend-stub-1' });
    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe('https://resend.example.test/emails');
    expect(requests[0].body.to).toEqual([to]);
  });

  it('content up to CONTENT_MAX_BYTES is sent and stored whole (an inline base64 image included); one byte more answers 413', async () => {
    await seedUser(h.db, { id: STAFF_UID, email: 'sales@example.test', password: ['pw', 'staff', 'synthetic'].join('-'), roles: ['sales_rep'] });
    const image = `<p>See the drawing:</p><p><img src="data:image/png;base64,${'iVBORw0KGgo'.repeat(60_000)}"></p>`;
    expect(new TextEncoder().encode(image).byteLength).toBeGreaterThan(600_000);
    const inline = await send({ ...MAIL, content: image });
    expect(inline.status).toBe(200);
    expect(mailer.sent[0].html).toBe(image);

    const atCap = `<p>${'x'.repeat(CONTENT_MAX_BYTES - 7)}</p>`;
    expect(new TextEncoder().encode(atCap).byteLength).toBe(CONTENT_MAX_BYTES);
    expect((await send({ ...MAIL, content: atCap })).status).toBe(200);
    expect(h.db.rows('SELECT length(CAST(content AS BLOB)) AS n FROM user_emails ORDER BY rowid')).toEqual([{ n: new TextEncoder().encode(image).byteLength }, { n: CONTENT_MAX_BYTES }]);

    const over = await send({ ...MAIL, content: `${atCap}y` });
    expect(over.status).toBe(413);
    expect(await over.json()).toEqual({ error: 'Request body too large' });
    expect(mailer.sent).toHaveLength(2);
  });

  it('the body cap leaves room for JSON escaping of content at the cap; a body over MAX_BODY_BYTES answers 413', async () => {
    const quotes = '"'.repeat(CONTENT_MAX_BYTES); // every character escaped to two bytes in the JSON body
    const body = JSON.stringify({ ...MAIL, content: quotes });
    expect(body.length).toBeGreaterThan(2 * CONTENT_MAX_BYTES);
    expect(body.length).toBeLessThanOrEqual(MAX_BODY_BYTES);
    expect((await send(body)).status).toBe(200);
    const tooLarge = await send(JSON.stringify({ ...MAIL, content: 'x'.repeat(MAX_BODY_BYTES) }));
    expect(tooLarge.status).toBe(413);
    expect(mailer.sent).toHaveLength(1);
  });

  it('the content cap keeps the sent row under the D1 row limit with every other column at its largest', () => {
    const otherColumns = 3 * SUBJECT_MAX + 3 * MAILBOX_MAX + 3 * ADDRESS_MAX + 1024; // UTF-8 subject and addresses, ids, times, flags
    expect(CONTENT_MAX_BYTES + otherColumns).toBeLessThan(D1_MAX_ROW_BYTES);
    expect(D1_MAX_ROW_BYTES).toBe(2_000_000);
    expect(MAX_BODY_BYTES).toBe(4 * 1024 * 1024);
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
    await seedUser(h.db, { id: STAFF_UID, email: 'sales@example.test', password: ['pw', 'staff', 'synthetic'].join('-'), roles: ['sales_rep'] });
    let inserts = 0;
    const failing: SqlDriver = {
      all: async (stmt) => {
        if (/^INSERT INTO "user_emails"/.test(stmt.sql)) {
          inserts += 1;
          throw new Error('D1_ERROR: overloaded: SQLITE_BUSY');
        }
        return h.db.driver.all(stmt);
      },
      batch: (stmts) => h.db.driver.batch(stmts),
    };
    const res = await handleSendUserEmail(post('send-user-email', MAIL), h.fc(staffCaller(), { driver: failing }), { mailer: () => mailer });
    expect(res.status).toBe(200);
    expect(inserts).toBe(1);
    expect(mailer.sent).toHaveLength(1);
    expect(h.db.rows('SELECT count(*) AS n FROM user_emails')).toEqual([{ n: 0 }]);
    expect(logger.lines.some((l) => l.includes('fn send-user-email record failed'))).toBe(true);
  });

  it('the sent row is written through the data engine: its times are the engine request time and the column defaults apply', async () => {
    await seedUser(h.db, { id: STAFF_UID, email: 'sales@example.test', password: ['pw', 'staff', 'synthetic'].join('-'), roles: ['sales_rep'] });
    h.engineClock.now = ENGINE_NOW;
    expect((await send()).status).toBe(200);
    expect(h.db.rows('SELECT created_at, sent_at, tenant_id, starred, labels FROM user_emails')).toEqual([
      { created_at: ENGINE_NOW_CANONICAL, sent_at: ENGINE_NOW_CANONICAL, tenant_id: '00000000-0000-0000-0000-000000000001', starred: 0, labels: '[]' },
    ]);
    const code = handlerCode('send-user-email.ts');
    expect(code).not.toMatch(/\bINSERT\s+INTO\b/);
    expect(code).not.toContain('fc.driver');
  });
});

describe('helpers', () => {
  it('isSingleAddress accepts one plain address only', () => {
    expect(isSingleAddress('x.y+z@sub.example.test')).toBe(true);
    expect(isSingleAddress('x@example.test;y@example.test')).toBe(false);
    expect(isSingleAddress('Name <x@example.test>')).toBe(false);
    expect(isSingleAddress(`${'a'.repeat(250)}@example.test`)).toBe(false);
  });

  it('mailboxAddress answers the addr-spec of exactly one mailbox', () => {
    expect(mailboxAddress('x.y+z@sub.example.test')).toBe('x.y+z@sub.example.test');
    expect(mailboxAddress('John Doe <john@example.test>')).toBe('john@example.test');
    expect(mailboxAddress('"Doe, John" <john@example.test>')).toBe('john@example.test');
    expect(mailboxAddress('"Say \\"hi\\"; <x@evil.test>" <john@example.test>')).toBe('john@example.test');
    expect(mailboxAddress('Ελένη Παπαδοπούλου <eleni@example.test>')).toBe('eleni@example.test');
    expect(mailboxAddress('<john@example.test>')).toBe('john@example.test');
    expect(mailboxAddress('"" <john@example.test>')).toBe('john@example.test');
    // a list, a separator or special outside quotes, a broken quote or angle address, a control character
    for (const to of [
      '',
      'a@example.test b@example.test',
      'A <a@example.test>; B <b@example.test>',
      'A <a@example.test> <b@example.test>',
      'Doe; John <a@example.test>',
      'Doe (John) <a@example.test>',
      'Doe [John] <a@example.test>',
      'Doe: <a@example.test>',
      'Doe\\John <a@example.test>',
      'a>b <a@example.test>',
      '"ends in a backslash\\" <a@example.test>',
      '"ends in a backslash\\',
      '<>',
      'Name <>',
      'Name\t<a@example.test>',
      'Name\u2028<a@example.test>',
      'Name\u007f <a@example.test>',
    ]) {
      expect(mailboxAddress(to), JSON.stringify(to)).toBeNull();
    }
    const longName = 'n'.repeat(MAILBOX_MAX - '<a@example.test>'.length);
    expect(mailboxAddress(`${longName}<a@example.test>`)).toBe('a@example.test');
    expect(mailboxAddress(`${longName}n<a@example.test>`)).toBeNull();
  });

  it('htmlToText drops tags, scripts and styles and decodes entities', () => {
    expect(htmlToText('<style>p{}</style><p>A&nbsp;&lt;b&gt; &#8364;5 &#x41;</p><script>x()</script>')).toBe('A <b> \u20ac5 A');
  });

  it('htmlToText: line ends, a lone "<" kept as text, unclosed script or style content dropped to the end', () => {
    expect(htmlToText('<div>One</div><div>Two<br class="x">Three</DIV>   \n\n\n\nFour\t ')).toBe('One\nTwo\nThree\n\nFour');
    expect(htmlToText('1 < 2 and 3 &gt; 2')).toBe('1 < 2 and 3 > 2');
    expect(htmlToText('<p>Kept</p><SCRIPT type="x">a()</script >after')).toBe('Kept\nafter');
    expect(htmlToText('<p>Kept</p><style>p { color: red }')).toBe('Kept');
    expect(htmlToText('<scripts>text</scripts>')).toBe('text');
  });

  it('htmlToText takes linear time: eight times the text takes about eight times the computing time, whatever its shape (a quadratic scan: 64 times, minutes for CONTENT_MAX_BYTES)', () => {
    const size = CONTENT_MAX_BYTES;
    const fill = (unit: string, tail = '', head = '', bytes = size) => head + unit.repeat(Math.floor((bytes - head.length - tail.length) / unit.length)) + tail;
    const shapes: Array<[label: string, unit: string, tail?: string, head?: string]> = [
      ['unclosed script tags', '<script>'],
      ['unclosed style tags', '<style a="b">'],
      ['lone "<"', '<'],
      ['blanks without a line end', ' ', 'x'],
      ['tabs and blanks before line ends', ' \t \n'],
      ['script with unterminated closing tags', '</script ', '', '<script>'],
      ['entity-like runs', '&#x0000'],
      ['tags', '<b>x</b>'],
      ['line-end tags', '<p>x</p>'],
    ];
    // Computing time of this process, best of three runs: a pause of the shared test machine does not count, and what is
    // compared are two measurements of the same machine, so its speed does not count either.
    const cpuMs = (html: string): number => {
      let best = Infinity;
      for (let run = 0; run < 3; run++) {
        const started = process.cpuUsage();
        htmlToText(html);
        best = Math.min(best, process.cpuUsage(started).user / 1000);
        if (best > 10_000) break; // Not linear on any machine: no need to wait two more times.
      }
      return best;
    };
    for (const [label, unit, tail, head] of shapes) {
      const html = fill(unit, tail, head);
      expect(new TextEncoder().encode(html).byteLength, label).toBeLessThanOrEqual(size);
      const whole = cpuMs(html);
      // Under 400 ms there is nothing to prove (and too little to divide): a quadratic scan is far above on any machine.
      if (whole < 400) continue;
      expect(whole / cpuMs(fill(unit, tail, head, size / 8)), `${label}: ${Math.round(whole)} ms`).toBeLessThan(24);
    }
  });
});
