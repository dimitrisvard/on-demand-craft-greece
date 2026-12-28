// The non-disclosure agreement accepted in the visit in which this request was sent (roadmap WP 2.5), for staff.
//
// Rules
//   - Read from nda_requests and nda_acceptances (staff read). Nothing is shown without one, also when the read fails.
//   - Name, company and address are what the visitor typed: rendered as text, and the card says the address is not
//     checked and whether it differs from the address of the request.
import { useQuery } from '@tanstack/react-query';
import { toast } from '@/lib/toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CARD } from '@/components/dashboard/orders/opsStyles';
import { agentQueries, agentRetry } from '@/lib/agentDb';
import { useAgentApi } from '@/utils/agentApi';

const MAIL: Record<string, string> = { sent: 'sent', pending: 'not sent yet', unclear: 'probably sent', failed: 'could not be sent' };

export default function NdaCard({ rfqId, contactEmail }: { rfqId: string; contactEmail?: string | null }) {
  const { data: n } = useQuery({ queryKey: ['rfq-nda', rfqId], queryFn: () => agentQueries.rfqNda(rfqId), retry: agentRetry });
  const api = useAgentApi().data;
  if (!n) return null;
  const other = !!contactEmail && contactEmail.trim().toLowerCase() !== n.email;
  const rows: Array<[string, string]> = [
    ['Company', n.company],
    ['Name', n.name],
    ['E-mail', `${n.email} (typed in, not checked)`],
    ['Accepted', `${n.accepted_at.slice(0, 16).replace('T', ' ')} UTC`],
    ['Text version', n.text_version],
    ['Copy to the customer', MAIL[n.visitor_mail] ?? n.visitor_mail],
    ['Copy to you', MAIL[n.owner_mail] ?? n.owner_mail],
  ];
  return (
    <Card className={`${CARD} h-fit shadow-none`} data-testid="rfq-nda">
      <CardHeader className="space-y-1 border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Non-disclosure agreement accepted</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pt-4">
        {other && <p className="text-sm font-semibold text-mh-problem">The agreement names another e-mail address than the request.</p>}
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-mh-muted">{label}</dt>
              <dd className="[overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        {n.pdf_key && api?.available && (
          <Button type="button" size="sm" variant="outline" className="h-11" onClick={() => void api.client.openFile(n.pdf_key as string, `nda-${n.id}.pdf`).catch(() => toast.error('The file could not be opened'))}>
            Open the PDF
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
