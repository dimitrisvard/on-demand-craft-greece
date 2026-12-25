// The two lines "Fit" and "Missing" of an intake card (roadmap WP 4.3). The rules are in workers/shared/src/business
// (fit-score.ts, missing-info.ts); this module only shows them: rule names, numbers and part numbers, never a text of
// the customer. A failure leaves the lines out; it never stops the intake.

import { factsOfMail, type MailAttachment, type RequestFacts } from '../../../../shared/src/business/request-facts';
import { FIT_LIMITS_FLAG, fitScore, limitsOf, type FitLimits } from '../../../../shared/src/business/fit-score';
import { missingPoints, missingText } from '../../../../shared/src/business/missing-info';
import type { OpsEnv } from '../../env';
import { readFlag } from '../flags';
import type { CardV1 } from './index';

export function fitLines(facts: RequestFacts, limits: FitLimits): CardV1['lines'] {
  const fit = fitScore(facts, limits);
  const bad = fit.rules.filter((r) => r.result === 'no' || r.result === 'partly').map((r) => `${r.label.toLowerCase()}: ${r.reason}`);
  const missing = missingPoints(facts);
  return [
    { label: 'Fit', value: [`${fit.score === null ? 'not checked' : `${fit.score} of 100`}, ${fit.checked} of ${fit.rules.length} rules checked`, ...bad].join('; ') },
    { label: 'Missing', value: missing.length ? missingText(missing, facts.parts.length) : 'nothing' },
  ];
}

export async function fitLinesOfMail(env: OpsEnv, tenant: string, parsed: unknown, attachments: readonly MailAttachment[], process: string | null): Promise<CardV1['lines']> {
  try {
    return fitLines(factsOfMail(parsed, attachments, process), limitsOf((await readFlag(env, FIT_LIMITS_FLAG, tenant)).value));
  } catch {
    return [];
  }
}
