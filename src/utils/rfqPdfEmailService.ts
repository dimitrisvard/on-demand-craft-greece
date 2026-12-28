import { fetchWithAuth } from './apiAuth';
import { personName } from './personName';

interface RFQPDFEmailData {
  customerName: string;
  customerEmail: string;
  companyName: string;
  rfqNumber: string;
  pdfBase64: string;
  pdfFileName?: string;
  /** Language the quote form stored with the request (parts_details[].original_values.language), if any. */
  language?: string;
  /** Country of the request; api/emails.js uses it when no language is stored. */
  country?: string;
}

/** The page language the quote form stored with the request, or undefined (older requests, e-mail intake). */
export function storedRequestLanguage(partsDetails: unknown): string | undefined {
  let parts = partsDetails;
  if (typeof parts === 'string') {
    try {
      parts = JSON.parse(parts);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(parts)) return undefined;
  for (const p of parts) {
    const lang = (p as { original_values?: { language?: unknown } } | null)?.original_values?.language;
    if (typeof lang === 'string' && /^[a-z]{2}$/.test(lang)) return lang;
  }
  return undefined;
}

/** Most the offer PDF may weigh as base64: a text PDF of 40 parts is far below 1 MB. api/emails.js refuses more too. */
export const PDF_MAX_BASE64 = 6 * 1024 * 1024;
/** The mail route answers in a few seconds. After this the send counts as failed. */
export const SEND_TIMEOUT_MS = 30_000;

export interface SendResult {
  success: boolean;
  /** For the person who pressed the button. */
  message: string;
}

/** Sends the offer PDF to the customer. Success only when the mail provider accepted it (api/emails.js). */
export const sendRFQPDFEmail = async (data: RFQPDFEmailData, timeoutMs = SEND_TIMEOUT_MS): Promise<SendResult> => {
  if (data.pdfBase64.length > PDF_MAX_BASE64) {
    return { success: false, message: `The PDF is too large to send by e-mail (${Math.round((data.pdfBase64.length * 0.75) / 1048576)} MB).` };
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    const response = await fetchWithAuth('/api/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, action: 'rfq-pdf' }),
      signal: stop.signal,
    });
    const answer = (await response.json().catch(() => null)) as { success?: boolean; error?: unknown; details?: unknown; message?: string } | null;
    if (response.ok && answer?.success !== false) return { success: true, message: answer?.message || 'Email sent successfully' };
    const reason = [answer?.details, answer?.error].find((x): x is string => typeof x === 'string' && x !== '');
    return { success: false, message: reason ?? `The mail service answered with an error (${response.status}).` };
  } catch (error) {
    console.error('Sending the RFQ PDF failed:', error);
    return {
      success: false,
      message: stop.signal.aborted
        ? 'The mail service did not answer in time. Check with the customer before sending again: the mail may still arrive.'
        : 'The mail service could not be reached. Check your connection and try again.',
    };
  } finally {
    clearTimeout(timer);
  }
};

/** Makes the PDF and sends it to the customer. */
export const generateAndSendRFQPDF = async (rfqData: any, customerData: any, pdfGenerator: () => Promise<string>): Promise<SendResult> => {
  let pdfBase64: string;
  try {
    pdfBase64 = await pdfGenerator();
  } catch (error) {
    console.error('Making the RFQ PDF failed:', error);
    return { success: false, message: 'The PDF could not be made.' };
  }
  return sendRFQPDFEmail({
    // The mail route refuses an empty value; a blank one gets the greeting without a name.
    customerName: personName(customerData.first_name, customerData.last_name) || ' ',
    customerEmail: customerData.email,
    companyName: customerData.company_name || ' ',
    rfqNumber: rfqData.rfq_number || rfqData.id,
    pdfBase64,
    pdfFileName: `quote_${rfqData.rfq_number || rfqData.id}.pdf`,
    // The e-mail is written in the request's language (rebuild step i18n-emails); the server falls back to the
    // country's language, then English.
    language: storedRequestLanguage(rfqData.parts_details),
    country: rfqData.country || customerData.country || undefined,
  });
};
