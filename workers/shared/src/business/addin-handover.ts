// Files from the Fusion add-in to the quote form (roadmap WP 10.6): what goes between the add-in (apps/fusion-addin/),
// the site Worker (workers/site/src/api/addin-handover.ts), microns-ops (workers/ops/src/addin-handover/) and the quote
// form (src/components/quote-form/addinVisit.ts).
//
//   POST /api/addin-handover         from the add-in. Body = the bytes of the files one after the other, header
//                                    X-Handover-Files their names and sizes in the same order.
//        200 {token, expires_in} | {error: HandoverError}; never anything of the files
//   POST /api/addin-handover/open    from the quote form, {token, key}. The same body and header back.
//
// Rules
//   - One STEP file, then at most one DXF file (the flat pattern), together at most HANDOVER_MAX_BYTES.
//   - The token is used by ONE browser tab: `key` is random and made in that tab. The first tab that asks gets the files,
//     and may ask again (a reload) until its request is sent or the token ends; every other tab is refused.
//   - The header is base64url of JSON, because a header holds no other letters. A name is cleaned on both sides.
//   - apps/fusion-addin/tests/handover-vector.json holds an example both sides are tested with.

import type { ContentKind } from '../storage/pictures';

export const ADDIN_HANDOVER_PATH = '/api/addin-handover';
export const ADDIN_OPEN_PATH = '/api/addin-handover/open';
/** The page the add-in opens: /{lang}/addin-handover#<token>. */
export const ADDIN_PAGE = 'addin-handover';
export const FILES_HEADER = 'X-Handover-Files';
/** Name of the entry "token.key" in history.state of the tab the add-in opened. */
export const ADDIN_STATE = 'mhAddin';
/** Sent by the add-in. A web page of another site cannot send it: the browser would ask first and is refused. */
export const ADDIN_HEADER = 'X-Microns-Addin';
export const HANDOVER_MAX_BYTES = 20 * 1024 * 1024;
export const HANDOVER_TOKEN_MS = 60 * 60_000;
export const FILE_NAME_MAX = 120;
/** base64url of 32 random bytes: the token, and the key of the tab. */
export const HANDOVER_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** Token and key together, as the quote request names them (payload.addin_handover). */
export const HANDOVER_PAIR_RE = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})$/;

export type HandoverKind = Extract<ContentKind, 'step' | 'dxf'>;
export interface HandoverFile {
  name: string;
  size: number;
}
export interface HandoverAnswer {
  token: string;
  /** Seconds. */
  expires_in: number;
}
export type HandoverError =
  | 'invalid_request' | 'forbidden' | 'method_not_allowed' | 'payload_too_large' | 'content_not_accepted'
  | 'rate_limited' | 'ip_limit' | 'day_limit' | 'expired' | 'unavailable';

/** The kind a name claims, or null. */
export function kindOfName(name: string): HandoverKind | null {
  return /\.(step|stp)$/i.test(name) ? 'step' : /\.dxf$/i.test(name) ? 'dxf' : null;
}

/** A name without folders, control and direction characters, or null when nothing usable is left. */
export function cleanFileName(name: unknown): string | null {
  if (typeof name !== 'string') return null;
  const clean = name.normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}\\/:*?"<>|]/gu, '_').trim();
  return clean !== '' && [...clean].length <= FILE_NAME_MAX ? clean : null;
}

export function encodeFiles(files: readonly HandoverFile[]): string {
  const bytes = new TextEncoder().encode(JSON.stringify(files.map((f) => ({ name: f.name, size: f.size }))));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** The files of the header with their kinds by name, or null when it breaks a rule above. */
export function decodeFiles(header: string | null): Array<HandoverFile & { kind: HandoverKind }> | null {
  if (!header || header.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(header)) return null;
  let list: unknown;
  try {
    const raw = atob(header.replace(/-/g, '+').replace(/_/g, '/'));
    list = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(raw, (c) => c.charCodeAt(0))));
  } catch {
    return null;
  }
  if (!Array.isArray(list) || list.length < 1 || list.length > 2) return null;
  const files: Array<HandoverFile & { kind: HandoverKind }> = [];
  for (const [i, f] of (list as Array<Partial<HandoverFile> | null>).entries()) {
    const name = cleanFileName(f?.name);
    const kind = name === null ? null : kindOfName(name);
    const size = f?.size;
    if (name === null || kind !== (i === 0 ? 'step' : 'dxf') || typeof size !== 'number' || !Number.isInteger(size) || size <= 0) return null;
    files.push({ name, size, kind });
  }
  return files;
}
