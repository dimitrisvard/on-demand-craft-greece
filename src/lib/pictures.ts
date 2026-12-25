// Sketches and photos in the forms (roadmap WP 2.6, flag quote.sketch_upload): names and the two small helpers a page
// needs at once. Reading and converting a photo is loaded only when somebody adds one: ./preparePicture.ts.

/** Formats the switch adds to the lists that JPG and PNG are already on. */
export const SKETCH_EXTENSIONS = ['webp', 'heic'] as const;

export const isPicture = (name: string): boolean => /\.(jpe?g|png|webp|heic)$/i.test(name);
/** True when every browser shows the format; HEIC is offered as a file. */
export const isShownPicture = (name: string): boolean => /\.(jpe?g|png|webp)$/i.test(name);

/**
 * The files as they are uploaded: every picture among them goes through ./preparePicture.ts. `refused` holds the names
 * of files that are named like a picture and are none. When that module cannot be loaded the files go as they are: the
 * server checks and cleans them as well.
 */
export async function preparedForUpload(files: File[]): Promise<{ files: File[]; refused: string[] }> {
  if (!files.some((f) => isPicture(f.name))) return { files, refused: [] };
  const module = await import('./preparePicture').catch(() => null);
  return module ? module.preparePictures(files, isPicture) : { files, refused: [] };
}

/** The name a file is stored under, as far as two names meet there: api/files.ts sanitizeName(), so "ä.jpg" is "ö.jpg". */
const storedAs = (name: string): string => name.replace(/[^a-zA-Z0-9.-]/g, '_').toLowerCase();

/** Phones call every new photo image.jpg: a second file of the same name in one folder gets a number. */
export function uniqueNames(files: File[], taken: readonly string[]): File[] {
  const used = new Set(taken.map(storedAs));
  return files.map((f) => {
    const dot = f.name.lastIndexOf('.');
    const [base, ext] = dot > 0 ? [f.name.slice(0, dot), f.name.slice(dot)] : [f.name, ''];
    let name = f.name;
    for (let n = 2; used.has(storedAs(name)); n++) name = `${base}-${n}${ext}`;
    used.add(storedAs(name));
    return name === f.name ? f : new File([f], name, { type: f.type });
  });
}
