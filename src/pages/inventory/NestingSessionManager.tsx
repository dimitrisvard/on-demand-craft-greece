import { useEffect, useState, useCallback } from 'react';
import { Layers, Plus, Play, CheckCircle, Trash2, ArrowRight, Info, Weight, DollarSign } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { toast } from '@/hooks/use-toast';
import InventoryLayout from '@/components/inventory/InventoryLayout';
import SessionCompletionModal from '@/components/inventory/SessionCompletionModal';
import {
  getSessions, createSession, getMaterials,
  addJobsToSession, removeJobFromSession,
  startSession, selectStockForSession,
} from '@/utils/inventoryApi';
import { getCatalogMaterials } from '@/utils/catalogApi';
import type { CatalogMaterial } from '@/types/catalog';
import type { NestingSession, Material, SessionStatus } from '@/types/inventory';
import { CARD, CARD_TITLE, MONO, NUM_TD, NUM_TH, PAGE_H1, PAGE_HEAD, SPINNER, TABLE, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

const STATUS_COLORS: Record<SessionStatus, string> = {
  draft: pill('slate'),
  ready: pill('blue'),
  cutting: pill('amber'),
  completed: pill('green'),
  cancelled: pill('red'),
};

function formatArea(mm2: number): string {
  return (mm2 / 1_000_000).toFixed(3);
}

export default function NestingSessionManager() {
  const [sessions, setSessions] = useState<NestingSession[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [showAddJob, setShowAddJob] = useState<string | null>(null);
  const [completingSession, setCompletingSession] = useState<NestingSession | null>(null);
  const [catalogMaterials, setCatalogMaterials] = useState<CatalogMaterial[]>([]);

  // Create session form
  const [createForm, setCreateForm] = useState({ material_id: '', batch_name: '' });

  // Add job form
  const [jobForm, setJobForm] = useState({
    orderId: '', partName: '', quantity: '1', partAreaMm2: '', dxfFileUrl: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [sessData, matData, catData] = await Promise.all([
        getSessions(),
        getMaterials(),
        getCatalogMaterials().catch(() => [] as CatalogMaterial[]),
      ]);
      setSessions(sessData || []);
      setMaterials(matData || []);
      setCatalogMaterials(catData || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  async function handleCreateSession() {
    if (!createForm.material_id) return;
    try {
      await createSession({
        material_id: createForm.material_id,
        batch_name: createForm.batch_name || undefined,
      });
      setShowCreate(false);
      setCreateForm({ material_id: '', batch_name: '' });
      toast({ title: 'Session created' });
      loadData();
    } catch (err: unknown) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    }
  }

  async function handleAddJob(sessionId: string) {
    if (!jobForm.orderId || !jobForm.partName) return;
    try {
      await addJobsToSession(sessionId, [{
        orderId: jobForm.orderId,
        partName: jobForm.partName,
        quantity: parseInt(jobForm.quantity) || 1,
        partAreaMm2: jobForm.partAreaMm2 ? parseFloat(jobForm.partAreaMm2) : undefined,
        dxfFileUrl: jobForm.dxfFileUrl || undefined,
      }]);
      setShowAddJob(null);
      setJobForm({ orderId: '', partName: '', quantity: '1', partAreaMm2: '', dxfFileUrl: '' });
      toast({ title: 'Job added to session' });
      loadData();
    } catch (err: unknown) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    }
  }

  async function handleRemoveJob(sessionId: string, jobId: string) {
    try {
      await removeJobFromSession(sessionId, jobId);
      toast({ title: 'Job removed' });
      loadData();
    } catch (err: unknown) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    }
  }

  async function handleStartCutting(sessionId: string) {
    try {
      await startSession(sessionId);
      toast({ title: 'Cutting started' });
      loadData();
    } catch (err: unknown) {
      toast({ title: 'Error', description: (err as Error).message, variant: 'destructive' });
    }
  }

  function getMaterialName(materialId: string): string {
    const m = materials.find(mat => mat.id === materialId);
    if (!m) return 'Unknown';
    return `${m.name}${m.grade ? ' ' + m.grade : ''}${m.thickness_mm ? ' — ' + m.thickness_mm + 'mm' : ''}`;
  }

  /**
   * Calculate sheet weight and price for a nesting session.
   * Weight = totalAreaNeeded (m²) × thickness (m) × density (kg/m³)
   * Price  = weight (kg) × price_per_kg (EUR/kg)
   *
   * Uses inventory material for density/thickness, catalog material for price_per_kg.
   */
  function getSheetCostInfo(session: NestingSession): {
    weightKg: number | null;
    pricePerKg: number | null;
    totalPrice: number | null;
    sheetAreaM2: number | null;
  } {
    const mat = materials.find(m => m.id === session.material_id);
    if (!mat) return { weightKg: null, pricePerKg: null, totalPrice: null, sheetAreaM2: null };

    const totalAreaMm2 = session.total_part_area_mm2;
    if (!totalAreaMm2) return { weightKg: null, pricePerKg: null, totalPrice: null, sheetAreaM2: null };

    const sheetAreaM2 = totalAreaMm2 / 1_000_000;

    // Compute weight: area(m²) × thickness(m) × density(kg/m³)
    let weightKg: number | null = null;
    if (mat.thickness_mm && mat.density_kg_per_m3) {
      const thicknessM = mat.thickness_mm / 1000;
      weightKg = sheetAreaM2 * thicknessM * mat.density_kg_per_m3;
    }

    // Find price_per_kg from catalog materials (match by grade/name)
    let pricePerKg: number | null = null;
    const catalogMatch = catalogMaterials.find(cm =>
      cm.material_grade === mat.grade ||
      cm.name.toLowerCase().includes(mat.name.toLowerCase())
    );
    if (catalogMatch && (catalogMatch as any).price_per_kg) {
      pricePerKg = (catalogMatch as any).price_per_kg;
    }

    const totalPrice = weightKg !== null && pricePerKg !== null
      ? weightKg * pricePerKg
      : null;

    return { weightKg, pricePerKg, totalPrice, sheetAreaM2 };
  }

  if (loading) {
    return (
      <InventoryLayout>
        <div className="flex items-center justify-center h-64" role="status">
          <div className={SPINNER} />
        </div>
      </InventoryLayout>
    );
  }

  const activeSessions = sessions.filter(s => s.status !== 'completed' && s.status !== 'cancelled');
  const completedSessions = sessions.filter(s => s.status === 'completed');

  return (
    <InventoryLayout>
      <div className="space-y-6">
        <div className={PAGE_HEAD}>
          <h1 className={PAGE_H1}>Nesting Sessions</h1>
          <Button className="min-h-[40px] rounded-lg bg-mh-action font-semibold text-white hover:bg-[#075985]" onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4 mr-2" aria-hidden="true" />
            New Session
          </Button>
        </div>

        {/* Active Sessions */}
        <div className="space-y-3">
          <h2 className="m-0 text-[15px] font-bold text-mh-graphite">Active Sessions</h2>
          {activeSessions.length === 0 ? (
            <Card className="rounded-[10px] border-dashed border-mh-rule-strong shadow-none">
              <CardContent className="flex flex-col items-center px-6 py-12 text-center text-mh-muted">
                <span className="mb-3 grid h-12 w-12 place-items-center rounded-xl bg-mh-tint text-mh-teal"><Layers className="h-6 w-6" aria-hidden="true" /></span>
                <p className="m-0">No active sessions. Create one to start batching jobs.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4">
              {activeSessions.map(session => (
                <Card key={session.id} className={`${CARD} min-w-0 shadow-none`}>
                  <CardHeader className="space-y-1 border-b border-mh-rule p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <CardTitle className={CARD_TITLE}>
                        {session.batch_name || getMaterialName(session.material_id)}
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <Badge className={STATUS_COLORS[session.status]}>
                          {session.status}
                        </Badge>
                        <span className={`${MONO} text-[13px] text-mh-muted`}>{session.session_date}</span>
                      </div>
                    </div>
                    <p className="m-0 text-sm text-mh-muted">{getMaterialName(session.material_id)}</p>
                  </CardHeader>
                  <CardContent className="p-4">
                    {/* Jobs list */}
                    {session.jobs && session.jobs.length > 0 ? (
                      <div className="overflow-hidden rounded-lg border border-mh-rule">
                      <Table className={TABLE}>
                        <TableHeader>
                          <TableRow>
                            <TableHead className={TH}>Part</TableHead>
                            <TableHead className={`${TH} ${NUM_TH}`}>Qty</TableHead>
                            <TableHead className={`${TH} ${NUM_TH}`}>Part Area</TableHead>
                            <TableHead className={`${TH} ${NUM_TH}`}>Total Area</TableHead>
                            <TableHead className={`${TH} w-10`} />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {session.jobs.map(job => (
                            <TableRow key={job.id}>
                              <TableCell className={`${TD} font-semibold text-mh-graphite`}>{job.part_name}</TableCell>
                              <TableCell className={`${TD} ${NUM_TD}`}>{job.quantity}</TableCell>
                              <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                                {job.part_area_mm2 ? `${formatArea(job.part_area_mm2)} m²` : '—'}
                              </TableCell>
                              <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                                {job.total_area_mm2 ? `${formatArea(job.total_area_mm2)} m²` : '—'}
                              </TableCell>
                              <TableCell className={`${TD} !text-right`}>
                                {session.status === 'draft' && (
                                  <Button
                                    variant="ghost" size="sm" className="h-8 w-8 rounded-lg p-0 text-red-700 hover:bg-red-50 hover:text-red-800"
                                    onClick={() => handleRemoveJob(session.id, job.id)}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                      </div>
                    ) : (
                      <p className="m-0 rounded-lg border border-dashed border-mh-rule-strong px-3 py-3 text-sm text-mh-muted">No jobs added yet</p>
                    )}

                    {/* Session stats */}
                    {session.total_part_area_mm2 && (
                      <div className="mt-3 space-y-2">
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-mh-muted [&_strong]:font-mono [&_strong]:font-semibold [&_strong]:text-mh-graphite">
                          <span>Total area: <strong>{formatArea(session.total_part_area_mm2)} m²</strong></span>
                          {session.total_sheets_needed && (
                            <span>Sheets needed: <strong>{session.total_sheets_needed}</strong></span>
                          )}
                          {session.avg_utilization && (
                            <span>Utilization: <strong>{session.avg_utilization}%</strong></span>
                          )}
                        </div>

                        {/* Material cost info */}
                        {(() => {
                          const costInfo = getSheetCostInfo(session);
                          if (!costInfo.weightKg && !costInfo.totalPrice) return null;
                          return (
                            <div className="flex flex-wrap gap-3 items-center rounded-lg border border-sky-200 bg-[#EFF6FF] px-3 py-2 text-sm [&_strong]:font-mono">
                              <Info className="h-4 w-4 text-mh-teal flex-shrink-0" aria-hidden="true" />
                              {costInfo.weightKg !== null && (
                                <span className="flex items-center gap-1 text-mh-slate">
                                  <Weight className="h-3.5 w-3.5 text-mh-muted" aria-hidden="true" />
                                  Weight: <strong>{costInfo.weightKg.toFixed(2)} kg</strong>
                                </span>
                              )}
                              {costInfo.pricePerKg !== null && (
                                <span className="font-mono text-mh-muted">
                                  @ {new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(costInfo.pricePerKg)}/kg
                                </span>
                              )}
                              {costInfo.totalPrice !== null && (
                                <span className="flex items-center gap-1 text-mh-slate font-semibold">
                                  <DollarSign className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                                  Material cost: {new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(costInfo.totalPrice)}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    )}

                    {/* Action buttons */}
                    <div className="mt-4 flex flex-wrap gap-2">
                      {session.status === 'draft' && (
                        <>
                          <Button size="sm" variant="outline" className="min-h-[40px] rounded-lg border-mh-rule-strong bg-white font-semibold text-mh-graphite hover:bg-mh-paper" onClick={() => setShowAddJob(session.id)}>
                            <Plus className="h-3 w-3 mr-1" />
                            Add Job
                          </Button>
                          <Button size="sm" className="min-h-[40px] rounded-lg bg-mh-action font-semibold text-white hover:bg-[#075985]" onClick={() => handleStartCutting(session.id)}>
                            <Play className="h-3 w-3 mr-1" />
                            Start Cutting
                          </Button>
                        </>
                      )}
                      {session.status === 'ready' && (
                        <Button size="sm" className="min-h-[40px] rounded-lg bg-mh-action font-semibold text-white hover:bg-[#075985]" onClick={() => handleStartCutting(session.id)}>
                          <Play className="h-3 w-3 mr-1" />
                          Start Cutting
                        </Button>
                      )}
                      {session.status === 'cutting' && (
                        <Button size="sm" className="min-h-[40px] rounded-lg bg-mh-action font-semibold text-white hover:bg-[#075985]" onClick={() => setCompletingSession(session)}>
                          <CheckCircle className="h-3 w-3 mr-1" />
                          Complete Session
                        </Button>
                      )}
                      {(session.status === 'draft' || session.status === 'ready') && (
                        <Button size="sm" variant="outline" className="min-h-[40px] rounded-lg border-mh-rule-strong bg-white font-semibold text-mh-graphite hover:bg-mh-paper" onClick={() => setCompletingSession(session)}>
                          <ArrowRight className="h-3 w-3 mr-1" />
                          Quick Complete
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Completed Sessions */}
        {completedSessions.length > 0 && (
          <div className="space-y-3">
            <h2 className="m-0 text-[15px] font-bold text-mh-graphite">Completed Sessions</h2>
            <Card className={`${CARD} overflow-hidden shadow-none`}>
              <CardContent className="p-0">
                <Table className={TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead className={TH}>Session</TableHead>
                      <TableHead className={TH}>Material</TableHead>
                      <TableHead className={TH}>Date</TableHead>
                      <TableHead className={`${TH} ${NUM_TH}`}>Sheets Used</TableHead>
                      <TableHead className={`${TH} ${NUM_TH}`}>Utilization</TableHead>
                      <TableHead className={TH}>Completed By</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {completedSessions.slice(0, 20).map(s => (
                      <TableRow key={s.id}>
                        <TableCell className={`${TD} font-semibold text-mh-graphite`}>
                          {s.batch_name || s.id.slice(0, 8)}
                        </TableCell>
                        <TableCell className={TD}>{getMaterialName(s.material_id)}</TableCell>
                        <TableCell className={`${TD} ${MONO} whitespace-nowrap`}>{s.session_date}</TableCell>
                        <TableCell className={`${TD} ${NUM_TD}`}>{s.actual_sheets_used || '—'}</TableCell>
                        <TableCell className={`${TD} ${NUM_TD}`}>
                          {s.actual_utilization ? `${s.actual_utilization}%` : s.avg_utilization ? `${s.avg_utilization}%` : '—'}
                        </TableCell>
                        <TableCell className={TD}>{s.completed_by || '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Create Session Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Nesting Session</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Material *</Label>
              <Select value={createForm.material_id} onValueChange={v => setCreateForm(p => ({ ...p, material_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Select material..." /></SelectTrigger>
                <SelectContent>
                  {materials.filter(m => m.category === 'sheet_metal').map(m => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.name}{m.grade ? ` ${m.grade}` : ''}{m.thickness_mm ? ` — ${m.thickness_mm}mm` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Session Name</Label>
              <Input
                value={createForm.batch_name}
                onChange={e => setCreateForm(p => ({ ...p, batch_name: e.target.value }))}
                placeholder="e.g. Inox 2mm — April 1 afternoon"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button className="bg-mh-action text-white hover:bg-[#075985]" onClick={handleCreateSession} disabled={!createForm.material_id}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Job Dialog */}
      <Dialog open={!!showAddJob} onOpenChange={() => setShowAddJob(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Job to Session</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Order ID *</Label>
              <Input value={jobForm.orderId} onChange={e => setJobForm(p => ({ ...p, orderId: e.target.value }))} placeholder="Order UUID or reference" />
            </div>
            <div className="space-y-2">
              <Label>Part Name *</Label>
              <Input value={jobForm.partName} onChange={e => setJobForm(p => ({ ...p, partName: e.target.value }))} placeholder="e.g. Bracket A" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Quantity</Label>
                <Input type="number" min="1" value={jobForm.quantity} onChange={e => setJobForm(p => ({ ...p, quantity: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Part Area (mm²)</Label>
                <Input type="number" value={jobForm.partAreaMm2} onChange={e => setJobForm(p => ({ ...p, partAreaMm2: e.target.value }))} placeholder="Optional" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowAddJob(null)}>Cancel</Button>
            <Button className="bg-mh-action text-white hover:bg-[#075985]" onClick={() => showAddJob && handleAddJob(showAddJob)} disabled={!jobForm.orderId || !jobForm.partName}>
              Add Job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Session Completion Modal */}
      {completingSession && (
        <SessionCompletionModal
          session={completingSession}
          materials={materials}
          onClose={() => { setCompletingSession(null); loadData(); }}
        />
      )}
    </InventoryLayout>
  );
}
