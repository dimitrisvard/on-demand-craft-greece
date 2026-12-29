// Quote form v2 (rebuild Phase 5, step p5-quote-design; mockups Quote1, Quote2, MobileQuote). Three steps: parts,
// delivery and contact, check and send. Phase 1 behaviour is kept as it was: anonymous submit through the
// create_public_rfq RPC with the same payload, per-file upload with progress, retry and a failed state after the
// request exists (UploadProgressPanel, uploadRfqFile), the success routing and the consent. New here: the draft
// (values, never files) is kept in localStorage and restored, errors show next to their fields, focus moves to the
// first one (roadmap WP 2.1: with quote.no_account the name is optional, and with
// quote.turnstile_enforce a signed-out visitor sends a security check), and "Next" scrolls to the top of the form and focuses the step heading.
import React, { lazy, Suspense, useState, useEffect, useRef, useMemo } from 'react';
import { Formik, Form, type FormikProps, type FormikHelpers } from 'formik';
import { Check } from 'lucide-react';
import * as Yup from 'yup';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { uploadRfqFile, type UploadError } from '@/utils/awsS3Storage';
import StepPartDetails from './steps/StepPartDetails';
import StepContactDelivery from './steps/StepContactDelivery';
import StepReviewSubmit from './steps/StepReviewSubmit';
import { FormValues } from './types';
import { materialOptions, surfaceRoughnessOptions, toleranceOptions, surfaceTreatmentOptions } from './constants/materialOptions';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { firstVisit } from '@/lib/attribution';
import { uploadsEnded } from '@/lib/uploadsEnded';
import { useSiteFlag } from '@/lib/siteFlags';
import { confirmedDocs, QUALITY_DOCS_FLAG, requestedDocs } from '../../../workers/shared/src/business/quality-docs';
import { TARGET_PRICE_FLAG, typedTarget } from '../../../workers/shared/src/business/target-price';
import { TURNSTILE_HEADER } from '@/utils/turnstile';
import SecurityCheck, { SecurityCheckError, type SecurityCheckHandle } from '@/components/security/SecurityCheck';
import { countRequest, isStaffRole, trackFormError } from '@/utils/analytics';
import UploadProgressPanel, { type UploadItem } from './UploadProgressPanel';
import NdaBox, { type NdaParty } from './NdaBox';
import { acceptedNda } from './ndaVisit';
import { checkedDrawing, checkTokenFor, dropCheckedDrawing, offerDrawingAgain } from './drawingVisit';
import { addinPairFor, addinVisit, dropAddin, offerAddinAgain } from './addinVisit';
import { QuoteSummary } from './QuoteSummary';
import { buildSchemas, errorsFromYup, type StepKey } from './validation';
import { fieldId, serializeDraft, parseDraft, draftHasContent, processLabel as shownProcess, materialLabel as shownMaterial, gradeLabel as shownGrade, type Translate } from './quoteOptions';
import { formCountry } from './countries';
import { materialText } from '../../../workers/shared/src/business/part-text';

// Values of a calculator in the address (roadmap WP 7.6); nothing is loaded without them.
const CalculatorPrefill = lazy(() => import('./CalculatorPrefill'));
// The drawing of the free drawing check (roadmap WP 10.1); only after its button was pressed in this visit.
const DrawingPrefill = lazy(() => import('./DrawingPrefill'));
// The files of the Fusion add-in (roadmap WP 10.6); only in the tab the add-in opened.
const AddinPrefill = lazy(() => import('./AddinPrefill'));

const initialValues: FormValues = {
  // Contact (step 2)
  companyName: '',
  vatId: '',
  address: {
    street: '',
    city: '',
    zipCode: '',
    country: '',
  },
  contact: {
    firstName: '',
    lastName: '',
    position: '',
    email: '',
    phone: '',
    mobile: '',
  },

  // Parts (step 1): empty until the first file is dropped or a part is added
  parts: [],
  generalNotes: '',
  internalRequestNumber: '',

  // Delivery (step 2): standard is preselected; no days are promised for any speed
  delivery: {
    speed: 'standard',
    maxDeliveryDate: '',
    latestOfferDate: '',
  },

  // Check and send (step 3)
  termsAccepted: false,
  captchaToken: '',
};

const DRAFT_KEY_PUBLIC = 'mh_quote_draft_v1';
const DRAFT_KEY_PORTAL = 'mh_quote_draft_portal_v1';

function readStorage(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Private mode or a full quota: the form still works, only the draft is not kept.
  }
}

/** Saves the draft half a second after the last change. Renders nothing. */
function DraftAutosave({ values, storageKey, enabled }: { values: FormValues; storageKey: string; enabled: boolean }) {
  useEffect(() => {
    if (!enabled) return;
    const id = window.setTimeout(() => {
      writeStorage(storageKey, draftHasContent(values) ? serializeDraft(values, Date.now()) : null);
    }, 500);
    return () => window.clearTimeout(id);
  }, [values, storageKey, enabled]);
  return null;
}

/** The request as it exists on the server. */
interface SentRequest {
  rfqId: string;
  rfqNumber: string;
  partCount: number;
}

interface MultiStepQuoteFormProps {
  isOrder?: boolean;
  skipCompanyStep?: boolean;
}

const MultiStepQuoteForm: React.FC<MultiStepQuoteFormProps> = ({ isOrder = false, skipCompanyStep = false }) => {
  const { t, i18n } = useTranslation();
  const tr = t as unknown as Translate;
  const draftKey = skipCompanyStep ? DRAFT_KEY_PORTAL : DRAFT_KEY_PUBLIC;
  const [restored, setRestored] = useState<FormValues | null>(() => parseDraft(readStorage(draftKey), initialValues, Date.now()));
  const [fromCalculator] = useState(() => typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('calc'));
  const [fromDrawingCheck] = useState(() => !skipCompanyStep && checkedDrawing() !== null);
  const [fromAddin] = useState(() => !skipCompanyStep && addinVisit() !== null);
  const [formKey, setFormKey] = useState(0);
  const [currentStep, setCurrentStep] = useState(0);
  const [prefillValues, setPrefillValues] = useState<Partial<typeof initialValues> | null>(null);
  const formTopRef = useRef<HTMLDivElement>(null);
  // After the RFQ exists: the files being uploaded to it, and how to finish (see finishSubmission).
  const [uploads, setUploads] = useState<UploadItem[] | null>(null);
  const [submitted, setSubmitted] = useState<SentRequest | null>(null);
  const { toast } = useToast();
  const { user } = useAuth();
  const isStaff = isStaffRole(user?.role);
  const navigate = useNavigate();
  const { getLocalizedPath, currentLanguage } = useLanguage();
  const noAccount = useSiteFlag('quote.no_account');
  const marketingBox = noAccount.on && !skipCompanyStep && noAccount.value.marketing_box === true;
  // Quality documents: only the kinds the owner confirmed, none while the flag is off.
  const docsFlag = useSiteFlag(QUALITY_DOCS_FLAG);
  const offeredDocs = docsFlag.on ? confirmedDocs(docsFlag.value) : [];
  const askTarget = useSiteFlag(TARGET_PRICE_FLAG).on && !isOrder;
  const checkVisitor = useSiteFlag('quote.turnstile_enforce').on && !user;
  const securityRef = useRef<SecurityCheckHandle>(null);

  // Pre-fill company info from customer profile when skipping company step
  useEffect(() => {
    if (!skipCompanyStep || !user) return;
    const loadProfile = async () => {
      try {
        const { data: row } = await supabase
          .from('customer_profiles')
          .select('*')
          .eq('user_id', user.id)
          .single();
        // The generated row type lags behind the table (address, city, names): read the row loosely.
        const data = row as Record<string, string | null> | null;
        if (data) {
          setPrefillValues({
            companyName: data.company_name || user.email || 'Customer',
            vatId: data.vat_id || 'N/A',
            address: {
              street: data.address || 'N/A',
              city: data.city || 'N/A',
              zipCode: data.zip_code || '00000',
              country: formCountry(data.country),
            },
            contact: {
              firstName: data.first_name || user.user_metadata?.first_name || 'Customer',
              lastName: data.last_name || user.user_metadata?.last_name || '',
              position: '',
              email: user.email || '',
              phone: data.phone || 'N/A',
              mobile: '',
            },
          });
        } else {
          // No profile, fill with defaults so validation passes
          setPrefillValues({
            companyName: user.email || 'Customer',
            vatId: 'N/A',
            address: { street: 'N/A', city: 'N/A', zipCode: '00000', country: '' },
            contact: {
              firstName: user.user_metadata?.first_name || 'Customer',
              lastName: user.user_metadata?.last_name || '',
              position: '',
              email: user.email || '',
              phone: 'N/A',
              mobile: '',
            },
          });
        }
      } catch {
        setPrefillValues({
          companyName: user.email || 'Customer',
          vatId: 'N/A',
          address: { street: 'N/A', city: 'N/A', zipCode: '00000', country: '' },
          contact: {
            firstName: user.user_metadata?.first_name || 'Customer',
            lastName: user.user_metadata?.last_name || '',
            position: '',
            email: user.email || '',
            phone: 'N/A',
            mobile: '',
          },
        });
      }
    };
    loadProfile();
  }, [skipCompanyStep, user]);

  // A signed-in customer is asked for the country only when the profile holds none of the form's countries.
  const askCountry = skipCompanyStep && prefillValues !== null && !prefillValues.address?.country;
  const schemas = useMemo(() => buildSchemas(tr, { skipContact: skipCompanyStep, askCountry, emailOnly: noAccount.on, ...(askTarget ? { targetLang: i18n.language || 'en' } : {}) }), [tr, skipCompanyStep, askCountry, noAccount.on, askTarget, i18n.language]);
  const stepKeys: StepKey[] = ['parts', 'contact', 'review'];
  const stepTitles: Record<StepKey, string> = {
    parts: t('mh_quote_stepper_parts', 'Parts'),
    contact: skipCompanyStep ? t('mh_quote_step_delivery_title', 'Delivery') : t('mh_quote_stepper_contact', 'Delivery and contact'),
    review: t('mh_quote_stepper_review', 'Check and send'),
  };
  const stepKey = stepKeys[currentStep];
  const isLast = currentStep === stepKeys.length - 1;

  const clearDraft = () => writeStorage(draftKey, null);

  const formInitialValues = useMemo<FormValues>(() => {
    const base = restored ?? initialValues;
    return prefillValues ? { ...base, ...prefillValues } : base;
  }, [restored, prefillValues]);

  /** Scrolls to the top of the form (not the page) and moves focus to the step heading. */
  const scrollToForm = (focusHeading = true) => {
    const top = formTopRef.current?.getBoundingClientRect().top;
    if (top === undefined) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - 24), behavior: reduce ? 'auto' : 'smooth' });
    if (focusHeading) document.getElementById('q-step-title')?.focus({ preventScroll: true });
  };

  const goTo = (step: number) => {
    setCurrentStep(step);
    setTimeout(() => scrollToForm(), 0);
  };

  /** Shows a Yup error next to its fields and focuses the first one. */
  const showErrors = (err: Yup.ValidationError, helpers: Pick<FormikHelpers<FormValues>, 'setErrors' | 'setTouched'>) => {
    const { errors, touched, paths } = errorsFromYup(err);
    helpers.setErrors(errors);
    helpers.setTouched(touched as never, false);
    toast({
      title: t('quote_form_validation_title', 'Some fields need your attention'),
      description: t('quote_form_validation_desc', 'Please check the highlighted fields.'),
      variant: 'destructive',
    });
    setTimeout(() => {
      // The first invalid field in page order (the schema order differs: the country comes before the e-mail).
      const els = paths
        .map((path) => document.getElementById(path === 'parts' ? 'q-browse' : fieldId(path)))
        .filter((el): el is HTMLElement => !!el)
        .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      const first = els[0];
      if (first) {
        first.focus();
        first.scrollIntoView({ block: 'center' });
      }
    }, 0);
  };

  const handleNext = async (values: FormValues, helpers: Pick<FormikHelpers<FormValues>, 'setErrors' | 'setTouched'>) => {
    try {
      await schemas[stepKey].validate(values, { abortEarly: false });
      helpers.setTouched({}, false);
      goTo(Math.min(currentStep + 1, stepKeys.length - 1));
    } catch (err) {
      if (err instanceof Yup.ValidationError) showErrors(err, helpers);
    }
  };

  const handleBack = () => goTo(Math.max(currentStep - 1, 0));

  const updateUpload = (id: string, patch: Partial<UploadItem>) =>
    setUploads((prev) => (prev ? prev.map((u) => (u.id === id ? { ...u, ...patch } : u)) : prev));

  /** The request holds what the visitor wanted to send. The team's own test requests are not conversions. */
  const count = ({ rfqNumber, partCount }: SentRequest) => countRequest({ rfqNumber, partCount, form: 'quote_request_form', staff: isStaff });

  /** Uploads one file to the RFQ and records it in rfq_files; the first stored file counts the request. Never throws. */
  const uploadOne = async (sent: SentRequest, item: UploadItem): Promise<boolean> => {
    updateUpload(item.id, { status: 'uploading', progress: 0, error: undefined });
    try {
      const key = await uploadRfqFile(item.file, item.prefix, (f) => updateUpload(item.id, { progress: f }));
      const { error: fileError } = await supabase.from('rfq_files').insert({
        rfq_id: sent.rfqId,
        part_id: item.partId,
        file_name: item.file.name,
        file_path: key,
        // Some computers call a DXF 'application/dxf', a mark of the patterns our own old nesting stored (isOwnFlatPattern).
        file_type: /\.dxf$/i.test(item.file.name) ? 'image/vnd.dxf' : item.file.type,
        file_size: item.file.size,
      });
      if (fileError) throw new Error('reference');
      updateUpload(item.id, { status: 'done', progress: 1 });
      count(sent);
      return true;
    } catch (err) {
      const message = err instanceof Error && err.name === 'UploadError'
        ? ((err as UploadError).reason === 'content' ? t('mh_q_photo_refused', '{{name}}: we cannot read this file as a photo. Please send it as JPG or PNG.', { name: item.file.name }) : err.message)
        : t('quote_upload_failed_generic', 'The file could not be stored.');
      updateUpload(item.id, { status: 'failed', error: message });
      return false;
    }
  };

  const runUploads = async (sent: SentRequest, items: UploadItem[]) => {
    for (const item of items) {
      await uploadOne(sent, item);
    }
  };

  /** Leaves the form: signed-in customers to their portal, everyone else to the success page. */
  const finishSubmission = (done: SentRequest, items: UploadItem[]) => {
    const stored = items.filter((u) => u.status === 'done').map((u) => u.file.name);
    const missing = items.filter((u) => u.status !== 'done').map((u) => u.file.name);
    if (missing.length) uploadsEnded(done.rfqId);
    if (user) {
      toast({
        title: t('quote_success_title', 'Request received'),
        description: `${done.rfqNumber}`,
      });
      navigate(getLocalizedPath(isOrder ? '/customer/projects?tab=orders' : '/customer/projects'));
      return;
    }
    navigate(getLocalizedPath('/quote/success'), {
      state: { rfqNumber: done.rfqNumber, partCount: done.partCount, stored, missing, ...(acceptedNda() ? { ndaVersion: acceptedNda()?.version } : {}) },
    });
  };
  const handleSubmit = async (values: FormValues, { setSubmitting, setErrors, setTouched }: FormikHelpers<FormValues>) => {
    try {
      // Validate every step before submission. A step with a problem is shown again with its errors.
      for (let i = 0; i < stepKeys.length; i++) {
        try {
          await schemas[stepKeys[i]].validate(values, { abortEarly: false });
        } catch (err) {
          if (i !== currentStep) setCurrentStep(i);
          throw err;
        }
      }

      // RFQ number generation and RFQ creation now happen server-side inside the
      // SECURITY DEFINER function `create_public_rfq` (see migration
      // 20260713_enable_rls_security). This lets the public/anonymous quote form
      // create RFQs without any direct access to the rfqs table under RLS.

      // Note: Customer creation removed - RFQs will be created without customer assignment
      // Customer can be assigned later manually through admin interface

      // Create RFQ with calculated delivery date and parts details
      const partsDetails = values.parts.map((part, index) => {
        // Get the display labels instead of values for better readability
        const processLabel = part.process ? 
          { 'cnc-milling': 'CNC Milling', 'turning': 'Turning', 'laser-cutting': 'Laser Cutting', 
            '3d-printing': '3D Printing', 'injection-molding': 'Injection Molding', 
            'sheet-metal': 'Sheet Metal', 'die-casting': 'Die Casting', 
            'vacuum-casting': 'Vacuum Casting', 'surface-treatments': 'Surface Treatments',
            'not-sure': 'Not sure, recommend one' }[part.process] || part.process 
          : '';
        
        const materialLabel = part.material ? 
          materialOptions.find(m => m.value === part.material)?.label || part.material 
          : '';
        
        const materialSubtypeLabel = part.materialSubtype && part.material ? 
          materialOptions.find(m => m.value === part.material)?.subtypes.find(s => s.value === part.materialSubtype)?.label || part.materialSubtype 
          : '';
        
        const surfaceRoughnessLabel = part.surfaceRoughness ? 
          surfaceRoughnessOptions.find(o => o.value === part.surfaceRoughness)?.label || part.surfaceRoughness 
          : '';
        
        const toleranceLabel = part.tolerance ? 
          toleranceOptions.find(o => o.value === part.tolerance)?.label || part.tolerance 
          : '';
        
        const surfaceTreatmentLabel = part.surfaceTreatment ? 
          part.surfaceTreatment === 'other' 
            ? `Other - ${part.surfaceTreatmentOther}` 
            : part.surfaceTreatment === 'none'
              ? ''  // Empty string for display when "none" is selected
              : surfaceTreatmentOptions.find(o => o.value === part.surfaceTreatment)?.label || part.surfaceTreatment 
          : '';

        return {
          id: crypto.randomUUID(),
          rfq_id: '', // Will be filled in after RFQ creation
          product_name: `Part ${index + 1}`,
          dimensions: (part as any)._dimensions || undefined,
          description: `Process: ${processLabel}
Material: ${materialText(materialLabel, materialSubtypeLabel, part.materialSubtype)}
${surfaceRoughnessLabel ? `Surface Roughness: ${surfaceRoughnessLabel}` : ''}
${surfaceTreatmentLabel ? `Surface Treatment: ${surfaceTreatmentLabel}` : ''}
${toleranceLabel ? `Tolerance: ${toleranceLabel}` : ''}
${part.thickness ? `Thickness: ${part.thickness} mm` : ''}
${part.needsBending ? `Bending: Yes` : ''}
${part.documentation ? `Documentation: ${part.documentation}` : ''}
${part.comments ? `Comments: ${part.comments}` : ''}`,
          quantity: part.quantity * (part.multiplier || 1),
          unit_price: 0, // Will be filled in later
          total_price: 0, // Will be filled in later
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          // Save the original values for future reference
          original_values: {
            process: part.process,
            processLabel,
            material: part.material,
            materialLabel,
            materialSubtype: part.materialSubtype,
            materialSubtypeLabel,
            surfaceRoughness: part.surfaceRoughness,
            surfaceRoughnessLabel,
            surfaceTreatment: part.surfaceTreatment,
            surfaceTreatmentLabel,
            tolerance: part.tolerance,
            toleranceLabel,
            documentation: part.documentation,
            comments: part.comments,
            thickness: part.thickness,
            needsBending: part.needsBending,
            dimensions: (part as any)._dimensions || undefined,
            files: (part.files || []).map((f: File) => f.name),
            // Page language, stored with the request so later customer e-mails use it (rfqs has no language column).
            language: currentLanguage,
            // Process and material as the visitor read them, for the confirmation in the same language.
            shown: {
              language: currentLanguage,
              process: part.process ? shownProcess(tr, part.process) : '',
              material: part.material ? materialText(shownMaterial(tr, part.material), part.materialSubtype ? shownGrade(tr, part.material, part.materialSubtype) : '', part.materialSubtype) : '',
            },
          }
        };
      });

      // Create the RFQ via a SECURITY DEFINER RPC. Number generation, insertion
      // and parts_details assembly all happen server-side, so the public quote
      // form needs no direct access to the rfqs table under RLS.
      // While the file of the drawing check is in the request: its copy there is deleted, this request has its own.
      const checkToken = checkTokenFor(values.parts.flatMap((p) => p.files ?? []));
      // The same for the files of the Fusion add-in.
      const addinPair = addinPairFor(values.parts.flatMap((p) => p.files ?? []));
      const target = askTarget ? typedTarget(values.targetPrice, values.targetBasis, values.parts.length, i18n.language || 'en') : null;
      const payload = {
        company_name: values.companyName.trim(),
        vat_id: values.vatId,
        address: values.address?.street,
        city: values.address?.city,
        zip_code: values.address?.zipCode,
        country: values.address?.country,
        contact_first_name: values.contact?.firstName,
        contact_last_name: values.contact?.lastName,
        contact_position: values.contact?.position,
        contact_email: values.contact?.email,
        contact_phone: values.contact?.phone,
        mobile: values.contact?.mobile,
        description: values.generalNotes,
        due_date: values.delivery.maxDeliveryDate || new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        delivery_speed: values.delivery.speed || null,
        max_delivery_date: values.delivery.maxDeliveryDate || null,
        latest_offer_date: values.delivery.latestOfferDate || null,
        terms_accepted: values.termsAccepted === true,
        internal_request_number: values.internalRequestNumber || null,
        language: currentLanguage,
        is_order: isOrder,
        // Where the visit began; the server checks it and a request without it is just as good.
        attribution: firstVisit(),
        parts: partsDetails,
        // Accepted in this visit; only possible while quote.nda is on.
        ...(acceptedNda() ? { nda_acceptance: acceptedNda()?.id } : {}),
        ...(requestedDocs(values.qualityDocs, offeredDocs).length ? { quality_docs: requestedDocs(values.qualityDocs, offeredDocs) } : {}),
        ...(target ? { target_price: target } : {}),
        ...(checkToken ? { drawing_check: checkToken } : {}),
        ...(addinPair ? { addin_handover: addinPair } : {}),
        ...(marketingBox && values.marketingOptIn === true ? { marketing_opt_in: true } : {}),
      };
      const send = async (token: string | null) => {
        const call = (supabase as any).rpc('create_public_rfq', { p_payload: payload });
        return token ? call.setHeader(TURNSTILE_HEADER, token) : call;
      };
      const newToken = async () => (checkVisitor ? (await securityRef.current?.getToken()) ?? null : null);
      const token = await newToken();
      let { data: rpcResult, error: rfqError } = await send(token);
      // A refused check stored nothing: once more with a fresh token.
      if (rfqError?.code === 'PT403' && token) {
        const fresh = await newToken();
        if (fresh) ({ data: rpcResult, error: rfqError } = await send(fresh));
      }

      if (rfqError) {
        throw rfqError;
      }

      const rfqRow = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
      if (rfqRow?.id) dropCheckedDrawing();
      if (rfqRow?.id) dropAddin();
      if (!rfqRow?.id) {
        throw new Error('RFQ creation did not return an id');
      }
      const rfqNumber: string = rfqRow.rfq_number;
      const rfqId: string = rfqRow.id;
      const resolvedCustomerId: string | null = (rfqRow.customer_id as string) ?? null;

      // If this is a direct order, also create a record in the orders table
      if (isOrder) {
        const { error: orderError } = await supabase
          .from('orders')
          .insert([
            {
              customer_id: resolvedCustomerId,
              rfq_id: rfqId,
              status: 'new',
              total_amount: 0,
              currency: 'EUR',
              title: `${rfqNumber} - ${values.companyName}`,
              start_date: new Date().toISOString(),
              delivery_date: values.delivery.maxDeliveryDate || null,
            }
          ]);
        if (orderError) throw orderError;
      }

      // The request exists and the team has been notified by the server. Now the files: each one is uploaded with
      // visible progress; a failure stays on screen with a retry until it is stored or the visitor goes on without it.
      const items: UploadItem[] = [];
      values.parts.forEach((part, i) => {
        const partFolderName = `part-${part.name.replace(/\s+/g, '-')}`;
        for (const file of part.files || []) {
          items.push({
            id: `${i}-${items.length}`,
            file,
            partId: partsDetails[i].id,
            partName: part.name,
            prefix: `${rfqNumber}/${partFolderName}`,
            status: 'waiting',
            progress: 0,
          });
        }
      });
      clearDraft();
      const sent: SentRequest = { rfqId, rfqNumber, partCount: values.parts.length };
      setSubmitted(sent);
      if (items.length === 0) {
        count(sent);
        finishSubmission(sent, []);
        return;
      }
      setUploads(items);
      setTimeout(scrollToForm, 0);
      await runUploads(sent, items);
    } catch (error) {
      trackFormError('quote_request_form');

      if (error instanceof Yup.ValidationError) {
        showErrors(error, { setErrors, setTouched });
      } else if (error instanceof SecurityCheckError) {
        // Nothing was sent: the sentence next to the box says what to do. The values and the files stay in the form.
      } else {
        const status = (error as { code?: string; status?: number })?.code;
        if (status === 'PT403') securityRef.current?.refused();
        toast({
          title: t('quote_form_submit_error_title', 'Your request was not sent'),
          description: status === 'PGRST429'
            ? t('quote_form_submit_rate_limited', 'Too many requests from your network. Please wait a minute and try again.')
            : status === 'PT403' || status === 'PT503'
              ? t('mh_q_err_security', 'The security check did not pass, so nothing was saved. Please try again in a minute, or e-mail your files to info@micronshub.eu.')
            : t('quote_form_submit_error_desc', 'Nothing was saved. Please try again, or e-mail your files to info@micronshub.eu.'),
          variant: "destructive"
        });
      }
    } finally {
      securityRef.current?.reset();
      setSubmitting(false);
    }
  };

  if (uploads && submitted) {
    return (
      <div ref={formTopRef} className="mx-auto max-w-3xl">
        <UploadProgressPanel
          rfqNumber={submitted.rfqNumber}
          items={uploads}
          onRetry={(item) => uploadOne(submitted, item)}
          onFinish={() => finishSubmission(submitted, uploads)}
        />
      </div>
    );
  }

  const startOver = (values: FormValues) => {
    clearDraft();
    offerDrawingAgain(values.parts.flatMap((p) => p.files ?? []));
    offerAddinAgain(values.parts.flatMap((p) => p.files ?? []));
    setRestored(null);
    setCurrentStep(0);
    setFormKey((k) => k + 1);
  };

  const ndaPrefill = (v: FormValues): NdaParty => ({ name: [v.contact.firstName, v.contact.lastName].filter(Boolean).join(' '), company: v.companyName, email: v.contact.email });
  /** Company and address of the agreement go into fields that are still empty, so nobody types them twice. */
  const fillFromNda = (f: FormikProps<FormValues>, p: NdaParty) => {
    if (!f.values.companyName) void f.setFieldValue('companyName', p.company, false);
    if (!f.values.contact.email) void f.setFieldValue('contact.email', p.email, false);
  };

  const renderStep = (formikProps: FormikProps<FormValues>) => {
    switch (stepKey) {
      case 'parts': return <StepPartDetails formikProps={formikProps} underUpload={<NdaBox prefill={ndaPrefill(formikProps.values)} onAccepted={(p) => fillFromNda(formikProps, p)} />} />;
      case 'contact': return <StepContactDelivery formikProps={formikProps} skipContact={skipCompanyStep} askCountry={askCountry} emailOnly={noAccount.on} offeredDocs={offeredDocs} askTarget={askTarget} />;
      default: return <StepReviewSubmit formikProps={formikProps} skipContact={skipCompanyStep} askCountry={askCountry} marketingBox={marketingBox} offeredDocs={offeredDocs} askTarget={askTarget} goToStep={(s) => goTo(s === 'parts' ? 0 : 1)} />;
    }
  };

  const primaryLabel = (submitting: boolean) => {
    if (submitting) return t('mh_q_sending', 'Sending your request');
    if (stepKey === 'parts') return skipCompanyStep ? t('mh_q_continue_delivery_only', 'Continue to delivery') : t('mh_q_continue_contact', 'Continue to delivery and contact');
    if (stepKey === 'contact') return t('mh_q_continue_review', 'Continue to check and send');
    return t('mh_q_send', 'Send request');
  };

  return (
    <div ref={formTopRef} className="scroll-mt-6">
      <Formik
        key={formKey}
        initialValues={formInitialValues}
        validationSchema={schemas[stepKey]}
        onSubmit={(values, helpers) => (isLast ? handleSubmit(values, helpers) : (helpers.setSubmitting(false), handleNext(values, helpers)))}
        validateOnBlur={true}
        validateOnChange={true}
        enableReinitialize={true}
      >
        {(formikProps) => {
          const { values, isSubmitting, submitForm, setErrors, setTouched } = formikProps;
          // On the last step the consent is checked here first, so its error is announced and focused (Formik's own
          // submit would stop silently on a validation error).
          const onPrimary = async () => {
            if (!isLast) return handleNext(values, { setErrors, setTouched });
            try {
              await schemas.review.validate(values, { abortEarly: false });
            } catch (err) {
              if (err instanceof Yup.ValidationError) showErrors(err, { setErrors, setTouched });
              return;
            }
            return submitForm();
          };

          return (
            <Form noValidate>
              <DraftAutosave values={values} storageKey={draftKey} enabled={!isSubmitting} />
              {fromCalculator && <Suspense fallback={null}><CalculatorPrefill /></Suspense>}
              {fromDrawingCheck && <Suspense fallback={null}><DrawingPrefill /></Suspense>}
              {fromAddin && <Suspense fallback={null}><AddinPrefill /></Suspense>}

              <nav aria-label={t('mh_quote_steps_label', 'Quote steps')} className="mb-6 rounded-[10px] border border-mh-rule bg-white px-4 py-3 sm:px-5">
                <p className="m-0 mb-2 text-[14px] font-semibold text-mh-muted sm:hidden">
                  {t('mh_quote_step_of', 'Step {{n}} of {{total}}', { n: currentStep + 1, total: stepKeys.length })}: {stepTitles[stepKey]}
                </p>
                <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0 sm:gap-3">
                  {stepKeys.map((k, i) => {
                    const state = i === currentStep ? 'current' : i < currentStep ? 'done' : 'todo';
                    return (
                      <React.Fragment key={k}>
                        {i > 0 && <li aria-hidden="true" className={`hidden h-[2px] w-10 rounded-full sm:block ${i <= currentStep ? 'bg-mh-teal' : 'bg-mh-rule-strong'}`} />}
                        <li aria-current={state === 'current' ? 'step' : undefined} className={`inline-flex items-center gap-2 text-[15px] ${state === 'current' ? 'font-bold text-mh-graphite' : 'font-semibold text-mh-muted'}`}>
                          <span aria-hidden="true" className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-mono text-[14px] font-semibold ${
                            state === 'current' ? 'bg-mh-graphite text-white ring-4 ring-mh-tint' : state === 'done' ? 'bg-mh-teal text-white' : 'border border-mh-rule-strong bg-white text-mh-muted'
                          }`}>{state === 'done' ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}</span>
                          <span className={state === 'current' ? '' : 'sr-only sm:not-sr-only'}>
                            {stepTitles[k]}
                            {state === 'done' && <span className="sr-only"> ({t('mh_quote_step_done', 'done')})</span>}
                          </span>
                        </li>
                      </React.Fragment>
                    );
                  })}
                </ol>
              </nav>

              {/* Not when the add-in brought back every file of the draft: nothing is missing then. */}
              {restored && currentStep === 0 && !(fromAddin && values.parts.every((p) => p.files.length > 0 && !p.draftFileNames?.length)) && (
                <div role="status" className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-[#BAE6FD] border-l-4 border-l-mh-info bg-[#F0F9FF] px-4 py-3 text-[15px] text-mh-slate">
                  <span>{t('mh_q_draft_restored', 'We restored your unfinished request. Files are not saved in a draft: please add them again.')}</span>
                  <button type="button" onClick={() => startOver(values)} className="mh-link min-h-[44px] bg-transparent">
                    {t('mh_q_start_over', 'Start over')}
                  </button>
                </div>
              )}

              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-8">
                <div className="-mx-5 flex min-w-0 flex-col gap-6 border-y border-mh-rule bg-white px-5 py-6 sm:mx-0 sm:rounded-[10px] sm:border sm:p-6 md:p-8">
                  {renderStep(formikProps)}
                  {isLast && checkVisitor && <SecurityCheck ref={securityRef} action="quote" />}
                  {currentStep > 0 && (
                    <div className="flex flex-wrap items-center gap-3 border-t border-mh-rule pt-6">
                      <button type="button" onClick={handleBack} className="mh-btn mh-btn-outline">
                        {currentStep === 1 ? t('mh_q_back_parts', 'Back to parts') : t('mh_q_back', 'Back')}
                      </button>
                    </div>
                  )}
                </div>
                <QuoteSummary
                  values={values}
                  primaryLabel={primaryLabel(isSubmitting)}
                  onPrimary={onPrimary}
                  busy={isSubmitting}
                  showSpeed={currentStep > 0}
                />
              </div>
            </Form>
          );
        }}
      </Formik>
    </div>
  );
};

export default MultiStepQuoteForm;
