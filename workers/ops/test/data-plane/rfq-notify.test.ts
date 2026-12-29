// New-request notifications (src/data-plane/rfq-notify.ts). Every value is synthetic.

import { describe, expect, it } from 'vitest';
import type { SqlDriver } from '../../../shared/src/data/types';
import type { MailerPort, OutboundMail } from '../../src/ports/index';
import { CUSTOMER_LANGUAGES, customerText } from '../../../shared/src/mail/customer-messages.js';
import { adminMail, customerMail, escapeHtml, hintsOfRequest, notifyNewRfq, partsOf, rfqIdOfAnswer } from '../../src/data-plane/rfq-notify';
import { withoutIds } from '../../../shared/test/helpers/without-ids';

const ID = 'a1000000-0000-4000-8000-000000000001';

const ROW = {
  id: ID,
  rfq_number: 'RFQ-11122026-2',
  company_name: 'Example <Parts> GmbH',
  contact_first_name: 'Ada',
  contact_last_name: 'Example',
  contact_email: 'buyer@example.test',
  contact_phone: '+49 000',
  country: 'DE',
  delivery_speed: 'express',
  description: 'Deburr all edges',
  parts_details: JSON.stringify([
    { product_name: 'Part 1 RFQ-11122026-2-1', quantity: 4, original_values: { processLabel: 'CNC Milling', materialLabel: 'Aluminum', materialSubtypeLabel: '6082', files: ['bracket.step'] } },
  ]),
};

function driverWith(row: Record<string, unknown> | null): SqlDriver {
  return {
    all: async () => ({ rows: row ? [row] : [], meta: {} } as never),
    batch: async () => [],
  };
}

function recordingMailer(fail: Partial<Record<'admin' | 'customer', boolean>> = {}): MailerPort & { sent: OutboundMail[] } {
  const sent: OutboundMail[] = [];
  return {
    sent,
    async send(m) {
      sent.push(m);
      const kind = m.idempotency_key.endsWith(':admin') ? 'admin' : 'customer';
      return fail[kind] ? { ok: false, status: 500, retryable: true, message: 'x' } : { ok: true, provider_id: 'p1' };
    },
    async fetchMessageId() {
      return null;
    },
  };
}

describe('rfq-notify', () => {
  it('reads parts, processes, materials and file names from parts_details', () => {
    expect(partsOf(ROW.parts_details)).toEqual([
      { name: 'Part 1 RFQ-11122026-2-1', quantity: 4, process: 'CNC Milling', material: 'Aluminium 6082', files: ['bracket.step'], shown: { language: null, process: null, material: null } },
    ]);
    const [twice] = partsOf(JSON.stringify([{ product_name: 'x', original_values: { materialLabel: 'Aluminum', materialSubtypeLabel: 'Aluminium 5754' } }]));
    expect(twice.material).toBe('Aluminium 5754');
    expect(partsOf('not json')).toEqual([]);
    expect(partsOf(null)).toEqual([]);
  });

  it('names the quality documents that were asked for, to staff only (roadmap WP 4.5)', async () => {
    const run = async (quality_docs: unknown) => {
      const mailer = recordingMailer();
      const calls: string[] = [];
      const fetch = (async (_u: unknown, init?: RequestInit) => { calls.push(String(init?.body)); return new Response('{"ok":true}'); }) as typeof globalThis.fetch;
      await notifyNewRfq({ driver: driverWith({ ...ROW, quality_docs }), mailer, fetch, env: { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: 'c' } } as never, ID);
      const of = (kind: string) => JSON.stringify(mailer.sent.find((m) => m.idempotency_key.endsWith(kind)));
      return { admin: of(':admin'), customer: of(':customer'), telegram: calls.join('') };
    };
    const asked = await run('["material_certificate"]');
    expect(asked.admin).toMatch(/Quality documents asked for.*Material supplier/);
    expect(asked.customer).not.toContain('Material supplier');
    expect((await run(null)).admin).not.toContain('Quality documents');
  });

  it('names the target price to staff only, as the wish of the customer (roadmap WP 9.4)', async () => {
    const run = async (target_price: unknown) => {
      const mailer = recordingMailer();
      const calls: string[] = [];
      const fetch = (async (_u: unknown, init?: RequestInit) => { calls.push(String(init?.body)); return new Response('{"ok":true}'); }) as typeof globalThis.fetch;
      await notifyNewRfq({ driver: driverWith({ ...ROW, target_price }), mailer, fetch, env: { TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: 'c' } } as never, ID);
      const of = (kind: string) => JSON.stringify(mailer.sent.find((m) => m.idempotency_key.endsWith(kind)));
      return { admin: of(':admin'), customer: of(':customer'), telegram: calls.join() };
    };
    const named = await run('{"amount":777.5,"basis":"piece"}');
    expect(named.admin).toContain('Target price named by the customer (not our price): EUR 777.50 per piece, without VAT');
    expect(named.telegram).toContain('EUR 777.50 per piece');
    expect(withoutIds(named.customer)).not.toMatch(/777|target/i);
    expect(Object.values(await run(null)).join()).not.toMatch(/target price/i);
  });

  it('the customer reads the words of the page in the mail language; staff read English and get one sign-in link per file', async () => {
    const shown = { language: 'it', process: 'Fresatura CNC', material: 'Alluminio 6082' };
    const run = async (language: string) => {
      const mailer = recordingMailer();
      const parts = [{ product_name: 'Part 1', quantity: 1, original_values: { processLabel: 'CNC Milling', materialLabel: 'Aluminum', materialSubtypeLabel: '6082', files: ['my part & co.step', 'plan.pdf'], shown } }];
      await notifyNewRfq({ driver: driverWith({ ...ROW, parts_details: JSON.stringify(parts) }), mailer, fetch: (async () => new Response('{}')) as typeof fetch, env: {} } as never, ID, { language });
      return { admin: mailer.sent[0], customer: mailer.sent[1] };
    };
    const it_ = await run('it');
    expect(it_.customer.text).toContain('Fresatura CNC');
    expect(it_.customer.text).toContain('Alluminio 6082');
    expect(it_.customer.text).not.toMatch(/CNC Milling|dashboard/);
    expect(it_.admin.text).toContain('CNC Milling');
    for (const name of ['my%20part%20%26%20co.step', 'plan.pdf']) expect(it_.admin.text).toContain(`https://www.micronshub.eu/dashboard/requests/${ID}?file=${name}`);
    expect(it_.admin.html).toContain('my part &amp; co.step');
    // Another mail language than the page: the stored English names, never a mix.
    expect((await run('de')).customer.text).toContain('CNC Milling');
  });

  it('sends the admin alert, the customer confirmation and the Telegram message once each', async () => {
    const mailer = recordingMailer();
    const calls: string[] = [];
    const fetchImpl = (async (url: RequestInfo | URL) => {
      calls.push(String(url));
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const out = await notifyNewRfq(
      { env: { TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '1', RFQ_NOTIFY_TO: 'a@example.test, b@example.test' }, driver: driverWith(ROW), mailer, fetch: fetchImpl },
      ID,
      { language: 'de' },
    );
    expect(out).toEqual({ admin: 'sent', customer: 'sent', telegram: 'sent' });
    expect(mailer.sent.map((m) => m.idempotency_key)).toEqual([`rfq-created:${ID}:admin`, `rfq-created:${ID}:customer`]);
    expect(mailer.sent[0].to).toEqual(['a@example.test', 'b@example.test']);
    expect(mailer.sent[0].reply_to).toBe('buyer@example.test');
    expect(mailer.sent[0].text).toContain('bracket.step');
    expect(mailer.sent[0].text).toContain('Lead time: Express');
    expect(mailer.sent[0].html).toContain('Example &lt;Parts&gt; GmbH');
    expect(mailer.sent[1].to).toEqual(['buyer@example.test']);
    expect(mailer.sent[1].subject).toContain('RFQ-11122026-2');
    // The confirmation follows the page language (step i18n-emails: this request was sent from a German page); the
    // admin alert stays in English. No response-time or staffing promise (docs/rebuild/FACTS.md F-13).
    expect(mailer.sent[1].subject).toBe('Wir haben Ihre Angebotsanfrage RFQ-11122026-2 erhalten');
    expect(mailer.sent[1].text).toContain('2. Wir senden Ihnen ein Angebot oder melden uns mit Rückfragen, falls etwas unklar ist.');
    expect(mailer.sent[1].text).toContain('Menge 4');
    expect(mailer.sent[1].text).toContain('Dateien: bracket.step');
    expect(mailer.sent[1].html).toContain('lang="de"');
    expect(mailer.sent[0].text).toContain('New quote request RFQ-11122026-2');
    expect(mailer.sent[0].text).toContain('qty 4');
    expect(mailer.sent[1].text).not.toMatch(/working day|24 hours|engineer|Werktag|Stunden/i);
    expect(calls).toEqual(['https://api.telegram.org/bottok/sendMessage']);
  });

  it('reports failures without throwing and skips Telegram without a token', async () => {
    const mailer = recordingMailer({ customer: true });
    const out = await notifyNewRfq({ env: {}, driver: driverWith(ROW), mailer }, ID);
    expect(out).toEqual({ admin: 'sent', customer: 'failed', telegram: 'skipped', retry: true });
    expect(mailer.sent[0].to).toEqual(['info@micronshub.eu']);
  });

  it('does nothing for a missing row or a failing database', async () => {
    const mailer = recordingMailer();
    expect(await notifyNewRfq({ env: {}, driver: driverWith(null), mailer }, ID)).toEqual({ admin: 'skipped', customer: 'skipped', telegram: 'skipped' });
    const broken: SqlDriver = { all: async () => { throw new Error('down'); }, batch: async () => [] };
    expect((await notifyNewRfq({ env: {}, driver: broken, mailer }, ID)).admin).toBe('skipped');
    expect(mailer.sent).toHaveLength(0);
  });

  it('builds no customer mail without a contact address', () => {
    const r = { id: ID, rfq_number: 'R', company_name: 'C', contact_first_name: null, contact_last_name: null, contact_email: null, contact_phone: null, country: null, delivery_speed: null, description: null, parts: [] };
    expect(customerMail(r, {})).toBeNull();
    expect(adminMail(r, { files: ['x.stl'] }, ['a@example.test']).text).toContain('Files: x.stl');
  });

  it('says "not given" for a request without a name (roadmap WP 11)', () => {
    const r = { id: ID, rfq_number: 'R', company_name: 'C', contact_first_name: null, contact_last_name: null, contact_email: 'a@example.test', contact_phone: null, country: null, delivery_speed: null, description: null, parts: [] };
    expect(adminMail(r, {}, ['a@example.test']).text).toContain('\nContact: not given\n');
  });

  it('parses the RPC answer and the request hints', () => {
    expect(rfqIdOfAnswer([{ id: ID, rfq_number: 'R' }])).toBe(ID);
    expect(rfqIdOfAnswer({ id: 'nope' })).toBeNull();
    expect(hintsOfRequest({ p_payload: { language: 'fr' } })).toEqual({ language: 'fr' });
    expect(hintsOfRequest({ p_payload: { language: 'xx-yy' } })).toEqual({ language: undefined });
    expect(escapeHtml('<a href="x">')).toBe('&lt;a href=&quot;x&quot;&gt;');
  });

  it('writes the customer confirmation in each site language and in English for an unknown one', () => {
    const r = { id: ID, rfq_number: 'RFQ-11122026-2', company_name: 'C', contact_first_name: 'Ada', contact_last_name: null, contact_email: 'buyer@example.test', contact_phone: null, country: null, delivery_speed: null, description: null, parts: [{ name: 'P1', quantity: 2, process: null, material: null, files: ['a.step'] }] };
    for (const lang of CUSTOMER_LANGUAGES) {
      const mail = customerMail(r, { language: lang })!;
      expect(mail.subject).toBe(customerText(lang, 'rfq_received', 'subject', { number: 'RFQ-11122026-2' }));
      expect(mail.text).toContain(customerText(lang, 'rfq_received', 'step3'));
      expect(mail.text).toContain(customerText(lang, 'common', 'hello', { name: 'Ada' }));
      if (lang !== 'en') expect(mail.text).not.toContain('What happens next');
    }
    expect(customerMail(r, { language: 'el' })!.subject).toBe('We received your quote request RFQ-11122026-2');
    expect(customerMail(r, {})!.text).toContain('Hello Ada,');
    expect(customerMail({ ...r, contact_first_name: null }, {})!.text.startsWith('Hello,\n')).toBe(true);
  });
});
