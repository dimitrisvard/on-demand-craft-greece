// Portal quote page (/customer/quotes/:id; rebuild Phase 5, mockup PortalQuote). Shows the request's parts, the price
// when one exists, the VAT line by the customer's country and VAT ID, the e-mailed offer's dates (my_quote_offer),
// and "Accept quote" only for a priced quote that has not expired (portalQuote.canAccept). Accepting and declining
// run on the server (quote_accept, quote_decline). A quote with choices (roadmap WP 2.4) lets the customer pick quantity and
// speed per part first; parts and totals follow the picks. While quote.no_account is on, accepting asks for company, VAT
// number and addresses first (AcceptDetailsForm); a purchase order and the check of the VAT number (roadmap WP 8.2) are in
// PurchaseStep. Parts can be changed only before anything is priced.
import PictureThumb, { firstPicture } from '@/components/rfq/PictureThumb';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Box, Copy, Download, FileText, Mail, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { Breadcrumbs } from '@/design/components/Breadcrumbs';
import { StatusPill } from '@/components/customer-portal/StatusPill';
import { CONTACT } from '@/design/facts';
import { PortalHelp } from '@/components/customer-portal/CustomerPortalLayout';
import '@/components/customer-portal/portal.css';
import { AcceptDetailsForm } from '@/components/customer-portal/AcceptDetailsForm';
import { usePurchaseStep } from '@/components/customer-portal/PurchaseStep';
import { ShareQuote } from '@/components/customer-portal/ShareQuote';
import { ChoicePicker } from '@/components/customer-portal/ChoicePicker';
import { knownDetails, type AcceptDetails } from '@/components/customer-portal/acceptDetails';
import { useSiteFlag } from '@/lib/siteFlags';
import { qualityDocLabel } from '@/lib/qualityDocLabels';
import { isAddedPart } from '../../../workers/shared/src/business/quality-docs';
import { openPartFile } from '@/components/customer-portal/areaApi';
import { finishLabel, gradeLabel, materialLabel, processLabel, toleranceLabel, type Translate } from '@/components/quote-form/quoteOptions';
import { britishMetal, materialText } from '../../../workers/shared/src/business/part-text';
import { acceptQuote, declineQuote, fetchOwnCustomer, fetchQuoteOffer } from '@/components/customer-portal/portalApi';
import {
  STATUS_TONE, canAccept, canEditParts, customerFiles, formatDay, formatMoney, isOfferExpired, partDocument, partsOf, portalStatusOf, quoteTotals, requestName,
  statusLabel, totalPieces, vatLabel, type PortalPart, type PortalRfq, type QuoteOffer,
  pickedLines, portalErrorText, withPicks, type Picks,
} from '@/components/customer-portal/portalQuote';

const ThreeDViewerModal = lazy(() => import('@/components/ThreeDViewerModal'));

interface RfqFile {
  id: string;
  part_id?: string | null;
  file_name: string;
  file_path: string;
  file_type: string;
}

interface ParsedSpecs { process?: string; material?: string; treatment?: string; tolerance?: string; thickness?: string }

/** Specs of a part in the reader's language from its original form values, else from the "Label: value" lines of its description. */
function specsOf(part: PortalPart, t: Translate): ParsedSpecs {
  const specs: ParsedSpecs = {};
  const ov = part.original_values;
  if (ov && typeof ov === 'object') {
    const s = (k: string) => (typeof ov[k] === 'string' && ov[k] ? String(ov[k]) : undefined);
    // A code of the form has a name in every language; anything else (a mail, a part typed in by staff) stays as stored.
    const named = (key: string, labelKey: string, name: (code: string) => string): string | undefined => {
      const code = s(key);
      const own = code ? name(code) : undefined;
      return own && own !== code ? own : s(labelKey) ?? code;
    };
    const family = s('material') ?? '';
    specs.process = named('process', 'processLabel', (v) => processLabel(t, v));
    specs.material = materialText(named('material', 'materialLabel', (v) => materialLabel(t, v)), named('materialSubtype', 'materialSubtypeLabel', (v) => gradeLabel(t, family, v)), s('materialSubtype')) || undefined;
    specs.treatment = s('surfaceTreatment') === 'other' ? s('surfaceTreatmentLabel') : named('surfaceTreatment', 'surfaceTreatmentLabel', (v) => finishLabel(t, v));
    specs.tolerance = named('tolerance', 'toleranceLabel', (v) => toleranceLabel(t, v));
    specs.thickness = s('thickness');
    if (s('surfaceTreatment') === 'none' || specs.treatment === 'none') specs.treatment = undefined;
    return specs;
  }
  for (const line of String(part.description ?? '').split('\n')) {
    const at = line.indexOf(':');
    if (at < 0) continue;
    const key = line.slice(0, at).trim().toLowerCase();
    const value = line.slice(at + 1).trim();
    if (!value) continue;
    if (key === 'process' || key === 'manufacturing process') specs.process = value;
    else if (key === 'material') specs.material = britishMetal(value);
    else if (key === 'surface treatment' || key === 'treatment' || key === 'finishing') specs.treatment = value;
    else if (key === 'tolerance' || key === 'tolerances') specs.tolerance = value;
    else if (key === 'thickness') specs.thickness = value.replace(/\s*mm\s*$/i, '');
  }
  return specs;
}

const is3D = (name: string) => /\.(step|stp|stl|obj|glb|gltf)$/i.test(name);

export default function QuoteDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { t, i18n } = useTranslation();
  const lang = i18n.language || 'en';
  const tr = t as unknown as Translate;
  const [rfq, setRfq] = useState<PortalRfq | null>(null);
  const [files, setFiles] = useState<RfqFile[]>([]);
  const [offer, setOffer] = useState<QuoteOffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [picks, setPicks] = useState<Picks>({});
  const [confirmDecline, setConfirmDecline] = useState(false);
  const askDetails = useSiteFlag('quote.no_account').on;
  const [known, setKnown] = useState<AcceptDetails | null>(null);
  const purchase = usePurchaseStep(rfq);
  const [viewer, setViewer] = useState<{ url: string; type: string; name: string } | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setLoading(true);
      const [rfqRes, filesRes, offerRow] = await Promise.all([
        supabase.from('rfqs').select('*').eq('id', id).single(),
        supabase.from('rfq_files').select('*').eq('rfq_id', id),
        fetchQuoteOffer(id),
      ]);
      if (rfqRes.error) throw rfqRes.error;
      setRfq(rfqRes.data as unknown as PortalRfq);
      setFiles(((filesRes.data as unknown as RfqFile[]) || []));
      setOffer(offerRow);
    } catch {
      setRfq(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!askDetails || !rfq) return undefined;
    let open = true;
    const row = rfq as unknown as Record<string, unknown>;
    void fetchOwnCustomer(rfq.customer_id).catch(() => null).then((customer) => { if (open) setKnown(knownDetails(customer, row)); });
    return () => { open = false; };
  }, [askDetails, rfq]);

  if (loading) {
    return <p className="mh-muted" role="status">{t('mh_portal_loading', 'Loading')}</p>;
  }

  if (!rfq) {
    return (
      <div className="rounded-[10px] bg-white border border-mh-rule p-6 md:p-8">
        <h1 className="mh-h3">{t('mh_portal_quote_not_found', 'We could not find this request')}</h1>
        <p className="mt-2 mh-muted">{t('mh_portal_quote_not_found_body', 'It may have been removed, or it belongs to another account.')}</p>
        <Link to="/customer/projects" className="mh-btn mh-btn-outline mh-btn-sm mt-4">{t('mh_portal_back_projects', 'Back to your projects')}</Link>
      </div>
    );
  }

  const status = portalStatusOf(rfq, offer);
  const acceptable = canAccept(rfq, offer);
  const editable = canEditParts(rfq);
  const options = acceptable ? offer?.options : undefined;
  const picked = options ? pickedLines(options, picks) : [];
  const chosen = options ? withPicks(rfq, options, picks) : null;
  const shown = chosen?.rfq ?? rfq;
  const parts = partsOf(shown);
  const ownFiles = customerFiles(files, parts);
  const totals = quoteTotals(shown);
  // A price is shown once one exists on a quoted request, also after it was accepted, declined or expired.
  const priced = totals.subtotal > 0 && (status === 'quote_ready' || status === 'expired' || status === 'accepted' || status === 'declined');
  const currency = rfq.currency || 'EUR';
  const money = (n: number) => formatMoney(n, currency, lang);
  const name = requestName(rfq);
  const quoted = rfq.status === 'sent' || rfq.status === 'approved' || rfq.status === 'rejected';
  const changeMail = `mailto:${CONTACT.email}?subject=${encodeURIComponent(t('mh_portal_change_subject', 'Change to {{name}}', { name }))}`;

  const writeParts = async (next: PortalPart[], done: string) => {
    try {
      setBusy(true);
      const { error } = await supabase.from('rfqs').update({ parts_details: next.filter((p) => !isAddedPart(p as PortalPart & Record<string, unknown>)) as never }).eq('id', rfq.id);
      if (error) throw error;
      toast({ title: done });
      await load();
    } catch (err) {
      toast({ title: t('mh_portal_save_failed', 'Could not save the change'), description: portalErrorText(err, t), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const view3D = async (partFiles: RfqFile[]) => {
    const f = partFiles.find((x) => is3D(x.file_name));
    if (!f) return;
    const url = await getSignedUrl(f.file_path);
    setViewer({ url: url || f.file_path, type: f.file_type, name: f.file_name });
  };

  const openFile = async (f: RfqFile) => {
    if (!(await openPartFile(f.file_path))) toast({ title: t('mh_area_file_failed', 'This file could not be opened. It may no longer be stored.'), variant: 'destructive' });
  };

  const onAccept = async (details?: AcceptDetails) => {
    try {
      setBusy(true);
      const ready = await purchase.prepare(details);
      if (!ready) return;
      const choice = options && offer ? { quote_version: offer.quote_version, lines: picked } : undefined;
      const r = await acceptQuote(rfq.id, { details, choice, terms: ready.terms });
      toast({
        title: t('mh_portal_accepted_title', 'Quote accepted'),
        description: r.poNumber ? t('mh_portal_accepted_body_po', 'Your order {{po}} has been created.', { po: r.poNumber }) : t('mh_portal_accepted_body', 'Your order has been created.'),
      });
      navigate('/customer/projects?tab=orders');
    } catch (err) {
      toast({ title: t('mh_portal_accept_failed', 'The quote could not be accepted'), description: portalErrorText(err, t), variant: 'destructive' });
      await load();
    } finally {
      setBusy(false);
    }
  };

  const onDecline = async () => {
    try {
      setBusy(true);
      await declineQuote(rfq.id);
      toast({ title: t('mh_portal_declined_title', 'Quote declined') });
      setConfirmDecline(false);
      await load();
    } catch (err) {
      toast({ title: t('mh_portal_decline_failed', 'The quote could not be declined'), description: portalErrorText(err, t), variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const partHead = (part: PortalPart, index: number) => {
    const specs = specsOf(part, tr);
    const partFiles = files.filter((f) => part.id && f.part_id === part.id);
    const has3D = partFiles.some((f) => is3D(f.file_name));
    const doc = partDocument(part);
    const label = doc ? qualityDocLabel(t, doc) : part.product_name || t('mh_portal_part_n', 'Part {{n}}', { n: index + 1 });
    return (
      <div className="flex gap-3">
        <span className="w-10 h-10 shrink-0 rounded-[10px] bg-mh-tint text-mh-teal flex items-center justify-center" aria-hidden="true"><PictureThumb file={has3D ? undefined : firstPicture(partFiles)} className="h-10 w-10 rounded-[10px] object-cover" fallback={doc ? <FileText className="w-5 h-5" /> : <Box className="w-5 h-5" />} /></span>
        <div className="min-w-0">
          <p className={`m-0 font-semibold [overflow-wrap:anywhere] ${doc ? 'text-[15px]' : 'font-mono text-[14px]'}`}>{label}</p>
          {(specs.process || specs.thickness) && (
            <p className="m-0 mh-small mh-muted">
              {[specs.process, specs.thickness ? t('mh_portal_thickness', '{{mm}} mm sheet', { mm: specs.thickness }) : null].filter(Boolean).join(', ')}
            </p>
          )}
          <div className="flex flex-wrap gap-x-4 mt-1">
            {has3D && (
              <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer mh-small min-h-[32px]" onClick={() => void view3D(partFiles)}>
                {t('mh_portal_view_3d', 'View 3D model')}<span className="sr-only">: {label}</span>
              </button>
            )}
            {editable && (
              <>
                <Link to={`/customer/quotes/${rfq.id}/parts/${index}`} className="mh-link mh-small inline-flex items-center gap-1 min-h-[32px]">
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />{t('mh_portal_edit_specs', 'Edit specs')}<span className="sr-only">: {label}</span>
                </Link>
                <button type="button" disabled={busy} className="mh-link bg-transparent border-0 p-0 cursor-pointer mh-small inline-flex items-center gap-1 min-h-[32px]"
                  onClick={() => void writeParts([...parts, { ...part }], t('mh_portal_part_copied', 'Part copied'))}>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />{t('mh_portal_copy_part', 'Copy')}<span className="sr-only">: {label}</span>
                </button>
                <button type="button" disabled={busy} className="mh-link bg-transparent border-0 p-0 cursor-pointer mh-small inline-flex items-center gap-1 min-h-[32px]"
                  onClick={() => void writeParts(parts.filter((_, i) => i !== index), t('mh_portal_part_removed', 'Part removed'))}>
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />{t('mh_portal_remove_part', 'Remove')}<span className="sr-only">: {label}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const partMaterial = (part: PortalPart) => {
    if (partDocument(part)) return <p className="m-0 mh-muted">{t('mh_qdoc_scope', 'For the whole order')}</p>;
    const specs = specsOf(part, tr);
    return (
      <>
        <p className="m-0">{specs.material || t('mh_portal_not_set', 'Not set')}</p>
        {specs.treatment && <p className="m-0 mh-small mh-muted">{specs.treatment}</p>}
        {specs.tolerance && <p className="m-0 mh-small mh-muted">{t('mh_portal_tolerance', 'Tolerance: {{value}}', { value: specs.tolerance })}</p>}
      </>
    );
  };

  const statusNote = (() => {
    switch (status) {
      case 'received': return t('mh_portal_note_received', 'We have received your request. An engineer will review it and prepare your quote.');
      case 'reviewing': return t('mh_portal_note_reviewing', 'An engineer is reviewing your request. You can accept the quote here as soon as it has a price.');
      case 'expired': return t('mh_portal_note_expired', 'This quote expired on {{date}}. Ask us for an updated quote.', { date: formatDay(offer?.valid_until, lang) });
      case 'accepted': return t('mh_portal_note_accepted', 'You accepted this quote. You can follow the order under Orders.');
      case 'declined': return t('mh_portal_note_declined', 'You declined this quote. Write to us if you want a new one.');
      default: return null;
    }
  })();

  return (
    <div>
      <Breadcrumbs
        label={t('mh_portal_breadcrumb', 'Breadcrumb')}
        items={[{ label: t('mh_portal_nav_projects', 'Projects'), to: '/customer/projects' }, { label: name }]}
      />

      <div className="mt-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <h1 className="mh-h1 !text-[clamp(28px,3.2vw,38px)]">
              {quoted ? t('mh_portal_quote_heading', 'Quote for {{name}}', { name }) : t('mh_portal_request_heading', 'Request {{name}}', { name })}
            </h1>
            <StatusPill tone={STATUS_TONE[status]}>{statusLabel(status, t)}</StatusPill>
          </div>
          {offer ? (
            <p className="mt-2 mh-muted">
              {t('mh_portal_offer_dates', 'Quote of {{offered}}. Valid until {{valid}}.', { offered: formatDay(offer.offer_date, lang), valid: formatDay(offer.valid_until, lang) })}
              {offer.pdf_emailed && offer.sent_at && (
                <> {t('mh_portal_offer_pdf', 'The quote PDF was e-mailed to you on {{date}}.', { date: formatDay(offer.sent_at, lang) })}</>
              )}
            </p>
          ) : rfq.created_at ? (
            <p className="mt-2 mh-muted">{t('mh_portal_sent_on', 'Sent on {{date}}', { date: formatDay(rfq.created_at, lang) })}</p>
          ) : null}
        </div>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px] items-start">
        <div className="min-w-0 space-y-6">
          {options && (
            <ChoicePicker
              lines={options.lines}
              nameOf={(l) => parts.find((p) => p.id === l.part_id)?.product_name || t('mh_portal_part_n', 'Part {{n}}', { n: l.line_no })}
              picked={Object.fromEntries(picked.map((l) => [l.line_no, l]))}
              onPick={(lineNo, pick) => setPicks((p) => ({ ...p, [lineNo]: pick }))}
              money={money}
              disabled={busy}
            />
          )}
          <section aria-labelledby="mh-portal-parts" className="overflow-hidden rounded-[10px] bg-white border border-mh-rule">
            <h2 id="mh-portal-parts" className="sr-only">{t('mh_portal_parts_heading', 'Parts')}</h2>
            {parts.length === 0 ? (
              <p className="m-0 p-6 mh-muted">{t('mh_portal_no_parts', 'This request has no parts listed. Your files are with the engineer.')}</p>
            ) : (
              <>
                <div className="hidden md:block">
                  <table className="mh-portal-table w-full border-collapse">
                    <thead>
                      <tr>
                        <th scope="col">{t('mh_portal_col_part', 'Part')}</th>
                        <th scope="col">{t('mh_portal_col_material', 'Material and finish')}</th>
                        <th scope="col" className="mh-num">{t('mh_portal_col_qty', 'Qty')}</th>
                        {priced && <th scope="col" className="mh-num">{t('mh_portal_col_unit', 'Unit price')}</th>}
                        {priced && <th scope="col" className="mh-num">{t('mh_portal_col_total', 'Total')}</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {parts.map((part, index) => (
                        <tr key={`${part.id ?? 'part'}-${index}`}>
                          <td>{partHead(part, index)}</td>
                          <td>{partMaterial(part)}</td>
                          <td className="mh-num">{part.quantity ?? 0}</td>
                          {priced && <td className="mh-num">{money(Number(part.unit_price) || 0)}</td>}
                          {priced && <td className="mh-num">{money(Number(part.total_price) || 0)}</td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Below 768px every part is a block: no table to scroll sideways. */}
                <ul className="md:hidden list-none m-0 p-0">
                  {parts.map((part, index) => (
                    <li key={`${part.id ?? 'part'}-${index}`} className="p-4 border-b border-mh-rule">
                      {partHead(part, index)}
                      <div className="mt-2 pl-[52px]">{partMaterial(part)}</div>
                      <p className="m-0 mt-2 pl-[52px] font-mono text-[14px] text-mh-graphite">
                        {priced
                          ? t('mh_portal_line_priced', '{{qty}} × {{unit}} = {{total}}', { qty: part.quantity ?? 0, unit: money(Number(part.unit_price) || 0), total: money(Number(part.total_price) || 0) })
                          : t('mh_portal_line_qty', 'Quantity: {{qty}}', { qty: part.quantity ?? 0 })}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {priced ? (
              <dl className="m-0 text-[15px] bg-mh-paper">
                <div className="flex justify-between gap-4 px-4 py-3 border-b border-mh-rule"><dt className="font-semibold">{t('mh_portal_subtotal', 'Subtotal')}</dt><dd className="m-0 font-mono text-[14px]">{money(totals.subtotal)}</dd></div>
                {totals.delivery !== null && (
                  <div className="flex justify-between gap-4 px-4 py-3 border-b border-mh-rule"><dt className="font-semibold">{t('mh_portal_delivery', 'Delivery')}</dt><dd className="m-0 font-mono text-[14px]">{money(totals.delivery)}</dd></div>
                )}
                <div className="flex justify-between gap-4 px-4 py-3 border-b border-mh-rule">
                  <dt className="font-semibold">{vatLabel(totals.vat, t)}</dt>
                  <dd className="m-0 font-mono text-[14px]">{totals.vatAmount !== null ? money(totals.vatAmount) : ''}</dd>
                </div>
                <div className="flex justify-between gap-4 px-4 py-3.5 bg-white">
                  <dt className="font-bold">{totals.gross !== null ? t('mh_portal_total', 'Total') : t('mh_portal_total_net', 'Total excl. VAT')}</dt>
                  <dd className="m-0 font-mono font-semibold text-[16px] text-mh-graphite">{money(totals.gross ?? totals.net)}</dd>
                </div>
              </dl>
            ) : (
              <p className="m-0 px-4 py-3 border-t border-mh-rule mh-small">
                <span className="font-semibold">{t('mh_portal_price', 'Price')}:</span> {t('mh_portal_price_after_review', 'after engineer review')}
                {totalPieces(rfq) > 0 && <span className="mh-muted">, {t('mh_portal_pieces', { count: totalPieces(rfq), defaultValue_one: '{{count}} piece', defaultValue_other: '{{count}} pieces' })}</span>}
              </p>
            )}
          </section>

          {ownFiles.length > 0 && (
            <section aria-labelledby="mh-portal-files" className="rounded-[10px] bg-white border border-mh-rule p-5 md:p-6">
              <h2 id="mh-portal-files" className="m-0 font-bold text-[17px] text-mh-graphite">{t('mh_area_files', 'Files')}</h2>
              <ul className="list-none m-0 mt-2 p-0">
                {ownFiles.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer inline-flex items-center gap-1.5 min-h-[44px] text-left [overflow-wrap:anywhere]" onClick={() => void openFile(f)}>
                      <Download className="w-4 h-4 shrink-0" aria-hidden="true" />{f.file_name}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {status === 'quote_ready' && <ShareQuote rfqId={rfq.id} />}

          {!editable && (status === 'quote_ready' || status === 'reviewing') && (
            <section className="rounded-[10px] bg-white border border-mh-rule p-5 md:p-6" aria-labelledby="mh-portal-change">
              <h2 id="mh-portal-change" className="m-0 font-bold text-[17px] text-mh-graphite">{t('mh_portal_change_title', 'Something to change?')}</h2>
              <p className="m-0 mt-1 mh-muted">{t('mh_portal_change_body', 'Your request is with the engineer, so the parts are locked. Tell us what to change and we update the quote.')}</p>
              <a href={changeMail} className="mh-btn mh-btn-outline mh-btn-sm mt-4"><Mail className="w-4 h-4" aria-hidden="true" />{t('mh_portal_request_change', 'Request a change')}</a>
            </section>
          )}
        </div>

        <aside className="rounded-[10px] bg-white border border-mh-rule p-5 md:p-6 lg:sticky lg:top-[92px]" aria-labelledby="mh-portal-side">
          {acceptable ? (
            <>
              <h2 id="mh-portal-side" className="m-0 font-bold text-[18px] tracking-[-0.01em] text-mh-graphite">{t('mh_portal_accept_title', 'Accept and order')}</h2>
              <dl className="m-0 mt-4 text-[15px]">
                <div className="flex justify-between gap-4 py-3 border-t border-mh-rule"><dt>{t('mh_portal_total_net', 'Total excl. VAT')}</dt><dd className="m-0 font-mono font-semibold text-mh-graphite">{money(totals.net)}</dd></div>
                {chosen?.days != null && <div className="flex justify-between gap-4 py-3 border-t border-mh-rule"><dt>{t('mh_portal_delivery_time', 'Delivery time')}</dt><dd className="m-0 text-right">{t('mh_portal_working_days', 'working days: {{days}}', { days: chosen.days })}</dd></div>}
                {offer && <div className="flex justify-between gap-4 py-3 border-t border-mh-rule"><dt>{t('mh_portal_valid_until', 'Valid until')}</dt><dd className="m-0 text-right font-mono text-[14px]">{formatDay(offer.valid_until, lang)}</dd></div>}
                <div className="flex justify-between gap-4 py-3 border-t border-mh-rule"><dt>{t('mh_portal_vat', 'VAT')}</dt><dd className="m-0 text-right">{totals.vat.kind === 'on_invoice' ? t('mh_portal_vat_invoice_short', 'on the invoice') : totals.vatAmount !== null ? money(totals.vatAmount) : ''}</dd></div>
              </dl>
              {askDetails ? (
                known && <AcceptDetailsForm key={rfq.id} initial={known} busy={busy || purchase.busy || isOfferExpired(offer)} onSubmit={(details) => void onAccept(details)}>{purchase.view}</AcceptDetailsForm>
              ) : (
              <>
              {purchase.view}
              <button type="button" className="mh-btn mh-btn-action w-full mt-4" disabled={busy || purchase.busy || isOfferExpired(offer)} onClick={() => void onAccept()}>
                {t('mh_portal_accept', 'Accept quote and order')}
              </button>
              </>
              )}
              <p className="m-0 mt-3 mh-small mh-muted">{t('mh_portal_accept_note', 'We check the price again on our side when you accept, then your order appears under Orders.')}</p>
              <div className="mt-4 pt-4 border-t border-mh-rule">
                {confirmDecline ? (
                  <div role="group" aria-label={t('mh_portal_decline_confirm', 'Decline this quote?')}>
                    <p className="m-0 font-semibold">{t('mh_portal_decline_confirm', 'Decline this quote?')}</p>
                    <div className="flex flex-wrap gap-2 mt-2">
                      <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" disabled={busy} onClick={() => void onDecline()}>{t('mh_portal_decline_yes', 'Yes, decline')}</button>
                      <button type="button" className="mh-btn mh-btn-outline mh-btn-sm" disabled={busy} onClick={() => setConfirmDecline(false)}>{t('mh_portal_cancel', 'Cancel')}</button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="mh-link bg-transparent border-0 p-0 cursor-pointer min-h-[44px]" onClick={() => setConfirmDecline(true)}>
                    {t('mh_portal_decline', 'Decline quote')}
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <h2 id="mh-portal-side" className="m-0 font-bold text-[18px] tracking-[-0.01em] text-mh-graphite">{t('mh_portal_status_title', 'Status')}</h2>
              <p className="m-0 mt-3"><StatusPill tone={STATUS_TONE[status]}>{statusLabel(status, t)}</StatusPill></p>
              {statusNote && <p className="m-0 mt-3 mh-muted">{statusNote}</p>}
              {status === 'accepted' && offer?.choice && <p className="m-0 mt-3 mh-muted">{t('mh_portal_choice_delivery', 'Planned delivery: {{date}}', { date: formatDay(offer.choice.delivery_date, lang) })}</p>}
              {status === 'accepted' && <Link to="/customer/projects?tab=orders" className="mh-btn mh-btn-outline mh-btn-sm mt-4">{t('mh_portal_go_orders', 'Go to Orders')}</Link>}
              {(status === 'expired' || status === 'declined') && (
                <a href={changeMail} className="mh-btn mh-btn-outline mh-btn-sm mt-4"><Mail className="w-4 h-4" aria-hidden="true" />{t('mh_portal_write_us', 'Write to us')}</a>
              )}
            </>
          )}
        </aside>
      </div>

      <PortalHelp />

      <Suspense fallback={null}>
        <ThreeDViewerModal open={viewer !== null} onClose={() => setViewer(null)} fileUrl={viewer?.url ?? null} fileType={viewer?.type ?? null} fileName={viewer?.name ?? null} />
      </Suspense>
    </div>
  );
}
