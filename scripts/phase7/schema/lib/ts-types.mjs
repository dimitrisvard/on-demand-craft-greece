// src/integrations/supabase/types.ts in the layout `supabase gen types typescript` produces (PHASE7_SPEC.md §4.3.5):
// public Tables / Views / Functions / Enums / CompositeTypes, enums as unions, arrays and JSON as Json, the helper
// types and Constants. Covers every table of the public API (live, agent layer, impressum_settings), the view and
// the functions callable through /rest/v1/rpc; the auth and internal tables are not part of it.
import { compareText, fail } from './util.mjs';

const PUBLIC_ORIGINS = new Set(['live', 'agent_layer', 'phase7']);
const POSTGREST_VERSION = '12.2.12 (cd3cf9e)';

function tsType(col) {
  switch (col.kind) {
    case 'uuid': case 'text': case 'timestamptz': case 'date': case 'time': return 'string';
    case 'int': case 'bigint': case 'real': return 'number';
    case 'bool': return 'boolean';
    case 'json': return 'Json';
    case 'text_array': case 'uuid_array': return 'string[]';
    case 'int_array': return 'number[]';
    case 'enum': return `Database["public"]["Enums"]["${col.enumName}"]`;
    default: fail(`no TypeScript type for ${col.kind}`);
  }
}

function pgScalarTs(pgType) {
  switch (pgType) {
    case 'uuid': case 'text': return 'string';
    case 'jsonb': case 'json': return 'Json';
    case 'integer': case 'bigint': case 'numeric': return 'number';
    case 'boolean': return 'boolean';
    default: fail(`no TypeScript type for function type ${pgType}`);
  }
}

const sortCols = (cols) => [...cols].sort((a, b) => compareText(a.name, b.name));

function isUniqueSet(t, cols) {
  const sets = [];
  if (t.primaryKey) sets.push(t.primaryKey.columns);
  for (const u of t.uniques) sets.push(u.columns);
  for (const ix of t.indexes) if (ix.unique && !ix.where && ix.keys.every((k) => k.column)) sets.push(ix.keys.map((k) => k.column));
  return sets.some((s) => s.length === cols.length && s.every((c) => cols.includes(c)));
}

function relationships(t, model, indent) {
  const rels = t.foreignKeys
    .filter((f) => model.tables.has(f.refTable) && PUBLIC_ORIGINS.has(model.tables.get(f.refTable).origin))
    .map((f) => ({ foreignKeyName: f.name, columns: f.columns, isOneToOne: isUniqueSet(t, f.columns), referencedRelation: f.refTable, referencedColumns: f.refColumns }))
    .sort((a, b) => compareText(a.foreignKeyName, b.foreignKeyName) || compareText(a.referencedRelation, b.referencedRelation));
  if (!rels.length) return [`${indent}Relationships: []`];
  const out = [`${indent}Relationships: [`];
  for (const r of rels) {
    out.push(`${indent}  {`);
    out.push(`${indent}    foreignKeyName: "${r.foreignKeyName}"`);
    out.push(`${indent}    columns: [${r.columns.map((c) => `"${c}"`).join(', ')}]`);
    out.push(`${indent}    isOneToOne: ${r.isOneToOne}`);
    out.push(`${indent}    referencedRelation: "${r.referencedRelation}"`);
    out.push(`${indent}    referencedColumns: [${r.referencedColumns.map((c) => `"${c}"`).join(', ')}]`);
    out.push(`${indent}  },`);
  }
  out.push(`${indent}]`);
  return out;
}

function tableBlock(t, model) {
  const cols = sortCols(t.columns);
  const out = [`      ${t.name}: {`, '        Row: {'];
  for (const c of cols) out.push(`          ${c.name}: ${tsType(c)}${c.nullable ? ' | null' : ''}`);
  out.push('        }', '        Insert: {');
  for (const c of cols) {
    if (c.identityAlways) out.push(`          ${c.name}?: never`);
    else {
      const optional = c.nullable || c.default !== null;
      out.push(`          ${c.name}${optional ? '?' : ''}: ${tsType(c)}${c.nullable ? ' | null' : ''}`);
    }
  }
  out.push('        }', '        Update: {');
  for (const c of cols) {
    if (c.identityAlways) out.push(`          ${c.name}?: never`);
    else out.push(`          ${c.name}?: ${tsType(c)}${c.nullable ? ' | null' : ''}`);
  }
  out.push('        }', ...relationships(t, model, '        '), '      }');
  return out;
}

function viewBlock(v) {
  const out = [`      ${v.name}: {`, '        Row: {'];
  for (const c of sortCols(v.columns)) out.push(`          ${c.name}: ${tsType(c)} | null`);
  out.push('        }', '        Relationships: []', '      }');
  return out;
}

function functionBlock(fn) {
  const args = fn.args ?? [];
  const argsTs = args.length ? `{ ${[...args].sort((a, b) => compareText(a.name, b.name)).map((a) => `${a.name}: ${pgScalarTs(a.type)}`).join('; ')} }` : 'never';
  const r = fn.returns;
  if (r.table) {
    const out = [`      ${fn.name}: {`, `        Args: ${argsTs}`, '        Returns: {'];
    for (const c of [...r.table].sort((a, b) => compareText(a.name, b.name))) out.push(`          ${c.name}: ${pgScalarTs(c.type)}`);
    out.push('        }[]', '      }');
    return out;
  }
  if (r.setof) return [`      ${fn.name}: { Args: ${argsTs}; Returns: ${pgScalarTs(r.setof)}[] }`];
  if (r.scalar) return [`      ${fn.name}: { Args: ${argsTs}; Returns: ${pgScalarTs(r.scalar)} }`];
  fail(`function ${fn.name} has no return type`);
}

const HELPERS = `type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never
`;

export function renderFrontendTypes(model) {
  const tables = [...model.tables.values()].filter((t) => PUBLIC_ORIGINS.has(t.origin)).sort((a, b) => compareText(a.name, b.name));
  const views = [...model.views.values()].sort((a, b) => compareText(a.name, b.name));
  const fns = [...model.rpcTypes].sort((a, b) => compareText(a.name, b.name));
  const enumNames = Object.keys(model.enums).sort(compareText);
  const out = [
    '// Generated by scripts/phase7/schema/generate.mjs from the Phase 7 schema (PHASE7_SPEC.md §4.3.5), in the layout',
    '// of `supabase gen types typescript`. Never edited by hand.',
    'export type Json =',
    '  | string',
    '  | number',
    '  | boolean',
    '  | null',
    '  | { [key: string]: Json | undefined }',
    '  | Json[]',
    '',
    'export type Database = {',
    '  // Allows to automatically instantiate createClient with right options',
    "  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)",
    '  __InternalSupabase: {',
    `    PostgrestVersion: "${POSTGREST_VERSION}"`,
    '  }',
    '  public: {',
    '    Tables: {',
  ];
  for (const t of tables) out.push(...tableBlock(t, model));
  out.push('    }', '    Views: {');
  if (views.length) for (const v of views) out.push(...viewBlock(v));
  else out.push('      [_ in never]: never');
  out.push('    }', '    Functions: {');
  if (fns.length) for (const f of fns) out.push(...functionBlock(f));
  else out.push('      [_ in never]: never');
  out.push('    }', '    Enums: {');
  for (const e of enumNames) {
    out.push(`      ${e}:`);
    for (const v of model.enums[e]) out.push(`        | "${v}"`);
  }
  out.push('    }', '    CompositeTypes: {', '      [_ in never]: never', '    }', '  }', '}', '', HELPERS);
  out.push('export const Constants = {', '  public: {', '    Enums: {');
  for (const e of enumNames) {
    out.push(`      ${e}: [`);
    for (const v of model.enums[e]) out.push(`        "${v}",`);
    out.push('      ],');
  }
  out.push('    },', '  },', '} as const', '');
  return out.join('\n');
}
