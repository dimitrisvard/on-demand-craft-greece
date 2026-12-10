// agent_run_begin and agent_run_claim_approval (PHASE7_SPEC.md §4.7.2; agent layer, service only).
// Behavioural spec: the agent-layer functions and workers/ops/test/helpers/memory-rpc.ts (vectors/rpc.json).

import { DEFAULT_TENANT_ID } from '../constants';
import type { RpcSpec } from './registry';
import {
  decodeRow,
  isObject,
  jsonText,
  nowText,
  runBatch,
  runOne,
  textArg,
  txt,
  uuidArg,
} from './util';

/**
 * agent_run_begin: one run per (agent, idempotency_key). `INSERT … ON CONFLICT DO NOTHING` and a read of the row in
 * the same batch: a new row answers (id, true, 'running'), an existing one (id, false, its status).
 */
export const agentRunBegin: RpcSpec = {
  name: 'agent_run_begin',
  args: {
    p_agent: { kind: 'text', required: true },
    p_trigger: { kind: 'text', required: true },
    p_idempotency_key: { kind: 'text', required: true },
    p_fields: { kind: 'json', required: false },
    p_tenant_id: { kind: 'uuid', required: false },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const fields = args.p_fields === undefined ? {} : args.p_fields;
    const tenant = args.p_tenant_id === undefined ? DEFAULT_TENANT_ID : uuidArg(args.p_tenant_id);
    const agent = textArg(args.p_agent);
    const key = textArg(args.p_idempotency_key);
    const now = nowText(rc.now);
    const values = [
      rc.uuid(), tenant, agent, textArg(args.p_trigger), key,
      txt(fields, 'workflow_name'), txt(fields, 'workflow_instance_id'), uuidArg(txt(fields, 'parent_run_id')),
      txt(fields, 'subject_type'), uuidArg(txt(fields, 'subject_id')), txt(fields, 'prompt_version'), now, now, now,
    ];
    const [ins, read] = await runBatch(rc.driver, [
      {
        sql: 'INSERT INTO "agent_runs" ("id", "tenant_id", "agent", "trigger", "idempotency_key", "workflow_name", "workflow_instance_id", '
          + '"parent_run_id", "subject_type", "subject_id", "prompt_version", "created_at", "updated_at", "started_at") '
          + 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT ("agent", "idempotency_key") DO NOTHING RETURNING "id"',
        params: values,
      },
      { sql: 'SELECT "id", "status" FROM "agent_runs" WHERE "agent" = ? AND "idempotency_key" = ?', params: [agent, key] },
    ]);
    const created = ins.rows[0];
    if (created) return [{ run_id: created.id, created: true, run_status: 'running' }];
    const row = read.rows[0];
    return row ? [{ run_id: row.id, created: false, run_status: row.status }] : [];
  },
};

/**
 * agent_run_claim_approval: a single-use claim. One UPDATE of the waiting run that carries the token: the token and
 * the parked reason are cleared, the run resumes ('running') and human_action = p_human_action || {decided_at}. A
 * second claim of the same token finds no row.
 */
export const agentRunClaimApproval: RpcSpec = {
  name: 'agent_run_claim_approval',
  args: {
    p_token_sha256: { kind: 'text', required: true },
    p_human_action: { kind: 'json', required: true },
  },
  result: 'rows',
  callers: [],
  async run(args, rc) {
    const token = textArg(args.p_token_sha256);
    if (token === null) return [];
    const decidedAt = rc.now.toISOString();
    const action = args.p_human_action === null || args.p_human_action === undefined ? {} : args.p_human_action;
    // jsonb `||`: object || object merges (the right side wins); an array gains the object as an element; a scalar
    // becomes a two-element array. Only an object passes the table's CHECK.
    const human = isObject(action)
      ? { ...action, decided_at: decidedAt }
      : Array.isArray(action) ? [...action, { decided_at: decidedAt }] : [action, { decided_at: decidedAt }];
    const r = await runOne(rc.driver, {
      sql: 'UPDATE "agent_runs" SET "approval_token_sha256" = NULL, "status" = \'running\', "parked_reason" = NULL, "human_action" = ?, '
        + '"updated_at" = ? WHERE "approval_token_sha256" = ? AND "status" = \'waiting_human\' '
        + 'RETURNING "id", "agent", "workflow_name", "workflow_instance_id", "output"',
      params: [jsonText(human), nowText(rc.now), token],
    });
    return r.rows.map((row) => {
      const d = decodeRow(rc.engine.schema, 'agent_runs', row);
      return { run_id: d.id, agent: d.agent, workflow_name: d.workflow_name, workflow_instance_id: d.workflow_instance_id, output: d.output };
    });
  },
};
