import React, { useState, useEffect } from 'react';
import { Box, FileText, Trash2, Download, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { getRfqFiles, deleteRfqFile, downloadAndSaveRfqFile } from '@/utils/rfqFileStorage';
import { getSignedUrl } from '@/utils/awsS3Storage';
import PictureThumb from '@/components/rfq/PictureThumb';
import ErrorBoundary from '@/components/ErrorBoundary';
import ThreeDViewerModal from '@/components/ThreeDViewerModal';

interface FileItem {
  id: string;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  rfq_id: string;
  part_id: string | null;
  created_at: string;
  signedUrl?: string;
}

interface RfqFileListProps {
  rfqId: string;
  partId?: string;
  onRefreshRequest?: () => void;
}

const RfqFileList: React.FC<RfqFileListProps> = ({ 
  rfqId, 
  partId, 
  onRefreshRequest 
}) => {
  const [files, setFiles] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerFile, setViewerFile] = useState<FileItem | null>(null);
  const { toast } = useToast();

  // Helper: Check if file is a 3D model
  const is3DFile = (name: string) => {
    const ext = name.toLowerCase();
    return ext.endsWith('.stl') || ext.endsWith('.obj') || ext.endsWith('.glb') || ext.endsWith('.gltf') || ext.endsWith('.step') || ext.endsWith('.stp') || ext.endsWith('.dxf');
  };

  // Helper: Open 3D viewer modal for a file
  const handleOpen3DViewer = async (file: FileItem) => {
    try {
      const url = await getSignedUrl(file.file_path);
      if (url) {
        const fileWithSignedUrl = { ...file, signedUrl: url };
        setViewerFile(fileWithSignedUrl);
        setViewerOpen(true);
      } else {
        toast({
          title: "Error",
          description: "Failed to generate file URL for 3D viewer",
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error('Error opening 3D viewer:', error);
      toast({
        title: "Error",
        description: "Failed to open 3D viewer",
        variant: "destructive",
      });
    }
  };

  useEffect(() => {
    fetchFiles();
  }, [rfqId, partId]);

  const fetchFiles = async () => {
    setLoading(true);
    try {
      console.log(`Fetching files for rfqId=${rfqId}, partId=${partId || 'none'}`);
      const data = await getRfqFiles(rfqId, partId);
      console.log('Files fetched:', data);
      setFiles(data as FileItem[]);
    } catch (error) {
      console.error('Error fetching files:', error);
      toast({
        title: "Error",
        description: "Failed to load files",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async (file: FileItem) => {
    setDownloadingFileId(file.id);
    try {
      console.log(`Downloading file: ${file.file_name}, path: ${file.file_path}`);
      await downloadAndSaveRfqFile(file.file_path, file.file_name);
      toast({
        title: "Success",
        description: `Downloaded ${file.file_name}`,
      });
    } catch (error: any) {
      console.error("Download error:", error);
      toast({
        title: "Download failed",
        description: error.message || "Failed to download file",
        variant: "destructive",
      });
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleDelete = async (file: FileItem) => {
    if (confirm(`Are you sure you want to delete ${file.file_name}?`)) {
      setDeletingFileId(file.id);
      try {
        console.log(`Deleting file: ${file.file_name}, id: ${file.id}, path: ${file.file_path}`);
        const success = await deleteRfqFile(file.file_path, file.id);
        
        if (success) {
          toast({
            title: "Success",
            description: `Deleted ${file.file_name}`,
          });
          
          // Refresh the file list
          fetchFiles();
          
          // Call the refresh callback if provided
          if (onRefreshRequest) {
            onRefreshRequest();
          }
        } else {
          throw new Error("Delete operation failed");
        }
      } catch (error: any) {
        console.error("Delete error:", error);
        toast({
          title: "Delete failed",
          description: error.message || "Failed to delete file",
          variant: "destructive",
        });
      } finally {
        setDeletingFileId(null);
      }
    }
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
  };

  const getFileIcon = (fileType: string) => {
    // Here you could add different icons based on file type
    return <FileText className="h-5 w-5 text-mh-teal" aria-hidden="true" />;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-[10px] border border-mh-rule bg-white p-4" role="status">
        <div className="flex flex-col items-center">
          <Loader2 className="h-6 w-6 animate-spin text-mh-teal motion-reduce:animate-none" aria-hidden="true" />
          <span className="mt-2 text-sm text-mh-muted">Loading files...</span>
        </div>
      </div>
    );
  }

  if (files.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-mh-rule-strong bg-white p-6">
        <span className="mb-2 grid h-11 w-11 place-items-center rounded-[10px] bg-mh-tint text-mh-teal"><FileText className="h-5 w-5" aria-hidden="true" /></span>
        <p className="text-sm text-mh-muted">No files found</p>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <div className="overflow-hidden rounded-[10px] border border-mh-rule bg-white">
        <ul className="divide-y divide-mh-rule">
          {files.map((file) => (
            <li key={file.id} className="flex min-h-[44px] items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-mh-paper">
              <div className="flex min-w-0 items-center space-x-3">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-mh-tint">
                  <PictureThumb file={file} className="h-10 w-10 rounded-lg object-cover" fallback={getFileIcon(file.file_type)} />
                </div>
                <div className="min-w-0">
                  <p className="font-mono text-[13px] font-medium text-mh-graphite [overflow-wrap:anywhere]">{file.file_name}</p>
                  <p className="font-mono text-xs text-mh-muted tabular-nums">
                    {formatFileSize(file.file_size)} • {new Date(file.created_at).toLocaleDateString()}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 space-x-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDownload(file)}
                  disabled={!!downloadingFileId}
                  className="h-8 w-8 p-0"
                >
                  {downloadingFileId === file.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                </Button>

                {/* 3D Viewer Button */}
                {is3DFile(file.file_name) && (
                  <Button
                    variant="outline"
                    size="icon"
                    title="View 3D"
                    onClick={() => handleOpen3DViewer(file)}
                    className="h-8 w-8 ml-1"
                  >
                    <Box className="h-4 w-4" role="img" aria-label="3D" />
                  </Button>
                )}
                
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDelete(file)}
                  disabled={!!deletingFileId}
                  className="h-8 w-8 p-0 text-red-700 hover:text-red-800"
                >
                  {deletingFileId === file.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      </div>

      {/* 3D Viewer Modal */}
      {viewerFile && (
        <ThreeDViewerModal
          open={viewerOpen}
          onClose={() => setViewerOpen(false)}
          fileUrl={viewerFile.signedUrl || ''}
          fileType={viewerFile.file_type}
          fileName={viewerFile.file_name}
        />
      )}
    </ErrorBoundary>
  );
};

export default RfqFileList;
