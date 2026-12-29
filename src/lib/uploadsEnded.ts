// The visitor goes on without the files that could not be uploaded: the server is told, so the confirmation leaves now and names
// them (workers/ops/src/data-plane/functions/rfq-uploads.ts). When this call fails, the mail leaves some minutes later. Nobody
// waits for it and nothing is shown.
import { supabase } from '@/integrations/supabase/client';

export function uploadsEnded(rfqId: string): void {
  void (async () => {
    try {
      await supabase.functions.invoke('rfq-uploads', { body: { rfq_id: rfqId } });
    } catch {
      /* the server looks by itself */
    }
  })();
}
