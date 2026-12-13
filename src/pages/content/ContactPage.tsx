import React from 'react';
import ContentPageLayout from '@/components/content/ContentPageLayout';
import ContactForm from '@/components/contact/ContactForm';

/**
 * Contact (mockup Contact.dc.html): a short page. The four-field form, "Need a price?" with the quote link, the
 * direct contact details from FACTS with an OpenStreetMap link, then the FAQ. No office hours and no reply-time
 * promise (both unconfirmed).
 */
const ContactPage: React.FC = () => <ContentPageLayout slug="contact" messageSlot={<ContactForm />} />;

export default ContactPage;
