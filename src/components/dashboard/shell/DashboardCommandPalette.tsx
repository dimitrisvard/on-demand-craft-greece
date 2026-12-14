// Command palette of the dashboard shell: Ctrl+K / Cmd+K or the search field in the top bar. Jumps to a menu
// entry, or to a request, order or customer found by number or name (paletteSearch.ts).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Command as CommandPrimitive } from 'cmdk';
import { Search, Inbox, Package, Users, CornerDownLeft } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { supabase } from '@/integrations/supabase/client';
import type { NavGroup } from './dashboardNav';
import { PALETTE_MIN_CHARS, searchDashboard, type PaletteClient, type PaletteResult } from './paletteSearch';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nav: NavGroup[];
  searchCustomers: boolean;
  /** Called when the dialog closes, to return focus to the control that opened it. */
  onCloseAutoFocus?: (e: Event) => void;
}

const KIND_ICON = { request: Inbox, order: Package, customer: Users } as const;

export function DashboardCommandPalette({ open, onOpenChange, onCloseAutoFocus, nav, searchCustomers }: Props) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<PaletteResult[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setTerm('');
      setResults([]);
    }
  }, [open]);

  // Debounced search; a newer term cancels the older answer.
  useEffect(() => {
    const value = term.trim();
    if (value.length < PALETTE_MIN_CHARS) {
      setResults([]);
      setBusy(false);
      return;
    }
    let live = true;
    setBusy(true);
    const timer = window.setTimeout(() => {
      searchDashboard(supabase as unknown as PaletteClient, value, { customers: searchCustomers })
        .then((r) => live && setResults(r))
        .finally(() => live && setBusy(false));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [term, searchCustomers]);

  const pages = useMemo(() => {
    const list: Array<{ id: string; label: string; to: string; section?: string }> = [];
    for (const g of nav) {
      for (const e of g.entries) {
        const entryLabel = t(e.labelKey, e.label);
        list.push({ id: e.id, label: entryLabel, to: e.to });
        for (const c of e.children ?? []) {
          if (c.to === e.to) continue;
          list.push({ id: `${e.id}/${c.id}`, label: t(c.labelKey, c.label), to: c.to, section: entryLabel });
        }
      }
    }
    const q = term.trim().toLowerCase();
    return q ? list.filter((p) => `${p.label} ${p.section ?? ''}`.toLowerCase().includes(q)) : list;
  }, [nav, t, term]);

  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };

  const groups: Array<{ kind: PaletteResult['kind']; heading: string }> = [
    { kind: 'request', heading: t('dash_palette_requests', 'Requests') },
    { kind: 'order', heading: t('dash_palette_orders', 'Orders') },
    { kind: 'customer', heading: t('dash_palette_customers', 'Customers') },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="mh-dash-palette overflow-hidden p-0 gap-0 w-[calc(100%-24px)] max-w-xl rounded-[10px] sm:rounded-[10px] border border-mh-rule bg-white shadow-[0_24px_60px_-20px_rgba(15,23,42,0.45)] top-[12%] translate-y-0" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogTitle className="sr-only">{t('dash_palette_title', 'Search the dashboard')}</DialogTitle>
        <DialogDescription className="sr-only">
          {t('dash_palette_help', 'Type a request or order number, a company or a customer name. Use the arrow keys and Enter to open a result.')}
        </DialogDescription>
        <CommandPrimitive shouldFilter={false} loop className="flex flex-col">
          <div className="flex items-center gap-3 border-b border-mh-rule px-4 focus-within:outline focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-mh-teal">
            <Search className="h-[18px] w-[18px] shrink-0 text-mh-teal" aria-hidden="true" />
            <CommandPrimitive.Input
              value={term}
              onValueChange={setTerm}
              placeholder={t('dash_search_placeholder', 'Search requests, orders, customers')}
              aria-label={t('dash_palette_title', 'Search the dashboard')}
              className="h-14 w-full bg-transparent text-[16px] text-mh-graphite outline-none placeholder:text-[#64748B]"
            />
          </div>
          <CommandPrimitive.List className="max-h-[60vh] overflow-y-auto p-2">
            {busy && (
              <CommandPrimitive.Loading>
                <div className="px-3 py-2 font-mono text-[13px] text-mh-muted">{t('dash_palette_searching', 'Searching')}</div>
              </CommandPrimitive.Loading>
            )}
            {!busy && term.trim().length >= PALETTE_MIN_CHARS && results.length === 0 && pages.length === 0 && (
              <div className="px-3 py-6 text-center text-sm text-mh-muted">{t('dash_palette_empty', 'Nothing found')}</div>
            )}
            {groups.map(({ kind, heading }) => {
              const items = results.filter((r) => r.kind === kind);
              if (items.length === 0) return null;
              const Icon = KIND_ICON[kind];
              return (
                <CommandPrimitive.Group key={kind} heading={heading} className="px-1 py-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2">
                  {items.map((r) => (
                    <CommandPrimitive.Item
                      key={`${r.kind}-${r.id}`}
                      value={`${r.kind}-${r.id}`}
                      onSelect={() => go(r.to)}
                      className="flex cursor-pointer items-center gap-3 rounded-[8px] px-2.5 py-2 text-[14px] text-mh-graphite"
                    >
                      <Icon className="h-4 w-4 shrink-0 text-mh-muted" aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold [overflow-wrap:anywhere]">{r.title}</span>
                        {r.subtitle && <span className="block text-[12.5px] text-mh-muted [overflow-wrap:anywhere]">{r.subtitle}</span>}
                      </span>
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              );
            })}
            {pages.length > 0 && (
              <CommandPrimitive.Group heading={t('dash_palette_pages', 'Go to')} className="px-1 py-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:pt-2">
                {pages.map((p) => (
                  <CommandPrimitive.Item
                    key={p.id}
                    value={`page-${p.id}`}
                    onSelect={() => go(p.to)}
                    className="flex cursor-pointer items-center gap-3 rounded-[8px] px-2.5 py-2 text-[14px] text-mh-graphite"
                  >
                    <CornerDownLeft className="h-4 w-4 shrink-0 text-mh-muted" aria-hidden="true" />
                    <span className="font-semibold">{p.label}</span>
                    {p.section && <span className="text-[12.5px] text-mh-muted">{p.section}</span>}
                  </CommandPrimitive.Item>
                ))}
              </CommandPrimitive.Group>
            )}
          </CommandPrimitive.List>
        </CommandPrimitive>
      </DialogContent>
    </Dialog>
  );
}
