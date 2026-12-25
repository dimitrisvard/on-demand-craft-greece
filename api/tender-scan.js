/**
 * Tender Scanner API
 * POST /api/tender-scan
 * Body: { country_code: string }
 *
 * Triggers a scan for a specific country connector.
 * Each invocation processes ONE country to stay within Vercel timeout limits.
 * Stores new tenders in Supabase tenders table.
 *
 * Architecture: Node.js fetch + Regex, no heavy deps.
 */

import { createClient } from '@supabase/supabase-js';
import { scoreTender } from '../lib/scoring.js';
import { sendOwnerNotice } from '../lib/notice.js';
import { fetchNetherlands } from '../lib/connectors/netherlands.js';
import { fetchIreland } from '../lib/connectors/ireland.js';
import { fetchFrance } from '../lib/connectors/france.js';
import { fetchGermany } from '../lib/connectors/germany.js';
import { fetchSpain } from '../lib/connectors/spain.js';
import { fetchCountry } from '../lib/connectors/generic.js';
import { fetchTed, tedPublicationNumber } from '../lib/connectors/ted.js';

// ─── CORS ───────────────────────────────────────────
function setCors(res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization');
}

// ─── Supabase ────────────────────────────────────────
const supabase = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY
);

// ─── Country dispatcher ─────────────────────────────
const CONNECTORS = {
  NL: fetchNetherlands,
  IE: fetchIreland,
  FR: fetchFrance,
  DE: fetchGermany,
  ES: fetchSpain,
  // Generic connector handles the rest
  IT: () => fetchCountry('IT'),
  PL: () => fetchCountry('PL'),
  BE: () => fetchCountry('BE'),
  SE: () => fetchCountry('SE'),
  AT: () => fetchCountry('AT'),
  DK: () => fetchCountry('DK'),
  FI: () => fetchCountry('FI'),
  PT: () => fetchCountry('PT'),
  RO: () => fetchCountry('RO'),
  EE: () => fetchCountry('EE'),
  NO: () => fetchCountry('NO'),
  CZ: () => fetchCountry('CZ'),
  HU: () => fetchCountry('HU'),
  HR: () => fetchCountry('HR'),
  SK: () => fetchCountry('SK'),
  SI: () => fetchCountry('SI'),
  BG: () => fetchCountry('BG'),
  LT: () => fetchCountry('LT'),
  LV: () => fetchCountry('LV'),
  CY: () => fetchCountry('CY'),
  LU: () => fetchCountry('LU'),
  MT: () => fetchCountry('MT'),
  CH: () => fetchCountry('CH'),
  // EU connector uses TED directly (no country filter — broad EU-wide search)
  EU: () => fetchTed('EU'),
  GR: () => fetchCountry('GR'),
};

// ─── Main handler ────────────────────────────────────
export default async function handler(req, res) {
  setCors(res);

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { country_code } = req.body || {};

  if (!country_code) return res.status(400).json({ error: 'country_code is required' });

  const code = country_code.toUpperCase();
  const connector = CONNECTORS[code];
  if (!connector) return res.status(400).json({ error: `No connector for country: ${code}` });

  const startedAt = new Date();
  const logEntry = {
    country_code: code,
    started_at: startedAt.toISOString(),
    tenders_found: 0,
    tenders_new: 0,
    tenders_relevant: 0,
    errors: [],
  };

  try {
    // Mark connector as scanning
    await supabase
      .from('tender_connectors')
      .update({ last_error: null })
      .eq('country_code', code);

    // Run the connector
    console.log(`[tender-scan] Starting scan for ${code}`);
    let { tenders: rawTenders, errors } = await connector();
    logEntry.errors = errors;
    logEntry.tenders_found = rawTenders.length;

    console.log(`[tender-scan] ${code}: found ${rawTenders.length} tenders, ${errors.length} errors`);

    // TED fallback: run if national portal found fewer than 5 tenders (not just on error).
    // CH is not in TED (not EU member), EU already calls fetchTed directly — skip both.
    if (rawTenders.length < 5 && code !== 'CH' && code !== 'EU') {
      console.log(`[tender-scan] ${code}: primary connector failed, trying TED fallback...`);
      try {
        const tedResult = await fetchTed(code);
        if (tedResult.tenders.length > 0) {
          rawTenders = tedResult.tenders;
          logEntry.tenders_found = rawTenders.length;
          console.log(`[tender-scan] ${code}: TED fallback found ${rawTenders.length} tenders`);
        }
        if (tedResult.errors.length > 0) {
          errors.push(...tedResult.errors);
          logEntry.errors = errors;
        }
      } catch (tedErr) {
        console.error(`[tender-scan] ${code}: TED fallback error:`, tedErr.message);
        errors.push(`TED fallback: ${tedErr.message}`);
        logEntry.errors = errors;
      }
    }

    await adoptAlertRows(rawTenders);
    if (code === 'EU') rawTenders = await withoutCountryRows(rawTenders);

    // Score and upsert tenders
    let newCount = 0;
    let relevantCount = 0;

    for (const raw of rawTenders) {
      const { score, matchedKeywords, matchedCpv, isRelevant } = scoreTender(raw);

      const record = {
        country_code: raw.countryCode,
        country_name: raw.countryName,
        portal_name: raw.portalName,
        portal_url: raw.portalUrl,
        tender_reference: raw.tenderReference,
        title: raw.title || 'Untitled',
        description: raw.description,
        buyer_name: raw.buyerName,
        buyer_type: raw.buyerType,
        cpv_codes: raw.cpvCodes || [],
        nature_of_contract: raw.natureOfContract,
        estimated_value_eur: raw.estimatedValueEur,
        estimated_value_original: raw.estimatedValueOriginal,
        currency: raw.currency || 'EUR',
        publication_date: raw.publicationDate,
        submission_deadline: raw.submissionDeadline,
        place_of_performance: raw.placeOfPerformance,
        nuts_code: raw.nutsCode,
        procedure_type: raw.procedureType,
        relevance_score: score,
        matched_keywords: matchedKeywords,
        matched_cpv: matchedCpv,
        is_relevant: isRelevant,
        original_language: raw.originalLanguage,
        raw_data: raw.rawData || null,
      };

      // Upsert — on conflict (country_code, tender_reference), update score fields
      const { error: upsertError, data: upserted } = await supabase
        .from('tenders')
        .upsert(record, {
          onConflict: 'country_code,tender_reference',
          ignoreDuplicates: false,
        })
        .select('id, discovered_at')
        .single();

      if (upsertError) {
        console.error(`[tender-scan] Upsert error for ${raw.tenderReference}:`, upsertError.message);
        continue;
      }

      // Check if this was a new insert (discovered_at close to now)
      if (upserted) {
        const discAt = new Date(upserted.discovered_at);
        const ageMs = Date.now() - discAt.getTime();
        if (ageMs < 60000) newCount++; // inserted within last minute
      }

      if (isRelevant) relevantCount++;
    }

    logEntry.tenders_new = newCount;
    logEntry.tenders_relevant = relevantCount;

    // Update connector status
    await supabase
      .from('tender_connectors')
      .update({
        last_scan_at: new Date().toISOString(),
        last_scan_count: rawTenders.length,
        last_error: errors.length > 0 ? errors.slice(0, 3).join('; ') : null,
      })
      .eq('country_code', code);

    // Write scan log
    const durationMs = Date.now() - startedAt.getTime();
    await supabase.from('tender_scan_logs').insert({
      ...logEntry,
      duration_ms: durationMs,
      completed_at: new Date().toISOString(),
    });

    // Send Telegram alert for high-scoring new tenders
    if (newCount > 0) {
      await sendHighScoreAlerts(code);
    }

    return res.status(200).json({
      success: true,
      country_code: code,
      tenders_found: rawTenders.length,
      tenders_new: newCount,
      tenders_relevant: relevantCount,
      errors,
      duration_ms: durationMs,
    });
  } catch (err) {
    console.error(`[tender-scan] Fatal error for ${code}:`, err);

    const durationMs = Date.now() - startedAt.getTime();
    logEntry.errors.push(err.message);

    await supabase.from('tender_scan_logs').insert({
      ...logEntry,
      duration_ms: durationMs,
      completed_at: new Date().toISOString(),
    });

    await supabase
      .from('tender_connectors')
      .update({ last_error: err.message, last_scan_at: new Date().toISOString() })
      .eq('country_code', code);

    return res.status(500).json({ error: err.message, country_code: code });
  }
}

// ─── Rows of the TED e-mail alert ───────────────────
const EU_PORTALS = ['TED (e-mail alert)', 'TED (Tenders Electronic Daily)'];

/**
 * A notice added from an alert mail is stored as (EU, ted-<publication number>), because the mail names no country; one
 * of the EU-wide scan as well. When the scan of a country finds the same notice, that row takes the scan's key, so that
 * the upsert fills it instead of adding a second row. Status, notes and discovered_at stay. If the scan already has a
 * row of its own, nothing changes.
 */
export async function adoptAlertRows(rawTenders) {
  const byReference = new Map();
  for (const raw of rawTenders) {
    const number = raw.publicationNumber || tedPublicationNumber(raw.tenderReference);
    if (number && !byReference.has(`ted-${number}`)) byReference.set(`ted-${number}`, raw);
  }
  if (byReference.size === 0) return;
  const { data: rows } = await supabase
    .from('tenders')
    .select('id, tender_reference')
    .eq('country_code', 'EU')
    .in('portal_name', EU_PORTALS)
    .in('tender_reference', [...byReference.keys()]);
  for (const row of rows || []) {
    const raw = byReference.get(row.tender_reference);
    if (raw.countryCode === 'EU' && raw.tenderReference === row.tender_reference) continue;
    const { error } = await supabase
      .from('tenders')
      .update({ country_code: raw.countryCode, tender_reference: raw.tenderReference })
      .eq('id', row.id);
    // 23505: the scan has its own row for this notice
    if (error && error.code !== '23505') console.error('[tender-scan] Alert row not adopted:', error.code);
  }
}

/** The EU-wide scan leaves out what the scan of a country has stored already: one notice, one row, one message. */
export async function withoutCountryRows(rawTenders) {
  if (rawTenders.length === 0) return rawTenders;
  const { data: rows } = await supabase
    .from('tenders')
    .select('tender_reference')
    .neq('country_code', 'EU')
    .in('tender_reference', rawTenders.map((t) => t.tenderReference));
  const known = new Set((rows || []).map((r) => r.tender_reference));
  return rawTenders.filter((t) => !known.has(t.tenderReference));
}

// ─── Telegram high-score alerts ─────────────────────
/**
 * Messages a day (UTC) at most, over all countries: the first ones of a day get one, the rest is on the page. Counted are
 * the messages, by tenders.alerted_at, not the tenders found.
 */
export const ALERTS_PER_DAY = 10;

/** Marks the tender as announced. False: the day is full, or that cannot be read (no message rather than a flood). */
async function takeAlertPlace(id) {
  const now = new Date().toISOString();
  const { error } = await supabase.from('tenders').update({ alerted_at: now }).eq('id', id);
  if (error) return false;
  const { data, error: countError } = await supabase
    .from('tenders')
    .select('id')
    .gte('alerted_at', `${now.slice(0, 10)}T00:00:00.000Z`)
    .limit(ALERTS_PER_DAY + 1);
  if (!countError && data.length <= ALERTS_PER_DAY) return true;
  await supabase.from('tenders').update({ alerted_at: null }).eq('id', id);
  return false;
}

async function sendHighScoreAlerts(countryCode) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!botToken || !chatId) return;

  try {
    // Get new high-scoring tenders (score >= 70) from last 5 min
    const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const { data: highTenders } = await supabase
      .from('tenders')
      .select('*')
      .eq('country_code', countryCode)
      .gte('relevance_score', 70)
      .gte('discovered_at', since)
      .order('relevance_score', { ascending: false })
      .limit(3);

    if (!highTenders || highTenders.length === 0) return;

    // Repeated within minutes: the best three were announced already, and the next three are not news.
    for (const t of highTenders.filter((h) => !h.alerted_at)) {
      // Marked first and counted together with the others, so that scans at the same time never go over the limit.
      if (!(await takeAlertPlace(t.id))) return;
      const flagMap = {
        NL: '🇳🇱', IE: '🇮🇪', FR: '🇫🇷', DE: '🇩🇪', IT: '🇮🇹',
        ES: '🇪🇸', PL: '🇵🇱', BE: '🇧🇪', SE: '🇸🇪', AT: '🇦🇹',
        DK: '🇩🇰', FI: '🇫🇮', PT: '🇵🇹', RO: '🇷🇴', EE: '🇪🇪',
        NO: '🇳🇴', CZ: '🇨🇿', HU: '🇭🇺', HR: '🇭🇷', SK: '🇸🇰',
        SI: '🇸🇮', BG: '🇧🇬', LT: '🇱🇹', LV: '🇱🇻', CY: '🇨🇾',
        LU: '🇱🇺', MT: '🇲🇹',
      };
      const flag = flagMap[t.country_code] || '';
      const scoreEmoji = t.relevance_score >= 80 ? '🟢' : '🟡';
      const deadline = t.submission_deadline
        ? new Date(t.submission_deadline).toLocaleDateString('en-GB')
        : 'Not specified';
      const value = t.estimated_value_eur
        ? `~€${Math.round(t.estimated_value_eur).toLocaleString()}`
        : 'Not specified';

      const msg = `🏛 HIGH-RELEVANCE TENDER\n\n${flag} Country: ${t.country_name}\n📋 Title: ${t.title.substring(0, 150)}\n🏢 Buyer: ${t.buyer_name || 'Unknown'}\n💰 Value: ${value}\n📅 Deadline: ${deadline}\n${scoreEmoji} Score: ${t.relevance_score}/100\n🏷 CPV: ${(t.cpv_codes || []).slice(0, 2).join(', ') || 'N/A'}\n🔑 Keywords: ${(t.matched_keywords || []).slice(0, 4).join(', ') || 'N/A'}\n\n🔗 ${t.portal_url || `https://micronshub.eu/dashboard/tenders`}\n\n/tender_${t.id.substring(0, 8)}`;

      await sendOwnerNotice('tender_found', msg);

      // Small delay between messages
      await new Promise(r => setTimeout(r, 300));
    }
  } catch (err) {
    console.error('[tender-scan] Telegram alert error:', err.message);
  }
}
