import { useEffect, useState } from 'react';
import { FileText, MapPin, Download, Clock, Shield, Truck, Package } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { formatDimensions, DIMENSION_FIELDS } from '@/types/catalog';
import type { CatalogMaterial, MaterialDocument, CatalogStockLog } from '@/types/catalog';
import { getDocuments, getStockLog } from '@/utils/catalogApi';
import { FILE_NAME, NUM_TD, NUM_TH, TABLE, TAG, TD, TH } from '@/components/dashboard/orders/opsStyles';

interface MaterialDetailPanelProps {
  material: CatalogMaterial;
}

export default function MaterialDetailPanel({ material: mat }: MaterialDetailPanelProps) {
  const [documents, setDocuments] = useState<MaterialDocument[]>([]);
  const [stockLog, setStockLog] = useState<CatalogStockLog[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(true);

  useEffect(() => {
    Promise.all([
      getDocuments({ materialId: mat.id }).catch(() => []),
      getStockLog(mat.id).catch(() => []),
    ]).then(([docs, log]) => {
      setDocuments(docs);
      setStockLog(log);
      setLoadingDocs(false);
    });
  }, [mat.id]);

  const dims = mat.dimensions as Record<string, number | string>;
  const dimFields = DIMENSION_FIELDS[mat.form_factor] || [];

  return (
    <div className="border-t border-mh-rule bg-mh-paper px-4 py-4 sm:px-6">
      <Tabs defaultValue="specs" className="w-full">
        <TabsList className="h-auto flex-wrap justify-start bg-white border border-mh-rule p-[3px]">
          <TabsTrigger value="specs" className="min-h-[32px] text-xs font-semibold data-[state=active]:bg-mh-graphite data-[state=active]:text-white">Specifications</TabsTrigger>
          <TabsTrigger value="dimensions" className="min-h-[32px] text-xs font-semibold data-[state=active]:bg-mh-graphite data-[state=active]:text-white">Dimension Table</TabsTrigger>
          <TabsTrigger value="documents" className="min-h-[32px] text-xs font-semibold data-[state=active]:bg-mh-graphite data-[state=active]:text-white">
            Documents {documents.length > 0 && `(${documents.length})`}
          </TabsTrigger>
          <TabsTrigger value="history" className="min-h-[32px] text-xs font-semibold data-[state=active]:bg-mh-graphite data-[state=active]:text-white">Stock History</TabsTrigger>
        </TabsList>

        {/* Specs Tab */}
        <TabsContent value="specs" className="mt-3">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 rounded-[10px] border border-mh-rule bg-white p-4">
            <SpecItem icon={Package} label="Material Grade" value={mat.material_grade} />
            <SpecItem icon={Shield} label="Standard" value={mat.standard || '—'} />
            <SpecItem icon={Shield} label="Certification" value={mat.certification || '—'} />
            <SpecItem label="Surface Finish" value={mat.surface_finish || '—'} />
            <SpecItem icon={MapPin} label="Location" value={mat.location || '—'} />
            <SpecItem icon={Truck} label="Supplier" value={mat.supplier || '—'} />
            <SpecItem label="Supplier SKU" value={mat.supplier_sku || '—'} />
            <SpecItem label="Weight/Unit" value={mat.weight_per_unit ? `${mat.weight_per_unit} kg` : '—'} />
            <SpecItem label="Cut to Size" value={mat.cut_to_size ? 'Yes' : 'No'} />
            <SpecItem label="Min Stock Alert" value={`${mat.min_stock_alert} ${mat.stock_unit}`} />
          </div>
          {mat.notes && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-[#FFFBEB] p-3 text-sm text-[#92400E]">
              <strong className="text-xs uppercase tracking-wide">Notes:</strong>
              <p className="mt-1">{mat.notes}</p>
            </div>
          )}
        </TabsContent>

        {/* Dimension Table Tab */}
        <TabsContent value="dimensions" className="mt-3">
          <div className="bg-white rounded-[10px] border border-mh-rule overflow-x-auto">
            <table className={TABLE}>
              <thead>
                <tr>
                  {dimFields.map(f => (
                    <th key={f.key} className={TH}>
                      {f.label} {f.unit && <span className="normal-case tracking-normal">({f.unit})</span>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  {dimFields.map(f => (
                    <td key={f.key} className={`${TD} !border-b-0 font-mono tabular-nums text-mh-graphite`}>
                      {dims[f.key] !== undefined ? String(dims[f.key]) : '—'}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-xs text-mh-muted mt-2 font-mono">
            Full dimension: {formatDimensions(mat.dimensions, mat.form_factor)}
          </p>
        </TabsContent>

        {/* Documents Tab */}
        <TabsContent value="documents" className="mt-3">
          {loadingDocs ? (
            <p className="text-sm text-mh-muted" role="status">Loading...</p>
          ) : documents.length === 0 ? (
            <p className="rounded-[10px] border border-dashed border-mh-rule-strong bg-white px-4 py-6 text-center text-sm text-mh-muted">No documents attached to this material.</p>
          ) : (
            <ul className="space-y-2">
              {documents.map(doc => (
                <li key={doc.id} className="flex min-h-[44px] items-center gap-3 rounded-lg border border-mh-rule bg-white px-3 py-2 transition-colors hover:bg-mh-paper">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-mh-tint text-mh-teal"><FileText className="h-4 w-4" aria-hidden="true" /></span>
                  <div className="flex-1 min-w-0">
                    <p className={`${FILE_NAME} m-0 truncate font-medium`}>{doc.title}</p>
                    <p className="m-0 text-[11px] text-mh-muted">
                      {doc.doc_type.replace(/_/g, ' ')}
                      {doc.file_size_bytes && ` · ${(doc.file_size_bytes / 1024).toFixed(0)} KB`}
                    </p>
                  </div>
                  <a
                    href={doc.file_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-lg text-mh-teal hover:bg-mh-tint hover:text-[#075985]"
                  >
                    <Download className="h-4 w-4" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </TabsContent>

        {/* Stock History Tab */}
        <TabsContent value="history" className="mt-3">
          {stockLog.length === 0 ? (
            <p className="rounded-[10px] border border-dashed border-mh-rule-strong bg-white px-4 py-6 text-center text-sm text-mh-muted">No stock changes recorded.</p>
          ) : (
            <div className="bg-white rounded-[10px] border border-mh-rule overflow-auto max-h-[300px]">
              <table className={TABLE}>
                <thead className="sticky top-0 z-[1]">
                  <tr>
                    <th className={TH}>Date</th>
                    <th className={TH}>Type</th>
                    <th className={`${TH} ${NUM_TH}`}>Change</th>
                    <th className={`${TH} ${NUM_TH}`}>After</th>
                    <th className={TH}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {stockLog.map(entry => (
                    <tr key={entry.id}>
                      <td className={`${TD} font-mono text-xs tabular-nums text-mh-muted whitespace-nowrap`}>
                        {new Date(entry.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </td>
                      <td className={TD}>
                        <Badge variant="outline" className={`${TAG} whitespace-nowrap`}>
                          {entry.change_type.replace(/_/g, ' ')}
                        </Badge>
                      </td>
                      <td className={`${TD} ${NUM_TD} text-xs font-semibold ${entry.quantity_change >= 0 ? '!text-[#047857]' : '!text-[#B91C1C]'}`}>
                        {entry.quantity_change >= 0 ? '+' : ''}{entry.quantity_change}
                      </td>
                      <td className={`${TD} ${NUM_TD} text-xs`}>
                        {entry.quantity_after}
                      </td>
                      <td className={`${TD} text-xs text-mh-muted truncate max-w-[200px]`}>
                        {entry.reason || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SpecItem({ icon: Icon, label, value }: { icon?: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      {Icon && <Icon className="h-4 w-4 text-mh-teal mt-0.5 shrink-0" aria-hidden="true" />}
      <div>
        <p className="m-0 text-[11px] font-bold text-mh-muted uppercase tracking-[0.05em]">{label}</p>
        <p className="m-0 text-sm text-mh-graphite mt-0.5">{value}</p>
      </div>
    </div>
  );
}
