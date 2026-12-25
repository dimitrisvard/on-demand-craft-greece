// The supplier enquiry form (roadmap WP 9.5; service only).
//
//   supplier_apply         one enquiry of the website, checked by checkEnquiry(). Counts it, then stores the company as an
//                          applicant (production_partners, status 'applicant', never active) with its answers in
//                          supplier_applications. Nothing is stored or changed when the same e-mail address is already there,
//                          as a partner or as an applicant: `stored` is false then, and the visitor must not be told. A
//                          shared domain or website is no reason, since nobody has checked them: staff see it in the list
//                          (business/supplier-same.ts). `first_today`: no other enquiry arrived on this UTC day.
//   supplier_make_partner  the second decision of staff: an accepted enquiry becomes a partner with the values they
//                          confirmed. Only here does an applicant row change its status.
//   supplier_cleanup       deletes enquiries SUPPLIER_KEEP_MONTHS after the decision, or after they arrived when nobody
//                          decided, and the counters of the limits after two days. A partner stays; only his enquiry goes.
//
// Check and write are one batch each (one transaction).

import { newPartner, SUPPLIER_KEEP_MONTHS, type SupplierEnquiry } from '../../business/supplier-enquiry';
import { limits, refused, selectAll } from './phone';
import type { SqlStatement } from '../types';
import type { RpcSpec } from './registry';
import { addMonths, DAY_MS, isObject, nowText, RpcError, runBatch, textArg, timestampArg, uuidArg } from './util';

export const SUPPLIER_REFUSALS = ['visitor_limit', 'day_limit'] as const;
export type SupplierRefusal = (typeof SUPPLIER_REFUSALS)[number];

export const supplierApply: RpcSpec = {
  name: 'supplier_apply',
  args: {
    p_enquiry: { kind: 'json_object', required: true },
    /** Keyed hash of the visitor's network address and the day. */
    p_ip_key: { kind: 'text', required: true },
    p_limits: { kind: 'json_object', required: true },
  },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const visitor = textArg(args.p_ip_key) ?? '';
    const e = args.p_enquiry as unknown as SupplierEnquiry & { country_name: string };
    if (!/^[0-9a-f]{64}$/.test(visitor) || !isObject(args.p_enquiry) || ![e.company, e.contact, e.email, e.country_name, e.language].every((v) => typeof v === 'string' && v !== '')) {
      throw new RpcError('22023', 'supplier_apply: invalid argument');
    }
    const l = limits('supplier_apply', args.p_limits, ['per_visitor', 'per_day'] as const);
    const now = nowText(rc.now);
    const day = now.slice(0, 10);
    const attempt = rc.uuid();
    const partner = rc.uuid();
    const conditions: Array<[SupplierRefusal, SqlStatement]> = [
      ['visitor_limit', { sql: '(SELECT count(*) FROM "supplier_attempts" WHERE "day" = ? AND "ip_key" = ?) < ?', params: [day, visitor, l.per_visitor] }],
      ['day_limit', { sql: '(SELECT count(*) FROM "supplier_attempts" WHERE "day" = ?) < ?', params: [day, l.per_day] }],
    ];
    const [checks, counted, earlier, stored] = await runBatch(rc.driver, [
      selectAll(conditions),
      {
        sql: `INSERT INTO "supplier_attempts" ("id", "ip_key", "day", "created_at") SELECT ?, ?, ?, ? WHERE ${conditions.map(([, c]) => `(${c.sql})`).join(' AND ')} RETURNING "id"`,
        params: [attempt, visitor, day, now, ...conditions.flatMap(([, c]) => c.params)],
      },
      { sql: 'SELECT count(*) AS "n" FROM "supplier_applications" WHERE "created_at" >= ?', params: [day] },
      {
        sql: 'INSERT INTO "production_partners" ("id", "company_name", "contact_name", "email", "phone", "country", "active", "status", "created_at", "updated_at") '
          + 'SELECT ?, ?, ?, ?, ?, ?, 0, \'applicant\', ?, ? WHERE EXISTS (SELECT 1 FROM "supplier_attempts" WHERE "id" = ?) AND NOT EXISTS (SELECT 1 FROM "production_partners" WHERE lower(trim("email")) = ?) RETURNING "id"',
        params: [partner, e.company, e.contact, e.email, e.phone, e.country_name, now, now, attempt, e.email],
      },
      {
        sql: 'INSERT INTO "supplier_applications" ("id", "partner_id", "language", "website", "processes", "materials", "machine_sizes", "capacity", "certificates_claimed", "message", "created_at", "updated_at") '
          + 'SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM "production_partners" WHERE "id" = ?)',
        params: [rc.uuid(), partner, e.language, e.website, JSON.stringify(e.processes), JSON.stringify(e.materials), e.machine_sizes, e.capacity, e.certificates, e.message, now, now, partner],
      },
    ]);
    if (counted.rows.length === 0) return { ok: false, reason: refused(conditions, checks.rows[0]) };
    const isNew = stored.rows.length > 0;
    return { ok: true, stored: isNew, first_today: isNew && Number(earlier.rows[0]?.n) === 0 };
  },
};

export const supplierMakePartner: RpcSpec = {
  name: 'supplier_make_partner',
  args: { p_id: { kind: 'uuid', required: true }, p_partner: { kind: 'json_object', required: true }, p_by: { kind: 'uuid', required: true } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const id = uuidArg(args.p_id);
    const p = newPartner(args.p_partner);
    if (p === null) throw new RpcError('22023', 'supplier_make_partner: invalid argument');
    const now = nowText(rc.now);
    const row = '(SELECT "partner_id" FROM "supplier_applications" WHERE "id" = ? AND "state" = \'accepted\')';
    const twin = 'EXISTS (SELECT 1 FROM "production_partners" o WHERE lower(trim(o."email")) = ? AND o."status" = \'partner\')';
    const [checks, made] = await runBatch(rc.driver, [
      { sql: `SELECT ${row} AS "partner", ${twin} AS "twin"`, params: [id, p.email] },
      {
        sql: 'UPDATE "production_partners" SET "company_name" = ?, "contact_name" = ?, "email" = ?, "phone" = ?, "country" = ?, "specializations" = ?, "active" = ?, "status" = \'partner\', "updated_at" = ? '
          + `WHERE "id" = ${row} AND "status" = 'applicant' AND NOT ${twin} RETURNING "id"`,
        params: [p.company_name, p.contact_name, p.email, p.phone, p.country, JSON.stringify(p.specializations), p.active ? 1 : 0, now, id, p.email],
      },
      {
        sql: 'UPDATE "supplier_applications" SET "state" = \'partner\', "decided_at" = ?, "decided_by" = ?, "updated_at" = ? WHERE "id" = ? AND "state" = \'accepted\' '
          + 'AND EXISTS (SELECT 1 FROM "production_partners" p WHERE p."id" = "supplier_applications"."partner_id" AND p."status" = \'partner\')',
        params: [now, uuidArg(args.p_by), now, id],
      },
    ]);
    if (made.rows.length > 0) return { ok: true, partner_id: made.rows[0].id };
    return { ok: false, reason: checks.rows[0]?.partner == null ? 'not_accepted' : 'address_taken' };
  },
};

export const supplierCleanup: RpcSpec = {
  name: 'supplier_cleanup',
  args: { p_now: { kind: 'timestamptz', required: false } },
  result: 'json',
  callers: [],
  async run(args, rc) {
    const now = args.p_now === undefined ? nowText(rc.now) : timestampArg(args.p_now);
    if (now === null) throw new RpcError('22023', 'supplier_cleanup: invalid argument');
    const at = new Date(Date.parse(now));
    const due = nowText(addMonths(at, -SUPPLIER_KEEP_MONTHS));
    const [applicants, made] = await runBatch(rc.driver, [
      {
        sql: 'DELETE FROM "production_partners" WHERE "status" = \'applicant\' AND "id" IN (SELECT "partner_id" FROM "supplier_applications" WHERE coalesce("decided_at", "created_at") < ?)',
        params: [due],
      },
      { sql: 'DELETE FROM "supplier_applications" WHERE "state" = \'partner\' AND "decided_at" < ?', params: [due] },
      { sql: 'DELETE FROM "supplier_attempts" WHERE "created_at" < ?', params: [nowText(new Date(at.getTime() - 2 * DAY_MS))] },
    ]);
    return { enquiries_deleted: applicants.changes + made.changes };
  },
};
