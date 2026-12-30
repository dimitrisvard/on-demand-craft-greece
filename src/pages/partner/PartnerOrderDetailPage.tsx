import React, { useEffect, useState, lazy, Suspense } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { ArrowLeft, Download, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDay, formatMoney } from '@/components/customer-portal/portalQuote';
import { orderStatusLabel, type Translate } from '@/components/partner-portal/partnerLabels';
import PartSpecsCard from '@/components/shared/PartSpecsCard';
import { drawingOf, modelOf, specsOfPart } from '@/components/shared/partFiles';
import OrderUpdatesPanel from '@/components/shared/OrderUpdatesPanel';
import { useToast } from '@/hooks/use-toast';
import { qualityDocLabel } from '@/lib/qualityDocLabels';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { downloadPartnerZip, loadPartnerParts, type PartnerFile, type PartnerParts } from '@/utils/partnerFiles';
import { downloadAndSaveRfqFile } from '@/utils/rfqFileStorage';
import { FilesNotFetchedError } from '@/utils/zipFiles';
import { docOfPart } from '../../../workers/shared/src/business/quality-docs';
import type { Order as StoredOrder } from '@/types/customer';

const ThreeDViewerModal = lazy(() => import('@/components/ThreeDViewerModal'));

// Only what the page shows is read of the order.
type Order = Pick<StoredOrder, 'id' | 'title' | 'status' | 'total_amount' | 'currency' | 'delivery_date' | 'production_status' | 'rfq_id'>;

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

export default function PartnerOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const { toast } = useToast();
  const lang = i18n.language || 'en';
  const [order, setOrder] = useState<Order | null>(null);
  const [made, setMade] = useState<PartnerParts>({ listed: [], parts: [], files: null });
  const [loading, setLoading] = useState(true);
  const [ownReference, setOwnReference] = useState('');
  const [zipping, setZipping] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerFile, setViewerFile] = useState<{ url: string; type: string; name: string } | null>(null);

  useEffect(() => {
    if (!id) return;

    const fetchData = async () => {
      setLoading(true);
      try {
        const { data: orderData, error: orderError } = await supabase
          .from('orders')
          .select('id, title, status, total_amount, currency, delivery_date, production_status, rfq_id')
          .eq('id', id)
          .single();

        if (orderError) {
          console.error('Error fetching order:', orderError);
          setLoading(false);
          return;
        }

        setOrder(orderData as Order);

        if (orderData?.rfq_id) setMade(await loadPartnerParts(orderData.rfq_id));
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
  const { listed, parts, files } = made;
  // Quality documents that were ordered: to hand over with the parts, not to make.
  const documents = listed.map(docOfPart).filter((k) => k !== null);
  const totalPieces = parts.reduce((sum, p) => sum + (p.quantity || 0), 0);

  // No button for a zip without a file; when the list could not be read, the button tries again.
  const hasZip = Boolean(order.rfq_id) && (files === null || files.length > 0);

  const fileFailed = () => toast({ title: t('mh_area_file_failed', 'This file could not be opened. It may no longer be stored.'), variant: 'destructive' });

  // The viewer needs a signed address; the key of the file store opens nothing.
  const handleView3D = async (model: PartnerFile) => {
    const url = await getSignedUrl(model.file_path);
    if (!url) return fileFailed();
    setViewerFile({ url, type: model.file_type, name: model.file_name });
    setViewerOpen(true);
  };

  const handleZip = async () => {
    setZipping(true);
    try {
      const count = await downloadPartnerZip(order.rfq_id!, poNumber);
      toast({ title: t('mh_pp_zip_saved', 'ZIP saved'), description: t('mh_part_files', 'Files: {{count}}', { count }) });
    } catch (err) {
      console.error('Part files not zipped:', err);
      toast({
        title: t('mh_pp_zip_none', 'No ZIP was made'),
        description: err instanceof FilesNotFetchedError
          ? t('mh_pp_zip_missing', 'Could not be downloaded: {{files}}', { files: err.names.join(', ') })
          : t('mh_pp_upd_error', 'That did not work. Please try again.'),
        variant: 'destructive',
      });
    } finally {
      setZipping(false);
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

      {/* Parts Section */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 className="text-[18px] font-extrabold tracking-[-0.01em] text-mh-graphite">
            {t('mh_pp_parts_heading', 'Parts')}{' '}
            ({t('mh_portal_parts_count', { count: parts.length, defaultValue_one: '{{count}} part', defaultValue_other: '{{count}} parts' })}, {t('mh_portal_pieces', { count: totalPieces, defaultValue_one: '{{count}} piece', defaultValue_other: '{{count}} pieces' })})
          </h2>
          {hasZip && (
            <Button variant="outline" size="sm" className="gap-2" disabled={zipping} aria-busy={zipping} onClick={() => void handleZip()}>
              {zipping ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <Download className="h-4 w-4" />}
              {t('mh_pp_download_zip', 'Download all part files (ZIP)')}
            </Button>
          )}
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
          const specs = specsOfPart(part);
          const partFiles = (files ?? []).filter((f) => f.part === index + 1);
          const model = modelOf(partFiles);
          const drawing = drawingOf(partFiles);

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
                ...specs,
                fileCount: partFiles.length,
                fileNames: partFiles.map((f) => f.file_name),
              }}
              onView3D={model ? () => void handleView3D(model) : undefined}
              onDownloadDrawing={drawing ? () => void downloadAndSaveRfqFile(drawing.file_path, drawing.file_name).catch(fileFailed) : undefined}
              showPricing
              showActions={Boolean(model || drawing)}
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
