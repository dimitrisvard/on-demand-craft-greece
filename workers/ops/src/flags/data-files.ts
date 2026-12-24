// The data files a flag can need (FlagNeed kind 'data_file', workers/shared/src/flags/registry.ts): file name as the
// flag list spells it -> the imported JSON. A package that ships a flag with such a need adds one line here, e.g.
//   'data/bend-rules.json': bendRules,
// A file is ready when it is a JSON object or list that is not marked as an example: neither "status": "example" nor
// "example": true at the top level. A file that is not listed here counts as not ready.

export const FLAG_DATA_FILES: Readonly<Record<string, unknown>> = Object.freeze({});

/** True when the file is listed and not marked as an example. */
export function isDataFileReady(file: string, files: Readonly<Record<string, unknown>> = FLAG_DATA_FILES): boolean {
  const data = Object.prototype.hasOwnProperty.call(files, file) ? files[file] : null;
  if (typeof data !== 'object' || data === null) return false;
  if (Array.isArray(data)) return data.length > 0;
  const { status, example } = data as Record<string, unknown>;
  return status !== 'example' && example !== true;
}
