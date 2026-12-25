// Address of the supplier enquiry form (roadmap WP 9.5): /{lang}/<slug>, the slug in the language of the page. The page is
// never indexed and stands in no sitemap, hreflang list or menu; only the footer links to it. While site.supplier_form is
// off it is a 404. No imports besides types.
import type { Lang } from '../types';

export const SUPPLIER_FORM_FLAG = 'site.supplier_form' as const;

export const SUPPLIER_FORM_SLUGS: Readonly<Record<Lang, string>> = {
  en: 'supplier-enquiry', de: 'lieferantenanfrage', fr: 'formulaire-fournisseurs', es: 'formulario-proveedores', it: 'modulo-fornitori', nl: 'formulier-leveranciers',
  pl: 'formularz-dla-dostawcow', pt: 'formulario-fornecedores', sv: 'formular-leverantorer', da: 'formular-leverandorer', fi: 'lomake-toimittajille', nb: 'skjema-leverandorer',
  hu: 'urlap-beszallitoknak', cs: 'formular-pro-dodavatele',
};

export const supplierFormPath = (lang: Lang): string => `/${lang}/${SUPPLIER_FORM_SLUGS[lang]}`;
export const isSupplierFormSlug = (lang: string, slug: string): boolean => (SUPPLIER_FORM_SLUGS as Readonly<Record<string, string>>)[lang] === slug;

/** The page in another language, for the language switcher; null when the path is not this page. */
export function translateSupplierFormPath(pathname: string, to: Lang): string | null {
  const m = /^\/([a-z]{2})\/([^/]+)\/?$/.exec(pathname);
  return m && isSupplierFormSlug(m[1], m[2]) ? supplierFormPath(to) : null;
}
