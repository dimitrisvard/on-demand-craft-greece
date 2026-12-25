// "Urgent" beside a request of the page "Part no longer available?" (roadmap WP 10.7) in the list. `safety` = the stored
// answer; without it (a copy of the request, older than the list reads, or the read failed) the mark on the part still says
// urgent and that a person must check: an unknown answer never counts as "no".
import { Badge } from '@/components/ui/badge';
import { pill } from '@/components/dashboard/orders/opsStyles';
import { hasReplacementPart, needsPerson, PERSON_LABEL, URGENT_LABEL } from '../../../workers/shared/src/business/replacement-part';

export default function ReplacementBadges({ safety, parts }: { safety?: string; parts: unknown }) {
  if (safety === undefined && !hasReplacementPart(parts)) return null;
  return (
    <>
      <Badge className={pill('red')}>{URGENT_LABEL}</Badge>
      {needsPerson(safety) && <Badge className={pill('amber')}>{PERSON_LABEL}</Badge>}
    </>
  );
}
