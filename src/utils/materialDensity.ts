// Material density database (g/cm³) for weight estimation
// Sources: engineering handbooks, manufacturer specs
//
// The keys are for matching only and say "aluminum"; the names are for people and say "Aluminium". A material is found in
// both spellings ("Aluminium 5754 / 3.3535 / AlMg3" had no estimated weight before).

export interface MaterialInfo {
  name: string;
  density: number; // g/cm³
  category: string;
}

export const materialDensities: Record<string, MaterialInfo> = {
  // Aluminium alloys
  'aluminum': { name: 'Aluminium (General)', density: 2.70, category: 'Aluminium' },
  'aluminum 6061': { name: 'Aluminium 6061', density: 2.70, category: 'Aluminium' },
  'aluminum 6082': { name: 'Aluminium 6082', density: 2.71, category: 'Aluminium' },
  'aluminum 7075': { name: 'Aluminium 7075', density: 2.81, category: 'Aluminium' },
  'aluminum 5083': { name: 'Aluminium 5083', density: 2.66, category: 'Aluminium' },
  'aluminum 2024': { name: 'Aluminium 2024', density: 2.78, category: 'Aluminium' },
  'al 6061': { name: 'Aluminium 6061', density: 2.70, category: 'Aluminium' },
  'al 7075': { name: 'Aluminium 7075', density: 2.81, category: 'Aluminium' },

  // Steels
  'steel': { name: 'Steel (General)', density: 7.85, category: 'Steel' },
  'carbon steel': { name: 'Carbon Steel', density: 7.85, category: 'Steel' },
  'mild steel': { name: 'Mild Steel', density: 7.85, category: 'Steel' },
  'stainless steel': { name: 'Stainless Steel', density: 8.00, category: 'Steel' },
  'stainless steel 304': { name: 'SS 304', density: 8.00, category: 'Steel' },
  'stainless steel 316': { name: 'SS 316', density: 8.00, category: 'Steel' },
  'ss 304': { name: 'SS 304', density: 8.00, category: 'Steel' },
  'ss 316': { name: 'SS 316', density: 8.00, category: 'Steel' },
  'tool steel': { name: 'Tool Steel', density: 7.80, category: 'Steel' },
  'spring steel': { name: 'Spring Steel', density: 7.85, category: 'Steel' },

  // Copper & alloys
  'copper': { name: 'Copper', density: 8.96, category: 'Copper' },
  'brass': { name: 'Brass', density: 8.50, category: 'Copper' },
  'bronze': { name: 'Bronze', density: 8.80, category: 'Copper' },

  // Titanium
  'titanium': { name: 'Titanium', density: 4.51, category: 'Titanium' },
  'titanium grade 5': { name: 'Ti Grade 5 (Ti-6Al-4V)', density: 4.43, category: 'Titanium' },
  'titan': { name: 'Titanium', density: 4.51, category: 'Titanium' }, // the grades of the quote form say "Titan"
  'titan grade 5': { name: 'Ti Grade 5 (Ti-6Al-4V)', density: 4.43, category: 'Titanium' },
  'ti-6al-4v': { name: 'Ti-6Al-4V', density: 4.43, category: 'Titanium' },

  // Plastics
  'abs': { name: 'ABS', density: 1.05, category: 'Plastic' },
  'pla': { name: 'PLA', density: 1.24, category: 'Plastic' },
  'nylon': { name: 'Nylon (PA)', density: 1.14, category: 'Plastic' },
  'pa': { name: 'Nylon (PA)', density: 1.14, category: 'Plastic' },
  'pa6': { name: 'PA6', density: 1.14, category: 'Plastic' },
  'pa66': { name: 'PA66', density: 1.15, category: 'Plastic' },
  'peek': { name: 'PEEK', density: 1.32, category: 'Plastic' },
  'pom': { name: 'POM (Delrin)', density: 1.41, category: 'Plastic' },
  'delrin': { name: 'POM (Delrin)', density: 1.41, category: 'Plastic' },
  'acetal': { name: 'POM (Acetal)', density: 1.41, category: 'Plastic' },
  'acrylic': { name: 'Acrylic (PMMA)', density: 1.19, category: 'Plastic' },
  'pmma': { name: 'Acrylic (PMMA)', density: 1.19, category: 'Plastic' },
  'polycarbonate': { name: 'Polycarbonate', density: 1.20, category: 'Plastic' },
  'pc': { name: 'Polycarbonate', density: 1.20, category: 'Plastic' },
  'ptfe': { name: 'PTFE (Teflon)', density: 2.17, category: 'Plastic' },
  'teflon': { name: 'PTFE (Teflon)', density: 2.17, category: 'Plastic' },
  'pp': { name: 'Polypropylene', density: 0.91, category: 'Plastic' },
  'polypropylene': { name: 'Polypropylene', density: 0.91, category: 'Plastic' },
  'pe': { name: 'Polyethylene', density: 0.95, category: 'Plastic' },
  'hdpe': { name: 'HDPE', density: 0.95, category: 'Plastic' },
  'resin': { name: 'Resin (SLA)', density: 1.15, category: 'Plastic' },

  // Other metals
  'zinc': { name: 'Zinc', density: 7.13, category: 'Other Metal' },
  'magnesium': { name: 'Magnesium', density: 1.74, category: 'Other Metal' },
  'nickel': { name: 'Nickel', density: 8.91, category: 'Other Metal' },
  'inconel': { name: 'Inconel', density: 8.44, category: 'Other Metal' },
};

/**
 * Look up material density by name (fuzzy match)
 */
export function getMaterialDensity(materialName: string): number | null {
  if (!materialName) return null;

  const lower = materialName.toLowerCase().trim().replace(/aluminium/g, 'aluminum');

  // Direct match
  if (materialDensities[lower]) {
    return materialDensities[lower].density;
  }

  // Partial match: the longest name wins, so "stainless steel 321" is not read as "steel". A name made of letters counts as a
  // whole word only, so "plastic" is not read as "pla", nor "copper" as "pp"; "nylon6" still is nylon.
  const names = (key: string) => (/^[a-z]+$/.test(key) ? new RegExp(`(^|[^a-z])${key}(?![a-z])`).test(lower) : lower.includes(key));
  for (const [key, info] of Object.entries(materialDensities).sort((a, b) => b[0].length - a[0].length)) {
    if (names(key) || key.includes(lower)) {
      return info.density;
    }
  }

  return null;
}

/**
 * Calculate weight from volume and material
 * @param volumeMm3 Volume in mm³
 * @param materialName Material name string
 * @returns Weight in grams, or null if material not found
 */
export function calculateWeight(volumeMm3: number, materialName: string): number | null {
  const density = getMaterialDensity(materialName);
  if (density === null) return null;

  // Convert mm³ to cm³ (divide by 1000) then multiply by density (g/cm³)
  return (volumeMm3 / 1000) * density;
}

/**
 * Format volume for display. 1 dm³ = 1,000,000 mm³.
 */
export function formatVolume(volumeMm3: number): string {
  if (volumeMm3 >= 1_000_000) {
    return `${(volumeMm3 / 1_000_000).toFixed(2)} dm³`;
  }
  if (volumeMm3 >= 1000) {
    return `${(volumeMm3 / 1000).toFixed(2)} cm³`;
  }
  return `${volumeMm3.toFixed(1)} mm³`;
}

/**
 * Format weight for display
 */
export function formatWeight(weightGrams: number): string {
  if (weightGrams >= 1000) {
    return `${(weightGrams / 1000).toFixed(2)} kg`;
  }
  return `${weightGrams.toFixed(1)} g`;
}
