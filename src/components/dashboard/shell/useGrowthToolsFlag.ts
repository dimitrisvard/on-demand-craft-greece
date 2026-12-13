// Feature flag dashboard.growth_tools (rebuild Phase 6 item 2): the growth tools group of the dashboard menu is
// hidden unless this flag row exists and is enabled. feature_flags is readable by staff (STAFF_READ in
// workers/shared/src/data/policy/rules.ts); any other caller, a missing row or a failed read means "off".
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { DEFAULT_TENANT_ID } from '@/types/tenant';

export const GROWTH_TOOLS_FLAG = 'dashboard.growth_tools';

export function useGrowthToolsFlag(enabled: boolean): boolean {
  const q = useQuery({
    queryKey: ['feature-flag', GROWTH_TOOLS_FLAG],
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('feature_flags')
        .select('key, enabled')
        .eq('key', GROWTH_TOOLS_FLAG)
        // The platform row only: a tenant's own flag row must not switch the menu for platform staff.
        .eq('tenant_id', DEFAULT_TENANT_ID)
        .limit(1);
      if (error || !Array.isArray(data)) return false;
      return data.some((row: { enabled?: boolean }) => row.enabled === true);
    },
  });
  return enabled && q.data === true;
}
