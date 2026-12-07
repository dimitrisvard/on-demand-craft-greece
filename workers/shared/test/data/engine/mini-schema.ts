// A small schema for engine tests that do not depend on the generated live schema: one table with every
// ColumnKind, a parent/child/grandchild chain for embeds, a table with two FKs to one parent (ambiguous embed), an
// identity-keyed table and a 70-column table (json_object chain). Service principal only: no policy rule names these
// tables, so every other principal is refused.

import type { ColumnMeta, SchemaMeta, TableMeta } from '../../../src/data/types';

const col = (name: string, kind: ColumnMeta['kind'], extra: Partial<ColumnMeta> = {}): ColumnMeta => ({
  name,
  kind,
  pgType: kind,
  nullable: true,
  default: null,
  ...extra,
});

function table(name: string, columns: ColumnMeta[], extra: Partial<TableMeta> = {}): TableMeta {
  return {
    name,
    kind: 'table',
    columns,
    primaryKey: ['id'],
    uniques: [],
    foreignKeys: [],
    conflictAliases: {},
    hasUpdatedAt: false,
    origin: 'phase7',
    ...extra,
  };
}

const ID = col('id', 'uuid', { nullable: false, default: { kind: 'uuid' } });

export const KIND_STATUS = ['draft', 'sent', 'closed'] as const;

const wideColumns: ColumnMeta[] = [ID, ...Array.from({ length: 69 }, (_, i) => col(`c${String(i + 1).padStart(2, '0')}`, 'text'))];

export const MINI_SCHEMA: SchemaMeta = {
  version: 'mini',
  tables: {
    kinds: table(
      'kinds',
      [
        ID,
        col('t', 'text'),
        col('vc', 'text', { pgType: 'character varying(10)', maxLength: 10 }),
        col('i', 'int', { pgType: 'integer' }),
        col('b', 'bigint', { pgType: 'bigint' }),
        col('n', 'real', { pgType: 'numeric(10,2)', precision: 10, scale: 2 }),
        col('p', 'real', { pgType: 'numeric' }),
        col('flag', 'bool', { pgType: 'boolean' }),
        col('ts', 'timestamptz', { pgType: 'timestamp with time zone' }),
        col('d', 'date'),
        col('tm', 'time', { pgType: 'time without time zone' }),
        col('j', 'json', { pgType: 'jsonb' }),
        col('ta', 'text_array', { pgType: 'text[]' }),
        col('ia', 'int_array', { pgType: 'integer[]' }),
        col('ua', 'uuid_array', { pgType: 'uuid[]' }),
        col('st', 'enum', { pgType: 'kind_status', enumValues: KIND_STATUS }),
        col('note', 'text', { default: { kind: 'literal', sql: "'none'", json: 'none' } }),
        col('req', 'text', { nullable: false, default: { kind: 'literal', sql: "'x'", json: 'x' } }),
        col('created_at', 'timestamptz', { pgType: 'timestamp with time zone', default: { kind: 'now' } }),
        col('updated_at', 'timestamptz', { pgType: 'timestamp with time zone', default: { kind: 'now' } }),
      ],
      { hasUpdatedAt: true, uniques: [['t', 'i']] },
    ),
    parents: table('parents', [ID, col('name', 'text', { nullable: false }), col('code', 'text')], { uniques: [['code']] }),
    children: table('children', [ID, col('parent_id', 'uuid'), col('label', 'text')], {
      foreignKeys: [{ name: 'children_parent_id_fkey', columns: ['parent_id'], refTable: 'parents', refColumns: ['id'], onDelete: 'NO ACTION' }],
    }),
    grandkids: table('grandkids', [ID, col('child_id', 'uuid'), col('v', 'text')], {
      foreignKeys: [{ name: 'grandkids_child_id_fkey', columns: ['child_id'], refTable: 'children', refColumns: ['id'], onDelete: 'CASCADE' }],
    }),
    twofk: table('twofk', [ID, col('a_id', 'uuid'), col('b_id', 'uuid')], {
      foreignKeys: [
        { name: 'twofk_a_id_fkey', columns: ['a_id'], refTable: 'parents', refColumns: ['id'], onDelete: 'NO ACTION' },
        { name: 'twofk_b_id_fkey', columns: ['b_id'], refTable: 'parents', refColumns: ['id'], onDelete: 'NO ACTION' },
      ],
    }),
    ident: table('ident', [col('id', 'bigint', { nullable: false, default: { kind: 'identity' } }), col('v', 'text')]),
    wide: table('wide', wideColumns),
  },
};

const UUID_DEFAULT = "(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-a' || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))))";
const NOW_DEFAULT = "(rtrim(rtrim(strftime('%Y-%m-%dT%H:%M:%f', 'now'), '0'), '.') || '+00:00')";

export const MINI_DDL = `
CREATE TABLE "kinds" (
  "id" TEXT NOT NULL DEFAULT ${UUID_DEFAULT},
  "t" TEXT,
  "vc" TEXT CONSTRAINT "kinds_vc_length" CHECK ("vc" IS NULL OR length("vc") <= 10),
  "i" INTEGER,
  "b" INTEGER,
  "n" REAL,
  "p" REAL,
  "flag" INTEGER CONSTRAINT "kinds_flag_bool" CHECK ("flag" IS NULL OR "flag" IN (0, 1)),
  "ts" TEXT,
  "d" TEXT,
  "tm" TEXT,
  "j" TEXT CONSTRAINT "kinds_j_json" CHECK ("j" IS NULL OR json_valid("j")),
  "ta" TEXT CONSTRAINT "kinds_ta_array" CHECK ("ta" IS NULL OR (json_valid("ta") AND json_type("ta") = 'array')),
  "ia" TEXT CONSTRAINT "kinds_ia_array" CHECK ("ia" IS NULL OR (json_valid("ia") AND json_type("ia") = 'array')),
  "ua" TEXT CONSTRAINT "kinds_ua_array" CHECK ("ua" IS NULL OR (json_valid("ua") AND json_type("ua") = 'array')),
  "st" TEXT CONSTRAINT "kinds_st_enum" CHECK ("st" IS NULL OR "st" IN ('draft', 'sent', 'closed')),
  "note" TEXT DEFAULT 'none',
  "req" TEXT NOT NULL DEFAULT 'x',
  "created_at" TEXT DEFAULT ${NOW_DEFAULT},
  "updated_at" TEXT DEFAULT ${NOW_DEFAULT},
  CONSTRAINT "kinds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "kinds_t_i_key" UNIQUE ("t", "i"),
  CONSTRAINT "kinds_i_positive" CHECK ("i" IS NULL OR "i" > -1000)
);
CREATE TABLE "parents" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT,
  CONSTRAINT "parents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "parents_code_key" UNIQUE ("code")
);
CREATE TABLE "children" (
  "id" TEXT NOT NULL,
  "parent_id" TEXT,
  "label" TEXT,
  CONSTRAINT "children_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "children_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "parents" ("id")
);
CREATE TABLE "grandkids" (
  "id" TEXT NOT NULL,
  "child_id" TEXT,
  "v" TEXT,
  CONSTRAINT "grandkids_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "grandkids_child_id_fkey" FOREIGN KEY ("child_id") REFERENCES "children" ("id") ON DELETE CASCADE
);
CREATE TABLE "twofk" (
  "id" TEXT NOT NULL,
  "a_id" TEXT,
  "b_id" TEXT,
  CONSTRAINT "twofk_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "twofk_a_id_fkey" FOREIGN KEY ("a_id") REFERENCES "parents" ("id"),
  CONSTRAINT "twofk_b_id_fkey" FOREIGN KEY ("b_id") REFERENCES "parents" ("id")
);
CREATE TABLE "ident" (
  "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
  "v" TEXT
);
CREATE TABLE "wide" (
  "id" TEXT NOT NULL,
  ${wideColumns.slice(1).map((c) => `"${c.name}" TEXT`).join(',\n  ')},
  CONSTRAINT "wide_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "_policy_guard" ("ok" INTEGER NOT NULL, CONSTRAINT "policy_check" CHECK ("ok" = 1));
`;

export const P1 = '11111111-1111-4111-8111-111111111111';
export const P2 = '22222222-2222-4222-8222-222222222222';
export const C1 = 'c1c1c1c1-0000-4000-8000-000000000001';
export const C2 = 'c1c1c1c1-0000-4000-8000-000000000002';
export const C3 = 'c1c1c1c1-0000-4000-8000-000000000003';
