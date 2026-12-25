// "Suggested from the files" on the staff request page (roadmap WP 2.2): what the AI read in the drawings and photos of
// a web request whose material, quantity or tolerance the customer left open.
//
// Rules
//   - Read from rfq_file_readings (staff only under the table's policy). Nothing is shown while there is no suggestion, also
//     when the read fails: the page is the same as before.
//   - Shown beside the customer's own words; it never fills or changes a field of the request.
//   - Every value comes from an uploaded file: rendered as text only.
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { CARD, pill } from '@/components/dashboard/orders/opsStyles';
import { agentQueries, agentRetry } from '@/lib/agentDb';
import { asField, FieldValue, PART_FIELDS } from '@/pages/dashboard/agent/ReadingTable';

export default function SuggestionCard({ rfqId }: { rfqId: string }) {
  const { data: s } = useQuery({ queryKey: ['rfq-suggestion', rfqId], queryFn: () => agentQueries.rfqSuggestion(rfqId), retry: agentRetry });
  if (!s) return null;
  const openOf = (part: number | null) => new Set<string>(s.open.find((o) => o.part === part)?.fields ?? []);
  return (
    <Card className={`${CARD} h-fit shadow-none`} data-testid="rfq-suggestion">
      <CardHeader className="space-y-1 border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Suggested from the files</CardTitle>
        <p className="text-[12.5px] text-mh-muted">Read by AI from the uploaded files. Not part of the request; check it against the drawing.</p>
      </CardHeader>
      <CardContent className="space-y-4 px-4 pt-4">
        {s.injection_suspected && <Badge className={pill('red')}>A file contains instructions to the AI</Badge>}
        {s.parts.length === 0 && <p className="text-sm text-mh-muted">Nothing readable was found in the files.</p>}
        {s.parts.map((p, i) => {
          const open = openOf(p.request_part);
          return (
            <div key={i}>
              <h3 className="mb-1.5 text-sm font-bold text-mh-graphite [overflow-wrap:anywhere]">
                {p.request_part ? `Part ${p.request_part}` : 'Part not matched'}
                {p.name ? `: ${p.name}` : ''}
              </h3>
              <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
                {PART_FIELDS.map(([key, label, unit]) => (
                  <div key={key} className="contents">
                    <dt className="text-mh-muted">{label}</dt>
                    <dd>
                      <FieldValue field={asField((p as unknown as Record<string, unknown>)[key])} unit={unit} />
                      {open.has(key) && <span className="ml-2 text-[12.5px] font-semibold text-mh-slate">left open by the customer</span>}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          );
        })}
        {s.notes && <p className="text-sm text-mh-slate [overflow-wrap:anywhere]">{s.notes}</p>}
        <p className="text-[12.5px] text-mh-muted">{`${s.files_read} of ${s.files_total} drawing or photo files read.`}</p>
      </CardContent>
    </Card>
  );
}
