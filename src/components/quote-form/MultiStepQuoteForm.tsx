import React, { useState, useEffect, useRef } from 'react';
import { Formik, Form } from 'formik';
import * as Yup from 'yup';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { uploadRfqFile } from '@/utils/awsS3Storage';
import StepCompanyInfo from './steps/StepCompanyInfo';
import StepPartDetails from './steps/StepPartDetails';
import StepDeliveryOptions from './steps/StepDeliveryOptions';
import StepReviewSubmit from './steps/StepReviewSubmit';
import { FormValues } from './types';
import { materialOptions, surfaceRoughnessOptions, toleranceOptions, surfaceTreatmentOptions } from './constants/materialOptions';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '@/contexts/LanguageContext';
import { trackQuoteRequest, trackFormSubmission, trackQuoteFormSubmitSuccess } from '@/utils/analytics';
import UploadProgressPanel, { type UploadItem } from './UploadProgressPanel';

const validationSchemas = [
  // Step 1: Company & Contact Information. Rebuild Phase 1: only what is needed to reply is required.
  Yup.object().shape({
    companyName: Yup.string().required('Company name is required'),
    vatId: Yup.string(),
    address: Yup.object().shape({
      street: Yup.string(),
      city: Yup.string(),
      zipCode: Yup.string(),
      country: Yup.string().required('Country is required'),
    }),
    contact: Yup.object().shape({
      firstName: Yup.string().required('First name is required'),
      lastName: Yup.string().required('Last name is required'),
      position: Yup.string(),
      email: Yup.string().email('Invalid email').required('Email is required'),
      phone: Yup.string(),
      mobile: Yup.string(),
    }),
  }),

  // Step 2: Part Details & Files
  Yup.object().shape({
    parts: Yup.array().of(
      Yup.object().shape({
        name: Yup.string().required('Part name is required'),
        quantity: Yup.number().min(1, 'Quantity must be at least 1').required('Quantity is required'),
        process: Yup.string().required('Manufacturing process is required'),
        material: Yup.string().required('Material is required'),
        materialSubtype: Yup.string().required('Material grade is required'),
        thickness: Yup.string().when('process', {
          is: (val: string) => ['laser-cutting', 'sheet-metal', 'plasma-cutting'].includes(val),
          then: (schema) => schema.required('Thickness is required for this process'),
          otherwise: (schema) => schema,
        }),
      })
    ).min(1, 'At least one part is required'),
  }),

  // Step 3: Delivery Options
  Yup.object().shape({
    delivery: Yup.object().shape({
      speed: Yup.string().required('Delivery speed is required'),
      maxDeliveryDate: Yup.string(),
      latestOfferDate: Yup.string(),
    }),
  }),

  // Step 4: Review & Submit
  Yup.object().shape({
    termsAccepted: Yup.boolean().oneOf([true], 'You must accept the terms and conditions'),
  }),
];

const initialValues: FormValues = {
  // Step 1: Company & Contact Information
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

  // Step 2: Part Details & Files
  parts: [{
    name: 'Part 1',
    quantity: 1,
    multiplier: 1,
    files: [],
    process: '',
    material: '',
    materialSubtype: '',
    surfaceTreatment: '',
    surfaceRoughness: '',
    documentation: 'none',
    comments: '',
    userModifiedName: false,
    tolerance: '',
    surfaceTreatmentOther: '',
    thickness: '',
    needsBending: false,
  }],
  generalNotes: '',
  internalRequestNumber: '',

  // Step 3: Delivery Options
  delivery: {
    speed: '',
    maxDeliveryDate: '',
    latestOfferDate: '',
  },

  // Step 4: Review & Submit
  termsAccepted: false,
  captchaToken: '',
};

interface MultiStepQuoteFormProps {
  isOrder?: boolean;
  skipCompanyStep?: boolean;
}

const MultiStepQuoteForm: React.FC<MultiStepQuoteFormProps> = ({ isOrder = false, skipCompanyStep = false }) => {
  const [currentStep, setCurrentStep] = useState(skipCompanyStep ? 1 : 0);
  const [prefillValues, setPrefillValues] = useState<Partial<typeof initialValues> | null>(null);
  const formTopRef = useRef<HTMLDivElement>(null);
  // After the RFQ exists: the files being uploaded to it, and how to finish (see finishSubmission).
  const [uploads, setUploads] = useState<UploadItem[] | null>(null);
  const [submitted, setSubmitted] = useState<{ rfqId: string; rfqNumber: string; partCount: number } | null>(null);
  const { toast } = useToast();
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  const { getLocalizedPath, currentLanguage } = useLanguage();

  // Pre-fill company info from customer profile when skipping company step
  useEffect(() => {
    if (!skipCompanyStep || !user) return;
    const loadProfile = async () => {
      try {
        const { data } = await supabase
          .from('customer_profiles')
          .select('*')
          .eq('user_id', user.id)
          .single();
        if (data) {
          setPrefillValues({
            companyName: data.company_name || user.email || 'Customer',
            vatId: data.vat_id || 'N/A',
            address: {
              street: data.address || 'N/A',
              city: data.city || 'N/A',
              zipCode: data.zip_code || '00000',
              country: data.country || 'GR',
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
            address: { street: 'N/A', city: 'N/A', zipCode: '00000', country: 'GR' },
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
          address: { street: 'N/A', city: 'N/A', zipCode: '00000', country: 'GR' },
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

  const steps = [
    { title: t('quote_form_step_company_contact'), component: StepCompanyInfo },
    { title: t('quote_form_step_parts_files'), component: StepPartDetails },
    { title: t('quote_form_step_delivery'), component: StepDeliveryOptions },
    { title: t('quote_form_step_review_submit'), component: StepReviewSubmit },
  ];

  const scrollToForm = () => {
    const top = formTopRef.current?.getBoundingClientRect().top;
    if (top === undefined) return;
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: Math.max(0, window.scrollY + top - 96), behavior: reduce ? 'auto' : 'smooth' });
  };

  const handleNext = async (values: FormValues, setErrors: any, setTouched: any) => {
    try {
      await validationSchemas[currentStep].validate(values, { abortEarly: false });
      setCurrentStep((prev) => Math.min(prev + 1, steps.length - 1));
      setTimeout(scrollToForm, 0);
    } catch (err) {
      if (err instanceof Yup.ValidationError) {
        const errors = err.inner.reduce((acc, error) => {
          if (error.path) {
            acc[error.path] = error.message;
          }
          return acc;
        }, {} as Record<string, string>);

        setErrors(errors);
        setTouched(Object.keys(errors).reduce((acc, key) => {
          acc[key] = true;
          return acc;
        }, {} as Record<string, boolean>));

        toast({
          title: t('quote_form_validation_title', 'Some fields need your attention'),
          description: t('quote_form_validation_desc', 'Please check the highlighted fields.'),
          variant: "destructive"
        });
      }
    }
  };

  const handleBack = () => {
    const minStep = skipCompanyStep ? 1 : 0;
    setCurrentStep((prev) => Math.max(prev - 1, minStep));
  };

  const updateUpload = (id: string, patch: Partial<UploadItem>) =>
    setUploads((prev) => (prev ? prev.map((u) => (u.id === id ? { ...u, ...patch } : u)) : prev));

  /** Uploads one file to the RFQ and records it in rfq_files; never throws. */
  const uploadOne = async (rfqId: string, item: UploadItem): Promise<boolean> => {
    updateUpload(item.id, { status: 'uploading', progress: 0, error: undefined });
    try {
      const key = await uploadRfqFile(item.file, item.prefix, (f) => updateUpload(item.id, { progress: f }));
      const { error: fileError } = await supabase.from('rfq_files').insert({
        rfq_id: rfqId,
        part_id: item.partId,
        file_name: item.file.name,
        file_path: key,
        file_type: item.file.type,
        file_size: item.file.size,
      });
      if (fileError) throw new Error('reference');
      updateUpload(item.id, { status: 'done', progress: 1 });
      return true;
    } catch (err) {
      const message = err instanceof Error && err.name === 'UploadError'
        ? err.message
        : t('quote_upload_failed_generic', 'The file could not be stored.');
      updateUpload(item.id, { status: 'failed', error: message });
      return false;
    }
  };

  const runUploads = async (rfqId: string, items: UploadItem[]) => {
    for (const item of items) {
      await uploadOne(rfqId, item);
    }
  };

  /** Leaves the form: signed-in customers to their portal, everyone else to the success page. */
  const finishSubmission = (
    done: { rfqId: string; rfqNumber: string; partCount: number },
    items: UploadItem[],
  ) => {
    const stored = items.filter((u) => u.status === 'done').map((u) => u.file.name);
    const missing = items.filter((u) => u.status !== 'done').map((u) => u.file.name);
    if (user) {
      toast({
        title: t('quote_success_title', 'Request received'),
        description: `${done.rfqNumber}`,
      });
      navigate(getLocalizedPath(isOrder ? '/customer/projects?tab=orders' : '/customer/projects'));
      return;
    }
    navigate(getLocalizedPath('/quote/success'), {
      state: { rfqNumber: done.rfqNumber, partCount: done.partCount, stored, missing },
    });
  };

  const handleSubmit = async (values: FormValues, { setSubmitting, setErrors, setTouched }: any) => {
    try {
      // Validate all steps before submission (skip step 0 if company step is skipped)
      const startSchema = skipCompanyStep ? 1 : 0;
      for (let i = startSchema; i < validationSchemas.length; i++) {
        await validationSchemas[i].validate(values, { abortEarly: false });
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
            'vacuum-casting': 'Vacuum Casting', 'surface-treatments': 'Surface Treatments' }[part.process] || part.process 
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
Material: ${materialLabel}${materialSubtypeLabel ? ` (${materialSubtypeLabel})` : ''}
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
          }
        };
      });

      // Create the RFQ via a SECURITY DEFINER RPC. Number generation, insertion
      // and parts_details assembly all happen server-side, so the public quote
      // form needs no direct access to the rfqs table under RLS.
      const { data: rpcResult, error: rfqError } = await (supabase as any).rpc('create_public_rfq', {
        p_payload: {
          company_name: values.companyName,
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
          parts: partsDetails,
        },
      });

      if (rfqError) {
        throw rfqError;
      }

      const rfqRow = Array.isArray(rpcResult) ? rpcResult[0] : rpcResult;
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

      trackQuoteRequest({ value: 0, currency: 'EUR', partCount: values.parts.length, industry: 'general' });
      trackFormSubmission('quote_request_form', true);
      trackQuoteFormSubmitSuccess({ part_count: values.parts.length });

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
      setSubmitted({ rfqId, rfqNumber, partCount: values.parts.length });
      if (items.length === 0) {
        finishSubmission({ rfqId, rfqNumber, partCount: values.parts.length }, []);
        return;
      }
      setUploads(items);
      setTimeout(scrollToForm, 0);
      await runUploads(rfqId, items);
    } catch (error) {
      
      // Track form submission error
      trackFormSubmission('quote_request_form', false);
      
      if (error instanceof Yup.ValidationError) {
        const errors = error.inner.reduce((acc, err) => {
          if (err.path) {
            acc[err.path] = err.message;
          }
          return acc;
        }, {} as Record<string, string>);

        setErrors(errors);
        setTouched(Object.keys(errors).reduce((acc, key) => {
          acc[key] = true;
          return acc;
        }, {} as Record<string, boolean>));

        toast({
          title: t('quote_form_validation_title', 'Some fields need your attention'),
          description: t('quote_form_validation_desc', 'Please check the highlighted fields.'),
          variant: "destructive"
        });
      } else {
        const status = (error as { code?: string; status?: number })?.code;
        toast({
          title: t('quote_form_submit_error_title', 'Your request was not sent'),
          description: status === 'PGRST429'
            ? t('quote_form_submit_rate_limited', 'Too many requests from your network. Please wait a minute and try again.')
            : t('quote_form_submit_error_desc', 'Nothing was saved. Please try again, or e-mail your files to info@micronshub.eu.'),
          variant: "destructive"
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (uploads && submitted) {
    return (
      <div ref={formTopRef} className="max-w-4xl mx-auto px-4 py-5">
        <UploadProgressPanel
          rfqNumber={submitted.rfqNumber}
          items={uploads}
          onRetry={(item) => uploadOne(submitted.rfqId, item)}
          onFinish={() => finishSubmission(submitted, uploads)}
        />
      </div>
    );
  }

  return (
    <div ref={formTopRef} className="max-w-4xl mx-auto px-4 py-5">
      {/* Dark header with stepper */}
      <div className="mb-5 bg-slate-900 rounded-xl border border-slate-700/60 p-4">
        <h2 className="text-lg font-bold text-slate-100 mb-3">{t('quote_form_request_quote')}</h2>
        <div className="flex items-center gap-1">
          {steps.map((step, index) => (
            <React.Fragment key={index}>
              <div className="flex items-center gap-1.5">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold transition-colors ${
                    index === currentStep
                      ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/30'
                      : index < currentStep
                      ? 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
                      : 'bg-slate-800 text-slate-500 border border-slate-700'
                  }`}
                >
                  {index < currentStep ? (
                    <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                    </svg>
                  ) : (
                    index + 1
                  )}
                </div>
                <span
                  className={`text-xs hidden sm:inline ${
                    index === currentStep
                      ? 'text-blue-400 font-semibold'
                      : index < currentStep
                      ? 'text-blue-400/70'
                      : 'text-slate-600'
                  }`}
                >
                  {step.title}
                </span>
              </div>
              {index < steps.length - 1 && (
                <div
                  className={`flex-1 h-px mx-1 ${
                    index < currentStep ? 'bg-blue-500/40' : 'bg-slate-700'
                  }`}
                />
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Form content */}
      <Formik
        initialValues={prefillValues ? { ...initialValues, ...prefillValues } : initialValues}
        validationSchema={validationSchemas[currentStep]}
        onSubmit={handleSubmit}
        validateOnBlur={true}
        validateOnChange={true}
        enableReinitialize={true}
      >
        {(formikProps) => {
          const { values, errors, touched, setErrors, setTouched, handleChange, handleBlur, setFieldValue, validateForm, isSubmitting, submitForm } = formikProps;

          return (
            <Form>
              <div className="bg-slate-900 rounded-xl border border-slate-700/60 p-4 mb-4">
                {React.createElement(steps[currentStep].component, {
                  formikProps: {
                    ...formikProps,
                    setFieldValue,
                    validateForm,
                    submitForm,
                    isSubmitting,
                  },
                })}
              </div>

              <div className="flex justify-between">
                {currentStep > (skipCompanyStep ? 1 : 0) ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleBack}
                    className="bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700 hover:text-slate-100"
                  >
                    {t('quote_form_back')}
                  </Button>
                ) : <div />}
                {currentStep < steps.length - 1 ? (
                  <Button
                    type="button"
                    onClick={() => handleNext(values, setErrors, setTouched)}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-medium px-6"
                  >
                    {t('quote_form_next')}
                  </Button>
                ) : null}
              </div>
            </Form>
          );
        }}
      </Formik>

    </div>
  );
};

export default MultiStepQuoteForm;
