// Standards that static page texts name, mapped to their outbound pool entries (SEO work order 2026-12-15, Phase 6.2
// "every standard named on a page is linked to its publisher page from the pool"). The pool data (designation,
// title, address) is in poolStandards.json, written by scripts/seo-repair/service-subs.ts, which also reads the ids
// below. Order = order of the printed list. A pattern matches the designation as every language keeps it.
export const NAMED_STANDARDS: ReadonlyArray<{ id: string; re: RegExp }> = [
  { id: 'iso-85741', re: /ISO\s?2768/u },
  { id: 'cen-en-573-3', re: /EN\s?573-3/u },
  { id: 'cen-en-755-2', re: /EN\s?755-2/u },
  { id: 'cen-en-10088-1-2023', re: /EN\s?10088(?:-1)?(?![-\d])/u },
  { id: 'cen-en-10088-3-2023', re: /EN\s?10088-3/u },
  { id: 'cen-en-10025-2-2019', re: /EN\s?10025-2/u },
  { id: 'cen-en-iso-683-1-2018', re: /EN\s?ISO\s?683-1/u },
  { id: 'cen-en-10028-1-2017', re: /EN\s?10028/u },
  { id: 'cen-en-1993-1-1-2022', re: /EN\s?1993-1-1(?!\d)/u },
  { id: 'cen-en-1993-1-2-2024', re: /EN\s?1993-1-2(?!\d)/u },
  { id: 'cen-en-10204-2004', re: /EN\s?10204/u },
  { id: 'cen-en-iso-1461-2022', re: /(?:EN\s?)?ISO\s?1461(?!\d)/u },
  { id: 'cen-en-12164', re: /EN\s?12164/u },
  { id: 'cen-en-12168', re: /EN\s?12168/u },
  { id: 'cen-en-13601', re: /EN\s?13601/u },
  { id: 'cen-en-1652', re: /EN\s?1652(?!\d)/u },
  { id: 'astm-b348', re: /B\s?348/u },
  { id: 'astm-f136', re: /F\s?136(?!\d)/u },
  { id: 'astm-f138', re: /F\s?138(?!\d)/u },
  { id: 'sae-ams2488f', re: /AMS\s?2488/u },
  { id: 'astm-a967', re: /A\s?967/u },
  { id: 'iso-85977', re: /ISO\s?1183/u },
  { id: 'iso-50590', re: /ISO\s?1043/u },
  { id: 'iso-75824', re: /ISO\s?527(?!\d)/u },
  { id: 'iso-60321', re: /ISO\s?9013/u },
  { id: 'iso-74514', re: /52900/u },
  { id: 'iso-64833', re: /ISO\s?12944/u },
  { id: 'iec-60297-3-100', re: /IEC\s?60297/u },
  { id: 'iso-81651', re: /ISO\s?3834/u },
  { id: 'iso-59752', re: /ISO\s?13485/u },
  { id: 'iso-88464', re: /ISO\s?9001/u },
];

/** Pool ids of the standards named in the texts, in list order. */
export function namedStandardIds(texts: ReadonlyArray<string | null | undefined>): string[] {
  const all = texts.filter(Boolean).join('\n');
  return NAMED_STANDARDS.filter((s) => s.re.test(all)).map((s) => s.id);
}
