import { useMemo } from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { DIMENSION_FIELDS } from '@/types/catalog';
import type { CatalogMaterial, CatalogFormFactor } from '@/types/catalog';
import { CARD, EMPTY, NUM_TD, NUM_TH, TABLE, TD, TH } from '@/components/dashboard/orders/opsStyles';

interface DimensionTableViewProps {
  materials: CatalogMaterial[];
  formFactor: CatalogFormFactor;
}

export default function DimensionTableView({ materials, formFactor }: DimensionTableViewProps) {
  const dimFields = DIMENSION_FIELDS[formFactor] || [];

  // Group materials by grade
  const grouped = useMemo(() => {
    const map = new Map<string, CatalogMaterial[]>();
    materials.forEach(m => {
      const list = map.get(m.material_grade) || [];
      list.push(m);
      map.set(m.material_grade, list);
    });
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [materials]);

  if (materials.length === 0) {
    return (
      <div className={EMPTY}>
        <p className="text-sm text-mh-muted">No dimensions to display.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {grouped.map(([grade, items]) => (
        <div key={grade} className={`${CARD} overflow-hidden`}>
          <div className="flex items-center justify-between gap-3 border-b border-mh-rule px-4 py-3">
            <h3 className="m-0 font-mono text-[14px] font-semibold text-mh-graphite">{grade}</h3>
            <Badge variant="secondary" className="rounded-full border-0 bg-mh-tint px-2.5 py-0.5 font-mono text-[11px] font-semibold text-mh-teal shadow-none hover:bg-mh-tint">
              {items.length} size{items.length !== 1 ? 's' : ''}
            </Badge>
          </div>
          <div className="overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  {dimFields.map(f => (
                    <th key={f.key} className={TH}>
                      {f.label} {f.unit && <span className="normal-case tracking-normal">({f.unit})</span>}
                    </th>
                  ))}
                  <th className={TH}>Finish</th>
                  <th className={`${TH} ${NUM_TH}`}>Stock</th>
                  <th className={`${TH} ${NUM_TH}`}>Weight</th>
                  <th className={`${TH} !text-center`}>Status</th>
                </tr>
              </thead>
              <tbody>
                {items.map((m, idx) => {
                  const dims = m.dimensions as Record<string, number | string>;
                  const hasStock = m.stock_quantity > 0;
                  return (
                    <tr
                      key={m.id}
                      className={cn(
                        'transition-colors',
                        idx % 2 === 1 && 'bg-slate-25'
                      )}
                    >
                      {dimFields.map(f => (
                        <td key={f.key} className={`${TD} font-mono text-[13px] tabular-nums text-mh-graphite`}>
                          {dims[f.key] !== undefined ? String(dims[f.key]) : '—'}
                        </td>
                      ))}
                      <td className={`${TD} text-[13px] text-mh-muted`}>
                        {m.surface_finish || '—'}
                      </td>
                      <td className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                        <span className={cn(
                          'font-mono text-[13px] font-semibold',
                          hasStock ? 'text-emerald-700' : 'text-red-700'
                        )}>
                          {m.stock_quantity}
                        </span>
                        <span className="text-[11px] text-mh-muted ml-1">{m.stock_unit}</span>
                      </td>
                      <td className={`${TD} ${NUM_TD} whitespace-nowrap text-[13px] text-mh-muted`}>
                        {m.weight_per_unit ? `${m.weight_per_unit} kg` : '—'}
                      </td>
                      <td className={`${TD} !text-center`}>
                        {hasStock ? (
                          <span className="inline-block h-2 w-2 rounded-full bg-[#047857]" title="In stock" />
                        ) : (
                          <span className="inline-block h-2 w-2 rounded-full bg-[#B91C1C]" title="Out of stock" />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
