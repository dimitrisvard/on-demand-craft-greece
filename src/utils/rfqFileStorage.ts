import { supabase } from "@/integrations/supabase/client";
import { uploadFileToS3, getFileLinks, getSignedUrl, deleteFileFromS3 } from './awsS3Storage';
import { saveBlob, zipStoredFiles } from './zipFiles';
import { customerFiles, type PortalPart } from '@/components/customer-portal/portalQuote';

const BUCKET_NAME = 'rfq-files';

/**
 * Upload a file to S3 and store metadata in Supabase
 * @param file The file to upload
 * @param rfqId The RFQ ID to associate the file with
 * @param partId Optional part ID if the file is specific to a part
 * @returns Object with path and success status
 */
export const uploadRfqFile = async (
  file: File,
  rfqId: string,
  partId?: string
): Promise<{ path: string | null; success: boolean; error?: any }> => {
  try {
    console.log(`Starting upload process for file: ${file.name} (${file.size} bytes)`);
    console.log(`Upload destination: rfqId=${rfqId}, partId=${partId || 'none'}`);
    
    // Build the file path - organize by RFQ ID and optionally by part ID
    const folderPath = partId 
      ? `${rfqId}/${partId}` 
      : rfqId;
    
    // Upload to S3
    const filePath = await uploadFileToS3(file, folderPath);
    
    if (!filePath) {
      console.error('Failed to upload file to S3:', file.name);
      return { path: null, success: false, error: new Error('Failed to upload file to S3') };
    }
    
    // Store the file metadata in Supabase database
    const fileData = {
      rfq_id: rfqId,
      part_id: partId || null,
      file_name: file.name,
      file_path: filePath,
      // Some computers call a DXF 'application/dxf', a mark of the patterns our own old nesting stored (isOwnFlatPattern).
      file_type: /\.dxf$/i.test(file.name) ? 'image/vnd.dxf' : file.type || 'application/octet-stream',
      file_size: file.size
    };
    
    console.log('Saving file metadata to database:', fileData);
    
    const { error: dbError } = await supabase
      .from('rfq_files')
      .insert(fileData);
    
    if (dbError) {
      console.error('Error saving file metadata to database:', dbError);
      return { path: filePath, success: false, error: dbError };
    }
    
    console.log('File metadata saved successfully');

    return { path: filePath, success: true };
  } catch (error) {
    console.error('Exception during file upload:', error);
    return { path: null, success: false, error };
  }
};

/**
 * Get a list of files for a specific RFQ or part
 * @param rfqId The RFQ ID to get files for
 * @param partId Optional part ID to filter by
 * @returns Array of file metadata objects
 */
export const getRfqFiles = async (rfqId: string, partId?: string) => {
  try {
    console.log(`Fetching files for rfqId=${rfqId}, partId=${partId || 'none'}`);
    
    let query = supabase
      .from('rfq_files')
      .select('*')
      .eq('rfq_id', rfqId);
    
    if (partId) {
      query = query.eq('part_id', partId);
    }
    
    const { data, error, count } = await query.order('created_at', { ascending: false });
    
    if (error) {
      console.error('Error fetching RFQ files from database:', error);
      return [];
    }
    
    console.log(`Retrieved ${count || data?.length || 0} files from database`);
    if (data && data.length > 0) {
      console.log('Sample file data:', data[0]);
    }
    
    return data || [];
  } catch (error) {
    console.error('Exception fetching RFQ files:', error);
    return [];
  }
};

/**
 * Download a file by its path
 * @param path The file path in S3
 * @param fileName The name to save the file as
 * @returns Promise that resolves when download is complete
 */
export const downloadAndSaveRfqFile = async (path: string, fileName: string): Promise<void> => {
  try {
    console.log(`Downloading file from S3: ${path}`);
    
    const links = await getFileLinks(path, fileName);
    
    if (!links) {
      throw new Error('Failed to generate signed URL for file');
    }
    
    // Same-origin link that answers as an attachment: the page stays open
    const link = document.createElement('a');
    link.href = links.downloadUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } catch (error) {
    console.error('Error downloading file:', error);
    throw error;
  }
};

/**
 * Get a signed URL for a file
 * @param path The file path in S3
 * @param expiresIn Seconds until URL expires (default: 3600)
 * @returns The signed URL for the file
 */
export const getRfqFileUrl = async (path: string, expiresIn: number = 3600): Promise<string> => {
  try {
    const url = await getSignedUrl(path);
    if (!url) {
      throw new Error('Failed to generate signed URL for file');
    }
    return url;
  } catch (error) {
    console.error('Error getting file URL:', error);
    throw error;
  }
};

/**
 * Delete an RFQ file from S3 and Supabase
 * @param path The file path in S3
 * @param fileId The database ID for the file record
 */
export const deleteRfqFile = async (path: string, fileId: string): Promise<boolean> => {
  try {
    console.log(`Attempting to delete file: ${path}, ID: ${fileId}`);
    
    // Delete from S3
    const s3Success = await deleteFileFromS3(path);
    
    if (!s3Success) {
      console.error('Failed to delete file from S3:', path);
      return false;
    }
    
    // Delete from Supabase database
    const { error: dbError } = await supabase
      .from('rfq_files')
      .delete()
      .eq('id', fileId);
    
    if (dbError) {
      console.error('Error deleting file record from database:', dbError);
      return false;
    }
    
    return true;
  } catch (error) {
    console.error('Exception during file deletion:', error);
    return false;
  }
};

/**
 * Upload multiple files for an RFQ part and save their metadata
 * @param files Array of files to upload
 * @param rfqId RFQ ID
 * @param partId Part ID
 * @returns Array of upload results
 */
export const uploadFilesForRfqPart = async (
  files: File[],
  rfqId: string,
  partId: string
): Promise<{ success: boolean; uploadedCount: number; results: any[] }> => {
  if (!files.length) {
    return { success: false, uploadedCount: 0, results: [] };
  }
  
  console.log(`Bulk uploading ${files.length} files for rfqId=${rfqId}, partId=${partId}`);
  const results = [];
  let successCount = 0;
  
  try {
    for (const file of files) {
      const result = await uploadRfqFile(file, rfqId, partId);
      results.push(result);
      
      if (result.success) {
        successCount++;
      }
    }
    
    return {
      success: successCount > 0,
      uploadedCount: successCount,
      results
    };
  } catch (error) {
    console.error('Error in bulk file upload:', error);
    return {
      success: successCount > 0,
      uploadedCount: successCount,
      results
    };
  }
};

/**
 * Check if files exist for an RFQ part
 * @param rfqId RFQ ID
 * @param partId Part ID
 * @returns Boolean indicating if files exist
 */
export const checkFilesExistForPart = async (
  rfqId: string,
  partId: string
): Promise<boolean> => {
  try {
    const { data, error, count } = await supabase
      .from('rfq_files')
      .select('*', { count: 'exact' })
      .eq('rfq_id', rfqId)
      .eq('part_id', partId);
    
    if (error) {
      console.error('Error checking files for part:', error);
      return false;
    }
    
    return count ? count > 0 : false;
  } catch (error) {
    console.error('Exception checking files for part:', error);
    return false;
  }
};

/** Folder of a file inside the zip: what follows the request number in its path (e.g. part-Part-1). */
function zipFolder(filePath: string | null | undefined, rfqNumber: string): string {
  const parts = (filePath ?? '').split('/');
  const at = parts.findIndex((p) => p.includes(rfqNumber));
  return at < 0 ? '' : parts.slice(at + 1, -1).join('/');
}

/**
 * Download all files for an RFQ as a zip. Saves nothing and throws when a file cannot be fetched (zipFiles.ts names it).
 * @param rfqId The RFQ ID to download files for
 * @param rfqNumber The RFQ number for file naming
 * @param parts The parts of the request: a pattern our own nesting once stored stays out (customerFiles)
 * @returns The number of files in the zip
 */
export const downloadAllRfqFiles = async (rfqId: string, rfqNumber: string, parts: readonly PortalPart[]): Promise<number> => {
  const { data, error } = await supabase.from('rfq_files').select('file_name, file_path, file_type, source, part_id').eq('rfq_id', rfqId);
  if (error) throw new Error('The list of files could not be loaded. Please try again.');
  const files = customerFiles(data ?? [], parts);
  if (files.length === 0) throw new Error(`${rfqNumber} has no files.`);
  const zip = await zipStoredFiles(files.map((f) => ({ path: f.file_path, name: f.file_name, folder: zipFolder(f.file_path, rfqNumber) })));
  saveBlob(zip, `${rfqNumber}-Files.zip`);
  return files.length;
};
