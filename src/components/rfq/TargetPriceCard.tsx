// The price the customer hopes for, named on the quote form (flag quote.target_price, roadmap WP 9.4), for staff. A note, not
// a price: nothing is calculated from it. Nothing is shown without one, also when the read fails.
import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CARD } from '@/components/dashboard/orders/opsStyles';
import { agentQueries, agentRetry } from '@/lib/agentDb';
import { targetPriceText } from '../../../workers/shared/src/business/target-price';

export default function TargetPriceCard({ rfqId }: { rfqId: string }) {
  const { data } = useQuery({ queryKey: ['rfq-target-price', rfqId], queryFn: () => agentQueries.rfqTargetPrice(rfqId), retry: agentRetry });
  if (!data) return null;
  return (
    <Card className={`${CARD} h-fit shadow-none`} data-testid="rfq-target-price">
      <CardHeader className="space-y-1 border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Customer's target price</CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 px-4 pt-4 text-sm">
        <p className="font-semibold text-mh-graphite">{targetPriceText(data)}</p>
        <p className="text-mh-muted">What the customer hopes to pay. It is not our price, no quote is calculated from it, and partners do not see it.</p>
      </CardContent>
    </Card>
  );
}
