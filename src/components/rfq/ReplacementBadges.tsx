// "Urgent" beside a request of the page "Part no longer available?" (roadmap WP 10.7) in the list. `safety` = the stored
// answer; without it (older than the list reads, or the read failed) the mark on the part still says urgent.
import { Badge } from '@/components/ui/badge';
import { pill } from '@/components/dashboard/orders/opsStyles';
import { isReplacementPart, needsPerson, PERSON_LABEL, URGENT_LABEL } from '../../../workers/shared/src/business/replacement-part';

export default function ReplacementBadges({ safety, parts }: { safety?: string; parts: unknown }) {
  if (safety === undefined && !(Array.isArray(parts) && parts.some(isReplacementPart))) return null;
  return (
    <>
      <Badge className={pill('red')}>{URGENT_LABEL}</Badge>
      {safety !== undefined && needsPerson(safety) && <Badge className={pill('amber')}>{PERSON_LABEL}</Badge>}
    </>
  );
}
