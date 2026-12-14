
import React, { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { format } from 'date-fns';
import { FileText, Download, ExternalLink } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { EMPTY, ICON_TILE, MONO, NUM_TD, NUM_TH, SPINNER, TABLE, TD, TH, pill } from '@/components/dashboard/orders/opsStyles';

interface CustomerRFQsListProps {
  customerId: string;
  isOpen: boolean;
  onClose: () => void;
  embedded?: boolean;
}

interface RFQ {
  id: string;
  title: string;
  status: string;
  created_at: string;
  total_amount: number;
  currency: string;
  description: string;
}

export const CustomerRFQsList = ({ customerId, isOpen, onClose, embedded = false }: CustomerRFQsListProps) => {
  const [rfqs, setRFQs] = useState<RFQ[]>([]);
  const [loading, setLoading] = useState(true);
  const { toast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (isOpen && customerId) {
      fetchCustomerRFQs();
    }
  }, [isOpen, customerId]);

  const fetchCustomerRFQs = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('rfqs')
        .select('*')
        .eq('customer_id', customerId)
        .order('created_at', { ascending: false });

      if (error) throw error;

      setRFQs(data || []);
    } catch (error: any) {
      toast({
        title: 'Error',
        description: 'Failed to load RFQs for this customer',
        variant: 'destructive',
      });
      console.error('Error fetching RFQs:', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'new':
        return <Badge className={pill('blue')}>New</Badge>;
      case 'in_progress':
        return <Badge className={pill('violet')}>In Progress</Badge>;
      case 'approved':
        return <Badge className={pill('green')}>Approved</Badge>;
      case 'rejected':
        return <Badge className={pill('red')}>Rejected</Badge>;
      default:
        return <Badge className={pill('slate')}>{status}</Badge>;
    }
  };

  const handleViewRFQ = (rfqId: string) => {
    navigate(`/dashboard/requests/${rfqId}`);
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
        ) : rfqs.length === 0 ? (
          <div className={EMPTY}>
            <span className={`${ICON_TILE} mb-3 h-12 w-12`}><FileText className="h-6 w-6" aria-hidden="true" /></span>
            <p className="text-base font-bold text-mh-graphite">No RFQs found for this customer</p>
            <p className="mt-1 text-sm text-mh-muted">This customer hasn't created any quote requests yet.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px] border border-mh-rule">
          <Table className={TABLE}>
            <TableHeader>
              <TableRow>
                <TableHead className={TH}>Title</TableHead>
                <TableHead className={TH}>Date</TableHead>
                <TableHead className={TH}>Status</TableHead>
                <TableHead className={`${TH} ${NUM_TH}`}>Amount</TableHead>
                <TableHead className={`${TH} !text-right`}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rfqs.map((rfq) => (
                <TableRow key={rfq.id}>
                  <TableCell className={`${TD} font-semibold text-mh-graphite`}>{rfq.title}</TableCell>
                  <TableCell className={`${TD} ${MONO} text-[13px] whitespace-nowrap`}>
                    {rfq.created_at ? format(new Date(rfq.created_at), 'MMM d, yyyy') : '-'}
                  </TableCell>
                  <TableCell className={TD}>{getStatusBadge(rfq.status)}</TableCell>
                  <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                    {rfq.total_amount ? `${rfq.total_amount} ${rfq.currency}` : '-'}
                  </TableCell>
                  <TableCell className={`${TD} !text-right`}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleViewRFQ(rfq.id)}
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
          <DialogTitle>Customer RFQ History</DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-8" role="status">
            <div className={SPINNER}></div>
          </div>
        ) : rfqs.length === 0 ? (
          <div className={EMPTY}>
            <span className={`${ICON_TILE} mb-3 h-12 w-12`}><FileText className="h-6 w-6" aria-hidden="true" /></span>
            <p className="text-base font-bold text-mh-graphite">No RFQs found for this customer</p>
            <p className="mt-1 text-sm text-mh-muted">This customer hasn't created any quote requests yet.</p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px] border border-mh-rule">
          <Table className={TABLE}>
            <TableHeader>
              <TableRow>
                <TableHead className={TH}>Title</TableHead>
                <TableHead className={TH}>Date</TableHead>
                <TableHead className={TH}>Status</TableHead>
                <TableHead className={`${TH} ${NUM_TH}`}>Amount</TableHead>
                <TableHead className={`${TH} !text-right`}>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rfqs.map((rfq) => (
                <TableRow key={rfq.id}>
                  <TableCell className={`${TD} font-semibold text-mh-graphite`}>{rfq.title}</TableCell>
                  <TableCell className={`${TD} ${MONO} text-[13px] whitespace-nowrap`}>
                    {rfq.created_at ? format(new Date(rfq.created_at), 'MMM d, yyyy') : '-'}
                  </TableCell>
                  <TableCell className={TD}>{getStatusBadge(rfq.status)}</TableCell>
                  <TableCell className={`${TD} ${NUM_TD} whitespace-nowrap`}>
                    {rfq.total_amount ? `${rfq.total_amount} ${rfq.currency}` : '-'}
                  </TableCell>
                  <TableCell className={`${TD} !text-right`}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleViewRFQ(rfq.id)}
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
