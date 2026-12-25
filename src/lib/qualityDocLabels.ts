// Names of the quality documents in the visitor's language (roadmap WP 4.5): the quote form, the customer portal and the
// partner portal. The same words stand on the offer PDF (quote-pdf-messages.ts, a test compares them).
import type { QualityDoc } from '../../workers/shared/src/business/quality-docs';

type Translate = (key: string, fallback: string) => string;

export function qualityDocLabel(t: Translate, kind: QualityDoc): string {
  switch (kind) {
    case 'dimensional_report': return t('mh_qdoc_dimensional_report', 'Dimensional report with photos');
    case 'material_certificate': return t('mh_qdoc_material_certificate', 'Material document from the material supplier');
    case 'certificate_of_conformance': return t('mh_qdoc_certificate_of_conformance', 'Declaration that the parts match the order');
    case 'first_article_inspection': return t('mh_qdoc_first_article_inspection', 'First-part inspection report');
  }
}
