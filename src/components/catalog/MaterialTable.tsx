import { useState } from 'react';
import { ChevronDown, ChevronRight, FileText, MapPin, Scissors, ExternalLink } from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatDimensions } from '@/types/catalog';
import type { CatalogMaterial } from '@/types/catalog';
import MaterialDetailPanel from './MaterialDetailPanel';
import { CARD, EMPTY, NUM_TD, NUM_TH, SPINNER, TABLE, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

interface MaterialTableProps {
  materials: CatalogMaterial[];
  loading?: boolean;
}

function stockLevel(qty: number, alert: number): 'green' | 'yellow' | 'red' {
  if (qty <= 0) return 'red';
  if (alert > 0 && qty <= alert) return 'yellow';
  return 'green';
}

const STOCK_COLORS = {
  green: pill('green'),
  yellow: pill('amber'),
  red: pill('red'),
};

const STOCK_DOT = {
  green: 'bg-[#047857]',
  yellow: 'bg-[#D97706]',
  red: 'bg-[#B91C1C]',
};

export default function MaterialTable({ materials, loading }: MaterialTableProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (loading) {
    return (
      <div className={`${CARD} overflow-hidden`}>
        <div className="p-8 flex items-center justify-center" role="status">
          <div className={SPINNER} />
        </div>
      </div>
    );
  }

  if (materials.length === 0) {
    return (
      <div className={EMPTY}>
        <p className="text-mh-muted text-sm">No materials found matching your filters.</p>
      </div>
    );
  }

  return (
    <div className={`${CARD} overflow-hidden`}>
      <Table className={TABLE}>
        <TableHeader>
          <TableRow>
            <TableHead className={`${TH} w-10 !pr-0`} />
            <TableHead className={`${TH} !px-3`}>Material</TableHead>
            <TableHead className={`${TH} !px-3`}>Grade</TableHead>
            <TableHead className={`${TH} !px-3`}>Dimensions</TableHead>
            <TableHead className={`${TH} !px-3`}>Finish</TableHead>
            <TableHead className={`${TH} ${NUM_TH} !px-3`}>Stock</TableHead>
            <TableHead className={`${TH} ${NUM_TH} !px-3`}>Price</TableHead>
            <TableHead className={`${TH} !text-center !px-3`}>Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {materials.map(mat => {
            const isExpanded = expandedId === mat.id;
            const level = stockLevel(mat.stock_quantity, mat.min_stock_alert);

            return (
              <>
              <TableRow
                key={mat.id}
                className="group cursor-pointer"
                onClick={() => setExpandedId(isExpanded ? null : mat.id)}
              >
                <TableCell className={`${TD} w-10 !pr-0`}>
                  {isExpanded
                    ? <ChevronDown className="h-4 w-4 text-slate-500" />
                    : <ChevronRight className="h-4 w-4 text-slate-500" />
                  }
                </TableCell>

                {/* Name */}
                <TableCell className={`${TD} !px-3 min-w-[150px]`}>
                  <p className="text-sm font-medium text-mh-graphite truncate">{mat.name}</p>
                  {mat.standard && (
                    <p className="font-mono text-[11px] text-mh-muted mt-0.5">{mat.standard}</p>
                  )}
                </TableCell>

                {/* Grade */}
                <TableCell className={`${TD} !px-3`}>
                  <Badge variant="outline" className="whitespace-nowrap rounded-md border-mh-rule-strong bg-white font-mono text-xs font-medium text-mh-graphite">
                    {mat.material_grade}
                  </Badge>
                </TableCell>

                {/* Dimensions */}
                <TableCell className={`${TD} !px-3`}>
                  <span className="whitespace-nowrap text-xs text-mh-slate font-mono">
                    {formatDimensions(mat.dimensions, mat.form_factor)}
                  </span>
                </TableCell>

                {/* Finish */}
                <TableCell className={`${TD} !px-3`}>
                  <span className="text-xs text-mh-muted">{mat.surface_finish || '—'}</span>
                </TableCell>

                {/* Stock */}
                <TableCell className={`${TD} ${NUM_TD} !px-3`}>
                  <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    <span className={cn('h-2 w-2 rounded-full', STOCK_DOT[level])} />
                    <span className="text-sm font-semibold text-mh-graphite">
                      {mat.stock_quantity}
                    </span>
                    <span className="text-[11px] text-mh-muted">{mat.stock_unit}</span>
                  </div>
                </TableCell>

                {/* Price */}
                <TableCell className={`${TD} ${NUM_TD} !px-3`}>
                  {mat.price_per_unit ? (
                    <span className="whitespace-nowrap text-sm text-mh-graphite">
                      {new Intl.NumberFormat('de-DE', { style: 'currency', currency: mat.currency || 'EUR' }).format(mat.price_per_unit)}
                      <span className="text-[11px] text-mh-muted">/{mat.stock_unit}</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-500">—</span>
                  )}
                </TableCell>

                {/* Availability */}
                <TableCell className={`${TD} !text-center !px-3`}>
                  <div className="inline-flex items-center gap-1">
                    {mat.is_available ? (
                      <Badge className={STOCK_COLORS[level]}>
                        {level === 'red' ? 'Out of Stock' : level === 'yellow' ? 'Low Stock' : 'Available'}
                      </Badge>
                    ) : (
                      <Badge className={pill('slate')}>Unavailable</Badge>
                    )}
                    {mat.cut_to_size && (
                      <Scissors className="h-3 w-3 text-mh-teal" title="Cut to size available" />
                    )}
                  </div>
                </TableCell>
              </TableRow>

              {/* Expanded detail panel */}
              {isExpanded && (
                <TableRow key={`${mat.id}-detail`}>
                  <TableCell colSpan={8} className="!p-0 !border-0 !border-b !border-solid !border-mh-rule min-w-0">
                    <MaterialDetailPanel material={mat} />
                  </TableCell>
                </TableRow>
              )}
              </>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
