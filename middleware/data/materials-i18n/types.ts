// Shape of one language file of the material pages (middleware/data/materials-i18n/<lang>.json). English
// (en.json) is the source; every other file has exactly the same keys and list lengths. Format, translation rules
// and the validator: docs/rebuild/notes/i18n-materials-infra.md and scripts/rebuild/materials-i18n.mjs.
import type { ServiceId } from '../../types';
import type {
  CorrosionRating, DesignationSystem, MaterialFamily, PriceLevel, ProcessingKind, PropertyId, Rating, ValueWord,
} from '../materials';
import type { MaterialSlug } from '../materialSlugs';

export interface MaterialsLabelsText {
  /** "." or ",": applied to the decimal point of the property values. */
  decimalSeparator: string;
  breadcrumbHome: string;
  materials: string;
  onThisPage: string;
  gradeHeader: string;
  designationHeader: string;
  densityHeader: string;
  tensileHeader: string;
  maxTempHeader: string;
  ratingHeader: string;
  priceHeader: string;
  corrosionHeader: string;
  properties: string;
  propertyHeader: string;
  valueHeader: string;
  basisHeader: string;
  propertiesNote: string;
  designations: string;
  systemHeader: string;
  /** H2 of the processing section, one per kind. */
  processingTitle: Record<ProcessingKind, string>;
  processingLabel: Record<ProcessingKind, string>;
  /** "{rating} (printability)": marks a printability rating in a machinability column. */
  ratingPrintability: string;
  typicalTolerances: string;
  processesUsed: string;
  finishes: string;
  applications: string;
  designNotes: string;
  compare: string;
  compareIntro: string;
  thisPage: string;
  questions: string;
  others: string;
  allMaterials: string;
  familyCell: string;
  conditionCell: string;
  priceCell: string;
  processesCell: string;
  /** "{name}" is the material's shortName. */
  ctaTitle: string;
  ctaText: string;
  quote: string;
  engineer: string;
  quoteIn: string;
  valueWords: Record<ValueWord, string>;
  rating: Record<Rating, string>;
  corrosion: Record<CorrosionRating, string>;
  price: Record<PriceLevel, string>;
  property: Record<PropertyId, string>;
  designationSystem: Record<DesignationSystem, string>;
  family: Record<MaterialFamily, { label: string; intro: string }>;
  serviceNames: Record<ServiceId, string>;
}

export interface MaterialsIndexText {
  /** Head title, 50 to 60 characters, brand included. */
  metaTitle: string;
  /** Meta description, 130 to 155 characters. */
  metaDescription: string;
  h1: string;
  lead: string;
  readingTitle: string;
  readingText: string[];
  ctaTitle: string;
}

export interface MaterialText {
  /** Page H1 and display name. */
  name: string;
  /** Short grade name used inside sentences ("a part in 6061"). */
  shortName: string;
  metaTitle: string;
  metaDescription: string;
  lead: string;
  condition: string;
  /** Text of the designations that contain words (those without `value` in the data), keyed by system. */
  designations: Partial<Record<DesignationSystem, string>>;
  /** Basis of each property value (standard and condition, or "typical"), keyed by property id. */
  basis: Partial<Record<PropertyId, string>>;
  processingNotes: string[];
  tolerances: string;
  finishes: Array<{ name: string; note: string }>;
  priceNote: string;
  applications: Array<{ name: string; text: string }>;
  designNotes: string[];
  faq: Array<{ q: string; a: string }>;
}

export interface MaterialsText {
  lang: string;
  labels: MaterialsLabelsText;
  index: MaterialsIndexText;
  materials: Record<MaterialSlug, MaterialText>;
}
