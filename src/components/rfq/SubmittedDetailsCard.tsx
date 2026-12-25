import React, { useEffect, useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { isAssistantNote } from '../../../workers/shared/src/business/assistant-quote';
import { QUALITY_DOC_NAMES, qualityDocsOf } from '../../../workers/shared/src/business/quality-docs';

/* eslint-disable @typescript-eslint/no-explicit-any */

interface Props {
  rfq: any;
  customer: any | null;
  onCustomerUpdated?: () => void;
}

/** Field on the request -> field on the customer record. */
const FIELDS: Array<{ label: string; rfq: string; customer: string }> = [
  { label: 'Company', rfq: 'company_name', customer: 'company_name' },
  { label: 'VAT/Tax ID', rfq: 'vat_id', customer: 'vat_tax_id' },
  { label: 'First name', rfq: 'contact_first_name', customer: 'first_name' },
  { label: 'Last name', rfq: 'contact_last_name', customer: 'last_name' },
  { label: 'E-mail', rfq: 'contact_email', customer: 'email' },
  { label: 'Phone', rfq: 'contact_phone', customer: 'phone' },
  { label: 'Mobile', rfq: 'mobile', customer: 'mobile' },
  { label: 'Address', rfq: 'address', customer: 'address' },
  { label: 'City', rfq: 'city', customer: 'city' },
  { label: 'ZIP code', rfq: 'zip_code', customer: 'zip_code' },
  { label: 'Country', rfq: 'country', customer: 'country' },
];

const norm = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));

/** File names the form declared per part (parts_details[].original_values.files). */
function declaredFiles(parts: unknown): string[] {
  let list: unknown = parts;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { return []; }
  }
  if (!Array.isArray(list)) return [];
  return list.flatMap((p: any) => (Array.isArray(p?.original_values?.files) ? p.original_values.files.filter((f: unknown) => typeof f === 'string') : []));
}

/**
 * What the visitor submitted with this request, next to the linked customer record (rebuild Phase 1, item 7), and a
 * warning when files the visitor attached were never stored.
 */
const SubmittedDetailsCard: React.FC<Props> = ({ rfq, customer, onCustomerUpdated }) => {
  const { toast } = useToast();
  const [storedNames, setStoredNames] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (!rfq?.id) return;
    supabase.from('rfq_files').select('file_name').eq('rfq_id', rfq.id).then(({ data }) => {
      if (!cancelled) setStoredNames((data || []).map((r: any) => String(r.file_name)));
    });
    return () => { cancelled = true; };
  }, [rfq?.id]);

  const missing = useMemo(() => {
    if (storedNames === null) return [];
    const stored = new Set(storedNames);
    return declaredFiles(rfq?.parts_details).filter((f) => !stored.has(f));
  }, [rfq?.parts_details, storedNames]);

  const differences = customer
    ? FIELDS.filter((f) => norm(rfq?.[f.rfq]) !== '' && norm(rfq?.[f.rfq]) !== norm(customer[f.customer]))
    : [];

  const updateCustomer = async () => {
    if (!customer?.id) return;
    setSaving(true);
    const patch: Record<string, string> = {};
    for (const f of differences) patch[f.customer] = norm(rfq[f.rfq]) as string;
    const { error } = await supabase.from('customers').update(patch).eq('id', customer.id);
    setSaving(false);
    if (error) {
      toast({ title: 'Customer record not updated', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Customer record updated', description: `${differences.length} field(s) taken from this request.` });
    onCustomerUpdated?.();
  };

  if (!rfq) return null;
  return (
    <Card className="h-fit rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="text-[15px] font-bold text-mh-graphite">Submitted with this request</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pt-3">
        {missing.length > 0 && (
          <div className="rounded-lg border border-red-200 border-l-4 border-l-[#B91C1C] bg-[#FEF2F2] p-3 text-sm" role="alert">
            <p className="font-semibold text-[#B91C1C]">Files not received</p>
            <p className="text-mh-graphite">The visitor attached {missing.join(', ')}, but {missing.length === 1 ? 'it was' : 'they were'} not stored. Ask the customer to send {missing.length === 1 ? 'it' : 'them'} again.</p>
          </div>
        )}
        {/* Roadmap WP 9.2. Plain text on purpose: a link in it is never a link to click. */}
        {isAssistantNote(rfq.description) && (
          <div className="rounded-lg border border-mh-rule border-l-4 border-l-[#B45309] bg-[#FFFBEB] p-3 text-sm" role="note">
            <p className="font-semibold text-[#92400E]">From an AI assistant: read it before you answer. Nothing was sent to the address.</p>
            <p className="mt-1 whitespace-pre-line text-mh-graphite [overflow-wrap:anywhere]">{rfq.description}</p>
          </div>
        )}
        <dl className="divide-y divide-mh-rule">
          {qualityDocsOf(rfq.quality_docs).length > 0 && (
            <div className="py-2 grid grid-cols-3 gap-2 text-sm">
              <dt className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">Quality documents</dt>
              <dd className="col-span-2 font-semibold text-mh-graphite [overflow-wrap:anywhere]">
                {qualityDocsOf(rfq.quality_docs).map((k) => <span key={k} className="block">{QUALITY_DOC_NAMES[k]}</span>)}
              </dd>
            </div>
          )}
          {FIELDS.map((f) => {
            const value = norm(rfq[f.rfq]);
            const differs = differences.some((d) => d.rfq === f.rfq);
            return (
              <div key={f.rfq} className="py-2 grid grid-cols-3 gap-2 text-sm">
                <dt className="text-[12px] font-bold uppercase tracking-[0.05em] text-mh-muted">{f.label}</dt>
                <dd className={`col-span-2 [overflow-wrap:anywhere] ${differs ? 'font-semibold text-[#92400E]' : 'text-mh-graphite'}`}>
                  {value || <span className="text-slate-500">not given</span>}
                  {differs && <span className="block text-xs font-normal text-mh-muted">Customer record: {norm(customer?.[f.customer]) || 'empty'}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
        {customer && differences.length > 0 && (
          <Button type="button" variant="outline" size="sm" disabled={saving} onClick={updateCustomer}>
            Update customer record with these {differences.length} value(s)
          </Button>
        )}
      </CardContent>
    </Card>
  );
};

export default SubmittedDetailsCard;
