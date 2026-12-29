// Validation of the quote form v2, per step, with translated messages (rebuild Phase 5).
// Required: at least one part with quantity, process, material and grade (and a thickness for sheet processes);
// e-mail, first name, last name and country; the consent. Company, VAT, phone and the address are optional (the
// server falls back to the contact name for the request title when no company is given).
import * as Yup from 'yup';
import { setIn } from 'formik';
import { parseAmount } from '../../../workers/shared/src/business/target-price';
import { targetExample } from './TargetPrice';
import { THICKNESS_PROCESSES, type Translate } from './quoteOptions';

export type StepKey = 'parts' | 'contact' | 'review';

/**
 * skipContact: signed-in customers (portal) see only the delivery part of step 2; their contact comes from the profile
 * prefill, which can lack a last name. Validating fields they cannot see would block them with an invisible error.
 * emailOnly (quote.no_account): the first and last name are optional; e-mail address and country stay required.
 * targetLang (quote.target_price is on): the typed target price must be an amount as that language writes it, or empty.
 */
export function buildSchemas(t: Translate, opts: { skipContact?: boolean; askCountry?: boolean; emailOnly?: boolean; targetLang?: string } = {}): Record<StepKey, Yup.AnyObjectSchema> {
  const parts = Yup.object().shape({
    parts: Yup.array()
      .of(
        Yup.object().shape({
          name: Yup.string().required(t('mh_q_err_name', 'Give the part a name.')),
          quantity: Yup.number()
            .typeError(t('mh_q_err_quantity', 'Enter a quantity of 1 or more.'))
            .integer(t('mh_q_err_quantity', 'Enter a quantity of 1 or more.'))
            .min(1, t('mh_q_err_quantity', 'Enter a quantity of 1 or more.'))
            .required(t('mh_q_err_quantity', 'Enter a quantity of 1 or more.')),
          process: Yup.string().required(t('mh_q_err_process', 'Choose a process, or "Not sure, recommend one".')),
          material: Yup.string().required(t('mh_q_err_material', 'Choose a material, or "Not sure, recommend one".')),
          materialSubtype: Yup.string().required(t('mh_q_err_grade', 'Choose a grade, or "Not sure, recommend one".')),
          thickness: Yup.string().when('process', {
            is: (val: string) => THICKNESS_PROCESSES.includes(val),
            then: (schema) => schema.required(t('mh_q_err_thickness', 'Enter the sheet thickness in mm.')),
            otherwise: (schema) => schema,
          }),
          surfaceTreatmentOther: Yup.string().when('surfaceTreatment', {
            is: 'other',
            then: (schema) => schema.required(t('mh_q_err_finish_other', 'Describe the finish you need.')),
            otherwise: (schema) => schema,
          }),
        }),
      )
      .min(1, t('mh_q_err_no_parts', 'Add at least one part: drop a file or add a part without a file.')),
  });

  const delivery = Yup.object().shape({
    speed: Yup.string().required(t('mh_q_err_speed', 'Choose how fast you need the parts.')),
    maxDeliveryDate: Yup.string(),
    latestOfferDate: Yup.string(),
  });

  const name = (message: string) => (opts.emailOnly ? Yup.string().trim() : Yup.string().trim().required(message));

  const country = Yup.string().trim().required(t('mh_q_err_country', 'Choose the country the parts go to.'));

  const { targetLang } = opts;
  const target = targetLang === undefined ? {} : {
    targetPrice: Yup.string().test('amount', t('mh_q_target_error', 'Enter an amount in EUR above zero, for example {{example}}, or leave the field empty.', { example: targetExample(targetLang) }), (v) => !v?.trim() || parseAmount(v, targetLang) !== null),
  };

  const contact = opts.skipContact ? Yup.object().shape({ ...(opts.askCountry ? { address: Yup.object().shape({ country }) } : {}), delivery, ...target }) : Yup.object().shape({
    companyName: Yup.string(),
    vatId: Yup.string(),
    address: Yup.object().shape({
      street: Yup.string(),
      city: Yup.string(),
      zipCode: Yup.string(),
      country,
    }),
    contact: Yup.object().shape({
      firstName: name(t('mh_q_err_first_name', 'Enter your first name.')),
      lastName: name(t('mh_q_err_last_name', 'Enter your last name.')),
      email: Yup.string()
        .trim()
        .email(t('mh_q_err_email_format', 'Enter an e-mail address like name@company.com.'))
        .required(t('mh_q_err_email', 'Enter your e-mail address. We send the quote there.')),
      phone: Yup.string(),
    }),
    delivery,
    ...target,
  });

  const review = Yup.object().shape({
    termsAccepted: Yup.boolean().oneOf([true], t('mh_q_err_consent', 'Please agree to the privacy policy so we can reply to you.')),
  });

  return { parts, contact, review };
}

/** Nested Formik errors and touched maps from a Yup error, plus the error paths in schema order. */
export function errorsFromYup(err: Yup.ValidationError): { errors: object; touched: object; paths: string[] } {
  let errors: object = {};
  let touched: object = {};
  const paths: string[] = [];
  const inner = err.inner.length ? err.inner : [err];
  for (const e of inner) {
    if (!e.path || paths.includes(e.path)) continue;
    paths.push(e.path);
    errors = setIn(errors, e.path, e.message);
    touched = setIn(touched, e.path, true);
  }
  return { errors, touched, paths };
}
