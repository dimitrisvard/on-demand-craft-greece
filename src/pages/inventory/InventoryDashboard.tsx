import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Scissors, AlertTriangle, Euro, ChevronDown, ChevronRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import InventoryLayout from '@/components/inventory/InventoryLayout';
import { getStockSummary, getAlerts, getStockItems } from '@/utils/inventoryApi';
import type { StockSummaryRow, LowStockAlert, StockItem } from '@/types/inventory';
import { CARD, CARD_HEAD, CARD_TITLE, KPI, KPI_ICON, KPI_LABEL, KPI_VALUE, NUM_TD, NUM_TH, PAGE_H1, PAGE_HEAD, SPINNER, TABLE, TAG, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

function formatArea(mm2: number): string {
  return (mm2 / 1_000_000).toFixed(2);
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(value);
}

export default function InventoryDashboard() {
  const [summary, setSummary] = useState<StockSummaryRow[]>([]);
  const [alerts, setAlerts] = useState<LowStockAlert[]>([]);
  const [expandedMaterial, setExpandedMaterial] = useState<string | null>(null);
  const [expandedItems, setExpandedItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [summaryData, alertsData] = await Promise.all([
        getStockSummary(),
        getAlerts(),
      ]);
      setSummary(summaryData || []);
      setAlerts(alertsData || []);
    } catch (err) {
      console.error('Failed to load inventory data:', err);
    } finally {
      setLoading(false);
    }
  }

  async function toggleExpand(materialId: string) {
    if (expandedMaterial === materialId) {
      setExpandedMaterial(null);
      setExpandedItems([]);
      return;
    }
    setExpandedMaterial(materialId);
    try {
      const items = await getStockItems({ material_id: materialId, status: 'available' });
      setExpandedItems(items || []);
    } catch {
      setExpandedItems([]);
    }
  }

  const totalValue = summary.reduce((sum, s) => sum + s.total_value, 0);
  const totalAreaM2 = summary.filter(s => s.base_unit === 'm2').reduce((sum, s) => sum + s.total_area_mm2, 0) / 1_000_000;
  const totalRemnants = summary.reduce((sum, s) => sum + s.remnant_count, 0);
  const lowStockCount = alerts.length;

  if (loading) {
    return (
      <InventoryLayout>
        <div className="flex items-center justify-center h-64" role="status">
          <div className={SPINNER} />
        </div>
      </InventoryLayout>
    );
  }

  return (
    <InventoryLayout>
      <div className="space-y-5">
        <div className={PAGE_HEAD}>
          <h1 className={PAGE_H1}>Inventory Dashboard</h1>
          <div className="flex flex-wrap gap-2">
            <Link to="/dashboard/inventory/receive">
              <Button className="min-h-[40px] rounded-lg bg-mh-action font-semibold text-white hover:bg-[#075985]">Receive Stock</Button>
            </Link>
            <Link to="/dashboard/inventory/sessions">
              <Button variant="outline" className="min-h-[40px] rounded-lg border-mh-rule-strong bg-white font-semibold text-mh-graphite hover:bg-mh-paper">Nesting Sessions</Button>
            </Link>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <Card className={`${KPI} shadow-none`}>
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-0">
              <CardTitle className={KPI_LABEL}>Total Value</CardTitle>
              <span className={KPI_ICON}><Euro className="h-4 w-4" aria-hidden="true" /></span>
            </CardHeader>
            <CardContent className="p-0">
              <div className={`${KPI_VALUE} max-sm:text-[22px]`}>{formatCurrency(totalValue)}</div>
            </CardContent>
          </Card>

          <Card className={`${KPI} shadow-none`}>
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-0">
              <CardTitle className={KPI_LABEL}>Sheet Metal Stock</CardTitle>
              <span className={KPI_ICON}><Package className="h-4 w-4" aria-hidden="true" /></span>
            </CardHeader>
            <CardContent className="p-0">
              <div className={`${KPI_VALUE} max-sm:text-[22px]`}>{totalAreaM2.toFixed(1)} m²</div>
            </CardContent>
          </Card>

          <Card className={`${KPI} shadow-none`}>
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-0">
              <CardTitle className={KPI_LABEL}>Active Remnants</CardTitle>
              <span className={KPI_ICON}><Scissors className="h-4 w-4" aria-hidden="true" /></span>
            </CardHeader>
            <CardContent className="p-0">
              <div className={`${KPI_VALUE} max-sm:text-[22px]`}>{totalRemnants}</div>
            </CardContent>
          </Card>

          <Card className={`${KPI} shadow-none`}>
            <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 p-0">
              <CardTitle className={KPI_LABEL}>Low Stock Alerts</CardTitle>
              <span className={KPI_ICON}><AlertTriangle className="h-4 w-4" aria-hidden="true" /></span>
            </CardHeader>
            <CardContent className="p-0">
              <div className={`${KPI_VALUE} max-sm:text-[22px] !text-[#B91C1C]`}>{lowStockCount}</div>
            </CardContent>
          </Card>
        </div>

        {/* Low Stock Alerts Banner */}
        {alerts.length > 0 && (
          <Card className="rounded-[10px] border-red-200 bg-[#FEF2F2] shadow-none">
            <CardContent className="p-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="h-5 w-5 shrink-0 text-[#B91C1C] mt-0.5" aria-hidden="true" />
                <div>
                  <p className="m-0 font-semibold text-[#B91C1C]">
                    {alerts.length} material{alerts.length > 1 ? 's' : ''} below stock threshold
                  </p>
                  <div className="mt-1 space-y-1">
                    {alerts.map(a => (
                      <p key={a.id} className="m-0 text-sm text-[#991B1B]">
                        {a.material?.name}{a.material?.thickness_mm ? ` ${a.material.thickness_mm}mm` : ''}: {a.current_stock.toFixed(2)} {a.base_unit} (min: {a.threshold} {a.base_unit})
                      </p>
                    ))}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Materials Table */}
        <Card className={`${CARD} overflow-hidden shadow-none`}>
          <CardHeader className={`${CARD_HEAD} flex-row space-y-0`}>
            <CardTitle className={CARD_TITLE}>Material Stock Overview</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {summary.length === 0 ? (
              <div className="flex flex-col items-center px-6 py-14 text-center text-mh-muted">
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-mh-tint text-mh-teal"><Package className="h-6 w-6" aria-hidden="true" /></span>
                <p className="m-0 text-base font-bold text-mh-graphite">No materials defined yet</p>
                <p className="text-sm mt-1 mb-0">Start by adding materials and receiving stock.</p>
                <Link to="/dashboard/inventory/receive">
                  <Button className="mt-4 min-h-[40px] rounded-lg bg-mh-action font-semibold text-white hover:bg-[#075985]">Add First Material</Button>
                </Link>
              </div>
            ) : (
              <Table className={TABLE}>
                <TableHeader>
                  <TableRow>
                    <TableHead className={`${TH} w-8 !pr-0`} />
                    <TableHead className={TH}>Material</TableHead>
                    <TableHead className={TH}>Thickness</TableHead>
                    <TableHead className={`${TH} ${NUM_TH}`}>Full Sheets</TableHead>
                    <TableHead className={`${TH} ${NUM_TH}`}>Remnants</TableHead>
                    <TableHead className={`${TH} ${NUM_TH}`}>Total Area (m²)</TableHead>
                    <TableHead className={`${TH} ${NUM_TH}`}>Value</TableHead>
                    <TableHead className={TH}>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {summary.map(row => (
                    <>
                      <TableRow
                        key={row.material_id}
                        className="cursor-pointer"
                        onClick={() => toggleExpand(row.material_id)}
                      >
                        <TableCell className={`${TD} !pr-0 text-mh-muted`}>
                          {expandedMaterial === row.material_id
                            ? <ChevronDown className="h-4 w-4" aria-hidden="true" />
                            : <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          }
                        </TableCell>
                        <TableCell className={`${TD} min-w-[170px] font-semibold text-mh-graphite`}>
                          {row.material_name}{row.grade ? ` ${row.grade}` : ''}
                        </TableCell>
                        <TableCell className={`${TD} font-mono tabular-nums whitespace-nowrap`}>
                          {row.thickness_mm ? `${row.thickness_mm}mm` : '—'}
                        </TableCell>
                        <TableCell className={`${TD} ${NUM_TD}`}>{row.full_sheets}</TableCell>
                        <TableCell className={`${TD} ${NUM_TD}`}>{row.remnant_count}</TableCell>
                        <TableCell className={`${TD} ${NUM_TD}`}>
                          {row.base_unit === 'm2' ? formatArea(row.total_area_mm2) : row.total_quantity.toFixed(1)}
                        </TableCell>
                        <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap text-mh-graphite`}>{formatCurrency(row.total_value)}</TableCell>
                        <TableCell className={TD}>
                          {row.is_low_stock ? (
                            <Badge variant="destructive" className={pill('red')}>Low</Badge>
                          ) : (
                            <Badge variant="secondary" className={pill('green')}>OK</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                      {expandedMaterial === row.material_id && expandedItems.length > 0 && (
                        <TableRow key={`${row.material_id}-items`}>
                          <TableCell colSpan={8} className="!bg-mh-paper !p-0 !border-0 !border-b !border-solid !border-mh-rule">
                            <div className="p-3 sm:p-4">
                              <div className="overflow-hidden rounded-lg border border-mh-rule bg-white">
                              <Table className={TABLE}>
                                <TableHeader>
                                  <TableRow>
                                    <TableHead className={TH}>ID</TableHead>
                                    <TableHead className={TH}>Type</TableHead>
                                    <TableHead className={TH}>Dimensions</TableHead>
                                    <TableHead className={TH}>Remaining Area</TableHead>
                                    <TableHead className={TH}>Location</TableHead>
                                    <TableHead className={TH}>QR Code</TableHead>
                                    <TableHead className={TH}>Received</TableHead>
                                  </TableRow>
                                </TableHeader>
                                <TableBody>
                                  {expandedItems.map(item => (
                                    <TableRow key={item.id}>
                                      <TableCell className={`${TD} font-mono text-xs`}>
                                        {item.id.slice(0, 8)}...
                                      </TableCell>
                                      <TableCell className={TD}>
                                        <Badge variant={item.origin === 'remnant' ? 'outline' : 'secondary'} className={item.origin === 'remnant' ? pill('violet') : TAG}>
                                          {item.origin}
                                        </Badge>
                                      </TableCell>
                                      <TableCell className={`${TD} font-mono text-xs whitespace-nowrap`}>
                                        {item.width_mm && item.height_mm
                                          ? `${item.width_mm} × ${item.height_mm} mm`
                                          : '—'
                                        }
                                      </TableCell>
                                      <TableCell className={`${TD} font-mono text-xs whitespace-nowrap`}>
                                        {item.remaining_area_mm2
                                          ? `${formatArea(item.remaining_area_mm2)} m²`
                                          : item.remaining_quantity != null
                                          ? item.remaining_quantity.toFixed(1)
                                          : '—'
                                        }
                                      </TableCell>
                                      <TableCell className={TD}>{item.location || '—'}</TableCell>
                                      <TableCell className={`${TD} font-mono text-xs`}>
                                        {item.qr_code || '—'}
                                      </TableCell>
                                      <TableCell className={`${TD} font-mono text-xs whitespace-nowrap`}>{item.received_date || '—'}</TableCell>
                                    </TableRow>
                                  ))}
                                </TableBody>
                              </Table>
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </InventoryLayout>
  );
}
