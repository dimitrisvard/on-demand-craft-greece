// The evaluation of the free drawing check (roadmap WP 10.1, eval/README.md):
//
//   npm run eval:drawings        with the simulated reader; no network, no cost, and no statement about a real model
//   npm run eval:drawings:live   owner or operations: the real reader over the AI Gateway (EVAL_GATEWAY_BASE_URL,
//                                AI_GATEWAY_TOKEN); prints the figures for docs/roadmap/PROGRESS.md and fails below the targets
//   EVAL_DRAWINGS_OUT=<folder>   also writes the PDFs there, to look at them or to drop them on the page

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import type { CheckResult } from '../../../shared/src/business/drawing-check';
import { checkResult, type CheckReading } from '../../../shared/src/business/drawing-check-rules';
import '../../src/drawing-check/index';
import { CHECK_PROMPT } from '../../src/drawing-check/settings';
import type { OpsEnv } from '../../src/env';
import { AnthropicLlm } from '../../src/ports/llm';
import { readFiles } from '../../src/rfq-suggest/read';
import { DRAWINGS, renderDrawing } from './drawings';
import { passes, report, score } from './score';
import { simulatedReading } from './simulated-reader';

const live = process.env.EVAL_MODE === 'live';

it(live ? 'the real reader' : 'the simulated reader', async () => {
  const out = process.env.EVAL_DRAWINGS_OUT;
  if (out) mkdirSync(out, { recursive: true });
  const { EVAL_GATEWAY_BASE_URL: base, AI_GATEWAY_TOKEN: gateway } = process.env;
  if (live && (!base || !gateway)) throw new Error('eval:drawings:live needs EVAL_GATEWAY_BASE_URL and AI_GATEWAY_TOKEN (eval/README.md)');
  const ai = { gateway: () => ({ getUrl: async () => base }) } as unknown as Ai;
  const llm = live ? new AnthropicLlm({ AI: ai, AI_GATEWAY_ID: 'microns', AI_GATEWAY_TOKEN: gateway } as OpsEnv) : null;
  const rows: Array<{ spec: (typeof DRAWINGS)[number]; result: CheckResult | null; cost_usd?: number }> = [];
  for (const spec of DRAWINGS) {
    const pdf = await renderDrawing(spec);
    if (out) writeFileSync(path.join(out, `${spec.id}.pdf`), pdf);
    if (!llm) {
      rows.push({ spec, result: checkResult(await simulatedReading(pdf)) });
      continue;
    }
    const r = await readFiles<CheckReading>({ llm }, { files: [{ n: 1, name: 'drawing.pdf', part: null, load: async () => pdf }], prompt: CHECK_PROMPT, meta: { agent: 'eval', run_id: 'eval-drawings', tenant_id: 'eval', step: 'read' } });
    if (r.status === 'failed') console.log(`${spec.id}: ${r.failure.code}`);
    rows.push({ spec, result: 'reading' in r ? checkResult(r.reading) : null, cost_usd: 'result' in r ? r.result.usage.cost_usd : 0 });
  }
  const s = score(rows);
  console.log(`free drawing check, ${live ? 'REAL reader' : 'SIMULATED reader (no figure for a real model)'}\n${report(s)}`);
  expect(passes(s)).toBe(true);
});
