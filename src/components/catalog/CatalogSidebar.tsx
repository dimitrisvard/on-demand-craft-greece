import { Link, useParams } from 'react-router-dom';
import {
  Layers, Circle, Square, Hexagon, Minus, CornerDownRight,
  Pipette, Cylinder, GitBranch, Flame, Cable, Shapes, Package,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import type { MaterialCategory } from '@/types/catalog';

const ICON_MAP: Record<string, React.ElementType> = {
  Layers, Circle, Square, Hexagon, Minus, CornerDownRight,
  Pipette, Cylinder, GitBranch, Flame, Cable, Shapes, Package,
};

interface CatalogSidebarProps {
  categories: MaterialCategory[];
  loading?: boolean;
}

export default function CatalogSidebar({ categories, loading }: CatalogSidebarProps) {
  const { categorySlug } = useParams<{ categorySlug: string }>();

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-[10px] border border-mh-rule bg-white text-mh-slate lg:sticky lg:top-24 lg:w-64">
      {/* Header */}
      <div className="px-4 py-4 border-b border-mh-rule">
        <Link
          to="/dashboard/materials"
          className="flex items-center gap-2.5 text-mh-graphite font-bold text-[13px] tracking-[0.05em] uppercase"
        >
          <span className="grid h-[30px] w-[30px] place-items-center rounded-lg bg-mh-tint text-mh-teal"><Package className="h-4 w-4" aria-hidden="true" /></span>
          Material Catalog
        </Link>
      </div>

      {/* Category Navigation */}
      <nav className="py-2">
        <div className="px-4 py-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-mh-muted">
            Categories
          </span>
        </div>

        {loading ? (
          <div className="px-4 space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-9 bg-mh-desk rounded-lg animate-pulse motion-reduce:animate-none" />
            ))}
          </div>
        ) : (
          <ul className="space-y-0.5 px-2">
            {/* All Materials link */}
            <li>
              <Link
                to="/dashboard/materials"
                className={cn(
                  'flex min-h-[40px] items-center gap-3 px-3 py-2 rounded-lg text-sm font-semibold transition-colors',
                  !categorySlug
                    ? 'bg-mh-tint text-mh-teal shadow-[inset_3px_0_0_#0369A1]'
                    : 'text-mh-slate hover:text-mh-graphite hover:bg-mh-desk'
                )}
              >
                <Package className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">All Materials</span>
              </Link>
            </li>

            {categories.map(cat => {
              const Icon = ICON_MAP[cat.icon] || Layers;
              const isActive = categorySlug === cat.slug;

              return (
                <li key={cat.id}>
                  <Link
                    to={`/dashboard/materials/${cat.slug}`}
                    className={cn(
                      'flex min-h-[40px] items-center gap-3 px-3 py-2 rounded-lg text-sm font-semibold transition-colors group',
                      isActive
                        ? 'bg-mh-tint text-mh-teal shadow-[inset_3px_0_0_#0369A1]'
                        : 'text-mh-slate hover:text-mh-graphite hover:bg-mh-desk'
                    )}
                  >
                    <Icon aria-hidden="true" className={cn('h-4 w-4 shrink-0', isActive ? 'text-mh-teal' : 'text-slate-500 group-hover:text-mh-graphite')} />
                    <span className="truncate flex-1">{cat.name}</span>
                    {cat.material_count !== undefined && cat.material_count > 0 && (
                      <Badge
                        variant="secondary"
                        className={cn(
                          'h-5 min-w-[20px] justify-center rounded-full border-0 px-1.5 py-0 font-mono text-[11px] font-semibold',
                          isActive
                            ? 'bg-white text-mh-teal hover:bg-white'
                            : 'bg-mh-desk text-mh-slate hover:bg-mh-desk'
                        )}
                      >
                        {cat.material_count}
                      </Badge>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      {/* Footer info */}
      <div className="mt-auto px-4 py-3 border-t border-mh-rule">
        <Link
          to="/dashboard/materials/admin"
          className="text-[13px] font-bold text-mh-teal hover:text-[#075985] hover:underline transition-colors"
        >
          Manage Materials →
        </Link>
      </div>
    </aside>
  );
}
