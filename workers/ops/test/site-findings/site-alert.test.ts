// The message after a deploy whose site check failed (src/workflows/site-alert.ts): fixed text, links, one retry.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpsEnv } from '../../src/env';
import { ROLLBACK_URL, runSiteAlert, siteAlertText } from '../../src/workflows/site-alert';
import { agentBindings, agentPorts, type AgentTestPorts } from '../helpers/agent-env';
import { FakeStep } from '../helpers/fake-step';
import { opsEnv } from '../helpers/ops';

let env: OpsEnv;
let ports: AgentTestPorts;
beforeEach(() => {
  env = opsEnv({ ...agentBindings() });
  ports = agentPorts();
  for (const m of ['log', 'warn', 'error'] as const) vi.spyOn(console, m).mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

const run = (params: unknown) => runSiteAlert(params, { env, ports, step: new FakeStep() as never });

describe('the text', () => {
  it('names the checks, the run and the way back', () => {
    const t = siteAlertText({ run_id: '51579841776', checks: ['dead_links', 'unknown_404', 'dead_links'] })!.text;
    expect(t).toContain('dead internal links, wrong addresses without a "not found" answer.');
    expect(t).toContain('/actions/runs/51579841776\n');
    expect(t).toContain(ROLLBACK_URL);
  });

  it('takes no text from outside', () => {
    expect(siteAlertText({ run_id: '1', checks: ['visit evil.example', 'constructor', 7] })!.text).toMatch(/^The website check after the last deploy did not finish\./);
    for (const bad of [null, {}, { run_id: '1/../2' }, { run_id: '' }]) expect(siteAlertText(bad)).toBeNull();
  });
});

describe('the Workflow', () => {
  it('sends one message', async () => {
    expect(await run({ run_id: '12', checks: ['h1'] })).toEqual({ outcome: 'sent' });
    expect(ports.telegram.texts).toHaveLength(1);
  });

  it('a passing error is tried once more', async () => {
    ports.telegram.failNext(1);
    expect(await run({ run_id: '12', checks: ['h1'] })).toEqual({ outcome: 'sent' });
    expect(ports.telegram.texts).toHaveLength(1);
  });

  it('a refused message ends the Workflow without an exception and leaves a row', async () => {
    ports.telegram.sendText = async () => { throw new Error('telegram sendMessage: 403'); };
    expect(await run({ run_id: '12', checks: ['h1'] })).toEqual({ outcome: 'failed', error: 'http_403' });
    expect(ports.db.rows('notice_log')).toMatchObject([{ outcome: 'failed', error: 'http_403' }]);
  });

  it('refuses parameters without a run id', async () => {
    await expect(run({ checks: ['h1'] })).rejects.toThrow('invalid_params');
  });
});
