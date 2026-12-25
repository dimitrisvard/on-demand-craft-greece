// Quality documents a customer can ask for (flag quote.quality_docs, roadmap WP 4.5).
// Pure: the quote form, the RPCs, the calculator, the partner's page and the dashboard load this file.
//
// Rules
//   - Which documents exist is the owner's word (decision D-9): value.documents of the flag lists the kinds he confirmed.
//     Every other kind is unknown to the form and to the server, and nothing here says that one can be supplied.
//   - Asked for: rfqs.quality_docs, written by create_public_rfq only, with confirmed kinds only.
//   - On a quote a document is an ordinary line after the parts: one per kind, quantity 1 for the whole order, marked
//     PricingLine.document. Totals, rounding, the minimum order value and the choices are those of every line
//     (quote-options.ts). Its price is typed by a person or comes from the pricing rule document_<kind>; without either
//     the line is open and the quote cannot go out. It is fixed: a customer who does not want it asks for a change.
//   - On the request and the order it is a part marked original_values.source = 'quality_document'. Nothing is made for it,
//     so whoever counts or copies parts leaves it out (isAddedPart).
//   - Only the quote sets that mark (and the one of the minimum order surcharge): it hides a part from pricing and production.
//     create_public_rfq and create_email_rfq take it off the parts they are sent (withoutAddedMark); the column guard of
//     rfqs.parts_details refuses it from customers and partners (carriesAddedMark).
//   - Wording for customers and partners: the material document is the material supplier's own. No text says "certificate",
//     names a standard or a document type, or reads as a certification of Microns Hub (FACTS F-19); a test holds every
//     text against the claim filter. The names below are for staff.

import { isSurcharge, SURCHARGE_SOURCE } from './quote-options';

export const QUALITY_DOCS_FLAG = 'quote.quality_docs' as const;

/** Every document the code knows, in the order it is shown. */
export const QUALITY_DOCS = ['dimensional_report', 'material_certificate', 'certificate_of_conformance', 'first_article_inspection'] as const;
export type QualityDoc = (typeof QUALITY_DOCS)[number];

/** Names for staff; customers read their own language (quote-pdf-messages.ts, the locale files). */
export const QUALITY_DOC_NAMES: Readonly<Record<QualityDoc, string>> = Object.freeze({
  dimensional_report: 'Dimensional report with photos',
  material_certificate: "Material supplier's certificate",
  certificate_of_conformance: 'Declaration that the parts match the order',
  first_article_inspection: 'First-part inspection report',
});

/** The names a stored part and an order item carry: English like every stored name, and safe to show to anybody. */
export const QUALITY_DOC_PART_NAMES: Readonly<Record<QualityDoc, string>> = Object.freeze({
  dimensional_report: 'Dimensional report with photos',
  material_certificate: 'Material document from the material supplier',
  certificate_of_conformance: 'Declaration that the parts match the order',
  first_article_inspection: 'First-part inspection report',
});
export const QUALITY_DOC_SCOPE = 'For the whole order';

/** The document an order item with this stored name is, or null: an item keeps its name only. */
export function docOfName(name: unknown): QualityDoc | null {
  return QUALITY_DOCS.find((k) => QUALITY_DOC_PART_NAMES[k] === name) ?? null;
}

export function isQualityDoc(x: unknown): x is QualityDoc {
  return typeof x === 'string' && (QUALITY_DOCS as readonly string[]).includes(x);
}

/** The known kinds in a list, each once, in the order they are shown; anything else is dropped. */
export function qualityDocsOf(x: unknown): QualityDoc[] {
  return Array.isArray(x) ? QUALITY_DOCS.filter((k) => x.includes(k)) : [];
}

/** The kinds the owner confirmed: the flag's value.documents. */
export function confirmedDocs(value: unknown): QualityDoc[] {
  return qualityDocsOf((value as { documents?: unknown } | null | undefined)?.documents);
}

/** What was asked for, as far as the owner confirmed it. */
export function requestedDocs(asked: unknown, confirmed: readonly QualityDoc[]): QualityDoc[] {
  return qualityDocsOf(asked).filter((k) => confirmed.includes(k));
}

/** Pricing rule with the price of a document. */
export function docRuleKey(kind: QualityDoc): `document_${QualityDoc}` {
  return `document_${kind}`;
}

// ----- on a quote -----

/** A document staff put on the quote; unit_price null = the price of the rule, else open. */
export interface DocumentEdit {
  kind: QualityDoc;
  unit_price: number | null;
}

/** The full list of documents of a quote, each at most once. */
export function isDocumentEdits(x: unknown, priceMax: number): x is DocumentEdit[] {
  return (
    Array.isArray(x) &&
    x.every((d) => typeof d === 'object' && d !== null && Object.keys(d).length === 2 && isQualityDoc(d.kind) && (d.unit_price === null || (typeof d.unit_price === 'number' && Number.isFinite(d.unit_price) && d.unit_price >= 0 && d.unit_price <= priceMax))) &&
    new Set(x.map((d) => (d as DocumentEdit).kind)).size === x.length
  );
}

/** Part id of a document: one per kind, so a request never carries the same document twice. */
export function docPartId(kind: QualityDoc): string {
  return `quality-document-${kind}`;
}

// ----- on the request and the order -----

export const QUALITY_DOC_SOURCE = 'quality_document';

type Part = Record<string, unknown>;

/** The document a part of a request or an item of an order stands for, or null. */
export function docOfPart(p: Part | null | undefined): QualityDoc | null {
  const ov = (p?.original_values as Part | null | undefined) ?? {};
  return ov['source'] === QUALITY_DOC_SOURCE && isQualityDoc(ov['document']) ? ov['document'] : null;
}

/** True for a part the quote added (a document, the minimum order surcharge): the customer never sent it. */
export function isAddedPart(p: Part): boolean {
  return isSurcharge(p) || docOfPart(p) !== null;
}

/** True for a part that says the quote added it, whether or not the document it names is known. */
export function carriesAddedMark(p: Part): boolean {
  const source = (p.original_values as Part | null | undefined)?.['source'];
  return source === QUALITY_DOC_SOURCE || source === SURCHARGE_SOURCE;
}

/** The part as an ordinary one: without the mark, everything else kept. */
export function withoutAddedMark(p: Part): Part {
  if (!carriesAddedMark(p)) return p;
  const { source: _source, document: _document, ...values } = p.original_values as Part;
  return { ...p, original_values: values };
}

/** The part of a document, in the fields the portal, the PDF and the order read. */
export function documentPart(kind: QualityDoc, unitPrice: number, lineTotal: number): Part {
  return { id: docPartId(kind), product_name: QUALITY_DOC_PART_NAMES[kind], description: QUALITY_DOC_SCOPE, quantity: 1, unit_price: unitPrice, total_price: lineTotal, original_values: { source: QUALITY_DOC_SOURCE, document: kind } };
}
