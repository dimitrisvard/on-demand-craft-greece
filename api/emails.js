/**
 * Consolidated Email API
 * Routes via `action` body parameter:
 *   action=contact         → contact form handler (was contact.js)
 *   action=email           → advanced email handler with RFQ detection (was email.js)
 *   action=rfq             → RFQ confirmation emails (was send-rfq-emails.js)
 *   action=rfq-pdf         → RFQ email with PDF attachment (was send-rfq-pdf-email.js)
 *
 * Customer e-mails (not the staff alerts) are written in the customer's language from the shared catalogue
 * workers/shared/src/mail/customer-messages.js (rebuild step i18n-emails): body field `language` (the page
 * language for the contact form; the stored request language for rfq-pdf), else `country`, else English. They
 * carry no reply-time promise (docs/rebuild/FACTS.md F-13).
 *
 * rfq-pdf: the body field `quoteLink` is the customer's link to the quote in the portal, where it can be accepted. microns-site
 * adds it when there is one; without it the mail says to reply, as before.
 */

import { Resend } from 'resend';
import {
  CONTACT_PHONE,
  customerLanguage,
  customerTemplate,
  fillTemplate,
  requestLanguage,
} from '../workers/shared/src/mail/customer-messages.js';

const resend = new Resend(process.env.RESEND_API_KEY);

/** Sends one mail. The Resend client answers `{ error }` instead of throwing: a mail it did not accept throws here, so that
 *  no caller reports a mail that was never sent (QA report of 28 Dec 2026, P0-2). */
async function sendMail(mail) {
  const result = await resend.emails.send(mail);
  if (result?.error) throw new Error(`The mail provider did not accept the message: ${result.error.message || result.error.name || 'no reason given'}`);
  return result;
}

/** The copy for the visitor. The message itself has arrived at Microns Hub by then, so a refused copy (a mistyped address, say)
 *  is logged and does not make the visitor send everything again. */
async function sendCopy(mail) {
  try {
    return await sendMail(mail);
  } catch (error) {
    console.error('Confirmation mail not sent:', error.message);
    return {};
  }
}

/** The portal link of a quote mail. Only microns-site sets it (workers/site/src/api/emails.ts); any other address is dropped,
 *  so this mail can never carry a link of a caller's choice. */
function portalLink(value) {
  return typeof value === 'string' && /^https:\/\/([a-z0-9-]+\.)*micronshub\.eu\/auth\/v1\/access\?[A-Za-z0-9_=&-]+$/.test(value) ? value : null;
}

/** Largest PDF of a quote mail, as sent (base64 is a third larger than the file). */
const PDF_MAX_BYTES = 5 * 1024 * 1024;

function setCors(res) {
  res.setHeader('Access-Control-Allow-Credentials', true);
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version');
}

// ─── customer texts (shared catalogue) ───
function escText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** A catalogue text as HTML: the template is escaped; the values are inserted as received (the site gate has
 *  already HTML-escaped every body field except email, customerEmail and action). */
function ct(lang, group, key, vars) {
  return fillTemplate(escText(customerTemplate(lang, group, key)), vars);
}

/** The greeting as HTML (the name as received, see ct). */
function greetingHtml(lang, name) {
  return name && name.trim() ? ct(lang, 'common', 'hello', { name }) : ct(lang, 'common', 'hello_anon');
}

/** Contact-form auto-reply: subject and HTML in the visitor's language. */
function contactReply(lang, name, message) {
  const html = `
      <div lang="${lang}" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="text-align: center; margin-bottom: 30px;">
          <img src="https://micronshub.eu/logo.png" alt="Microns Hub" style="height: 60px; margin-bottom: 20px;">
          <h1 style="color: #2563eb; margin-bottom: 10px;">${ct(lang, 'contact_reply', 'heading')}</h1>
        </div>
        <div style="background: #f8fafc; padding: 25px; border-radius: 8px; margin: 20px 0;">
          <h3 style="color: #1e293b; margin-top: 0;">${greetingHtml(lang, name)}</h3>
          <p>${ct(lang, 'contact_reply', 'body')}</p>
          <div style="background: #f1f5f9; padding: 15px; border-radius: 6px; margin: 15px 0;">
            <p style="margin: 0;"><strong>${ct(lang, 'contact_reply', 'your_message')}</strong></p>
            <p style="margin: 10px 0 0 0; color: #475569; white-space: pre-wrap;">${message}</p>
          </div>
        </div>
        <div style="background: #eff6ff; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h4 style="color: #1e40af; margin-top: 0;">${ct(lang, 'contact_reply', 'next_heading')}</h4>
          <ul style="color: #374151; padding-left: 20px;">
            <li>${ct(lang, 'contact_reply', 'next1')}</li>
            <li>${ct(lang, 'contact_reply', 'next2')}</li>
            <li>${ct(lang, 'contact_reply', 'next3', { phone: escText(CONTACT_PHONE) })}</li>
          </ul>
        </div>
        <p>${ct(lang, 'common', 'regards')}<br>Microns Hub</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
        <p style="color: #64748b; font-size: 14px; text-align: center;">&copy; ${new Date().getFullYear()} Microns Hub</p>
      </div>
    `;
  return { subject: customerTemplate(lang, 'contact_reply', 'subject'), html };
}

/** Request confirmation of the legacy paths (action rfq, and action email with rfqNumber + companyName). */
function rfqConfirmation(lang, name, rfqNumber) {
  const vars = { number: rfqNumber };
  const html = `
      <div lang="${lang}" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 30px;">
          <img src="https://micronshub.eu/logo.png" alt="Microns Hub" style="height: 60px; margin-bottom: 20px;">
        </div>
        <div style="background: #f8fafc; padding: 30px; border-radius: 12px; margin: 20px 0;">
          <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">${greetingHtml(lang, name)}</p>
          <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">${ct(lang, 'rfq_received', 'thanks', vars)}</p>
          <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0;"><strong>${ct(lang, 'rfq_received', 'next_heading')}</strong></p>
          <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 5px 0 0 0;">${ct(lang, 'rfq_received', 'step1')}<br>${ct(lang, 'rfq_received', 'step2')}<br>${ct(lang, 'rfq_received', 'step3')}</p>
          <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 20px 0 0 0;">${ct(lang, 'rfq_received', 'add', vars)}</p>
        </div>
        <div style="text-align: center; margin: 30px 0; padding: 20px; background: #f1f5f9; border-radius: 8px;">
          <p style="color: #1e293b; font-size: 16px; margin: 0 0 10px 0;"><strong>${ct(lang, 'common', 'regards')}</strong></p>
          <p style="color: #1e293b; font-size: 16px; margin: 0;">Microns Hub</p>
          <p style="color: #64748b; font-size: 14px; margin: 10px 0 0 0;">info@micronshub.eu</p>
        </div>
      </div>
    `;
  return { subject: fillTemplate(customerTemplate(lang, 'rfq_received', 'subject'), vars), html };
}

// ─── contact form ───
async function handleContact(req, res) {
  const { name, email, phone, subject, message } = req.body;

  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Missing required fields: name, email, and message are required' });
  }

  const companyEmail = await sendMail({
    from: 'MicronsHub Contact Form <info@micronshub.eu>',
    to: ['info@micronshub.eu'],
    subject: `New Contact Form Submission: ${subject || 'General Inquiry'}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2563eb;">New Contact Form Submission</h2>
        <div style="background: #f8fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="color: #1e293b; margin-top: 0;">Contact Details</h3>
          <p><strong>Name:</strong> ${name}</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
          <p><strong>Subject:</strong> ${subject || 'General Inquiry'}</p>
        </div>
        <div style="background: #f1f5f9; padding: 20px; border-radius: 8px;">
          <h3 style="color: #1e293b; margin-top: 0;">Message</h3>
          <p style="white-space: pre-wrap;">${message}</p>
        </div>
        <div style="margin-top: 30px; padding: 20px; background: #ecfdf5; border-radius: 8px;">
          <p style="margin: 0; color: #065f46;"><strong>Reply directly to:</strong> ${email}</p>
        </div>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
        <p style="color: #64748b; font-size: 14px;">This email was sent from the MicronsHub contact form at ${new Date().toLocaleString()}</p>
      </div>
    `,
    replyTo: email
  });

  const reply = contactReply(customerLanguage(req.body.language), name, message);
  const customerEmail = await sendCopy({
    from: 'MicronsHub <info@micronshub.eu>',
    to: [email],
    subject: reply.subject,
    html: reply.html,
  });

  console.log('Contact form submission received:', { name, email, subject, companyEmailId: companyEmail.data?.id, customerEmailId: customerEmail.data?.id });

  return res.status(200).json({
    success: true,
    message: 'Contact form received successfully',
    companyEmailId: companyEmail.data?.id,
    customerEmailId: customerEmail.data?.id
  });
}

// ─── advanced email handler (RFQ detection) ───
async function handleEmail(req, res) {
  const { name, email, phone, subject, message, rfqNumber, companyName } = req.body;

  if (!name || !email || !message) {
    return res.status(400).json({ error: 'Missing required fields: name, email, and message are required' });
  }

  const isRfqSubmission = rfqNumber && companyName;

  const companyEmail = await sendMail({
    from: 'MicronsHub Contact Form <info@micronshub.eu>',
    to: ['info@micronshub.eu', 'dimitrisvard@hotmail.com'],
    subject: isRfqSubmission ? `🚨 New RFQ Request - ${rfqNumber}` : `New Contact Form Submission: ${subject || 'General Inquiry'}`,
    html: isRfqSubmission ? `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #dc2626;">🚨 New RFQ Request Received</h2>
        <div style="background: #fef2f2; border: 2px solid #fecaca; padding: 25px; border-radius: 12px; margin: 20px 0;">
          <h3 style="color: #dc2626; margin-top: 0;">RFQ Details</h3>
          <p><strong>RFQ Number:</strong> ${rfqNumber}</p>
          <p><strong>Company:</strong> ${companyName}</p>
          <p><strong>Contact Person:</strong> ${name}</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
        </div>
        <div style="background: #f0f9ff; padding: 15px; border-radius: 8px; margin: 15px 0;">
          <p style="color: #1e40af; font-size: 14px; margin: 0; font-weight: bold;">📋 Action Required:</p>
          <p style="color: #1e40af; font-size: 14px; margin: 5px 0 0 0;">Please review the quote request in the admin dashboard and prepare a response within 24 hours.</p>
        </div>
        <div style="margin-top: 30px; padding: 20px; background: #ecfdf5; border-radius: 8px;">
          <p style="margin: 0; color: #065f46;"><strong>Reply directly to:</strong> ${email}</p>
        </div>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
        <p style="color: #64748b; font-size: 14px;">This email was sent from the MicronsHub RFQ system at ${new Date().toLocaleString()}</p>
      </div>
    ` : `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2563eb;">New Contact Form Submission</h2>
        <div style="background: #f8fafc; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h3 style="color: #1e293b; margin-top: 0;">Contact Details</h3>
          <p><strong>Name:</strong> ${name}</p>
          <p><strong>Email:</strong> ${email}</p>
          <p><strong>Phone:</strong> ${phone || 'Not provided'}</p>
          <p><strong>Subject:</strong> ${subject || 'General Inquiry'}</p>
        </div>
        <div style="background: #f1f5f9; padding: 20px; border-radius: 8px;">
          <h3 style="color: #1e293b; margin-top: 0;">Message</h3>
          <p style="white-space: pre-wrap;">${message}</p>
        </div>
        <div style="margin-top: 30px; padding: 20px; background: #ecfdf5; border-radius: 8px;">
          <p style="margin: 0; color: #065f46;"><strong>Reply directly to:</strong> ${email}</p>
        </div>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 30px 0;">
        <p style="color: #64748b; font-size: 14px;">This email was sent from the MicronsHub contact form at ${new Date().toLocaleString()}</p>
      </div>
    `,
    replyTo: email
  });

  const lang = customerLanguage(req.body.language);
  const reply = isRfqSubmission ? rfqConfirmation(lang, name, rfqNumber) : contactReply(lang, name, message);
  const customerEmail = await sendCopy({
    from: 'MicronsHub <info@micronshub.eu>',
    to: [email],
    subject: reply.subject,
    html: reply.html,
  });

  return res.status(200).json({
    success: true,
    message: 'Email sent successfully',
    companyEmailId: companyEmail.data?.id,
    customerEmailId: customerEmail.data?.id
  });
}

// ─── RFQ confirmation emails ───
async function handleRfq(req, res) {
  const { customerName, customerEmail, companyName, rfqNumber } = req.body;

  if (!customerName || !customerEmail || !companyName || !rfqNumber) {
    return res.status(400).json({ error: 'Missing required fields: customerName, customerEmail, companyName, rfqNumber' });
  }

  const confirmation = rfqConfirmation(customerLanguage(req.body.language), customerName, rfqNumber);
  const confirmationEmail = await sendCopy({
    from: 'MicronsHub <info@micronshub.eu>',
    to: [customerEmail],
    subject: confirmation.subject,
    html: confirmation.html,
  });

  const notificationEmail = await sendMail({
    from: 'MicronsHub System <info@micronshub.eu>',
    to: ['dimitrisvard@hotmail.com', 'info@micronshub.eu'],
    subject: `🚨 New Quote Request Received - ${rfqNumber}`,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #dc2626; font-size: 28px; margin: 0;">🚨 New Quote Request Alert</h1>
          <p style="color: #64748b; font-size: 16px; margin: 5px 0 0 0;">Microns Hubs Quotation System</p>
        </div>
        <div style="background: #fef2f2; border: 2px solid #fecaca; padding: 25px; border-radius: 12px; margin: 20px 0;">
          <h2 style="color: #dc2626; font-size: 22px; margin: 0 0 20px 0;">Quote Request Details</h2>
          <div style="background: white; padding: 20px; border-radius: 8px; margin: 15px 0;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 15px;">
              <div style="flex: 1;"><p style="color: #374151; font-size: 14px; margin: 0; font-weight: bold;">Quote ID:</p><p style="color: #1f2937; font-size: 18px; margin: 5px 0 0 0; font-family: monospace;">${rfqNumber}</p></div>
              <div style="flex: 1;"><p style="color: #374151; font-size: 14px; margin: 0; font-weight: bold;">Company:</p><p style="color: #1f2937; font-size: 16px; margin: 5px 0 0 0;">${companyName}</p></div>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 15px;">
              <div style="flex: 1;"><p style="color: #374151; font-size: 14px; margin: 0; font-weight: bold;">Contact Person:</p><p style="color: #1f2937; font-size: 16px; margin: 5px 0 0 0;">${customerName}</p></div>
              <div style="flex: 1;"><p style="color: #374151; font-size: 14px; margin: 0; font-weight: bold;">Email:</p><p style="color: #2563eb; font-size: 16px; margin: 5px 0 0 0;"><a href="mailto:${customerEmail}" style="color: #2563eb; text-decoration: none;">${customerEmail}</a></p></div>
            </div>
            <div style="margin-top: 15px; padding-top: 15px; border-top: 1px solid #e5e7eb;">
              <p style="color: #374151; font-size: 14px; margin: 0; font-weight: bold;">Submission Time:</p>
              <p style="color: #1f2937; font-size: 14px; margin: 5px 0 0 0;">${new Date().toLocaleString()}</p>
            </div>
          </div>
          <div style="background: #f0f9ff; padding: 15px; border-radius: 8px; margin: 15px 0;">
            <p style="color: #1e40af; font-size: 14px; margin: 0; font-weight: bold;">📋 Action Required:</p>
            <p style="color: #1e40af; font-size: 14px; margin: 5px 0 0 0;">Please review the quote request in the admin dashboard and prepare a response within 24 hours.</p>
          </div>
        </div>
        <div style="text-align: center; margin: 30px 0; padding: 20px; background: #f8fafc; border-radius: 8px;">
          <p style="color: #64748b; font-size: 12px; margin: 0;">This is an automated notification from the Microns Hubs quotation system.</p>
        </div>
      </div>
    `,
  });

  return res.status(200).json({ success: true, confirmationEmail, notificationEmail, message: 'Both emails sent successfully' });
}

// ─── RFQ with PDF attachment ───
async function handleRfqPdf(req, res) {
  const { customerName, customerEmail, companyName, rfqNumber, pdfBase64, pdfFileName } = req.body;

  if (!customerName || !customerEmail || !companyName || !rfqNumber || !pdfBase64) {
    return res.status(400).json({ error: 'Missing required fields: customerName, customerEmail, companyName, rfqNumber, pdfBase64' });
  }

  const pdfBuffer = Buffer.from(pdfBase64, 'base64');
  if (pdfBuffer.length > PDF_MAX_BYTES) {
    return res.status(413).json({ error: `The PDF is too large to send by e-mail (${Math.round(pdfBuffer.length / 1048576)} MB, at most 5 MB).`, success: false });
  }
  if (pdfBuffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return res.status(400).json({ error: 'The attachment is not a PDF.', success: false });
  }

  const lang = requestLanguage({ language: req.body.language, country: req.body.country });
  // This staff-only action is not HTML-escaped by the site gate (unlike the public ones): escape the values here.
  const safeName = escText(customerName);
  const safeCompany = escText(companyName);
  const safeNumber = escText(rfqNumber);
  const q = (key, vars) => ct(lang, 'quote_sent', key, vars);
  const vars = { number: safeNumber };
  const link = portalLink(req.body.quoteLink);
  const portal = link
    ? `<p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 15px 0;">${q('portal')}</p>
            <p style="margin: 0 0 20px 0;"><a href="${escText(link)}" style="display: inline-block; padding: 12px 20px; background: #007C7C; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;">${q('portal_button')}</a></p>
            `
    : '';
  const emailResult = await sendMail({
    from: 'MicronsHub Quotations <info@micronshub.eu>',
    to: [customerEmail],
    subject: fillTemplate(customerTemplate(lang, 'quote_sent', 'subject'), { number: rfqNumber }),
    html: `
      <div lang="${lang}" style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff;">
        <div style="background: linear-gradient(135deg, #1e40af 0%, #3b82f6 100%); padding: 30px; text-align: center; border-radius: 8px 8px 0 0;">
          <img src="https://micronshub.eu/logo.png" alt="Microns Hub" style="height: 60px; margin-bottom: 15px;" />
        </div>
        <div style="padding: 30px; background: #ffffff;">
          <div style="margin-bottom: 25px;">
            <h2 style="color: #1f2937; font-size: 20px; margin: 0 0 15px 0;">${greetingHtml(lang, safeName)}</h2>
            <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 15px 0;">${q('intro', vars)}</p>
            <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 15px 0;">${q('accept')}</p>
            ${portal}<p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 0 0 20px 0;">${q('questions')}</p>
          </div>
          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 20px; margin: 20px 0;">
            <h3 style="color: #1e40af; font-size: 18px; margin: 0 0 15px 0; font-weight: bold;">${q('details')}</h3>
            <div style="display: flex; flex-direction: column; gap: 8px;">
              <div style="display: flex; justify-content: space-between;"><span style="color: #64748b; font-weight: 500;">${q('ref')}:</span><span style="color: #1f2937; font-weight: bold;">${safeNumber}</span></div>
              <div style="display: flex; justify-content: space-between;"><span style="color: #64748b; font-weight: 500;">${q('company')}:</span><span style="color: #1f2937; font-weight: bold;">${safeCompany}</span></div>
              <div style="display: flex; justify-content: space-between;"><span style="color: #64748b; font-weight: 500;">${q('contact')}:</span><span style="color: #1f2937; font-weight: bold;">${safeName}</span></div>
              <div style="display: flex; justify-content: space-between;"><span style="color: #64748b; font-weight: 500;">${q('date')}:</span><span style="color: #1f2937; font-weight: bold;">${new Date().toISOString().slice(0, 10)}</span></div>
            </div>
          </div>
          <p style="color: #374151; font-size: 16px; line-height: 1.6; margin: 20px 0 0 0;">${ct(lang, 'common', 'regards')}<br>Microns Hub<br><a href="mailto:info@micronshub.eu" style="color: #3b82f6; text-decoration: none;">info@micronshub.eu</a> | <a href="tel:+306970077401" style="color: #3b82f6; text-decoration: none;">${escText(CONTACT_PHONE)}</a></p>
        </div>
        <div style="background: #1f2937; color: #9ca3af; padding: 20px; text-align: center; border-radius: 0 0 8px 8px;">
          <p style="margin: 0 0 10px 0; font-size: 14px;"><strong>Microns Hub</strong></p>
          <p style="margin: 0; font-size: 12px;">Industrial Area, Street B 4, 71601 Heraklion, Greece | VAT ID: EL803129638</p>
          <p style="margin: 10px 0 0 0; font-size: 12px;"><a href="https://micronshub.eu" style="color: #3b82f6; text-decoration: none;">www.micronshub.eu</a></p>
        </div>
      </div>
    `,
    attachments: [
      {
        filename: pdfFileName || `quote_${rfqNumber}.pdf`,
        content: pdfBuffer,
        contentType: 'application/pdf'
      }
    ]
  });

  return res.status(200).json({ success: true, message: 'RFQ PDF email sent successfully', emailId: emailResult.data?.id });
}

export default async function handler(req, res) {
  setCors(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const action = req.body?.action || new URL(req.url, 'http://localhost').searchParams.get('action') || 'email';

    switch (action) {
      case 'contact':
        return await handleContact(req, res);
      case 'rfq':
        return await handleRfq(req, res);
      case 'rfq-pdf':
        return await handleRfqPdf(req, res);
      case 'email':
      default:
        return await handleEmail(req, res);
    }
  } catch (error) {
    console.error('Email handler error:', error);
    return res.status(500).json({ error: 'Failed to process email request', details: error.message, success: false });
  }
}
