import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Package, Search, Clock, ArrowRight, CheckCircle2, Truck, AlertCircle } from 'lucide-react';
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

const statusConfig: Record<string, { color: string; icon: React.ReactNode }> = {
  new: { color: 'bg-blue-100 text-blue-800', icon: <AlertCircle className="h-3.5 w-3.5" /> },
  in_progress: { color: 'bg-amber-100 text-amber-800', icon: <Clock className="h-3.5 w-3.5" /> },
  production: { color: 'bg-purple-100 text-purple-800', icon: <Package className="h-3.5 w-3.5" /> },
  shipped: { color: 'bg-cyan-100 text-cyan-800', icon: <Truck className="h-3.5 w-3.5" /> },
  completed: { color: 'bg-green-100 text-green-800', icon: <CheckCircle2 className="h-3.5 w-3.5" /> },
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

  const getStatus = (status: string) => ({ ...(statusConfig[status] || { color: 'bg-gray-100 text-gray-800', icon: null }), label: orderStatusLabel(tr, status) });

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-2">
            <Package className="h-8 w-8 text-primary" />
            <h1 className="text-2xl sm:text-3xl font-bold text-gray-900">{t('mh_pp_nav_orders', 'My orders')}</h1>
          </div>
          <p className="text-muted-foreground">{t('mh_pp_orders_lead', 'The manufacturing orders you accepted.')}</p>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <Card>
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">{t('dash_nav_orders', 'Orders')}</p>
              <p className="text-2xl font-bold">{orders.length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">{t('mh_pp_status_in_progress', 'In progress')}</p>
              <p className="text-2xl font-bold text-amber-600">{orders.filter(o => o.status === 'in_progress' || o.status === 'production').length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">{t('mh_pp_status_completed', 'Completed')}</p>
              <p className="text-2xl font-bold text-green-600">{orders.filter(o => o.status === 'completed').length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">{t('mh_pp_orders_value', 'Total value')}</p>
              <p className="text-2xl font-bold">{formatMoney(orders.reduce((s, o) => s + (o.total_amount || 0), 0), 'EUR', lang)}</p>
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
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
          </div>
        )}

        {/* Empty State */}
        {!loading && filtered.length === 0 && (
          <Card>
            <CardContent className="py-16 text-center">
              <Package className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
              <p className="text-lg text-muted-foreground mb-4">
                {orders.length === 0
                  ? t('mh_pp_orders_empty', 'You have not accepted any orders yet.')
                  : t('mh_pp_orders_no_match', 'No orders match your filters.')}
              </p>
              {orders.length === 0 && (
                <Button onClick={() => navigate('/partner/jobs')} className="gap-2">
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
                  className="hover:shadow-md transition-shadow cursor-pointer"
                  onClick={() => navigate(`/partner/orders/${order.id}`)}
                >
                  <CardContent className="p-4 sm:p-6">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="font-mono text-sm font-semibold text-muted-foreground">
                            {formatOrderId(order.id)}
                          </span>
                          <Badge className={`${status.color} border-0 gap-1`}>
                            {status.icon}
                            {status.label}
                          </Badge>
                        </div>
                        <h3 className="font-semibold text-gray-900 truncate">{order.title}</h3>
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground mt-1">
                          {order.created_at && (
                            <span>{t('mh_pp_created_on', 'Created: {{date}}', { date: formatDay(order.created_at, lang) })}</span>
                          )}
                          {order.delivery_date && (
                            <span className="flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" />
                              {t('mh_pp_due_on', 'Due: {{date}}', { date: formatDay(order.delivery_date, lang) })}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="text-right">
                          <p className="text-xl font-bold text-gray-900">
                            {formatMoney(order.total_amount || 0, order.currency, lang)}
                          </p>
                        </div>
                        <ArrowRight className="h-5 w-5 text-muted-foreground hidden sm:block" />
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
              <span className="px-3 text-sm text-muted-foreground">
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
