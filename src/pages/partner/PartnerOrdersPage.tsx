import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Package, Search, Clock, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDay, formatMoney } from '@/components/customer-portal/portalQuote';
import { orderStatusLabel, type Translate } from '@/components/partner-portal/partnerLabels';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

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
};

type SortOption = 'latest' | 'price_high' | 'price_low' | 'deadline';

// Status pills of the redesign: tinted background, a dot and the word (colour is never the only signal).
const dot = <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />;
const statusConfig: Record<string, { color: string; icon: React.ReactNode }> = {
  new: { color: 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]', icon: dot },
  in_progress: { color: 'bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]', icon: dot },
  production: { color: 'bg-[#E0F2FE] text-[#0369A1] hover:bg-[#E0F2FE]', icon: dot },
  shipped: { color: 'bg-[#F5F3FF] text-[#5B21B6] hover:bg-[#F5F3FF]', icon: dot },
  completed: { color: 'bg-[#ECFDF5] text-[#047857] hover:bg-[#ECFDF5]', icon: dot },
};

const PAGE_SIZE_OPTIONS = [10, 20, 50];

export default function PartnerOrdersPage() {
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('latest');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const lang = i18n.language || 'en';

  useEffect(() => {
    if (user) fetchOrders();
  }, [user]);

  const fetchOrders = async () => {
    setLoading(true);
    try {
      // orders.partner_id stores production_partners.id (admin assigns it from
      // the partners list), so resolve the partner row by login e-mail first.
      const { data: partnerRows, error: partnerError } = await supabase
        .from('production_partners')
        .select('id')
        .ilike('email', user!.email || '');
      if (partnerError) throw partnerError;
      const partnerIds = (partnerRows || []).map((p: { id: string }) => p.id);
      if (partnerIds.length === 0) {
        setOrders([]);
        return;
      }
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .in('partner_id', partnerIds)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setOrders(data || []);
    } catch (error) {
      console.error('Error fetching orders:', error);
    } finally {
      setLoading(false);
    }
  };

  const formatOrderId = (id: string): string => `ORD-${id.substring(0, 8).toUpperCase()}`;

  const filtered = useMemo(() => {
    let result = [...orders];

    if (statusFilter !== 'all') {
      result = result.filter((o) => o.status === statusFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (o) =>
          o.id.toLowerCase().includes(q) ||
          o.title.toLowerCase().includes(q) ||
          formatOrderId(o.id).toLowerCase().includes(q)
      );
    }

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
  }, [orders, searchQuery, sortBy, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, sortBy, statusFilter, pageSize]);

  const getStatus = (status: string) => ({ ...(statusConfig[status] || { color: 'bg-[#F1F5F9] text-[#334155] hover:bg-[#F1F5F9]', icon: dot }), label: orderStatusLabel(tr, status) });

  return (
    <div className="min-h-screen bg-mh-desk">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="mb-6">
          <div className="flex items-center gap-3 mb-1">
            <span aria-hidden="true" className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[10px] bg-mh-tint text-mh-teal"><Package className="h-5 w-5" /></span>
            <h1 className="text-[26px] md:text-[28px] font-extrabold tracking-[-0.02em] text-mh-graphite">{t('mh_pp_nav_orders', 'My orders')}</h1>
          </div>
          <p className="text-mh-muted">{t('mh_pp_orders_lead', 'The manufacturing orders you accepted.')}</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4">
              <p className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">{t('dash_nav_orders', 'Orders')}</p>
              <p className="mt-2 font-mono text-[24px] font-semibold leading-[1.1] text-mh-graphite">{orders.length}</p>
            </CardContent>
          </Card>
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4">
              <p className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">{t('mh_pp_status_in_progress', 'In progress')}</p>
              <p className="mt-2 font-mono text-[24px] font-semibold leading-[1.1] text-mh-graphite">{orders.filter(o => o.status === 'in_progress' || o.status === 'production').length}</p>
            </CardContent>
          </Card>
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4">
              <p className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">{t('mh_pp_status_completed', 'Completed')}</p>
              <p className="mt-2 font-mono text-[24px] font-semibold leading-[1.1] text-mh-graphite">{orders.filter(o => o.status === 'completed').length}</p>
            </CardContent>
          </Card>
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="p-4">
              <p className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">{t('mh_pp_orders_value', 'Total value')}</p>
              <p className="mt-2 font-mono text-[20px] md:text-[24px] font-semibold leading-[1.1] text-mh-graphite [overflow-wrap:anywhere]">{formatMoney(orders.reduce((s, o) => s + (o.total_amount || 0), 0), 'EUR', lang)}</p>
            </CardContent>
          </Card>
        </div>

        {/* Search & Filters */}
        <div className="flex flex-col sm:flex-row gap-3 mb-6">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder={t('mh_pp_orders_search', 'Search orders')}
              aria-label={t('mh_pp_orders_search', 'Search orders')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-full sm:w-[160px]">
              <SelectValue placeholder={t('mh_portal_status_title', 'Status')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t('mh_pp_status_all', 'All statuses')}</SelectItem>
              <SelectItem value="new">{orderStatusLabel(tr, 'new')}</SelectItem>
              <SelectItem value="in_progress">{orderStatusLabel(tr, 'in_progress')}</SelectItem>
              <SelectItem value="production">{orderStatusLabel(tr, 'production')}</SelectItem>
              <SelectItem value="shipped">{orderStatusLabel(tr, 'shipped')}</SelectItem>
              <SelectItem value="completed">{orderStatusLabel(tr, 'completed')}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sortBy} onValueChange={(v) => setSortBy(v as SortOption)}>
            <SelectTrigger className="w-full sm:w-[180px]">
              <SelectValue placeholder={t('mh_pp_sort', 'Sort by')} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="latest">{t('mh_pp_sort_latest', 'Newest first')}</SelectItem>
              <SelectItem value="price_high">{t('mh_pp_sort_price_high', 'Price, highest first')}</SelectItem>
              <SelectItem value="price_low">{t('mh_pp_sort_price_low', 'Price, lowest first')}</SelectItem>
              <SelectItem value="deadline">{t('mh_pp_sort_deadline', 'Delivery date, soonest first')}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Loading */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin motion-reduce:animate-none rounded-full h-8 w-8 border-2 border-mh-rule border-t-mh-teal" />
          </div>
        )}

        {/* Empty State */}
        {!loading && filtered.length === 0 && (
          <Card className="rounded-[10px] border-mh-rule shadow-none">
            <CardContent className="py-16 text-center">
              <Package className="h-10 w-10 text-mh-control mx-auto mb-4" aria-hidden="true" />
              <p className="text-lg text-muted-foreground mb-4">
                {orders.length === 0
                  ? t('mh_pp_orders_empty', 'You have not accepted any orders yet.')
                  : t('mh_pp_orders_no_match', 'No orders match your filters.')}
              </p>
              {orders.length === 0 && (
                <Button onClick={() => navigate('/partner/jobs')} className="gap-2 bg-mh-action hover:bg-mh-action-hover text-white">
                  {t('mh_pp_browse_jobs', 'Open the job board')} <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {/* Order Cards */}
        {!loading && paginated.length > 0 && (
          <div className="space-y-3">
            {paginated.map((order) => {
              const status = getStatus(order.status);
              return (
                <Card
                  key={order.id}
                  className="rounded-[10px] border-mh-rule shadow-none cursor-pointer transition-[border-color,box-shadow] duration-200 hover:border-mh-teal hover:shadow-[0_10px_30px_-14px_rgba(3,105,161,0.35)]"
                  onClick={() => navigate(`/partner/orders/${order.id}`)}
                >
                  <CardContent className="p-4 sm:p-5">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-mono text-[13px] font-semibold text-mh-teal">
                            {formatOrderId(order.id)}
                          </span>
                          <Badge className={`${status.color} border-0 gap-1.5 rounded-full font-bold shadow-none`}>
                            {status.icon}
                            {status.label}
                          </Badge>
                        </div>
                        <h3 className="font-bold text-mh-graphite truncate">{order.title}</h3>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13.5px] mh-figures text-mh-muted mt-1">
                          {order.created_at && (
                            <span>{t('mh_pp_created_on', 'Created: {{date}}', { date: formatDay(order.created_at, lang) })}</span>
                          )}
                          {order.delivery_date && (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {t('mh_pp_due_on', 'Due: {{date}}', { date: formatDay(order.delivery_date, lang) })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="font-mono text-[20px] font-semibold text-mh-graphite">
                            {formatMoney(order.total_amount || 0, order.currency, lang)}
                          </p>
                        </div>
                        <ArrowRight className="h-5 w-5 text-mh-control hidden sm:block" aria-hidden="true" />
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {!loading && filtered.length > pageSize && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-8">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <span id="pp-orders-page-size">{t('mh_pp_per_page', 'Rows per page')}</span>
              <Select value={String(pageSize)} onValueChange={(v) => setPageSize(Number(v))}>
                <SelectTrigger className="w-[70px] h-8" aria-labelledby="pp-orders-page-size">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <SelectItem key={size} value={String(size)}>{size}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span>{t('mh_pp_total_count', 'Total: {{count}}', { count: filtered.length })}</span>
            </div>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)}>
                {t('mh_pp_previous', 'Previous')}
              </Button>
              <span className="px-3 font-mono text-sm text-mh-muted">
                {currentPage} / {totalPages}
              </span>
              <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)}>
                {t('mh_pp_next', 'Next')}
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
