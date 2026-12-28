// "Price from the partner's cost" on the card of the switch quote.partner_cost_link (ADMIN, roadmap WP 4.2): the margin
// and the minimum order value, stored as pricing rules in microns-ops.
//
// Rules
//   - No value is proposed. Empty margin: a partner's cost makes no price. Empty minimum: no minimum.
//   - The values come from the server after the page is open; none is part of the code.
//   - What the form accepts is what the server accepts (shared/src/business/partner-cost.ts).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { INPUT } from '@/components/dashboard/orders/opsStyles';
import { AgentApiRequestError, describeAgentError, type AgentApiClient } from '@/utils/agentApi';
import { isMarginPercent, isMinimum, priceFromCost, type MarginRules, type MarginRulesState } from '../../../workers/shared/src/business/partner-cost';

const KEY = ['margin-rules'] as const;
const LABEL = 'flex min-w-0 flex-1 basis-40 flex-col gap-1 text-[12.5px] font-semibold text-mh-slate';
const FIELD = `${INPUT} !h-11 w-full font-mono !text-base sm:!text-sm`;

/** A typed number with '.' or ',' as decimal sign; null when empty, NaN when it is no number. */
function numberOf(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  return /^\d{1,8}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
}

/** The rules two fields mean, or the sentence that says what is wrong. */
export function readMargin(marginText: string, minimumText: string): { rules: MarginRules } | { problem: string } {
  const margin_percent = numberOf(marginText);
  const min_order_value = numberOf(minimumText);
  if (margin_percent !== null && !isMarginPercent(margin_percent)) return { problem: 'Margin: enter a percentage from 0 to below 100 with at most two decimals, or leave it empty.' };
  if (min_order_value !== null && !isMinimum(min_order_value)) return { problem: 'Minimum order value: enter an amount above 0 with at most two decimals and no thousands sign, or leave it empty.' };
  return { rules: { margin_percent, min_order_value, currency: 'EUR' } };
}

const textOf = (n: number | null) => (n === null ? '' : String(n));

export function MarginForm({ api }: { api: AgentApiClient }) {
  const state = useQuery({ queryKey: KEY, queryFn: () => api.marginRules(), retry: false, staleTime: 60_000 });
  return (
    <div className="mt-3 rounded-lg border border-mh-rule bg-mh-paper px-3 py-2.5 text-sm text-mh-slate" data-testid="margin-form">
      <p className="m-0 font-semibold text-mh-graphite">Price from the partner's cost</p>
      {state.isLoading ? (
        <p className="m-0 mt-1 text-mh-muted">Loading</p>
      ) : !state.data ? (
        <p className="m-0 mt-1 text-[#B91C1C]">The margin could not be loaded.</p>
      ) : (
        <Fields key={`${state.data.margin_percent}|${state.data.min_order_value}`} api={api} stored={state.data} />
      )}
    </div>
  );
}

function Fields({ api, stored }: { api: AgentApiClient; stored: MarginRulesState }) {
  const client = useQueryClient();
  const [margin, setMargin] = useState(textOf(stored.margin_percent));
  const [minimum, setMinimum] = useState(textOf(stored.min_order_value));
  const read = readMargin(margin, minimum);
  const rules = 'rules' in read ? read.rules : null;
  const changed = rules === null || rules.margin_percent !== stored.margin_percent || rules.min_order_value !== stored.min_order_value;
  const example = rules && rules.margin_percent !== null ? priceFromCost(100, rules.margin_percent / 100) : null;

  const save = useMutation({
    mutationFn: (r: MarginRules) => api.saveMarginRules(r),
    onSuccess: (saved) => {
      client.setQueryData(KEY, saved);
      toast.success('Saved');
    },
    onError: (error) => {
      if (error instanceof AgentApiRequestError && error.code === 'stale') {
        toast.error('Somebody else saved at the same moment; look at the values again');
        void client.invalidateQueries({ queryKey: KEY });
      } else toast.error(describeAgentError(error).title);
    },
  });

  return (
    <form
      className="mt-1 space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (rules && changed) save.mutate(rules);
      }}
    >
      <p className="m-0">
        Price = cost ÷ (1 − margin), rounded up to the cent. The margin is a share of the price, not an addition to the cost. It goes into the quote draft; you can change every price there, and nothing is
        sent before you approve.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className={LABEL}>
          Margin, % of the price
          <input className={FIELD} inputMode="decimal" autoComplete="off" value={margin} onChange={(e) => setMargin(e.target.value)} placeholder="empty: no price" />
        </label>
        <label className={LABEL}>
          Minimum order value, EUR
          <input className={FIELD} inputMode="decimal" autoComplete="off" value={minimum} onChange={(e) => setMinimum(e.target.value)} placeholder="empty: no minimum" />
        </label>
        <Button type="submit" className="h-11" disabled={!rules || !changed || save.isPending}>
          Save
        </Button>
      </div>
      {'problem' in read && (
        <p role="alert" className="m-0 text-[#B91C1C]">
          {read.problem}
        </p>
      )}
      {example !== null && (
        <p className="m-0" data-testid="margin-example">
          Example: a cost of €100.00 becomes a price of €{example.toFixed(2)}.
        </p>
      )}
      {rules && rules.margin_percent === null && <p className="m-0">Without a margin, a partner's cost is only shown beside the line and you enter the price yourself.</p>}
      <p className="m-0 text-[13px] text-mh-muted">
        The minimum counts once per quote, before shipping and VAT, for every quote. Below it the difference is added as its own line. New values apply to new drafts and to costs that come from now on.
        {stored.special_rules > 0 && ` ${stored.special_rules} more rule(s) for single materials, quantities or dates are stored and stay as they are.`}
      </p>
    </form>
  );
}
