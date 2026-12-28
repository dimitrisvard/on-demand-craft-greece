// S3 storage helpers for RFQ files.
//
// All AWS operations run server-side via /api/s3 so that AWS credentials are
// never bundled into the browser. The public function signatures are unchanged,
// so existing callers continue to work without modification.
import { isPicture } from '../lib/pictures';
import { callS3 } from './s3Api';

const SCOPE = 'rfq' as const;

export type UploadProgress = (fraction: number) => void;

/** Why an upload failed, in words the form can show. */
export class UploadError extends Error {
  constructor(public readonly reason: 'not_allowed' | 'too_large' | 'type' | 'content' | 'network' | 'server', message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

/** One PUT with progress; resolves on 2xx, rejects with the HTTP status (0 for a network or CORS failure). */
function putWithProgress(url: string, file: File, contentType: string, onProgress?: UploadProgress): Promise<void> {
  if (!onProgress) {
    // No progress wanted: plain fetch. Rejects with the HTTP status, or 0 when the request could not be sent.
    return fetch(url, { method: 'PUT', headers: { 'Content-Type': contentType }, body: file }).then(
      (res) => (res.ok ? undefined : Promise.reject(res.status)),
      () => Promise.reject(0),
    );
  }
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (onProgress && e.lengthComputable && e.total > 0) onProgress(Math.min(1, e.loaded / e.total));
    };
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(xhr.status));
    xhr.onerror = () => reject(0);
    xhr.onabort = () => reject(0);
    xhr.send(file);
  });
}

function presignFailure(err: unknown, file: File): UploadError {
  const text = err instanceof Error ? err.message : String(err);
  // Pictures have a lower limit of their own (quote.sketch_upload): as JPG the photo is made smaller before it is sent.
  if (/file_too_large/.test(text) && isPicture(file.name) && file.size <= 200 * 1024 * 1024) return new UploadError('content', 'This photo is too large. Please send it as JPG.');
  if (/file_too_large/.test(text)) return new UploadError('too_large', 'The file is larger than 200 MB.');
  if (/file_type_not_allowed/.test(text)) return new UploadError('type', 'This file type is not accepted.');
  if (/ 40[13] /.test(text) || /forbidden/.test(text)) return new UploadError('not_allowed', 'The upload was not allowed.');
  return new UploadError('server', 'The upload could not be started.');
}

/**
 * Uploads one RFQ file: presigned PUT to R2 first; when that PUT cannot be sent (network or CORS failure) or fails,
 * once more through the same-origin fallback URL the server returns with it. Resolves with the stored key and
 * rejects with an UploadError; it never resolves without a stored file.
 */
export const uploadRfqFile = async (file: File, prefix: string | undefined, onProgress?: UploadProgress): Promise<string> => {
  const contentType = file.type || 'application/octet-stream';
  let presigned: { uploadUrl: string; key: string; fallbackUrl?: string };
  try {
    presigned = await callS3<{ uploadUrl: string; key: string; fallbackUrl?: string }>('presign-upload', {
      fileName: file.name,
      contentType,
      prefix,
      scope: SCOPE,
      size: file.size,
    });
  } catch (err) {
    throw presignFailure(err, file);
  }
  try {
    await putWithProgress(presigned.uploadUrl, file, contentType, onProgress);
    return presigned.key;
  } catch (firstStatus) {
    if (!presigned.fallbackUrl) throw new UploadError('network', 'The file could not be sent.');
    try {
      onProgress?.(0);
      await putWithProgress(presigned.fallbackUrl, file, contentType, onProgress);
      return presigned.key;
    } catch (status) {
      if (status === 409 || firstStatus === 409) return presigned.key;
      if (status === 413) throw new UploadError('too_large', 'The file is too large for this upload route.');
      if (status === 415) throw new UploadError('content', 'This file is not a photo we can read.');
      throw new UploadError('network', 'The file could not be sent.');
    }
  }
};

/**
 * Upload a file to S3 via a server-issued presigned URL.
 * @param file The file to upload
 * @param prefix Optional prefix for the file path
 * @returns The file path (S3 key) if successful, null if failed
 */
export const uploadFileToS3 = async (file: File, prefix?: string): Promise<string | null> => {
  try {
    return await uploadRfqFile(file, prefix);
  } catch (error) {
    console.error('File upload failed:', error instanceof Error ? error.message : error);
    return null;
  }
};

export interface FileLinks {
  /** For the browser to read or open: on the site itself, so no cross-origin rule can refuse it. */
  viewUrl: string;
  /** Saves the file under its name and never leaves the page. */
  downloadUrl: string;
  /** Presigned URL of the store, for a server that fetches the file (the CAD services). */
  storageUrl: string;
}

/** The links of one stored file, or null when the server gives none. A file outside R2 has only the store's own URL. */
export const getFileLinks = async (filePath: string, downloadName?: string): Promise<FileLinks | null> => {
  try {
    const r = await callS3<{ url: string; viewUrl?: string; downloadUrl?: string }>('presign-download', {
      key: filePath,
      scope: SCOPE,
      links: true,
      ...(downloadName ? { downloadName } : {}),
    });
    if (!r.url) return null;
    return { storageUrl: r.url, viewUrl: r.viewUrl ?? r.url, downloadUrl: r.downloadUrl ?? r.url };
  } catch (error) {
    console.error('Error generating signed URL:', error);
    return null;
  }
};

/**
 * Get a short-lived URL the browser can read a file with (viewer, preview, new tab).
 * @param filePath The file path (S3 key)
 * @returns The signed URL if successful, null if failed
 */
export const getSignedUrl = async (filePath: string): Promise<string | null> => (await getFileLinks(filePath))?.viewUrl ?? null;

/** Same for a server that fetches the file: the CAD services accept only the store's own host. */
export const getStorageUrl = async (filePath: string): Promise<string | null> => (await getFileLinks(filePath))?.storageUrl ?? null;

/**
 * Delete a file from S3.
 * @param filePath The file path (S3 key)
 * @returns true if successful, false if failed
 */
export const deleteFileFromS3 = async (filePath: string): Promise<boolean> => {
  try {
    await callS3('delete', { key: filePath, scope: SCOPE });
    return true;
  } catch (error) {
    console.error('Error deleting file from S3:', error);
    return false;
  }
};

/**
 * Delete an entire folder from S3 by prefix.
 * Useful when deleting an RFQ and all of its associated files.
 * @param folderPrefix The folder prefix to delete (e.g., "RFQ-12345678-1/")
 * @returns true if any object was deleted, false otherwise
 */
export const deleteFolderFromS3 = async (folderPrefix: string): Promise<boolean> => {
  try {
    const { success } = await callS3<{ success: boolean; deletedCount: number }>(
      'delete-folder',
      { prefix: folderPrefix, scope: SCOPE }
    );
    return !!success;
  } catch (error) {
    console.error('Error deleting folder from S3:', error);
    return false;
  }
};
