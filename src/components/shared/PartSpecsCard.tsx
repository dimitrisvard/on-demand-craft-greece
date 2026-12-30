import { useState, useRef } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Box, Ruler, Weight, Layers, ChevronDown, ChevronUp,
  Maximize2, FileText, Eye, Copy, Trash2, Download
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatVolume, formatWeight, calculateWeight } from '@/utils/materialDensity';
import { formatMoney } from '@/components/customer-portal/portalQuote';
import { processText, type Translate } from '@/components/partner-portal/partnerLabels';
import { britishMetal, shownDescription } from '../../../workers/shared/src/business/part-text';

export interface PartSpecs {
  product_name?: string;
  description?: string;
  quantity?: number;
  unit_price?: number;
  total_price?: number;
  material?: string;
  process?: string;
  tolerance?: string;
  surfaceRoughness?: string;
  surfaceTreatment?: string;
  thickness?: string;
  needsBending?: boolean;
  dimensions?: { x: number; y: number; z: number };
  volume?: number; // mm³
  surfaceArea?: number; // mm²
  weight?: number; // grams (calculated)
  fileCount?: number;
  /** Listed in the details, for a page that shows its files nowhere else. */
  fileNames?: string[];
}

interface PartSpecsCardProps {
  part: PartSpecs;
  index: number;
  currency?: string;
  /** Only for a part with a 3D model (modelOf in ./partFiles). */
  onView3D?: () => void;
  /** For a part with a 2D drawing (drawingOf in ./partFiles). */
  onDownloadDrawing?: () => void;
  onEdit?: () => void;
  onDuplicate?: () => void;
  onDelete?: () => void;
  onPriceChange?: (unitPrice: number) => void;
  showActions?: boolean;
  showPricing?: boolean;
  compact?: boolean;
}

// Badge colours by the stored English process label (data, not shown as text).
/* i18n-ignore-start */
const processBadgeColor: Record<string, string> = {
  'CNC Milling': 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]',
  'CNC Machining': 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]',
  'Turning': 'bg-[#EEF2FF] text-[#3730A3] hover:bg-[#EEF2FF]',
  'Laser Cutting': 'bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEF2F2]',
  'Sheet Metal': 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]',
  '3D Printing': 'bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#F5F3FF]',
  'Injection Molding': 'bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]',
};
/* i18n-ignore-end */

export default function PartSpecsCard({
  part,
  index,
  currency = 'EUR',
  onView3D,
  onDownloadDrawing,
  onEdit,
  onDuplicate,
  onDelete,
  onPriceChange,
  showActions = true,
  showPricing = true,
  compact = false,
}: PartSpecsCardProps) {
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const [expanded, setExpanded] = useState(!compact);
  const [editingPrice, setEditingPrice] = useState(false);
  const [editPrice, setEditPrice] = useState(String(part.unit_price || 0));
  const priceInputRef = useRef<HTMLInputElement>(null);

  const material = part.material ? britishMetal(part.material) : undefined;
  const estimatedWeight = part.weight ?? (part.volume && material
    ? calculateWeight(part.volume, material)
    : null);

  const formatCurrency = (value: number) => formatMoney(value, currency, i18n.language || 'en');

  const processColor = part.process
    ? processBadgeColor[part.process] || 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]'
    : 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]';

  return (
    <Card className="rounded-[10px] border-mh-rule shadow-none transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)]">
      <CardContent className="p-4 sm:p-5">
        {/* Header row */}
        <div className="flex items-start gap-3">
          {/* Part icon */}
          <div className="hidden sm:flex h-10 w-10 rounded-[10px] bg-mh-tint items-center justify-center flex-shrink-0 mt-0.5" aria-hidden="true">
            <Box className="h-5 w-5 text-mh-teal" />
          </div>

          {/* Part info */}
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <h3 className="font-mono text-[15px] font-semibold text-mh-graphite truncate">
                {part.product_name || t('mh_portal_part_n', 'Part {{n}}', { n: index + 1 })}
              </h3>
              {part.process && (
                <Badge className={`${processColor} border-0 text-xs rounded-full font-bold shadow-none`}>
                  {processText(tr, part.process)}
                </Badge>
              )}
              {/* Every quantity, 1 as well: a card without one reads as if the customer had not said it. */}
              {part.quantity != null && part.quantity > 0 && (
                <Badge variant="outline" className="text-xs">
                  {t('mh_part_qty', 'Qty: {{count}}', { count: part.quantity })}
                </Badge>
              )}
            </div>

            {/* Quick stats row - always visible */}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {material && (
                <span className="flex items-center gap-1">
                  <Layers className="h-3.5 w-3.5" />
                  {material}
                </span>
              )}
              {part.dimensions && (
                <span className="flex items-center gap-1">
                  <Maximize2 className="h-3.5 w-3.5" />
                  {part.dimensions.x.toFixed(1)} x {part.dimensions.y.toFixed(1)} x {part.dimensions.z.toFixed(1)} mm
                </span>
              )}
              {part.volume != null && part.volume > 0 && (
                <span className="flex items-center gap-1">
                  <Ruler className="h-3.5 w-3.5" />
                  {formatVolume(part.volume)}
                </span>
              )}
              {estimatedWeight != null && estimatedWeight > 0 && (
                <span className="flex items-center gap-1">
                  <Weight className="h-3.5 w-3.5" />
                  {formatWeight(estimatedWeight)}
                </span>
              )}
              {part.fileCount != null && part.fileCount > 0 && (
                <span className="flex items-center gap-1">
                  <FileText className="h-3.5 w-3.5" />
                  {t('mh_part_files', 'Files: {{count}}', { count: part.fileCount })}
                </span>
              )}
            </div>
          </div>

          {/* Price + expand */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {showPricing && (
              <div className="text-right">
                {editingPrice && onPriceChange ? (
                  <div className="flex items-center gap-1">
                    <Input
                      ref={priceInputRef}
                      type="number"
                      step="0.01"
                      min="0"
                      className="w-24 h-8 text-right text-sm"
                      value={editPrice}
                      onChange={(e) => setEditPrice(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const val = parseFloat(editPrice) || 0;
                          onPriceChange(val);
                          setEditingPrice(false);
                        } else if (e.key === 'Escape') {
                          setEditPrice(String(part.unit_price || 0));
                          setEditingPrice(false);
                        }
                      }}
                      onBlur={() => {
                        const val = parseFloat(editPrice) || 0;
                        onPriceChange(val);
                        setEditingPrice(false);
                      }}
                      autoFocus
                    />
                    <span className="text-xs text-muted-foreground">{t('mh_part_each', 'per piece')}</span>
                  </div>
                ) : (
                  <div
                    className={onPriceChange ? 'cursor-pointer hover:bg-slate-50 rounded px-1 -mx-1' : ''}
                    onClick={() => {
                      if (onPriceChange) {
                        setEditPrice(String(part.unit_price || 0));
                        setEditingPrice(true);
                      }
                    }}
                    title={onPriceChange ? t('mh_part_edit_price', 'Click to change the price') : undefined}
                  >
                    <p className="font-mono font-semibold text-mh-graphite">
                      {part.total_price != null ? formatCurrency(part.total_price) : '—'}
                    </p>
                    {part.unit_price != null && part.quantity != null && part.quantity > 1 && (
                      <p className="font-mono text-xs text-muted-foreground">
                        {formatCurrency(part.unit_price)} x {part.quantity}
                      </p>
                    )}
                    {onPriceChange && part.total_price === 0 && (
                      <p className="text-[11px] text-mh-teal">{t('mh_part_set_price', 'click to set a price')}</p>
                    )}
                  </div>
                )}
              </div>
            )}
            {compact && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={() => setExpanded(!expanded)}
                aria-expanded={expanded}
                aria-label={expanded ? t('mh_part_hide', 'Hide the details') : t('mh_part_show', 'Show the details')}
              >
                {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>
            )}
          </div>
        </div>

        {/* Expanded details */}
        {expanded && (
          <div className="mt-4 pt-4 border-t border-mh-rule">
            {/* Specs grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 text-sm">
              {part.process && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_q_process', 'Process')}</span>
                  <span className="font-medium">{processText(tr, part.process)}</span>
                </div>
              )}
              {material && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_q_material', 'Material')}</span>
                  <span className="font-medium">{material}</span>
                </div>
              )}
              {part.tolerance && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_q_tolerance', 'Tolerance')}</span>
                  <span className="font-medium">{part.tolerance}</span>
                </div>
              )}
              {part.surfaceRoughness && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_q_roughness', 'Surface roughness')}</span>
                  <span className="font-medium">{part.surfaceRoughness}</span>
                </div>
              )}
              {part.surfaceTreatment && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_pc_surface_treatment', 'Surface treatment')}</span>
                  <span className="font-medium">{part.surfaceTreatment}</span>
                </div>
              )}
              {part.thickness && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_pc_thickness', 'Material thickness')}</span>
                  <span className="font-medium">{part.thickness} mm</span>
                </div>
              )}
              {part.needsBending && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_part_bending', 'Bending')}</span>
                  <span className="font-medium text-mh-graphite">{t('mh_part_bending_yes', 'Yes, the part is bent')}</span>
                </div>
              )}
              {part.dimensions && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_part_bbox', 'Overall dimensions')}</span>
                  <span className="font-medium">
                    {part.dimensions.x.toFixed(1)} x {part.dimensions.y.toFixed(1)} x {part.dimensions.z.toFixed(1)} mm
                  </span>
                </div>
              )}
              {part.volume != null && part.volume > 0 && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_part_volume', 'Volume')}</span>
                  <span className="font-medium">{formatVolume(part.volume)}</span>
                </div>
              )}
              {estimatedWeight != null && estimatedWeight > 0 && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_part_weight', 'Estimated weight')}</span>
                  <span className="font-medium">{formatWeight(estimatedWeight)}</span>
                </div>
              )}
              {part.surfaceArea != null && part.surfaceArea > 0 && (
                <div>
                  <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_part_area', 'Surface area')}</span>
                  <span className="font-medium">
                    {part.surfaceArea >= 100
                      ? `${(part.surfaceArea / 100).toFixed(2)} cm²`
                      : `${part.surfaceArea.toFixed(1)} mm²`}
                  </span>
                </div>
              )}
            </div>

            {/* Files */}
            {part.fileNames && part.fileNames.length > 0 && (
              <div className="mt-3 text-sm">
                <span className="text-mh-muted block text-[11.5px] font-bold uppercase tracking-[0.05em]">{t('mh_q_files_of_part', 'Files of this part')}</span>
                <ul className="m-0 mt-0.5 list-none space-y-0.5 p-0 font-mono text-[13px]">
                  {part.fileNames.map((name) => <li key={name} className="break-all">{name}</li>)}
                </ul>
              </div>
            )}

            {/* Description */}
            {part.description && (
              <div className="mt-3">
                <span className="text-muted-foreground text-xs uppercase tracking-wide">{t('mh_part_notes', 'Notes')}</span>
                <p className="text-sm text-gray-700 mt-1">{shownDescription(part.description)}</p>
              </div>
            )}

            {/* Actions */}
            {showActions && (
              <div className="flex flex-wrap gap-2 mt-4 pt-3 border-t border-mh-rule">
                {onView3D && (
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={onView3D}>
                    <Eye className="h-3.5 w-3.5" /> {t('mh_part_view_3d', 'View the 3D model')}
                  </Button>
                )}
                {onDownloadDrawing && (
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={onDownloadDrawing}>
                    <Download className="h-3.5 w-3.5" /> {t('mh_part_download_drawing', 'Download the drawing')}
                  </Button>
                )}
                {onEdit && (
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={onEdit}>
                    <FileText className="h-3.5 w-3.5" /> {t('mh_part_edit', 'Edit the specification')}
                  </Button>
                )}
                {onDuplicate && (
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={onDuplicate}>
                    <Copy className="h-3.5 w-3.5" /> {t('mh_part_duplicate', 'Duplicate')}
                  </Button>
                )}
                {onDelete && (
                  <Button variant="outline" size="sm" className="gap-1.5 text-red-600 hover:text-red-700 hover:bg-red-50" onClick={onDelete}>
                    <Trash2 className="h-3.5 w-3.5" /> {t('mh_part_delete', 'Delete')}
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
