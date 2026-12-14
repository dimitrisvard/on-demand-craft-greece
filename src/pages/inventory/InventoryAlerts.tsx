import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import InventoryLayout from '@/components/inventory/InventoryLayout';
import { getAlerts, resolveAlert } from '@/utils/inventoryApi';
import type { LowStockAlert } from '@/types/inventory';
import { MONO, PAGE_H1, TAG } from '@/components/dashboard/orders/opsStyles';

export default function InventoryAlerts() {
  const [alerts, setAlerts] = useState<LowStockAlert[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadAlerts();
  }, []);

  async function loadAlerts() {
    setLoading(true);
    try {
      const data = await getAlerts();
      setAlerts(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }

  async function handleResolve(alertId: string) {
    try {
      await resolveAlert(alertId);
      toast({ title: 'Alert resolved' });
      loadAlerts();
    } catch (err: unknown) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    }
  }

  if (loading) {
    return (
      <InventoryLayout>
        <div className="flex items-center justify-center h-64">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-mh-rule border-t-mh-teal motion-reduce:animate-none" />
        </div>
      </InventoryLayout>
    );
  }

  return (
    <InventoryLayout>
      <div className="space-y-5">
        <h1 className={PAGE_H1}>Low Stock Alerts</h1>

        {alerts.length === 0 ? (
          <Card className="rounded-[10px] border-dashed border-mh-rule-strong shadow-none">
            <CardContent className="flex flex-col items-center px-6 py-14 text-center text-mh-muted">
              <span className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-[#ECFDF5] text-[#047857]"><CheckCircle className="h-6 w-6" aria-hidden="true" /></span>
              <p className="m-0 text-base font-bold text-mh-graphite">All stock levels are healthy</p>
              <p className="text-sm mt-1 mb-0">No materials are below their minimum threshold.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {alerts.map(alert => (
              <Card key={alert.id} className="rounded-[10px] border-mh-rule border-l-4 border-l-[#B91C1C] shadow-none">
                <CardContent className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#FEF2F2] text-[#B91C1C]"><AlertTriangle className="h-4 w-4" aria-hidden="true" /></span>
                      <div className="min-w-0">
                        <p className="m-0 font-semibold text-mh-graphite">
                          {alert.material?.name || 'Unknown'}
                          {alert.material?.thickness_mm ? ` — ${alert.material.thickness_mm}mm` : ''}
                        </p>
                        <p className="text-sm text-mh-muted mt-0.5 mb-0">
                          Current: <strong className="font-mono font-semibold text-[#B91C1C]">{alert.current_stock.toFixed(2)} {alert.base_unit === 'm2' ? 'm²' : alert.base_unit}</strong>
                          {' '}/ Threshold: {alert.threshold} {alert.base_unit === 'm2' ? 'm²' : alert.base_unit}
                        </p>
                        <div className="flex flex-wrap gap-2 mt-2">
                          {alert.alert_sent && (
                            <Badge variant="outline" className={TAG}>
                              Alert sent via {alert.alert_channel || 'telegram'}
                            </Badge>
                          )}
                          <Badge variant="outline" className={`${TAG} ${MONO}`}>
                            {new Date(alert.created_at).toLocaleDateString()}
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" className="min-h-[40px] rounded-lg border-mh-rule-strong bg-white font-semibold text-mh-graphite hover:bg-mh-paper" onClick={() => handleResolve(alert.id)}>
                      Resolve
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </InventoryLayout>
  );
}
