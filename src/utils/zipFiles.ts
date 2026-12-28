// One zip of stored RFQ files, for "Download All" of a request, an order and a part.
//
// Rule (QA of 28 December 2026, P0-1): all files or none. A file that cannot be fetched is named in the error and no zip is
// made, so nobody works from an incomplete set. Two files with the same name in one folder are both kept.

import { getSignedUrl } from './awsS3Storage';

export interface ZipEntry {
  /** Path in the file store (rfq_files.file_path). */
  path: string;
  name: string;
  folder?: string;
}

export class FilesNotFetchedError extends Error {
  constructor(public readonly names: string[]) {
    super(`No zip was made, because ${names.length === 1 ? 'this file' : `these ${names.length} files`} could not be downloaded: ${names.join(', ')}.`);
    this.name = 'FilesNotFetchedError';
  }
}

/** Paths inside the zip; a name used twice gets a number. */
export function zipPaths(entries: readonly ZipEntry[]): string[] {
  const used = new Set<string>();
  return entries.map(({ name, folder }) => {
    const clean = name.replace(/[/\\]/g, '_') || 'file';
    const dot = clean.lastIndexOf('.') > 0 ? clean.lastIndexOf('.') : clean.length;
    let path = '';
    for (let n = 1; path === '' || used.has(path.toLowerCase()); n++) {
      path = `${folder ? `${folder}/` : ''}${clean.slice(0, dot)}${n > 1 ? ` (${n})` : ''}${clean.slice(dot)}`;
    }
    used.add(path.toLowerCase());
    return path;
  });
}

async function fetchStored(path: string): Promise<ArrayBuffer | null> {
  const url = await getSignedUrl(path);
  if (!url) return null;
  try {
    const res = await fetch(url);
    return res.ok ? await res.arrayBuffer() : null;
  } catch {
    return null;
  }
}

export async function zipStoredFiles(entries: readonly ZipEntry[]): Promise<Blob> {
  const bodies = await Promise.all(entries.map((e) => fetchStored(e.path)));
  const missing = entries.filter((_, i) => bodies[i] === null).map((e) => e.name);
  if (missing.length > 0) throw new FilesNotFetchedError(missing);
  const zip = new (await import('jszip')).default();
  zipPaths(entries).forEach((path, i) => zip.file(path, bodies[i] as ArrayBuffer));
  return zip.generateAsync({ type: 'blob' });
}

export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
