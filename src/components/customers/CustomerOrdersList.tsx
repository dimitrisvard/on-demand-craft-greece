import React, { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { Package, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EMPTY, ICON_TILE, MONO, NUM_TD, NUM_TH, SPINNER, TABLE, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

interface CustomerOrdersListProps {
  customerId: string;
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
}

interface Order {
  id: string;
  title: string;
  status: string;
  created_at: string;
  total_amount: number;
  currency: string;
  description: string;
  order_number?: string;
}

export const CustomerOrdersList = ({ customerId, isOpen, onClose, embedded = false }: CustomerOrdersListProps) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen && customerId) {
      fetchCustomerOrders();
    }
  }, [isOpen, customerId]);

  const fetchCustomerOrders = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      setOrders(data || []);
    } catch (error: any) {
      toast({
        title: 'Error',
        description: 'Failed to load orders for this customer',
        variant: 'destructive',
      });
      console.error('Error fetching orders:', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <Badge className={pill('amber')}>Pending</Badge>;
      case 'confirmed':
        return <Badge className={pill('violet')}>Confirmed</Badge>;
      case 'in_production':
        return <Badge className={pill('blue')}>In Production</Badge>;
      case 'completed':
        return <Badge className={pill('green')}>Completed</Badge>;
      case 'shipped':
        return <Badge className={pill('green')}>Shipped</Badge>;
      case 'delivered':
        return <Badge className={pill('green')}>Delivered</Badge>;
      case 'cancelled':
        return <Badge className={pill('red')}>Cancelled</Badge>;
      default:
        return <Badge className={pill('slate')}>{status}</Badge>;
    }
  };

  const handleViewOrder = (orderId: string) => {
    navigate(`/dashboard/orders/${orderId}`);
    if (!embedded) {
      onClose();
    }
  };

  if (embedded) {
    return (
      <div className="space-y-4">
        {loading ? (
          <div className="flex justify-center py-8" role="status">
            <div className={SPINNER}></div>
          </div>
        ) : orders.length === 0 ? (
          <div className={EMPTY}>
            <span className={`${ICON_TILE} mb-3 h-12 w-12`}><Package className="h-6 w-6" aria-hidden="true" /></span>
            <p className="text-base font-bold text-mh-graphite">No orders found for this customer</p>
            <p className="mt-1 text-sm text-mh-muted">This customer hasn't placed any orders yet.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px] border border-mh-rule">
          <Table className={TABLE}>
            <TableHeader>
              <TableRow>
                <TableHead className={TH}>Order Number</TableHead>
                <TableHead className={TH}>Title</TableHead>
                <TableHead className={TH}>Date</TableHead>
                <TableHead className={TH}>Status</TableHead>
                <TableHead className={`${TH} ${NUM_TH}`}>Amount</TableHead>
                <TableHead className={`${TH} !text-right`}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className={`${TD} ${MONO} text-[13px] font-semibold text-mh-graphite`}>
                    {order.order_number || order.id.slice(0, 8)}
                  </TableCell>
                  <TableCell className={`${TD} font-semibold text-mh-graphite`}>{order.title}</TableCell>
                  <TableCell className={`${TD} ${MONO} text-[13px] whitespace-nowrap`}>
                    {order.created_at ? format(new Date(order.created_at), 'MMM d, yyyy') : '-'}
                  </TableCell>
                  <TableCell className={TD}>{getStatusBadge(order.status)}</TableCell>
                  <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                    {order.total_amount ? `${order.total_amount} ${order.currency}` : '-'}
                  </TableCell>
                  <TableCell className={`${TD} !text-right`}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleViewOrder(order.id)}
                      className="gap-1"
                    >
                      <ExternalLink className="h-4 w-4" />
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        )}
      </div>
    );
  }

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[800px] max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Customer Order History</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-8" role="status">
            <div className={SPINNER}></div>
          </div>
        ) : orders.length === 0 ? (
          <div className={EMPTY}>
            <span className={`${ICON_TILE} mb-3 h-12 w-12`}><Package className="h-6 w-6" aria-hidden="true" /></span>
            <p className="text-base font-bold text-mh-graphite">No orders found for this customer</p>
            <p className="mt-1 text-sm text-mh-muted">This customer hasn't placed any orders yet.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px] border border-mh-rule">
          <Table className={TABLE}>
            <TableHeader>
              <TableRow>
                <TableHead className={TH}>Order Number</TableHead>
                <TableHead className={TH}>Title</TableHead>
                <TableHead className={TH}>Date</TableHead>
                <TableHead className={TH}>Status</TableHead>
                <TableHead className={`${TH} ${NUM_TH}`}>Amount</TableHead>
                <TableHead className={`${TH} !text-right`}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((order) => (
                <TableRow key={order.id}>
                  <TableCell className={`${TD} ${MONO} text-[13px] font-semibold text-mh-graphite`}>
                    {order.order_number || order.id.slice(0, 8)}
                  </TableCell>
                  <TableCell className={`${TD} font-semibold text-mh-graphite`}>{order.title}</TableCell>
                  <TableCell className={`${TD} ${MONO} text-[13px] whitespace-nowrap`}>
                    {order.created_at ? format(new Date(order.created_at), 'MMM d, yyyy') : '-'}
                  </TableCell>
                  <TableCell className={TD}>{getStatusBadge(order.status)}</TableCell>
                  <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                    {order.total_amount ? `${order.total_amount} ${order.currency}` : '-'}
                  </TableCell>
                  <TableCell className={`${TD} !text-right`}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleViewOrder(order.id)}
                      className="gap-1"
                    >
                      <ExternalLink className="h-4 w-4" />
                      View
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
        )}

        <div className="flex justify-end mt-4">
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
