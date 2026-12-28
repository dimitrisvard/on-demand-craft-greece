// "Agent switches" tab of the Approvals page: every feature flag with one plain sentence, what it needs first, its AI
// cost this month and (ADMIN only) the switch, the mode, the monthly cap and the settings of its value.
//
// Rules
//   - Names, sentences, groups and settings come from the flag list (workers/shared/src/flags/registry.ts); a new flag
//     appears here through its entry there and its seed row, without a change of this page.
//   - Rows are read under staff RLS; edits go through POST /api/agent/flag with the rev the row was read at, so an
//     edit made meanwhile elsewhere answers 409 and the list reloads.
//   - What a flag still needs and the AI cost come from GET /api/agent/flags. When that fails the switches still
//     work; the server refuses a switch whose requirement is missing and names the reason.
//   - seo.*, api.* and rows that are not in the list are shown read-only.
//   - 'mode' is offered only where the row's value has a mode; 'auto' is never offered for agent.quote and
//     agent.post_order (prices and partner sends always need an approval).
//   - Costs are US dollars at AI list prices. Runs of a model without a known price are counted and named: neither the
//     sum nor the cap includes them.
//   - Sync badge: "seed pending" while the one-time import from KV has not run, "live" when the stored rev was
//     mirrored, "takes up to 2 minutes" otherwise (the every-minute sync converges).
//   - One card per flag, stacked, so the page works on a phone (390 px).
import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { agentQueries, agentRetry, isNotInstalled } from '@/lib/agentDb';
import type { FeatureFlagRow, FlagEditBody, FlagMode, FlagSettingValue, FlagState } from '@/types/agent';
import { describeAgentError, type AgentApiClient } from '@/utils/agentApi';
import {
  CAP_FIELD,
  CAP_MAX_CENTS,
  FLAG_GROUPS,
  flagSpec,
  isEditableFlag,
  monthlyCapCents,
  settingProblem,
  type FlagGroup,
  type FlagSetting,
} from '../../../../workers/shared/src/flags/registry';
import { PARTNER_COST_FLAG } from '../../../../workers/shared/src/business/partner-cost';
import { MarginForm } from '@/components/partner-cost/MarginForm';
import { PartnerSampleLink } from '@/components/partner-cost/PartnerCost';
import { NotInstalled } from './NotInstalled';
import { CARD, INPUT, MONO, pill } from '@/components/dashboard/orders/opsStyles';

export const FLAGS_QUERY_KEY = ['agent-flags'] as const;
export const FLAG_STATES_QUERY_KEY = ['agent-flag-states'] as const;

const NO_AUTO = new Set(['agent.quote', 'agent.post_order']);
const MODES: readonly FlagMode[] = ['shadow', 'assist', 'auto'];
const MODE_TEXT: Record<FlagMode, string> = { shadow: 'Try-out (shadow)', assist: 'Normal (assist)', auto: 'On its own (auto)' };
const FIELD_LABEL = 'text-[12.5px] font-semibold text-mh-slate';

type Change = Partial<Pick<FlagEditBody, 'enabled' | 'mode' | 'writes' | 'settings'>>;

function syncBadge(row: FeatureFlagRow) {
  if (row.kv_seed_pending) return <Badge className={pill('amber')}>seed pending</Badge>;
  if (row.kv_synced_rev === row.rev) return <Badge className={pill('green')}>live</Badge>;
  return <Badge className={pill('slate')}>takes up to 2 minutes</Badge>;
}

function modeOf(row: FeatureFlagRow): FlagMode | null {
  const mode = row.value?.mode;
  return mode === 'shadow' || mode === 'assist' || mode === 'auto' ? mode : null;
}

/** '$12.50'; amounts under one cent as '< $0.01'. */
export function dollars(cents: number): string {
  if (cents > 0 && cents < 1) return '< $0.01';
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** US cents of a dollar amount typed by a person ('20', '20.50', '20,50'), or null when it is not one. */
export function centsOf(text: string): number | null {
  const t = text.trim().replace(/^\$/, '').replace(',', '.');
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round(Number(t) * 100);
  return cents <= CAP_MAX_CENTS ? cents : null;
}

function CostLine({ row, state, editable, onSave }: { row: FeatureFlagRow; state: FlagState | undefined; editable: boolean; onSave: (cents: number | null) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const cap = monthlyCapCents(row.key, row.value);
  const cost = state?.cost;
  const reached = cap !== null && cost !== undefined && cost.spent_cents >= cap;
  const id = `cap-${row.key}`;
  const save = (e: FormEvent) => {
    e.preventDefault();
    const cents = centsOf(text ?? '');
    if (cents === null) return setError('Enter an amount in US dollars, for example 20 or 12.50.');
    setText(null);
    setError('');
    onSave(cents);
  };
  return (
    <div className="mt-3 rounded-lg border border-mh-rule bg-mh-paper px-3 py-2.5 text-sm text-mh-slate" data-testid={`cost-${row.key}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>
          AI cost this month: <span className={MONO}>{cost ? dollars(cost.spent_cents) : 'not known'}</span>
        </span>
        <span>
          Monthly cap: <span className={MONO}>{cap === null ? 'no cap' : dollars(cap)}</span>
        </span>
        {reached && <Badge className={pill('red')}>cap reached, no AI calls until next month</Badge>}
        {editable && text === null && (
          <button type="button" className="min-h-[44px] font-semibold text-mh-teal hover:underline" onClick={() => setText(cap === null ? '' : (cap / 100).toFixed(2))}>
            Change cap
          </button>
        )}
      </div>
      {cost !== undefined && cost.unpriced_runs > 0 && (
        <p className="m-0 mt-1 text-[13px] text-[#92400E]">
          {cost.unpriced_runs} {cost.unpriced_runs === 1 ? 'run' : 'runs'} used a model without a known price. That cost is not in the sum, and the cap cannot see it.
        </p>
      )}
      {text !== null && (
        <form onSubmit={save} className="mt-2 flex flex-wrap items-end gap-2">
          <label htmlFor={id} className={`${FIELD_LABEL} flex flex-col gap-1`}>
            Cap per month (US dollars)
            <input id={id} inputMode="decimal" autoComplete="off" value={text} onChange={(e) => { setText(e.target.value); setError(''); }} aria-invalid={error !== ''} className={`${INPUT} !h-11 w-36 !text-base`} />
          </label>
          <Button type="submit" className="h-11" disabled={!editable}>
            Save
          </Button>
          {cap !== null && (
            <Button type="button" variant="outline" className="h-11" disabled={!editable} onClick={() => { setText(null); setError(''); onSave(null); }}>
              No cap
            </Button>
          )}
          <Button type="button" variant="ghost" className="h-11" onClick={() => { setText(null); setError(''); }}>
            Cancel
          </Button>
          {error && <p role="alert" className="m-0 w-full text-[13px] text-[#B91C1C]">{error}</p>}
        </form>
      )}
    </div>
  );
}

/** What a person typed as the value of a setting; null when it is empty (the field is removed). */
function typedValue(setting: FlagSetting, text: string): FlagSettingValue {
  const t = text.trim();
  if (t === '') return null;
  if (setting.type === 'number') return Number(t.replace(',', '.'));
  if (setting.type === 'list') return t.split(/[\n,]+/).map((x) => x.trim()).filter(Boolean);
  return t;
}

function SettingField({ row, setting, editable, onSave }: { row: FeatureFlagRow; setting: FlagSetting; editable: boolean; onSave: (v: FlagSettingValue) => void }) {
  const stored = row.value?.[setting.field];
  const current = Array.isArray(stored) ? stored.join('\n') : typeof stored === 'string' || typeof stored === 'number' ? String(stored) : '';
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const id = `setting-${row.key}-${setting.field}`;

  if (setting.type === 'boolean') {
    return (
      <label htmlFor={id} className="flex min-h-[44px] items-center justify-between gap-3 text-sm text-mh-slate">
        <span>{setting.label}</span>
        <Switch id={id} checked={stored === true} disabled={!editable} onCheckedChange={onSave} />
      </label>
    );
  }
  if (setting.type === 'choice') {
    return (
      <label htmlFor={id} className={`${FIELD_LABEL} flex flex-col gap-1`}>
        {setting.label}
        <select id={id} value={current} disabled={!editable} onChange={(e) => onSave(e.target.value === '' ? null : e.target.value)} className={`${INPUT} !h-11 w-full sm:w-72`}>
          <option value="">Not set</option>
          {(setting.options ?? []).map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
        {setting.help && <span className="text-[13px] font-normal text-mh-muted">{setting.help}</span>}
      </label>
    );
  }
  const shown = text ?? current;
  const save = (e: FormEvent) => {
    e.preventDefault();
    const value = typedValue(setting, shown);
    const problem = settingProblem(setting, value);
    if (problem) return setError(`Enter ${problem}.`);
    setText(null);
    setError('');
    onSave(value);
  };
  const props = { id, value: shown, disabled: !editable, 'aria-invalid': error !== '', autoComplete: 'off' };
  return (
    <form noValidate onSubmit={save} className="flex flex-wrap items-end gap-2">
      <label htmlFor={id} className={`${FIELD_LABEL} flex min-w-0 flex-1 basis-56 flex-col gap-1`}>
        {setting.label}
        {setting.type === 'list' ? (
          <textarea {...props} rows={3} onChange={(e) => { setText(e.target.value); setError(''); }} className={`${INPUT} !h-auto w-full py-2 !text-base`} />
        ) : (
          <input {...props} type={setting.type === 'email' || setting.type === 'url' ? setting.type : 'text'} inputMode={setting.type === 'number' ? 'decimal' : undefined} onChange={(e) => { setText(e.target.value); setError(''); }} className={`${INPUT} !h-11 w-full !text-base`} />
        )}
      </label>
      {editable && shown !== current && (
        <Button type="submit" className="h-11">
          Save
        </Button>
      )}
      {setting.help && <p className="m-0 w-full text-[13px] text-mh-muted">{setting.help}</p>}
      {error && <p role="alert" className="m-0 w-full text-[13px] text-[#B91C1C]">{error}</p>}
    </form>
  );
}

function FlagCard({ row, state, api, canEdit, onChange }: { api: AgentApiClient | null; row: FeatureFlagRow; state: FlagState | undefined; canEdit: boolean; onChange: (change: Change) => void }) {
  const spec = flagSpec(row.key);
  const editable = canEdit && isEditableFlag(row.key);
  const mode = modeOf(row);
  const missing = state?.missing ?? [];
  const label = spec?.label ?? row.key;
  return (
    <li className={`${CARD} list-none p-4`} data-flag={row.key}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="m-0 text-[15px] font-bold leading-snug text-mh-graphite">{label}</h3>
          <p className="m-0 mt-1 text-sm text-mh-slate">{spec?.summary ?? row.description ?? ''}</p>
        </div>
        <label className="-mr-2 -mt-2 flex h-11 w-14 shrink-0 cursor-pointer items-center justify-center">
          <Switch aria-label={`${label}: on or off`} checked={row.enabled} disabled={!editable} onCheckedChange={(checked) => onChange({ enabled: checked })} />
        </label>
      </div>

      {missing.length > 0 && (
        <div className="mt-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2.5 text-sm text-[#92400E]" data-testid={`needs-${row.key}`}>
          <p className="m-0 font-semibold">{row.enabled ? 'Still missing' : 'Needs first'}</p>
          <ul className="m-0 mt-1 list-disc space-y-0.5 pl-5">
            {missing.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}

      {(mode || row.key === 'mcp.remote') && (
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          {mode && (
            <div className="flex items-center gap-2 text-sm text-mh-slate">
              <span>How it works</span>
              <Select value={mode} disabled={!editable} onValueChange={(v) => onChange({ mode: v as FlagMode })}>
                <SelectTrigger className="h-11 w-[13rem] rounded-lg border-mh-control" aria-label={`${label}: mode`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MODES.map((m) => (
                    <SelectItem key={m} value={m} disabled={m === 'auto' && NO_AUTO.has(row.key)}>
                      {MODE_TEXT[m]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {row.key === 'mcp.remote' && (
            <label className="flex min-h-[44px] items-center gap-3 text-sm text-mh-slate">
              <span>Writes</span>
              <Switch aria-label={`${label}: writes`} checked={row.value?.writes === true} disabled={!editable} onCheckedChange={(checked) => onChange({ writes: checked })} />
            </label>
          )}
        </div>
      )}

      {spec?.settings && spec.settings.length > 0 && (
        <div className="mt-3 space-y-3">
          {spec.settings.map((setting) => (
            <SettingField key={setting.field} row={row} setting={setting} editable={editable} onSave={(v) => onChange({ settings: { [setting.field]: v } })} />
          ))}
        </div>
      )}

      {spec?.cost && <CostLine row={row} state={state} editable={editable} onSave={(cents) => onChange({ settings: { [CAP_FIELD]: cents } })} />}

      {row.key === PARTNER_COST_FLAG && api?.canEditFlags && (
        <>
          <PartnerSampleLink api={api} />
          <MarginForm api={api} />
        </>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mh-muted">
        <span className={`${MONO} [overflow-wrap:anywhere]`}>{row.key}</span>
        {syncBadge(row)}
        {row.updated_at && <span className={MONO}>changed {new Date(row.updated_at).toLocaleString()}</span>}
      </div>
    </li>
  );
}

export function AgentSwitches({ api }: { api: AgentApiClient | null }) {
  const queryClient = useQueryClient();
  const flags = useQuery({ queryKey: FLAGS_QUERY_KEY, queryFn: () => agentQueries.listFlags(), retry: agentRetry });
  const states = useQuery({ queryKey: FLAG_STATES_QUERY_KEY, queryFn: () => (api as AgentApiClient).flagStates(), enabled: api !== null, retry: false });
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: FLAGS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: FLAG_STATES_QUERY_KEY });
  };

  const edit = useMutation({
    mutationFn: (body: FlagEditBody) => {
      if (!api) throw new Error('Agent API unavailable');
      return api.editFlag(body);
    },
    onSuccess: (result) => {
      const label = flagSpec(result.key)?.label ?? result.key;
      toast.success(result.kv === 'written' ? `${label}: saved` : `${label}: saved, takes effect within 2 minutes`);
      reload();
    },
    onError: (error) => {
      const message = describeAgentError(error);
      toast.error(message.title === 'Already decided' ? 'Changed elsewhere meanwhile; the list was reloaded' : message.title, { duration: 10_000 });
      if (message.refetch) reload();
    },
  });

  if (flags.isLoading) return <Skeleton className="h-48 w-full rounded-[10px]" />;
  if (flags.isError) {
    return isNotInstalled(flags.error) ? <NotInstalled /> : <p className="rounded-[10px] border border-red-200 bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]">The switches could not be loaded.</p>;
  }

  const rows = flags.data ?? [];
  const stateOf = new Map((states.data?.flags ?? []).map((s) => [s.key, s]));
  const canEdit = Boolean(api?.canEditFlags) && !edit.isPending;
  const groups = (Object.keys(FLAG_GROUPS) as FlagGroup[])
    .map((group) => ({ group, rows: rows.filter((row) => (flagSpec(row.key)?.group ?? 'infrastructure') === group) }))
    .filter((g) => g.rows.length > 0);

  return (
    <div className="space-y-6 pt-3" data-testid="agent-switches">
      {!api?.canEditFlags && <p className="m-0 text-sm text-mh-muted">Read-only: only an admin can change the switches, and only while the agent API is available.</p>}
      {states.isError && <p className="m-0 text-sm text-mh-muted">What is still missing and the AI costs could not be loaded. The switches still work.</p>}
      {groups.map(({ group, rows: list }) => (
        <section key={group} aria-labelledby={`flags-${group}`}>
          <h2 id={`flags-${group}`} className="m-0 mb-2 text-[13px] font-bold uppercase tracking-[0.05em] text-mh-muted">
            {FLAG_GROUPS[group]}
          </h2>
          <ul className="m-0 grid gap-3 p-0 lg:grid-cols-2 lg:items-start">
            {list.map((row) => (
              <FlagCard
                key={row.key}
                row={row}
                api={api}
                state={stateOf.get(row.key)}
                canEdit={canEdit}
                onChange={(change) => edit.mutate({ v: 1, key: row.key, expected_rev: Number(row.rev), enabled: change.enabled ?? row.enabled, ...change })}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
