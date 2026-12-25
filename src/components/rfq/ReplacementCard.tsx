// The answers of the page "Part no longer available?" (roadmap WP 10.7) on the staff request page: urgent, the answer to
// the safety question, and what staff must not forget. Nothing is shown for any other request; when the read fails, or
// the request has no answers (a copy made in the customer portal), it says so for a request of that page, because the safety
// answer must not go missing silently.
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CARD, pill } from '@/components/dashboard/orders/opsStyles';
import { agentQueries, agentRetry } from '@/lib/agentDb';
import { answerLines, hasReplacementPart, needsPerson, PERSON_LABEL, RIGHTS_LINE, URGENT_LABEL } from '../../../workers/shared/src/business/replacement-part';

export default function ReplacementCard({ rfqId, parts }: { rfqId: string; parts?: unknown }) {
  const { data: r, isError, isSuccess } = useQuery({ queryKey: ['rfq-replacement', rfqId], queryFn: () => agentQueries.rfqReplacement(rfqId), retry: agentRetry });
  if (!r && !((isError || isSuccess) && hasReplacementPart(parts))) return null;
  return (
    <Card className={`${CARD} h-fit shadow-none`} data-testid="rfq-replacement">
      <CardHeader className="space-y-2 border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Part no longer available</CardTitle>
        <div className="flex flex-wrap gap-2">
          <Badge className={pill('red')}>{URGENT_LABEL}</Badge>
          {needsPerson(r?.safety) && <Badge className={pill('amber')}>{PERSON_LABEL}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pt-4">
        {!r ? (
          <p role="alert" className="m-0 text-sm text-[#B91C1C]">
            {isError
              ? 'The answer to the safety question could not be read. Reload the page before you quote.'
              : 'This request has no answer to the safety question, for example because the customer copied an earlier request. No agent works on it. Look at the earlier request or ask the customer before you quote.'}
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-[1fr_max-content] gap-x-4 gap-y-1.5 text-sm">
              {answerLines(r).map(([label, value]) => (
                <div key={label} className="contents">
                  <dt className="text-mh-muted">{label}</dt>
                  <dd className="m-0 font-semibold text-mh-graphite">{value}</dd>
                </div>
              ))}
            </dl>
            {needsPerson(r.safety) && <p className="m-0 text-sm text-mh-slate">No agent makes a suggestion, a quote or a price for this request. Make or ask for a drawing and check it before you quote.</p>}
            {r.can_post === true && <p className="m-0 text-sm text-mh-slate">The customer can post the old part: tell them the address in your answer.</p>}
          </>
        )}
        <p className="m-0 text-sm text-mh-slate">{RIGHTS_LINE}</p>
      </CardContent>
    </Card>
  );
}
