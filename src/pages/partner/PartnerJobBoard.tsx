import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Briefcase, Search, Package, Clock, CheckCircle, XCircle, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/components/ui/use-toast';
import { formatDay, formatMoney } from '@/components/customer-portal/portalQuote';
import { specsOfPart } from '@/components/shared/partFiles';
import { britishMetal } from '../../../workers/shared/src/business/part-text';
import { docOfPart } from '../../../workers/shared/src/business/quality-docs';
import { PROCESS_KIND_COLOR, processKind, processKindLabel, type ProcessKind, type Translate } from '@/components/partner-portal/partnerLabels';

type OrderRow = {
  id: string;
  title: string;
  status: string;
  total_amount: number | null;
  currency: string | null;
  created_at: string | null;
  delivery_date: string | null;
  start_date: string | null;
  rfq_id: string | null;
  partner_id: string | null;
  customer_id: string | null;
  material_costs: number | null;
  total_with_vat: number | null;
};

type RfqRow = {
  id: string;
  title: string | null;
  parts_details: unknown;
  description: string | null;
};

type PartDetail = {
  product_name?: string;
  description?: string;
  quantity?: number;
  unit_price?: number;
  total_price?: number;
  material?: string;
  process?: string;
  dimensions?: string;
};

type SortOption = 'latest' | 'price_high' | 'price_low' | 'deadline';

const PAGE_SIZE_OPTIONS = [5, 10, 20, 50];

export default function PartnerJobBoard() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [rfqs, setRfqs] = useState<Record<string, RfqRow>>({});
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('latest');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const lang = i18n.language || 'en';

  useEffect(() => {
    fetchJobs();
  }, []);

  const fetchJobs = async () => {
    setLoading(true);
    try {
      const { data: ordersData, error: ordersError } = await supabase
        .from('orders')
        .select('*')
        .eq('status', 'new')
        .is('partner_id', null)
        .order('created_at', { ascending: false });

      if (ordersError) throw ordersError;

      setOrders(ordersData || []);

      // Fetch associated RFQs
      const rfqIds = (ordersData || [])
        .map((o) => o.rfq_id)
        .filter((id): id is string => id !== null);

      if (rfqIds.length > 0) {
        const { data: rfqsData, error: rfqsError } = await supabase
          .from('rfqs')
          .select('id, title, parts_details, description')
          .in('id', rfqIds);

        if (rfqsError) throw rfqsError;

        const rfqMap: Record<string, RfqRow> = {};
        (rfqsData || []).forEach((rfq) => {
          rfqMap[rfq.id] = rfq;
        });
        setRfqs(rfqMap);
      }
    } catch (error) {
      console.error('Error fetching jobs:', error);
      toast({
        title: t('mh_pp_error', 'Something went wrong'),
        description: t('mh_pp_jobs_load_error', 'The available jobs could not be loaded.'),
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  const getPartsDetails = (order: OrderRow): PartDetail[] => {
    if (!order.rfq_id || !rfqs[order.rfq_id]) return [];
    const rfq = rfqs[order.rfq_id];
    if (!rfq.parts_details) return [];
    if (Array.isArray(rfq.parts_details)) return (rfq.parts_details as Array<PartDetail & Record<string, unknown>>).filter((p) => docOfPart(p) === null);
    return [];
  };

  const getManufacturingProcess = (order: OrderRow): { kind: ProcessKind; label: string } => {
    const parts = getPartsDetails(order);
    const stored = parts.length > 0 && parts[0].process ? parts[0].process : '';
    const kind = processKind(stored || order.title);
    // A stored process we cannot place in a family is shown as stored.
    return { kind, label: kind === 'other' && stored ? stored : processKindLabel(tr, kind) };
  };

  const getMaterialInfo = (order: OrderRow): string => {
    const parts = getPartsDetails(order);
    // A part of the quote form carries its material in the form values, not in `material`.
    const material = parts.length > 0 && (parts[0].material ? britishMetal(parts[0].material) : specsOfPart(parts[0]).material);
    if (material) return material;
    return t('mh_pp_see_details', 'See details');
  };

  const getTotalQuantity = (order: OrderRow): number => {
    const parts = getPartsDetails(order);
    if (parts.length === 0) return 1;
    return parts.reduce((sum, p) => sum + (p.quantity || 0), 0);
  };

  // Same badge colours as before: blue for CNC, purple for printing, orange for moulding, slate for sheet metal.
  const getProcessBadgeColor = (kind: ProcessKind): string =>
    (kind === 'cnc' || kind === 'printing' || kind === 'molding' || kind === 'sheet') ? PROCESS_KIND_COLOR[kind] : PROCESS_KIND_COLOR.other;

  const formatJobId = (id: string): string => {
    return `J-${id.substring(0, 8).toUpperCase()}`;
  };

  // Filter and sort
  const filteredAndSorted = useMemo(() => {
    let result = [...orders];

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (o) =>
          o.id.toLowerCase().includes(query) ||
          o.title.toLowerCase().includes(query) ||
          formatJobId(o.id).toLowerCase().includes(query)
      );
    }

    // Sort
    switch (sortBy) {
      case 'latest':
        result.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
        break;
      case 'price_high':
        result.sort((a, b) => (b.total_amount || 0) - (a.total_amount || 0));
        break;
      case 'price_low':
        result.sort((a, b) => (a.total_amount || 0) - (b.total_amount || 0));
        break;
      case 'deadline':
        result.sort((a, b) => {
          if (!a.delivery_date) return 1;
          if (!b.delivery_date) return -1;
          return new Date(a.delivery_date).getTime() - new Date(b.delivery_date).getTime();
        });
        break;
    }

    return result;
  }, [orders, searchQuery, sortBy]);

  // Pagination
  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const paginatedJobs = filteredAndSorted.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const totalValue = orders.reduce((sum, o) => sum + (o.total_amount || 0), 0);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sortBy, pageSize]);

  const handleAcceptJob = async (orderId: string) => {
    toast({
      title: t('mh_pp_job_accepted', 'Job accepted'),
      description: t('mh_pp_job_accepted_body', 'You accepted job {{id}}. Opening the order.', { id: formatJobId(orderId) }),
    });
    navigate(`/partner/orders/${orderId}`);
  };

  const handleDeclineJob = (orderId: string) => {
    toast({
      title: t('mh_pp_job_declined', 'Job declined'),
      description: t('mh_pp_job_declined_body', 'You declined job {{id}}.', { id: formatJobId(orderId) }),
    });
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
  };

  const renderPaginationButtons = () => {
    const buttons: React.ReactNode[] = [];
    const maxVisible = 5;
    let startPage = Math.max(1, currentPage - Math.floor(maxVisible / 2));
    const endPage = Math.min(totalPages, startPage + maxVisible - 1);
    if (endPage - startPage < maxVisible - 1) {
      startPage = Math.max(1, endPage - maxVisible + 1);
    }

    if (startPage > 1) {
      buttons.push(
        <Button key={1} variant={currentPage === 1 ? 'default' : 'outline'} size="sm" onClick={() => setCurrentPage(1)}>
          1
        </Button>
      );
      if (startPage > 2) {
        buttons.push(<span key="start-dots" className="px-2 text-muted-foreground">...</span>);
      }
    }

    for (let i = startPage; i <= endPage; i++) {
      buttons.push(
        <Button key={i} variant={currentPage === i ? 'default' : 'outline'} size="sm" onClick={() => setCurrentPage(i)}>
          {i}
        </Button>
      );
    }

    if (endPage < totalPages) {
      if (endPage < totalPages - 1) {
        buttons.push(<span key="end-dots" className="px-2 text-muted-foreground">...</span>);
      }
      buttons.push(
        <Button key={totalPages} variant={currentPage === totalPages ? 'default' : 'outline'} size="sm" onClick={() => setCurrentPage(totalPages)}>
          {totalPages}
        </Button>
      );
    }

    return buttons;
  };

  return (
    <div className="min-h-screen bg-mh-desk">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-1">
            <span aria-hidden="true" className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10px] bg-mh-tint text-mh-teal"><Briefcase className="h-5 w-5" /></span>
            <h1 className="text-[26px] md:text-[28px] font-extrabold tracking-[-0.02em] text-mh-graphite">{t('mh_pp_nav_jobs', 'Job board')}</h1>
          </div>
          <p className="text-mh-muted">
            {t('mh_pp_jobs_lead', 'Open manufacturing jobs you can accept.')}
          </p>
        </div>

        {/* Header Stats */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4 md:p-5">
              <p className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted mb-2">{t('mh_pp_jobs_value', 'Total value of open jobs')}</p>
              <p className="font-mono text-[28px] font-semibold leading-[1.1] tracking-[-0.02em] text-mh-graphite">
                {formatMoney(totalValue, 'EUR', lang)}
              </p>
            </CardContent>
          </Card>
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4 md:p-5 flex items-center gap-4">
              <div className="h-[42px] w-[42px] rounded-[10px] bg-mh-tint flex items-center justify-center" aria-hidden="true">
                <Package className="h-5 w-5 text-mh-teal" />
              </div>
              <div>
                <p className="text-[12.5px] font-bold uppercase tracking-[0.05em] text-mh-muted mb-1">{t('mh_pp_jobs_available', 'Open jobs')}</p>
                <p className="font-mono text-[28px] font-semibold leading-[1.1] text-mh-graphite">{orders.length}</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t('mh_pp_jobs_search', 'Search by job number or title')}
              aria-label={t('mh_pp_jobs_search', 'Search by job number or title')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
          <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
            <SelectTrigger className="w-full sm:w-[220px]">
              <SelectValue placeholder={t('mh_pp_sort', 'Sort by')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="latest">{t('mh_pp_sort_latest', 'Newest first')}</SelectItem>
              <SelectItem value="price_high">{t('mh_pp_sort_price_high', 'Price, highest first')}</SelectItem>
              <SelectItem value="price_low">{t('mh_pp_sort_price_low', 'Price, lowest first')}</SelectItem>
              <SelectItem value="deadline">{t('mh_pp_sort_deadline', 'Delivery date, soonest first')}</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" className="gap-2">
            <Package className="h-4 w-4" />
            {t('mh_pp_filters', 'Filters')}
          </Button>
        </div>

        {/* Loading State */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin motion-reduce:animate-none rounded-full h-8 w-8 border-2 border-mh-rule border-t-mh-teal" />
          </div>
        )}

        {/* Empty State */}
        {!loading && filteredAndSorted.length === 0 && (
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="py-16 text-center">
              <Package className="h-10 w-10 text-mh-control mx-auto mb-4" aria-hidden="true" />
              <p className="text-lg text-muted-foreground">
                {t('mh_pp_jobs_empty', 'No open jobs right now. New jobs appear here.')}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Job Cards */}
        {!loading && paginatedJobs.length > 0 && (
          <div className="space-y-3">
            {paginatedJobs.map((order) => {
              const process = getManufacturingProcess(order);
              const material = getMaterialInfo(order);
              const quantity = getTotalQuantity(order);
              const parts = getPartsDetails(order);

              return (
                <Card key={order.id} className="rounded-[10px] border-mh-rule shadow-none transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)]">
                  <CardContent className="p-4 md:p-5">
                    <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                      {/* Left: Job info */}
                      <div className="flex-1 space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[13px] font-semibold text-mh-teal">
                            {formatJobId(order.id)}
                          </span>
                          <Badge className={`${getProcessBadgeColor(process.kind)} border-0 rounded-full font-bold shadow-none`}>
                            {process.label}
                          </Badge>
                        </div>

                        <h3 className="text-[17px] font-bold tracking-[-0.01em] text-mh-graphite">
                          {order.title}
                        </h3>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm rounded-[8px] bg-mh-paper p-3">
                          <div>
                            <span className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted block">{t('mh_q_material', 'Material')}</span>
                            <span className="font-medium">{material}</span>
                          </div>
                          <div>
                            <span className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted block">{t('mh_pp_dimensions', 'Dimensions')}</span>
                            <span className="font-medium">
                              {parts.length > 0 && parts[0].dimensions
                                ? parts[0].dimensions
                                : t('mh_pp_see_details', 'See details')}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted block">{t('mh_q_quantity', 'Quantity')}</span>
                            <span className="font-mono font-medium text-mh-graphite">{t('mh_portal_pieces', { count: quantity, defaultValue_one: '{{count}} piece', defaultValue_other: '{{count}} pieces' })}</span>
                          </div>
                          <div>
                            <span className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted block">{t('mh_pp_delivery_date', 'Delivery date')}</span>
                            <span className="font-mono font-medium text-mh-graphite flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-mh-muted" aria-hidden="true" />
                              {order.delivery_date
                                ? formatDay(order.delivery_date, lang)
                                : t('mh_pp_tbd', 'To be agreed')}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Right: Price & actions */}
                      <div className="flex flex-col items-end gap-3 min-w-[200px]">
                        <div className="text-right">
                          <p className="text-[11.5px] font-bold uppercase tracking-[0.05em] text-mh-muted">{t('mh_pp_total_price', 'Total price')}</p>
                          <p className="font-mono text-[24px] font-semibold tracking-[-0.02em] text-mh-graphite">
                            {formatMoney(order.total_amount || 0, order.currency, lang)}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => navigate(`/partner/orders/${order.id}`)}
                            className="gap-1"
                          >
                            {t('mh_pp_show_details', 'Show details')}
                            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleDeclineJob(order.id)}
                            className="gap-1 text-mh-problem hover:text-mh-problem hover:bg-[#FEF2F2] border-[#FECACA]"
                          >
                            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {t('mh_pp_decline', 'Decline')}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => handleAcceptJob(order.id)}
                            className="gap-1 bg-mh-action hover:bg-mh-action-hover text-white"
                          >
                            <CheckCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            {t('mh_pp_accept_job', 'Accept job')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {!loading && filteredAndSorted.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-8">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span id="pp-jobs-page-size">{t('mh_pp_per_page', 'Rows per page')}</span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="w-[70px] h-8" aria-labelledby="pp-jobs-page-size">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <SelectItem key={size} value={String(size)}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="ml-2">
                {t('mh_pp_total_count', 'Total: {{count}}', { count: filteredAndSorted.length })}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage === 1}
                onClick={() => setCurrentPage((p) => p - 1)}
              >
                {t('mh_pp_previous', 'Previous')}
              </Button>
              {renderPaginationButtons()}
              <Button
                variant="outline"
                size="sm"
                disabled={currentPage === totalPages}
                onClick={() => setCurrentPage((p) => p + 1)}
              >
                {t('mh_pp_next', 'Next')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
