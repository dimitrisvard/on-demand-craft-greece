// Approval and notice cards (Phase 4): the business summary a human sees on Telegram and on the dashboard.
//
// Rules
//   - A card carries business fields only: RFQ/PO number, company, country, language, masked sender, parts count,
//     file kinds, totals, confidence, flags and the dashboard link. Never an e-mail body, a full e-mail address, a
//     model's free text or a token. The one exception is card.text of a draft card (draft.ts): the owner approves that
//     text, so Telegram shows it; approval.request() never stores it in agent_runs.
//   - title <= 120 characters, at most 24 lines, each value <= 200 characters; allowed_verbs is a subset of the keys
//     of VERB_CODES[kind].
//   - The Telegram rendering uses HTML parse mode with every value escaped, stays within 4,096 characters and has
//     one row of callback buttons ('ap:<token>:<code>' for every allowed verb with a code) plus an "Open" URL button.
//     Without a token (decided card, replaced reminder, relay not configured) it has the URL button only.
// Card builders per kind live beside this file (failure.ts, test.ts here; intake.ts, quote.ts, reply.ts,
// handoff.ts, reorder.ts in the units that own those flows).

import { VERB_CODES, VERB_LABELS, callbackData, type CardKind } from '../../../../shared/src/agent-api';

export type CardFlag = 'dmarc_fail' | 'injection_suspected' | 'low_confidence' | 'flag_off' | 'manual_lines';

export interface CardV1 {
  v: 1;
  kind: CardKind;
  run_id: string;
  /** At most 120 characters, e.g. 'RFQ-20261004-1 · Example GmbH (DE)'. */
  title: string;
  /** Business fields only; at most 24 lines, values at most 200 characters. */
  lines: Array<{ label: string; value: string }>;
  flags: CardFlag[];
  /** Subset of the keys of VERB_CODES[kind]. */
  allowed_verbs: string[];
  /** `${SITE_ORIGIN}/dashboard/approvals?run=<run_id>` (intake: /dashboard/rfq-inbox?email=<id>). */
  open_url: string;
  /** Button texts that differ from VERB_LABELS. */
  verb_labels?: Record<string, string>;
  /** A second link button above "Open" (http or https). */
  link?: { label: string; url: string };
  /** draft cards only, never stored: the subject and text to approve; copy = shown as a block that Telegram copies on a tap. */
  text?: { subject?: string; /** Lines above the subject that repeat words of the text. */ about?: Array<{ label: string; value: string }>; body: string; copy: boolean };
}

export const CARD_TITLE_MAX = 120;
export const CARD_LINES_MAX = 24;
export const CARD_VALUE_MAX = 200;
/** A line of card.text.about. */
const CARD_ABOUT_MAX = 600;
export const TELEGRAM_TEXT_MAX = 4096;

/** Added to a text that does not fit; the card then has no approve button, because nobody approves half a text. */
export const TEXT_CUT_NOTICE = 'The text is longer than a Telegram message. Read and copy it on the dashboard.';

export interface TelegramCardMessage {
  text: string;
  reply_markup: { inline_keyboard: unknown[][] };
}

/** Escapes text for Telegram's HTML parse mode (&, <, > and quotes). */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
}

function clip(text: string, max: number): string {
  const value = String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ');
  return value.length <= max ? value : `${value.slice(0, max - 1)}\u2026`;
}

/** Pure: the card within its limits (title, lines, value lengths; verbs limited to the kind's verbs). */
export function clampCard(c: CardV1): CardV1 {
  const verbs = VERB_CODES[c.kind] ?? {};
  return {
    ...c,
    title: clip(c.title, CARD_TITLE_MAX),
    lines: c.lines.slice(0, CARD_LINES_MAX).map((l) => ({ label: clip(l.label, 60), value: clip(l.value, CARD_VALUE_MAX) })),
    flags: [...new Set(c.flags)],
    ...(c.text?.subject ? { text: { ...c.text, subject: clip(c.text.subject, CARD_VALUE_MAX) } } : {}),
    allowed_verbs: c.allowed_verbs.filter((v, i, all) => Object.prototype.hasOwnProperty.call(verbs, v) && all.indexOf(v) === i),
  };
}

const FLAG_TEXT: Record<CardFlag, string> = {
  dmarc_fail: 'sender authentication failed',
  injection_suspected: 'instructions found in the e-mail',
  low_confidence: 'low confidence',
  flag_off: 'agent switched off',
  manual_lines: 'manual price lines',
};

/** The escaped form of the longest start of `text` (whole characters) that fits `budget` characters together with a
 *  closing ellipsis; '' when not even one character fits. */
function escapedPrefix(text: string, budget: number): string {
  const room = budget - 1;
  let out = '';
  for (const ch of text) {
    const next = escapeHtml(ch);
    if (out.length + next.length > room) break;
    out += next;
  }
  return out ? `${out}\u2026` : '';
}

/** HTML-mode Telegram message for a card; token null renders the URL button only.
 *  The text is budgeted after escaping: the title and the "Check:" flags line are always rendered; lines are added in
 *  order while they fit, the first line that does not fit is shortened at a character boundary (never inside an
 *  entity) and later lines are left out, so the text never exceeds TELEGRAM_TEXT_MAX. */
export function renderTelegram(c: CardV1, token: string | null): TelegramCardMessage {
  const card = clampCard(c);
  const head = `<b>${escapeHtml(card.title)}</b>`;
  const tail = card.flags.length ? `\n<i>Check: ${escapeHtml(card.flags.map((f) => FLAG_TEXT[f] ?? f).join(', '))}</i>` : '';
  let budget = TELEGRAM_TEXT_MAX - head.length - tail.length;
  let body = '';
  for (const line of card.lines) {
    const prefix = `\n${escapeHtml(line.label)}: `;
    const value = escapeHtml(line.value);
    if (prefix.length + value.length <= budget) {
      body += prefix + value;
      budget -= prefix.length + value.length;
      continue;
    }
    const shortened = escapedPrefix(line.value, budget - prefix.length);
    if (shortened) {
      body += prefix + shortened;
      budget -= prefix.length + shortened.length;
    }
    break;
  }
  // Lines of the text itself, only as far as the text still fits: it matters more.
  for (const line of card.text?.about ?? []) {
    const value = `\n${escapeHtml(clip(line.label, 60))}: ${escapeHtml(clip(line.value, CARD_ABOUT_MAX))}`;
    const own = escapeHtml(card.text?.body ?? '').length + escapeHtml(card.text?.subject ?? '').length + 30;
    if (value.length + own > budget) continue;
    body += value;
    budget -= value.length;
  }
  let cut = false;
  if (card.text) {
    const subject = card.text.subject ? `\nSubject: ${escapeHtml(card.text.subject)}` : '';
    const [open, close] = card.text.copy ? ['<pre>', '</pre>'] : ['', ''];
    const value = escapeHtml(card.text.body);
    const room = budget - subject.length - open.length - close.length - 2;
    if (value.length <= room) body += `${subject}\n\n${open}${value}${close}`;
    else {
      cut = true;
      const start = card.text.copy ? '' : escapedPrefix(card.text.body, room - TEXT_CUT_NOTICE.length - 9);
      const parts = `${subject}${start ? `\n\n${start}` : ''}\n\n<i>${TEXT_CUT_NOTICE}</i>`;
      if (parts.length <= budget) body += parts;
    }
  }
  const text = head + body + tail;
  const keyboard: unknown[][] = [];
  if (token !== null) {
    const row = card.allowed_verbs
      .filter((verb) => !(cut && verb === 'approve'))
      .map((verb) => ({ verb, code: VERB_CODES[card.kind]?.[verb] ?? null }))
      .filter((b): b is { verb: string; code: string } => b.code !== null)
      .map((b) => ({ text: card.verb_labels?.[b.verb] ?? VERB_LABELS[b.verb] ?? b.verb, callback_data: callbackData(token, b.code) }));
    if (row.length) keyboard.push(row);
  }
  if (card.link) keyboard.push([{ text: card.link.label, url: card.link.url }]);
  keyboard.push([{ text: 'Open', url: card.open_url }]);
  return { text, reply_markup: { inline_keyboard: keyboard } };
}

/** The card after a decision: the decision line added, no verbs (renders with the "Open" button only). */
export function decidedCard(c: CardV1, decision: { label: string; actor: string; at: Date }): CardV1 {
  const at = decision.at.toISOString().slice(0, 16).replace('T', ' ');
  const lines = c.lines.slice(0, CARD_LINES_MAX - 1);
  lines.push({ label: 'Decision', value: `${decision.label} by ${decision.actor} at ${at} UTC` });
  const { text: _text, link: _link, ...rest } = c;
  return { ...rest, lines, allowed_verbs: [] };
}

/** Dashboard link of a card: approvals page by run, the inbox page by inbound e-mail for intake cards. */
export function cardOpenUrl(siteOrigin: string, runId: string, inboundEmailId?: string): string {
  const origin = siteOrigin.replace(/\/+$/, '');
  return inboundEmailId
    ? `${origin}/dashboard/rfq-inbox?email=${encodeURIComponent(inboundEmailId)}`
    : `${origin}/dashboard/approvals?run=${encodeURIComponent(runId)}`;
}

/** 'h***@example.de': first character of the local part, then '***', then the domain. */
export function maskEmail(addr: string): string {
  const value = String(addr ?? '').trim();
  const at = value.lastIndexOf('@');
  if (at < 1 || at === value.length - 1) return '***';
  return `${value[0]}***@${value.slice(at + 1).toLowerCase()}`;
}
