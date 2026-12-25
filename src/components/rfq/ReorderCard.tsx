// Says that a request was made with "Reorder" in the customer portal (roadmap WP 8.1), for staff: quote it fast, from which
// order, and whether files are missing. Nothing is shown for any other request, also when the read fails.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CARD } from '@/components/dashboard/orders/opsStyles';
import { agentQueries, agentRetry } from '@/lib/agentDb';

export default function ReorderCard({ rfqId }: { rfqId: string }) {
  const { data: r } = useQuery({ queryKey: ['rfq-reorder', rfqId], queryFn: () => agentQueries.rfqReorder(rfqId), retry: agentRetry });
  if (!r) return null;
  const files = r.files_state === 'pending' ? 'The files are still being copied from the earlier request.'
    : r.files_missing > 0 ? `${r.files_missing} file${r.files_missing === 1 ? '' : 's'} could not be copied. See the earlier request.` : null;
  return (
    <Card className={`${CARD} h-fit border-mh-teal shadow-none`} data-testid="rfq-reorder">
      <CardHeader className="space-y-1 border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Reorder: quote fast</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 px-4 pt-4 text-sm">
        <p className="m-0">The customer asked for the parts of {r.order_id ? <Link className="font-semibold text-mh-teal hover:underline" to={`/dashboard/orders/${r.order_id}`}>{r.order_number ?? 'an earlier order'}</Link> : (r.order_number ?? 'an earlier order')} again.</p>
        {r.from_rfq_id && <p className="m-0"><Link className="text-mh-teal hover:underline" to={`/dashboard/requests/${r.from_rfq_id}`}>Earlier request with its prices</Link></p>}
        {files && <p className="m-0 font-semibold text-[#92400E]">{files}</p>}
      </CardContent>
    </Card>
  );
}
