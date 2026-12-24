// The details of an acceptance (roadmap WP 2.1): what quote_accept takes as p_details, and what the portal already
// knows of them. The server checks them again (workers/shared/src/data/rpc/quote-accept.ts).
import { countries } from '@/components/quote-form/countries';

export interface AcceptAddress { address: string; city: string; zip_code: string; country: string }
export interface AcceptDetails { company_name: string; vat_id: string; billing: AcceptAddress; delivery?: AcceptAddress }

type Row = Readonly<Record<string, unknown>> | null | undefined;

const text = (row: Row, key: string): string => {
  const v = row?.[key];
  // Portal requests of customers without a profile carry these stand-ins.
  return typeof v === 'string' && v !== 'N/A' && v !== '00000' ? v.trim() : '';
};

function countryName(v: string): string {
  return countries.find((c) => c.name === v || c.code === v)?.name ?? '';
}

function addressOf(row: Row, street: string): AcceptAddress {
  return { address: text(row, street), city: text(row, 'city'), zip_code: text(row, 'zip_code'), country: countryName(text(row, 'country')) };
}

const filled = (a: AcceptAddress): boolean => [a.address, a.city, a.zip_code, a.country].every((v) => v.trim() !== '');

export function detailsComplete(d: AcceptDetails): boolean {
  return d.company_name.trim() !== '' && d.vat_id.replace(/[^A-Za-z0-9]/g, '').length >= 4 && filled(d.billing) && (!d.delivery || filled(d.delivery));
}

/**
 * What the customer record and the request already hold. A request sent with an address only has that address as its
 * company name (withCompanyFallback); that is not a company. A complete, different address of the request is the
 * delivery address.
 */
export function knownDetails(customer: Row, rfq: Row): AcceptDetails {
  const company = [text(customer, 'company_name'), text(rfq, 'company_name')].find((v) => v && !v.includes('@')) ?? '';
  const own = addressOf(customer, 'street_address');
  const asked = addressOf(rfq, 'address');
  const billing = own.address ? own : asked.address ? asked : { ...own, country: own.country || asked.country };
  const different = own.address !== '' && filled(asked) && JSON.stringify(asked) !== JSON.stringify(own);
  return { company_name: company, vat_id: text(customer, 'vat_tax_id') || text(rfq, 'vat_id'), billing, ...(different ? { delivery: asked } : {}) };
}
