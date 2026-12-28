// Lead keyword scoring of the scheduled collectors (Phase 5, unit G5), ported from the live reddit-collector
// (version 15) and hn-collector (version 7). Pure, apart from loadKeywords().
//
// Rules (the live matchKeywords of both functions, with two changes of 28 December 2026 marked *)
//   - * A keyword matches as a word or phrase of its own, in any case, a plural s allowed: "EDM" is not in "Edmonton"
//     (before: plain substring). Matched keywords keep the order of the keyword list, categories the order of first match.
//   - totalWeight = sum of the weights of the matched keywords (a null weight adds 0).
//   - score: no match -> noise; (sourcing_intent and geographic_europe) or competitor_complaints or
//     (sourcing_intent and competition_teams) or totalWeight >= 6 -> high; sourcing_intent or (material and at least
//     two matched keywords) or competition_teams or totalWeight >= 3 -> medium; competitor_mentions or
//     geographic_europe or totalWeight >= 1 -> low; else noise.
//   - * high and medium are for posts about making parts (shared/src/business/lead-relevance.ts), or about a team or a
//     competitor on the owner's list; any other match is low.
//   - "material" differs by variant: reddit counts material_specific or industry_specific, hn counts
//     material_specific only (as the two live functions do).
//   - loadKeywords: lead_keywords with is_active true, columns keyword, category, weight, in the order the database
//     answers (the live select has no order clause).

import { aboutMaking } from '../../../shared/src/business/lead-relevance';
import type { Db } from '../db/postgrest';

export interface Keyword {
  keyword: string;
  category: string;
  weight: number | null;
}

export type LeadScore = 'high' | 'medium' | 'low' | 'noise';

/** Which live collector's rule set: reddit counts industry_specific as material, hn does not. */
export type ScoringVariant = 'reddit' | 'hn';

export interface KeywordMatch {
  matched: string[];
  categories: string[];
  score: LeadScore;
  /** Sum of the matched weights (the hn collector stores it as leads.score_value). */
  scoreValue: number;
}

/** The active keywords, as the live loadKeywords() reads them. */
export async function loadKeywords(db: Db): Promise<Keyword[]> {
  const rows = await db.select<{ keyword: unknown; category: unknown; weight: unknown }>('lead_keywords', {
    columns: 'keyword,category,weight',
    filters: [['is_active', 'eq', true]],
  });
  return rows.map((r) => ({
    keyword: String(r.keyword ?? ''),
    category: String(r.category ?? ''),
    weight: typeof r.weight === 'number' ? r.weight : r.weight === null || r.weight === undefined ? null : Number(r.weight),
  }));
}

/** Does the text hold the keyword as a word or phrase of its own (both in lower case)? */
function holds(text: string, keyword: string): boolean {
  if (!keyword) return false;
  const part = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}]/u.test(c);
  for (let at = text.indexOf(keyword); at >= 0; at = text.indexOf(keyword, at + 1)) {
    const end = at + keyword.length;
    const after = text[end] === 's' ? text[end + 1] : text[end];
    if ((!part(text[at - 1]) || !part(keyword[0])) && (!part(after) || !part(keyword[keyword.length - 1]))) return true;
  }
  return false;
}

/** Pure: the score of the given variant (rules at the top). */
export function matchKeywords(text: string, keywords: readonly Keyword[], variant: ScoringVariant): KeywordMatch {
  const lowerText = text.toLowerCase();
  const matched: string[] = [];
  const matchedCategories = new Set<string>();
  let totalWeight = 0;
  for (const kw of keywords) {
    if (holds(lowerText, kw.keyword.toLowerCase().trim())) {
      matched.push(kw.keyword);
      matchedCategories.add(kw.category);
      totalWeight += kw.weight ?? 0;
    }
  }
  const categories = Array.from(matchedCategories);
  const hasSourcingIntent = categories.includes('sourcing_intent');
  const hasGeoEurope = categories.includes('geographic_europe');
  const hasCompetitorComplaint = categories.includes('competitor_complaints');
  const hasCompetitorMention = categories.includes('competitor_mentions');
  const hasMaterialSpecific = categories.includes('material_specific') || (variant === 'reddit' && categories.includes('industry_specific'));
  const hasCompetitionTeam = categories.includes('competition_teams');

  let score: LeadScore = 'noise';
  if (matched.length === 0) {
    score = 'noise';
  } else if ((hasSourcingIntent && hasGeoEurope) || hasCompetitorComplaint || (hasSourcingIntent && hasCompetitionTeam) || totalWeight >= 6) {
    score = 'high';
  } else if (hasSourcingIntent || (hasMaterialSpecific && matched.length >= 2) || hasCompetitionTeam || totalWeight >= 3) {
    score = 'medium';
  } else if (hasCompetitorMention || hasGeoEurope || totalWeight >= 1) {
    score = 'low';
  }
  const onSubject = hasCompetitionTeam || hasCompetitorComplaint || hasCompetitorMention || aboutMaking(text);
  if (!onSubject && (score === 'high' || score === 'medium')) score = 'low';
  return { matched, categories, score, scoreValue: totalWeight };
}
