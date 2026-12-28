import { countryKey } from '../../../workers/shared/src/business/fit-score';

export const countries = [
  // EU countries, plus the other EEA countries (Norway is a site language; Switzerland/UK: owner decision). Stored value: the English name.
  { code: 'AT', name: 'Austria' },
  { code: 'BE', name: 'Belgium' },
  { code: 'BG', name: 'Bulgaria' },
  { code: 'HR', name: 'Croatia' },
  { code: 'CY', name: 'Cyprus' },
  { code: 'CZ', name: 'Czech Republic' },
  { code: 'DK', name: 'Denmark' },
  { code: 'EE', name: 'Estonia' },
  { code: 'FI', name: 'Finland' },
  { code: 'FR', name: 'France' },
  { code: 'DE', name: 'Germany' },
  { code: 'GR', name: 'Greece' },
  { code: 'HU', name: 'Hungary' },
  { code: 'IE', name: 'Ireland' },
  { code: 'IT', name: 'Italy' },
  { code: 'LV', name: 'Latvia' },
  { code: 'LT', name: 'Lithuania' },
  { code: 'LU', name: 'Luxembourg' },
  { code: 'MT', name: 'Malta' },
  { code: 'NL', name: 'Netherlands' },
  { code: 'PL', name: 'Poland' },
  { code: 'PT', name: 'Portugal' },
  { code: 'RO', name: 'Romania' },
  { code: 'SK', name: 'Slovakia' },
  { code: 'SI', name: 'Slovenia' },
  { code: 'ES', name: 'Spain' },
  { code: 'SE', name: 'Sweden' },
  { code: 'IS', name: 'Iceland' },
  { code: 'LI', name: 'Liechtenstein' },
  { code: 'NO', name: 'Norway' },
];

/** The country choices in the reader's language; the stored value stays the English name the admin pages expect. */
export function countryOptions(lang: string): Array<{ value: string; label: string }> {
  let names: Intl.DisplayNames | null = null;
  try {
    names = new Intl.DisplayNames([lang], { type: 'region' });
  } catch {
    names = null;
  }
  return countries
    .map((c) => ({ value: c.name, label: names?.of(c.code) ?? c.name }))
    .sort((a, b) => a.label.localeCompare(b.label, lang));
}

/** The form's name of a stored country: a code or a name in any case ("greece", "GR", "Czechia"); '' when it is none of the list. */
export function formCountry(stored: unknown): string {
  if (typeof stored !== 'string' || !stored.trim()) return '';
  const key = countryKey(stored);
  const code = key === 'EL' ? 'GR' : key === 'UK' ? 'GB' : key;
  return countries.find((c) => c.code === code || c.name.toLowerCase() === key)?.name ?? '';
}
