// One company: from the lead to a draft in the owner's mailbox and its card (roadmap WP 6.2). Runs as one Workflow step
// and may be repeated.
//
//   draftFirstMail()     suppression, research, wording, claim of the day's place, Gmail draft, card
//   followUp()           a company whose mail is seven days old: closed, or one follow-up draft; and the end after that
//
// Rules
//   - The row in outreach_prospects comes before the draft (limit.ts). A repeated step finds its own row and carries on;
//     it looks for the draft in the mailbox first, so that no second one is made.
//   - The company comes as ids (candidates.ts, refsOf) and is read here. The row this run has made for it is found by the same
//     ids first, so a repeated step stays with the company it began with even when its website was changed meanwhile.
//   - A company that cannot be used gets a row 'skipped' with the reason: it is not read again every morning.
//   - A university (radar, roadmap WP 10.3) gets no words of a model: its page speaks about everything it does, and a sentence
//     on it would be about the wrong thing. The mail says in which project it takes part, and who we are.
//   - Nothing is sent, here or later: the card is hand-over from the start ("Open in Gmail"), and the channel cannot have a
//     sender (shared/src/business/drafts.ts).
//   - Whether a mail was sent, answered or came back is asked from the mailbox at that moment. The reader of customer mail
//     (cron/gmail-poller.ts) can be switched off; a follow-up must not depend on that.
//   - A follow-up needs the mailbox the first mail was sent from. When that is not the one named in the switch any more and
//     cannot be opened, the company is closed ('old_mailbox'); it never holds up the others.
//   - Any answer ends it, not only a "no": what happens next is up to the owner.
//   - Results hold codes only.

import { DRAFT_TITLE_MAX } from '../../../shared/src/business/drafts';
import { DbError, type Db, type Row } from '../db/postgrest';
import { createDraft } from '../drafts/index';
import type { OpsEnv } from '../env';
import type { LlmMeta, LlmUsage, Ports } from '../ports/index';
import type { ScraperDeps } from '../scrapers/context';
import { CANDIDATE_SOURCE, type CandidateRef } from './candidates';
import { radarOutcome, radarRow, radarSentence, RADAR_TABLE } from '../radar/store';
import { reserveFirstDraft, suppressDomain } from './limit';
import { gmailDraftUrl, MailboxError, type MailboxState, type OutreachMailbox } from './mailbox';
import { research, type ResearchProblem } from './research';
import { blocks, leadDomain, loadSuppression, type Block } from './suppression';
import { cleanName, firstBody, firstSubject, followUpMail, mailLanguage, writeOpening, type Sender } from './text';

export const CHANNEL = 'outreach_email' as const;
export const SUBJECT_TYPE = 'outreach_prospect';
export const FOLLOW_UP_DAYS = 7;
/** After the follow-up the last look for an answer. */
const CLOSE_DAYS = 7;
const DAY_MS = 86_400_000;

export interface Prospect extends Row {
  id: string;
  domain: string;
  company_name: string;
  country: string;
  language: string;
  contact_email: string | null;
  page_url: string | null;
  quote: string | null;
  body: string | null;
  status: string;
  run_id: string | null;
  sender_account_id: string | null;
  gmail_message_id: string | null;
  created_at: string;
}

export interface WriteDeps {
  env: OpsEnv;
  ports: Ports;
  scraper: ScraperDeps;
  mailbox: OutreachMailbox;
  sender: Sender;
  run_id: string;
  max_per_day: number;
}

export type FirstOutcome = 'drafted' | 'limit' | 'known' | 'gone' | 'unavailable' | 'no_name' | 'not_usable' | 'draft_refused' | ResearchProblem | Block | Exclude<MailboxState, 'no_mailbox'> | 'no_mailbox';
export interface FirstResult {
  outcome: FirstOutcome;
  usage: LlmUsage[];
  problem?: string;
}

const byDomain = async (db: Db, domain: string): Promise<Prospect | null> => (await db.select<Prospect>('outreach_prospects', { filters: [['domain', 'eq', domain]], limit: 1 }))[0] ?? null;
const patch = (db: Db, id: string, values: Record<string, unknown>) => db.update('outreach_prospects', values, { filters: [['id', 'eq', id]] });
const after = (iso: string): number => Math.floor(Date.parse(iso) / 1000) - 60;

async function finishFirst(d: WriteDeps, p: Prospect, english: string, why: string | null): Promise<void> {
  const { env, ports } = d;
  const now = ports.clock.now();
  const mail = { from_name: d.sender.name, to: p.contact_email as string, subject: firstSubject(p.language, p.company_name), body: p.body as string };
  let message = p.gmail_message_id;
  // A repeated step: the draft may be there although its id was not stored.
  if (!message && p.status === 'reserved') message = (await d.mailbox.search(`in:drafts to:${mail.to}`, 1))[0]?.id ?? null;
  message ??= await d.mailbox.createDraft(mail);
  await patch(ports.db, p.id, { status: 'drafted', gmail_message_id: message, sender_account_id: d.mailbox.account_id, follow_up_at: new Date(now.getTime() + FOLLOW_UP_DAYS * DAY_MS).toISOString() });
  await createDraft(env, ports, {
    channel: CHANNEL, source: 'outreach', dedupe_key: `${p.id}:first`, handed_over: true,
    title: p.company_name.slice(0, DRAFT_TITLE_MAX), subject: mail.subject, body: mail.body,
    target: `${p.company_name}, ${p.country}`, target_url: gmailDraftUrl(message), language: p.language,
    details: [
      { label: 'Website', value: p.domain },
      ...(why ? [{ label: 'Why now', value: `${p.company_name} ${why}`.slice(0, 600), of_text: true as const }] : []),
      // Both are words of the mail: shown, but never stored in agent_runs.
      ...(p.quote ? [{ label: 'From their page', value: p.quote, of_text: true as const }] : []),
      ...(english ? [{ label: 'In English', value: english.slice(0, 600), of_text: true as const }] : []),
      { label: 'Sending', value: 'Only you send it, from Gmail' },
    ],
    subject_type: SUBJECT_TYPE, subject_id: p.id, parent_run_id: d.run_id,
  });
}

export async function draftFirstMail(d: WriteDeps, c: CandidateRef, meta: LlmMeta): Promise<FirstResult> {
  const r = await firstMail(d, c, meta);
  if (c.radar_id) await radarOutcome(d.ports.db, c.radar_id, r.outcome);
  return r;
}

async function firstMail(d: WriteDeps, c: CandidateRef, meta: LlmMeta): Promise<FirstResult> {
  const { ports } = d;
  const db = ports.db;
  const usage: LlmUsage[] = [];
  const done = (outcome: FirstOutcome, problem?: string): FirstResult => ({ outcome, usage, ...(problem ? { problem } : {}) });
  let domain: string | null = null;
  try {
    const radar = c.radar_id ? await radarRow(db, c.radar_id) : null;
    if (c.radar_id && !radar) return done('gone');
    const [lead] = radar
      ? [{ company_name: radar.company_name, website_url: radar.website } as Row]
      : await db.select<Row>('company_leads', { columns: 'id,company_name,website_url,email,outreach_status', filters: [['id', 'eq', String(c.lead_id)]], limit: 1 });
    const [own] = await db.select<Prospect>('outreach_prospects', { filters: [['run_id', 'eq', d.run_id], ['source_id', 'eq', String(radar ? radar.id : c.lead_id)]], limit: 1 });
    domain = own?.domain ?? (radar ? radar.domain : lead ? leadDomain(lead) : null);
    if (!domain) return done('gone');
    const mine = own ?? (await byDomain(db, domain));
    if (mine) {
      if (!own || !['reserved', 'drafted'].includes(mine.status)) return done('known');
      await finishFirst(d, mine, '', radar?.reason ?? null);
      return done('drafted');
    }
    if (!lead) return done('gone');
    const now = ports.clock.now();
    const id = crypto.randomUUID();
    const name = cleanName(lead.company_name);
    const base = { id, domain, source: radar ? RADAR_TABLE : CANDIDATE_SOURCE, source_id: radar ? radar.id : c.lead_id, company_name: name ?? domain, country: c.country, language: 'en', score: c.score, run_id: d.run_id };
    const skip = async (outcome: FirstOutcome, problem?: string): Promise<FirstResult> => {
      try {
        await db.insert('outreach_prospects', { ...base, status: 'skipped', closed_reason: outcome, closed_at: now.toISOString(), created_at: now.toISOString() });
      } catch (e) {
        if (!(e instanceof DbError) || e.code !== '23505') throw e;
      }
      return done(outcome, problem);
    };
    if (!name) return await skip('no_name');
    // The company of the lead list that the radar matched: it can be closed there under another domain.
    const [matched] = radar?.company_lead_id ? await db.select<Row>('company_leads', { columns: 'id,website_url,email', filters: [['id', 'eq', radar.company_lead_id]], limit: 1 }) : [];
    const who = { domain, other_domain: matched ? leadDomain(matched) : null, company_name: name };
    const before = blocks(await loadSuppression(db), who);
    if (before) return done(before);

    const site = await research(d.env, d.scraper, { domain, website: typeof lead.website_url === 'string' ? lead.website_url : null });
    if (!site.ok) return await skip(site.problem);
    const language = mailLanguage(site.language, c.country);
    const sentence = radar ? radarSentence(radar, language) : null;
    const university = radar?.kind === 'university';
    if (university && !sentence) return await skip('not_usable');
    const words = university ? { ok: true as const, opening: sentence as string, quote: null, english: '', usage: [] } : await writeOpening(ports, { company: name, page: site.text, language }, meta);
    usage.push(...words.usage);
    if (!words.ok) return words.code === 'unavailable' ? done('unavailable') : await skip('not_usable', words.problem);

    // Again with the address, right before the draft: reading and wording took time.
    const late = blocks(await loadSuppression(db), { ...who, email: site.email });
    if (late) return done(late);
    const body = firstBody(language, { domain, opening: words.opening, why: university ? null : sentence }, d.sender);
    const row = { ...base, language, contact_email: site.email, contact_url: site.contact_url.slice(0, 1000), page_url: site.page_url.slice(0, 1000), quote: words.quote, body, sender_account_id: d.mailbox.account_id };
    const place = await reserveFirstDraft(db, row, { max: d.max_per_day, now });
    if (place !== 'reserved') return done(place);
    const stored = await byDomain(db, domain);
    if (!stored) throw new Error('prospect not stored');
    // The row is new, so there cannot be a draft of ours yet.
    await finishFirst(d, { ...stored, status: 'new' }, words.english, radar?.reason ?? null);
    return done('drafted');
  } catch (e) {
    if (!(e instanceof MailboxError)) throw e;
    if (e.state === 'draft_refused' && domain) {
      const p = await byDomain(db, domain);
      if (p?.run_id === d.run_id) await patch(db, p.id, { status: 'closed', closed_reason: 'draft_refused', closed_at: ports.clock.now().toISOString() });
    }
    return done(e.state);
  }
}

// ----- seven days later -----

export type FollowOutcome = 'drafted' | 'waiting' | 'replied' | 'bounced' | 'not_sent' | 'declined' | 'owner_wrote' | 'country' | 'no_reply' | 'gone' | 'draft_refused' | 'old_mailbox' | 'later' | Block | MailboxState;

/** Rows that are due; the oldest first. */
export async function dueProspects(db: Db, now: Date, limit: number): Promise<string[]> {
  const rows = await db.select<{ id: string }>('outreach_prospects', {
    columns: 'id', filters: [['status', 'in', ['drafted', 'followed_up']], ['follow_up_at', 'lt', now.toISOString()]], order: [{ column: 'follow_up_at', ascending: true }], limit,
  });
  return rows.map((r) => r.id);
}

/** Claims of a run that died before its draft: closed, never repeated by another run. */
export async function closeLeftovers(db: Db, runId: string, now: Date): Promise<number> {
  const rows = await db.select<{ id: string; run_id: string | null }>('outreach_prospects', { columns: 'id,run_id', filters: [['status', 'eq', 'reserved']], limit: 100 });
  const old = rows.filter((r) => r.run_id !== runId).map((r) => r.id);
  if (old.length) await db.update('outreach_prospects', { status: 'closed', closed_reason: 'interrupted', closed_at: now.toISOString() }, { filters: [['id', 'in', old], ['status', 'eq', 'reserved']] });
  return old.length;
}

/** A MailboxState is about the mailbox named in the switch (o.mailbox_id) and ends the run. */
export async function followUp(d: Pick<WriteDeps, 'env' | 'ports' | 'sender' | 'run_id'>, id: string, o: { countries: readonly string[]; mailbox_id: string; open: (accountId: string) => Promise<OutreachMailbox | MailboxState> }): Promise<FollowOutcome> {
  const { env, ports } = d;
  const db = ports.db;
  const now = ports.clock.now();
  const [p] = await db.select<Prospect>('outreach_prospects', { filters: [['id', 'eq', id], ['status', 'in', ['drafted', 'followed_up']]], limit: 1 });
  if (!p) return 'gone';
  const close = async (outcome: FollowOutcome, status: 'closed' | 'replied' = 'closed'): Promise<FollowOutcome> => {
    await patch(db, p.id, { status, closed_reason: outcome, closed_at: now.toISOString(), follow_up_at: null });
    return outcome;
  };
  if (!p.contact_email || !p.sender_account_id) return close('gone');
  const refused = async (state: MailboxState): Promise<FollowOutcome> => {
    if (p.sender_account_id === o.mailbox_id) return state;
    if (state !== 'google_unavailable') return close('old_mailbox');
    // An hour less than a day: due again at tomorrow's run.
    await patch(db, p.id, { follow_up_at: new Date(now.getTime() + DAY_MS - 3_600_000).toISOString() });
    return 'later';
  };
  const lead = async (status: string): Promise<void> => {
    const id = p.source === CANDIDATE_SOURCE ? p.source_id : p.source === RADAR_TABLE && p.source_id ? (await radarRow(db, String(p.source_id)))?.company_lead_id : null;
    if (id) await db.update('company_leads', { outreach_status: status }, { filters: [['id', 'eq', String(id)], ['outreach_status', 'in', ['new', 'email_found', 'contacted']]] });
  };
  const mailbox = await o.open(p.sender_account_id);
  if (typeof mailbox === 'string') return refused(mailbox);
  try {
    if ((await mailbox.search(`from:(mailer-daemon OR postmaster) "${p.contact_email}" after:${after(p.created_at)}`, 1)).length > 0) {
      await suppressDomain(db, p.domain, 'bounced');
      return await close('bounced');
    }
    const sent = await mailbox.search(`in:sent to:${p.contact_email} after:${after(p.created_at)}`, 5);
    let answered = (await mailbox.search(`from:${p.domain} after:${after(p.created_at)}`, 1)).length > 0;
    for (const thread of answered ? [] : new Set(sent.map((m) => m.thread_id))) answered ||= await mailbox.answered(thread);
    if (answered) {
      await suppressDomain(db, p.domain, 'replied');
      await lead('responded');
      return await close('replied', 'replied');
    }
    if (p.status === 'followed_up') return await close('no_reply');

    const cards = await db.select<{ status: string }>('drafts', { columns: 'status', filters: [['channel', 'eq', CHANNEL], ['dedupe_key', 'eq', `${p.id}:first`]], limit: 1 });
    if (sent.length === 0) {
      const declined = cards[0]?.status === 'rejected';
      if (declined) await suppressDomain(db, p.domain, 'declined');
      return await close(declined ? 'declined' : 'not_sent');
    }
    await lead('contacted');
    if (sent.length > 1) return await close('owner_wrote');
    const head = await mailbox.head(sent[0].id);
    const due = head.at ? Date.parse(head.at) + FOLLOW_UP_DAYS * DAY_MS : 0;
    if (due > now.getTime()) {
      await patch(db, p.id, { sent_at: head.at, follow_up_at: new Date(due).toISOString() });
      return 'waiting';
    }
    if (!o.countries.includes(p.country)) return await close('country');
    const block = blocks(await loadSuppression(db), { domain: p.domain, company_name: p.company_name, email: p.contact_email }, { except: ['written_before', 'lead_contacted'] });
    if (block) return await close(block);

    const mail = followUpMail(p.language, { company: p.company_name, domain: p.domain }, d.sender);
    // A repeated step, or the owner has begun to write himself.
    const message = (await mailbox.search(`in:drafts to:${p.contact_email}`, 1))[0]?.id
      ?? (await mailbox.createDraft({ from_name: d.sender.name, to: p.contact_email, ...mail, in_reply_to: head.message_id }, sent[0].thread_id));
    await createDraft(env, ports, {
      channel: CHANNEL, source: 'outreach', dedupe_key: `${p.id}:follow_up`, handed_over: true,
      title: `Follow-up: ${p.company_name}`.slice(0, DRAFT_TITLE_MAX), subject: mail.subject, body: mail.body,
      target: `${p.company_name}, ${p.country}`, target_url: gmailDraftUrl(message), language: p.language,
      details: [{ label: 'Website', value: p.domain }, { label: 'First mail', value: head.at ? head.at.slice(0, 10) : 'sent' }, { label: 'Sending', value: 'Only you send it, from Gmail. It is the last one' }],
      subject_type: SUBJECT_TYPE, subject_id: p.id, parent_run_id: d.run_id,
    });
    await patch(db, p.id, { status: 'followed_up', sent_at: head.at, follow_up_drafted_at: now.toISOString(), follow_up_at: new Date(now.getTime() + CLOSE_DAYS * DAY_MS).toISOString() });
    return 'drafted';
  } catch (e) {
    if (!(e instanceof MailboxError)) throw e;
    return e.state === 'draft_refused' ? close('draft_refused') : refused(e.state);
  }
}
