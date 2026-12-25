// One calculator definition at a time (roadmap WP 10.4): a lazy chunk per tool with its formula and tables, so a visitor
// loads the code of the open calculator only. The whole list (middleware/tools/registry.ts) is for the Worker.
import { useEffect, useState } from 'react';
import type { ToolId } from '../../middleware/tools/slugs';
import type { ToolDef } from '../../middleware/tools/types';

const loaders = import.meta.glob<ToolDef>(['../../middleware/tools/defs/*.ts', '!../../middleware/tools/defs/shared.ts'], { import: 'default' });
const defs = new Map<ToolId, ToolDef>();

export async function loadToolDef(id: ToolId): Promise<ToolDef> {
  const def = defs.get(id) ?? await loaders[`../../middleware/tools/defs/${id}.ts`]();
  defs.set(id, def);
  return def;
}

/** null while the definition loads. */
export function useToolDef(id: ToolId | null): ToolDef | null {
  const [def, setDef] = useState<ToolDef | null>(() => (id && defs.get(id)) || null);
  useEffect(() => {
    let live = true;
    if (id) loadToolDef(id).then((loaded) => { if (live) setDef(loaded); }, () => { /* the next visit asks again */ });
    return () => { live = false; };
  }, [id]);
  return def?.id === id ? def : null;
}
