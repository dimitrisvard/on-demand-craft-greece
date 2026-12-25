import React, { useEffect, useState, lazy, Suspense } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ArrowLeft, Download, FileText, Package, ChevronDown, Printer } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDay, formatMoney } from '@/components/customer-portal/portalQuote';
import { orderStatusLabel, type Translate } from '@/components/partner-portal/partnerLabels';
import PartSpecsCard from '@/components/shared/PartSpecsCard';
import OrderUpdatesPanel from '@/components/shared/OrderUpdatesPanel';
import { qualityDocLabel } from '@/lib/qualityDocLabels';
import { docOfPart } from '../../../workers/shared/src/business/quality-docs';
import type { Order, RFQ, RfqItem } from '@/types/customer';

const ThreeDViewerModal = lazy(() => import('@/components/ThreeDViewerModal'));

interface RfqFile {
  id: string;
  rfq_id: string;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  created_at?: string;
  part_id?: string | null;
}

interface ParsedSpecs {
  process?: string;
  material?: string;
  surfaceRoughness?: string;
  surfaceTreatment?: string;
  tolerance?: string;
}

function parseSpecsFromDescription(description: string): ParsedSpecs {
  const specs: ParsedSpecs = {};
  if (!description) return specs;
  const lines = description.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const lower = line.toLowerCase();
    if (lower.startsWith('process:') || lower.startsWith('manufacturing process:')) specs.process = line.split(':').slice(1).join(':').trim();
    else if (lower.startsWith('material:')) specs.material = line.split(':').slice(1).join(':').trim();
    else if (lower.startsWith('surface roughness:') || lower.startsWith('roughness:')) specs.surfaceRoughness = line.split(':').slice(1).join(':').trim();
    else if (lower.startsWith('surface treatment:') || lower.startsWith('treatment:') || lower.startsWith('finishing:')) specs.surfaceTreatment = line.split(':').slice(1).join(':').trim();
    else if (lower.startsWith('tolerance:')) specs.tolerance = line.split(':').slice(1).join(':').trim();
  }
  return specs;
}

// Status pills of the redesign: tinted background, dot and word.
const statusColorMap: Record<string, string> = {
  new: 'bg-white text-[#334155] hover:bg-white ring-1 ring-inset ring-[#cbd5e1]',
  in_progress: 'bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]',
  completed: 'bg-[#ECFDF5] text-[#047857] hover:bg-[#ECFDF5]',
  cancelled: 'bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEF2F2]',
  in_production: 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]',
  production: 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]',
  shipped: 'bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#F5F3FF]',
};

const productionStatusColorMap: Record<string, string> = {
  pending: 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]',
  in_production: 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]',
  ready: 'bg-[#ECFDF5] text-[#047857] hover:bg-[#ECFDF5]',
  completed: 'bg-[#ECFDF5] text-[#047857] hover:bg-[#ECFDF5]',
};
const PILL = 'rounded-full border-0 gap-1.5 font-bold shadow-none';
const pillDot = <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />;

const is3DFile = (name: string) => /\.(stl|obj|glb|gltf|step|stp|dxf)$/i.test(name);
const is3DRenderable = (name: string) => /\.(step|stp|stl|obj|glb|gltf)$/i.test(name);
const findBest3DFile = (files: any[]) => files.find(f => is3DRenderable(f.file_name)) || files.find(f => is3DFile(f.file_name));

export default function PartnerOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const lang = i18n.language || 'en';
  const [order, setOrder] = useState<Order | null>(null);
  const [rfq, setRfq] = useState<RFQ | null>(null);
  const [files, setFiles] = useState<RfqFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [ownReference, setOwnReference] = useState('');
  const [productionOpen, setProductionOpen] = useState(true);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerFile, setViewerFile] = useState<{ url: string; type: string; name: string } | null>(null);

  useEffect(() => {
    if (!id) return;

    const fetchData = async () => {
      setLoading(true);
      try {
        const { data: orderData, error: orderError } = await supabase
          .from('orders')
          .select('*')
          .eq('id', id)
          .single();

        if (orderError) {
          console.error('Error fetching order:', orderError);
          setLoading(false);
          return;
        }

        setOrder(orderData as Order);

        if (orderData?.rfq_id) {
          const [rfqRes, filesRes] = await Promise.all([
            supabase.from('rfqs').select('*').eq('id', orderData.rfq_id).single(),
            supabase.from('rfq_files').select('*').eq('rfq_id', orderData.rfq_id),
          ]);

          if (!rfqRes.error && rfqRes.data) setRfq(rfqRes.data as RFQ);
          if (!filesRes.error && filesRes.data) setFiles(filesRes.data as RfqFile[]);
        }
      } catch (err) {
        console.error('Unexpected error:', err);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <div className="animate-spin motion-reduce:animate-none rounded-full h-8 w-8 border-2 border-mh-rule border-t-mh-teal" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="p-4 sm:p-6">
        <Link to="/partner/orders" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="h-4 w-4" />
          {t('mh_pp_back_orders', 'Back to my orders')}
        </Link>
        <p className="text-muted-foreground">{t('mh_pp_order_not_found', 'Order not found.')}</p>
      </div>
    );
  }

  const poNumber = `PO-${order.id.slice(0, 8).toUpperCase()}`;
  const listed: (RfqItem & { original_values?: Record<string, string> })[] = rfq?.parts_details ?? [];
  const parts = listed.filter((p) => docOfPart(p) === null);
  // Quality documents that were ordered: to hand over with the parts, not to make.
  const documents = listed.map(docOfPart).filter((k) => k !== null);
  const totalPieces = parts.reduce((sum, p) => sum + (p.quantity || 0), 0);

  const getFilesForPart = (partId: string) => files.filter((f) => f.part_id === partId);

  const handleView3D = (partFiles: RfqFile[]) => {
    const threeDFile = findBest3DFile(partFiles);
    if (threeDFile) {
      setViewerFile({ url: threeDFile.file_path, type: threeDFile.file_type, name: threeDFile.file_name });
      setViewerOpen(true);
    }
  };

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <Link
          to="/partner/orders"
          className="inline-flex items-center gap-1 min-h-[40px] text-sm font-semibold text-mh-teal hover:text-mh-teal-hover hover:underline underline-offset-4 mb-2"
        >
          <ArrowLeft className="h-4 w-4" />
          {t('mh_pp_back_orders', 'Back to my orders')}
        </Link>

        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-[-0.02em] text-mh-graphite">
              {order.title || poNumber}
            </h1>
            <p className="font-mono text-sm font-semibold text-mh-teal">{poNumber}</p>
          </div>

          <Badge
            className={`text-xs px-3 py-1 ${PILL} ${statusColorMap[order.status] ?? 'bg-white text-[#334155] hover:bg-white ring-1 ring-inset ring-[#CBD5E1]'}`}
          >
            {pillDot}
            {orderStatusLabel(tr, order.status)}
          </Badge>
        </div>

        {/* Internal reference */}
        <div className="mt-4 max-w-sm">
          <label htmlFor="pp-own-reference" className="text-sm font-semibold text-mh-graphite mb-1.5 block">
            {t('mh_pp_own_reference', 'Your own reference number')}
          </label>
          <Input
            id="pp-own-reference"
            value={ownReference}
            onChange={(e) => setOwnReference(e.target.value)}
          />
        </div>
      </div>

      <Separator />

      {/* Order Info Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="p-4">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted mb-1.5">{t('mh_pp_total_price', 'Total price')}</p>
            <p className="font-mono text-[18px] font-semibold text-mh-graphite">
              {formatMoney(order.total_amount || 0, order.currency, lang)}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="p-4">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted mb-1.5">{t('mh_q_quantity', 'Quantity')}</p>
            <p className="font-mono text-[18px] font-semibold text-mh-graphite">{t('mh_portal_pieces', { count: totalPieces, defaultValue_one: '{{count}} piece', defaultValue_other: '{{count}} pieces' })}</p>
          </CardContent>
        </Card>
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="p-4">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted mb-1.5">{t('mh_pp_delivery_date', 'Delivery date')}</p>
            <p className="font-mono text-[18px] font-semibold text-mh-graphite">
              {order.delivery_date
                ? formatDay(order.delivery_date, lang)
                : t('mh_pp_tbd', 'To be agreed')}
            </p>
          </CardContent>
        </Card>
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardContent className="p-4">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted mb-1.5">{t('mh_pp_production', 'Production')}</p>
            <Badge
              className={`text-xs ${PILL} ${productionStatusColorMap[order.production_status ?? ''] ?? 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]'}`}
            >
              {pillDot}
              {orderStatusLabel(tr, order.production_status ?? 'pending')}
            </Badge>
          </CardContent>
        </Card>
      </div>

      {/* Photo and shipping; renders nothing while agent.order_updates is off */}
      <OrderUpdatesPanel
        orderId={order.id}
        productionStatus={order.production_status}
        onProductionStatus={(s) => setOrder((prev) => (prev ? { ...prev, production_status: s as Order['production_status'] } : null))}
      />

      {/* Production Documents */}
      <Collapsible open={productionOpen} onOpenChange={setProductionOpen}>
        <Card className="rounded-[10px] border-mh-rule shadow-none">
          <CardHeader className="pb-2">
            <CollapsibleTrigger className="flex items-center justify-between w-full min-h-[44px] cursor-pointer">
              <CardTitle className="text-[16px] font-bold text-mh-graphite flex items-center gap-3">
                <span aria-hidden="true" className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] bg-mh-tint text-mh-teal"><Printer className="h-4 w-4" /></span>
                {t('mh_pp_docs', 'Production documents')}
              </CardTitle>
              <ChevronDown
                className={`h-4 w-4 transition-transform ${productionOpen ? 'rotate-180' : ''}`}
              />
            </CollapsibleTrigger>
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="pt-2 flex flex-wrap gap-3">
              <Button variant="outline" size="sm" className="gap-2">
                <Download className="h-4 w-4" />
                {t('mh_pp_doc_order', 'Production order (PDF)')}
              </Button>
              <Button variant="outline" size="sm" className="gap-2">
                <FileText className="h-4 w-4" />
                {t('mh_pp_doc_tech', 'Technical details (PDF)')}
              </Button>
              <Button variant="outline" size="sm" className="gap-2">
                <Package className="h-4 w-4" />
                {t('mh_pp_doc_labels', 'Labels for marking the parts')}
              </Button>
            </CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>

      {/* Parts Section */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-[18px] font-extrabold tracking-[-0.01em] text-mh-graphite">
            {t('mh_pp_parts_heading', 'Parts')}{' '}
            ({t('mh_portal_parts_count', { count: parts.length, defaultValue_one: '{{count}} part', defaultValue_other: '{{count}} parts' })}, {t('mh_portal_pieces', { count: totalPieces, defaultValue_one: '{{count}} piece', defaultValue_other: '{{count}} pieces' })})
          </h2>
          <Button variant="outline" size="sm" className="gap-2">
            <Download className="h-4 w-4" />
            {t('mh_pp_download_zip', 'Download all part files (ZIP)')}
          </Button>
        </div>

        {documents.length > 0 && (
          <div className="rounded-[10px] border border-mh-rule bg-white px-4 py-3.5" data-testid="partner-documents">
            <h3 className="m-0 text-[15px] font-bold text-mh-graphite">{t('mh_qdoc_title', 'Quality documents')}</h3>
            <ul className="m-0 mt-2 list-disc space-y-1 pl-5 text-[15px] text-mh-slate">
              {documents.map((k) => <li key={k}>{qualityDocLabel(t, k)}</li>)}
            </ul>
          </div>
        )}

        {parts.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t('mh_pp_no_parts', 'This order has no part details.')}
          </p>
        )}

        {parts.map((part, index) => {
          const specs = part.original_values
            ? (() => {
                const s: ParsedSpecs = {};
                for (const [key, value] of Object.entries(part.original_values!)) {
                  const lower = key.toLowerCase();
                  if (lower.includes('process')) s.process = value;
                  else if (lower.includes('material')) s.material = value;
                  else if (lower.includes('roughness')) s.surfaceRoughness = value;
                  else if (lower.includes('treatment') || lower.includes('finishing')) s.surfaceTreatment = value;
                  else if (lower.includes('tolerance')) s.tolerance = value;
                }
                return s;
              })()
            : parseSpecsFromDescription(part.description || '');

          const partFiles = getFilesForPart(part.id);
          const has3DFile = partFiles.some((f) => is3DFile(f.file_name));

          return (
            <PartSpecsCard
              key={part.id || index}
              index={index}
              currency={order.currency || 'EUR'}
              part={{
                product_name: part.product_name,
                description: part.description,
                quantity: part.quantity,
                unit_price: part.unit_price,
                total_price: part.total_price,
                material: specs.material,
                process: specs.process,
                tolerance: specs.tolerance,
                surfaceRoughness: specs.surfaceRoughness,
                surfaceTreatment: specs.surfaceTreatment,
                fileCount: partFiles.length,
              }}
              onView3D={has3DFile ? () => handleView3D(partFiles) : undefined}
              showPricing
              showActions={!!has3DFile}
            />
          );
        })}
      </div>

      {/* 3D Viewer Modal */}
      <Suspense fallback={null}>
        <ThreeDViewerModal
          open={viewerOpen}
          onClose={() => setViewerOpen(false)}
          fileUrl={viewerFile?.url || null}
          fileType={viewerFile?.type || null}
          fileName={viewerFile?.name || null}
        />
      </Suspense>
    </div>
  );
}
