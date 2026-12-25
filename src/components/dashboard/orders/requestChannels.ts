// The channel shown in the Requests list (roadmap WP 1.1): lead_attribution (staff read) joined in the browser. A
// request without a row (older ones, typed in by staff) shows the channel its own data tells. A failed read is
// silent: the list shows the same fallback.
import { supabase } from '@/integrations/supabase/client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { channelOfRequest, isLeadChannel, LEAD_CHANNELS } from '../../../../workers/shared/src/business/attribution';

/** The newest requests that get their stored channel; the list itself loads at most this many rows. */
const LIMIT = 1000;

/** rfq id -> channel. */
export async function fetchRequestChannels(): Promise<Record<string, string>> {
  try {
    // lead_attribution is a server-side table that is not in the generated client types.
    const { data, error } = await (supabase as unknown as SupabaseClient)
      .from('lead_attribution')
      .select('subject_id, channel')
      .eq('subject_type', 'rfq')
      .order('created_at', { ascending: false })
      .limit(LIMIT);
    if (error || !Array.isArray(data)) return {};
    return Object.fromEntries((data as Array<{ subject_id: string; channel: string }>).map((r) => [r.subject_id, r.channel]));
  } catch {
    return {};
  }
}

/** rfq id -> answer to the safety question, for the requests of the page "Part no longer available?" (roadmap WP 10.7):
 *  they are urgent. null when it could not be read. */
export async function fetchReplacements(): Promise<Record<string, string> | null> {
  try {
    const { data, error } = await (supabase as unknown as SupabaseClient).from('replacement_requests').select('rfq_id, safety').order('created_at', { ascending: false }).limit(LIMIT);
    if (error || !Array.isArray(data)) return null;
    return Object.fromEntries((data as Array<{ rfq_id: string; safety: string }>).map((r) => [r.rfq_id, r.safety]));
  } catch {
    return null;
  }
}

/** English label (the dashboard is English); a channel this build does not know shows its key. */
export function requestChannelLabel(stored: string | undefined, source: unknown, partsDetails: unknown): string {
  const channel = stored ?? channelOfRequest(source, partsDetails);
  return isLeadChannel(channel) ? LEAD_CHANNELS[channel] : channel.replace(/_/g, ' ');
}
