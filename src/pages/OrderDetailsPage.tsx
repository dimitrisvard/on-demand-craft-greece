import PictureThumb, { firstPicture } from '@/components/rfq/PictureThumb';
import React, { useEffect, useState, useRef, lazy, Suspense } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { supabase } from "@/integrations/supabase/client";
import { Order, OrderItem, Partner } from "@/types/customer";
import { BackToDashboardButton } from "@/components/dashboard/BackToDashboardButton";
import PersistentDashboardLayout from "@/components/dashboard/PersistentDashboardLayout";
import { useDashboardCrumb } from "@/components/dashboard/shell/DashboardShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CARD, DT, MONO, pill } from "@/components/dashboard/orders/opsStyles";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  Package,
  Download,
  Trash2,
  Factory,
  FileText,
  Edit3,
  Save,
  X,
  FileOutput,
  Box
} from "lucide-react";
import PartSpecsCard from '@/components/shared/PartSpecsCard';
import PurchaseCard from '@/components/shared/PurchaseCard';
import { fetchStaffPurchase } from '@/lib/purchaseTerms';
import { purchasePdfLines } from '@/utils/purchasePdf';
import OrderUpdatesPanel from '@/components/shared/OrderUpdatesPanel';
import CaseStudyPanel from '@/components/shared/CaseStudyPanel';

const PartThumbnail3D = lazy(() => import('@/components/shared/PartThumbnail3D'));
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import { 
  Dialog,
  DialogContent, 
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
// CustomerDetailsPanel replaced with inline card display
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { downloadAndSaveFile } from "@/utils/fileStorage";
import ThreeDViewerModal from '@/components/ThreeDViewerModal';
import { downloadAllRfqFiles, getRfqFiles } from '@/utils/rfqFileStorage';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { useAuth } from '@/contexts/AuthContext';
import { trackFileDownload, trackUserInteraction } from '@/utils/analytics';
import { type PartInfo } from '@/utils/technicalDrawingPdf';
import { generateManufacturingPdfWithFallback } from '@/utils/serverManufacturingPdf';
import { fetchWithAuth } from '@/utils/apiAuth';

interface QuoteFile {
  id: string;
  rfq_id: string;
  part_id?: string | null;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  created_at?: string;
}

interface QuoteRequestPart {
  id: string;
  name: string;
  material: string;
  material_other?: string;
  quantity: number;
  tolerance?: string;
  comments?: string;
  manufacturing_processes: string[];
  surface_finish?: string; // Added surface finish field
}

export default function OrderDetailsPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  useDashboardCrumb(order?.po_number || null);
  const [orderItems, setOrderItems] = useState<OrderItem[]>([]);
  const [customer, setCustomer] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [selectedPartnerId, setSelectedPartnerId] = useState("");
  const [isEditMode, setIsEditMode] = useState(false);
  const [assignLoading, setAssignLoading] = useState(false);
  const [quoteFiles, setQuoteFiles] = useState<QuoteFile[]>([]);
  const [parts, setParts] = useState<QuoteRequestPart[]>([]);
  const [partFiles, setPartFiles] = useState<Record<string, QuoteFile[]>>({});
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const { toast } = useToast();
  const pdfContentRef = useRef<HTMLDivElement>(null);
  // 3D Viewer modal state
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerFileUrl, setViewerFileUrl] = useState<string | null>(null);
  const [viewerFileType, setViewerFileType] = useState<string | null>(null);
  const [viewerFileName, setViewerFileName] = useState<string | null>(null);
  const [rfq, setRfq] = useState<any>(null);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});
  const { user } = useAuth();

  // Helper function to check if a file is a 3D model
  const is3DFile = (fileName: string): boolean => {
    const threeDExtensions = ['.stl', '.obj', '.fbx', '.dae', '.3ds', '.blend', '.max', '.ma', '.mb', '.c4d', '.step', '.stp', '.dxf', '.glb', '.gltf'];
    const extension = fileName.toLowerCase().substring(fileName.lastIndexOf('.'));
    return threeDExtensions.includes(extension);
  };
  const is3DRenderable = (name: string) => /\.(step|stp|stl|obj|glb|gltf)$/i.test(name);
  const findBest3DFile = (files: any[]) => files.find(f => is3DRenderable(f.file_name)) || files.find(f => is3DFile(f.file_name));

  useEffect(() => {
    fetchOrderDetails();
    fetchPartners();
  }, [id]);

  const fetchOrderDetails = async () => {
    if (!id) return;
    try {
      const { data: orderData, error: orderError } = await supabase
        .from('orders')
        .select('*, customers(*)')
        .eq('id', id)
        .single();
      if (orderError) throw orderError;
      let orderCustomer = orderData.customers;

      // Fetch order items
      const { data: itemsData, error: itemsError } = await supabase
        .from('order_items')
        .select('*')
        .eq('order_id', id);
      if (itemsError) throw itemsError;
      setOrderItems(itemsData as OrderItem[]);

      // Resolve the linked RFQ — prefer the direct rfq_id, but fall back to
      // matching on from_rfq_number when the link was lost (e.g. the RFQ's FK
      // was nulled). This lets an order still show its parts and 3D files
      // whenever the source RFQ still exists.
      let rfqData: any = null;
      if (orderData.rfq_id) {
        const { data, error: rfqError } = await supabase
          .from('rfqs')
          .select('*, customers(*)')
          .eq('id', orderData.rfq_id)
          .maybeSingle();
        if (rfqError) throw rfqError;
        rfqData = data;
      }
      if (!rfqData && (orderData as any).from_rfq_number) {
        const { data } = await supabase
          .from('rfqs')
          .select('*, customers(*)')
          .eq('rfq_number', (orderData as any).from_rfq_number)
          .maybeSingle();
        rfqData = data;
      }

      if (rfqData) {
        setRfq(rfqData);

        const typedRfq = rfqData as any;

        // Fall back to RFQ's customer if order doesn't have one
        if (!orderCustomer && typedRfq.customers) {
          orderCustomer = typedRfq.customers;
        }

        // If still no customer, build synthetic customer from RFQ contact fields
        if (!orderCustomer && (typedRfq.company_name || typedRfq.contact_email)) {
          orderCustomer = {
            id: null,
            company_name: typedRfq.company_name || '',
            first_name: typedRfq.contact_first_name || '',
            last_name: typedRfq.contact_last_name || '',
            contact_name: `${typedRfq.contact_first_name || ''} ${typedRfq.contact_last_name || ''}`.trim(),
            email: typedRfq.contact_email || '',
            phone: typedRfq.contact_phone || '',
            mobile: typedRfq.mobile || '',
            vat_tax_id: typedRfq.vat_id || '',
            street_address: typedRfq.address || '',
            address: typedRfq.address || '',
            city: typedRfq.city || '',
            zip_code: typedRfq.zip_code || '',
            country: typedRfq.country || '',
          };
        }

        // Defensive: parts_details may be undefined or not an array
        const partsDetails = typedRfq.parts_details;
        setParts(Array.isArray(partsDetails) ? partsDetails : []);
        // Fetch files from rfq_files and organize them by parts
        await fetchQuoteFiles(typedRfq.id, partsDetails);
      }

      setOrder({
        ...orderData as Order,
        customer_name: orderCustomer?.company_name
      });
      setCustomer(orderCustomer);
      if (orderData.partner_id) {
        setSelectedPartnerId(orderData.partner_id);
      }
    } catch (error: any) {
      console.error('Error fetching order details:', error);
      toast({
        title: 'Error',
        description: 'Failed to load order details',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  // Fetch and organize files by parts like in RFQ page
  const fetchQuoteFiles = async (rfqId: string, partsDetails: any[]) => {
    try {
      setIsProcessingFiles(true);
      console.log('Fetching quote files for RFQ:', rfqId);
      
      // Validate inputs
      if (!rfqId) {
        console.warn('No RFQ ID provided to fetchQuoteFiles');
        return;
      }
      
      if (!Array.isArray(partsDetails)) {
        console.warn('partsDetails is not an array:', partsDetails);
        return;
      }
      
      const files = await getRfqFiles(rfqId);
      console.log('Files retrieved:', files);
      setQuoteFiles(files as QuoteFile[]);
      
      // Organize files by parts
      const general: QuoteFile[] = [];
      const byPart: Record<string, QuoteFile[]> = {};
      
      // Get the list of part IDs from partsDetails
      const partIds = partsDetails.map(item => item.id).filter(Boolean);
      
      // Create mapping of part name to part ID for matching by name
      const partNameToId: Record<string, string> = {};
      partsDetails.forEach(item => {
        // Get the name property (could be 'name' or 'product_name')
        const itemName = item.name || item.product_name;
        if (!itemName) {
          console.warn('Item missing name property:', item);
          return;
        }
        
        // Clean part name for matching
        const cleanName = itemName.replace(/\s+/g, '-').toLowerCase();
        partNameToId[cleanName] = item.id;
        
        // Also add simplified versions
        if (cleanName.includes('part-')) {
          const simpleName = cleanName.replace('part-', '');
          partNameToId[simpleName] = item.id;
        }
        
        // Add the original name as well
        partNameToId[itemName.toLowerCase()] = item.id;
      });
      
      console.log('Part name to ID mapping:', partNameToId);
      
      files.forEach(file => {
        try {
          // First try using part_id if it exists
          if (file.part_id && partIds.includes(file.part_id)) {
            if (!byPart[file.part_id]) {
              byPart[file.part_id] = [];
            }
            byPart[file.part_id].push(file);
            console.log(`File ${file.file_name} associated with part_id: ${file.part_id}`);
          } 
          // Otherwise, try to match based on file path (looking for part-(name) pattern)
          else {
          let matchedPartId = null;
          
          // Try to extract part name from file path
          if (file.file_path) {
            console.log(`Analyzing file path for ${file.file_name}: ${file.file_path}`);
            
            // Extract folder names from path
            const pathParts = file.file_path.split('/');
            
            // Look for parts that match the expected pattern
            for (const pathPart of pathParts) {
              // Check for part-* pattern
              if (pathPart.toLowerCase().startsWith('part-')) {
                const partNameRaw = pathPart.substring(5); // Remove "part-" prefix
                const partNameClean = partNameRaw.toLowerCase();
                
                console.log(`Found part folder in path: ${pathPart}, extracted name: ${partNameRaw}`);
                
                // Try direct match with part IDs first
                for (const item of partsDetails) {
                  // Try with exact match
                  if (partNameClean === item.id.toLowerCase()) {
                    matchedPartId = item.id;
                    console.log(`Matched part by ID: ${matchedPartId}`);
                    break;
                  }
                }
                
                // If no match by ID, try matching with our name mapping
                if (!matchedPartId) {
                  // Try matching with our name mapping
                  for (const [name, id] of Object.entries(partNameToId)) {
                    if (partNameClean.includes(name) || name.includes(partNameClean)) {
                      matchedPartId = id;
                      console.log(`Matched part by name pattern: ${name} -> ${matchedPartId}`);
                      break;
                    }
                  }
                  
                  // Try matching directly with partsDetails
                  if (!matchedPartId) {
                    for (const item of partsDetails) {
                      const itemName = item.name || item.product_name;
                      if (!itemName) continue;
                      
                      const itemNameClean = itemName.toLowerCase().replace(/\s+/g, '-');
                      if (partNameClean.includes(itemNameClean) || 
                          itemNameClean.includes(partNameClean) ||
                          // Also try with numeric patterns like "part-1" matching "Part 1"
                          (partNameClean.match(/^\d+$/) && itemNameClean.includes(partNameClean))) {
                        matchedPartId = item.id;
                        console.log(`Matched part by name comparison: ${itemNameClean} -> ${matchedPartId}`);
                        break;
                      }
                    }
                  }
                }
                
                if (matchedPartId) break;
              }
            }
          }
          
          // If we found a matching part, add the file to that part
          if (matchedPartId) {
            if (!byPart[matchedPartId]) {
              byPart[matchedPartId] = [];
            }
            byPart[matchedPartId].push(file);
            
            // Attempt to update the database with the part_id if it's not set
            if (!file.part_id) {
              console.log(`Updating file ${file.id} with part_id ${matchedPartId}`);
              supabase
                .from('rfq_files')
                .update({ part_id: matchedPartId })
                .eq('id', file.id)
                .then(({ error }) => {
                  if (error) {
                    console.error(`Error updating part_id for file ${file.id}:`, error);
                  } else {
                    console.log(`Successfully updated part_id for file ${file.id}`);
                  }
                });
            }
          } else {
            // If no match found, add to general files
            general.push(file);
          }
        }
        } catch (fileError) {
          console.error('Error processing file:', file, fileError);
          // Add to general files as fallback
          general.push(file);
        }
      });
      
      console.log('General files:', general.length);
      console.log('Files by part:', Object.keys(byPart).map(k => `${k}: ${byPart[k].length}`));
      
      // Store the organized files in state for PDF generation
      setPartFiles(byPart);

      // Generate signed URLs for 3D files
      const allFiles = [...general, ...Object.values(byPart).flat()];
      const threeDFiles = allFiles.filter(f => is3DFile(f.file_name));
      const urlMap: Record<string, string> = {};
      await Promise.all(threeDFiles.map(async (f) => {
        const url = await getSignedUrl(f.file_path);
        if (url) urlMap[f.id] = url;
      }));
      setSignedUrls(urlMap);

    } catch (error) {
      console.error('Error fetching quote files:', error);
    } finally {
      setIsProcessingFiles(false);
    }
  };

  const fetchPartners = async () => {
    try {
      const { data, error } = await supabase
        .from('production_partners')
        .select('*')
        .eq('active', true)
        .order('company_name');

      if (error) throw error;
      
      const mappedData = data ? data.map(partner => ({
        ...partner,
        partner_id: partner.id
      })) as Partner[] : [];
      
      setPartners(mappedData);
    } catch (error: any) {
      console.error('Error fetching partners:', error);
    }
  };

  const handleDelete = async () => {
    if (!id) return;
    
    try {
      // First, get the order to find associated RFQ files
      const { data: orderData, error: orderFetchError } = await supabase
        .from('orders')
        .select('rfq_id')
        .eq('id', id)
        .single();
        
      if (orderFetchError) throw orderFetchError;

      // Delete associated files from AWS S3 if this order has an RFQ
      if (orderData?.rfq_id) {
        try {
          // Get RFQ number for folder deletion
          const { data: rfqData, error: rfqError } = await supabase
            .from('rfqs')
            .select('rfq_number')
            .eq('id', orderData.rfq_id)
            .single();
            
          if (!rfqError && rfqData?.rfq_number) {
            // Import the deleteFolderFromS3 function
            const { deleteFolderFromS3 } = await import('@/utils/awsS3Storage');
            
            // Delete the entire folder for this RFQ
            const success = await deleteFolderFromS3(rfqData.rfq_number);
            if (success) {
              console.log(`Successfully deleted S3 folder for RFQ ${rfqData.rfq_number}`);
            } else {
              console.log(`No files found to delete for RFQ ${rfqData.rfq_number}`);
            }
          }
        } catch (s3Error) {
          console.error("Error deleting files from S3:", s3Error);
          // Continue with order deletion even if S3 deletion fails
        }
      }

      // Delete order items
      const { error: itemsError } = await supabase
        .from('order_items')
        .delete()
        .eq('order_id', id);
        
      if (itemsError) throw itemsError;
        
      // Delete the order itself
      const { error: orderError } = await supabase
        .from('orders')
        .delete()
        .eq('id', id);
        
      if (orderError) throw orderError;
      
      toast({
        title: "Success",
        description: "Order deleted successfully",
      });
      
      navigate('/dashboard/orders');
    } catch (error: any) {
      console.error('Error deleting order:', error);
      toast({
        title: "Error",
        description: "Failed to delete order",
        variant: "destructive",
      });
    }
  };

  const [orderSequenceNum, setOrderSequenceNum] = useState<number>(1);

  // Fetch the sequential number for this order on its creation date
  useEffect(() => {
    if (!order) return;
    const fetchSequenceNumber = async () => {
      const orderDate = new Date(order.created_at);
      const startOfDay = new Date(orderDate.getFullYear(), orderDate.getMonth(), orderDate.getDate()).toISOString();
      const endOfDay = new Date(orderDate.getFullYear(), orderDate.getMonth(), orderDate.getDate() + 1).toISOString();

      const { data, error } = await supabase
        .from('orders')
        .select('id, created_at')
        .gte('created_at', startOfDay)
        .lt('created_at', endOfDay)
        .order('created_at', { ascending: true });

      if (!error && data) {
        const idx = data.findIndex(o => o.id === order.id);
        setOrderSequenceNum(idx >= 0 ? idx + 1 : 1);
      }
    };
    fetchSequenceNumber();
  }, [order]);

  const generateOrderId = () => {
    if (!order) return 'PO-DDMMYYYY-1';

    const orderDate = new Date(order.created_at);
    const day = String(orderDate.getDate()).padStart(2, '0');
    const month = String(orderDate.getMonth() + 1).padStart(2, '0');
    const year = orderDate.getFullYear();

    return `PO-${day}${month}${year}-${orderSequenceNum}`;
  };
  
  // Helper: Generate 3D model screenshot
  const generate3DModelScreenshot = async (partId: string): Promise<string | null> => {
    if (!order?.rfq_id) return null;
    
    try {
      // Get 3D files for this part
      const files = await getRfqFiles(order.rfq_id, partId);
      const modelFiles = files.filter(file => is3DFile(file.file_name));
      
      if (modelFiles.length === 0) return null;
      
      // Use the first 3D model file
      const modelFile = modelFiles[0];
      
      // Create a simple placeholder image with model information
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 150;
      const ctx = canvas.getContext('2d');
      
      if (ctx) {
        // Background
        ctx.fillStyle = '#2d3748';
        ctx.fillRect(0, 0, 200, 150);
        
        // Border
        ctx.strokeStyle = '#4a5568';
        ctx.lineWidth = 2;
        ctx.strokeRect(4, 4, 192, 142);
        
        // 3D icon
        ctx.fillStyle = '#718096';
        ctx.font = 'bold 24px Arial';
        ctx.textAlign = 'center';
        ctx.fillText('🧊', 100, 60);
        
        // File type
        ctx.fillStyle = '#a0aec0';
        ctx.font = '12px Arial';
        ctx.fillText(modelFile.file_name.split('.').pop()?.toUpperCase() || '3D', 100, 85);
        
        // Model name
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '10px Arial';
        const fileName = modelFile.file_name.length > 15 
          ? modelFile.file_name.substring(0, 12) + '...' 
          : modelFile.file_name;
        ctx.fillText(fileName, 100, 105);
        
        // "3D Model" text
        ctx.fillStyle = '#cbd5e0';
        ctx.font = '8px Arial';
        ctx.fillText('3D Model', 100, 120);
      }
      
      return canvas.toDataURL('image/png');
    } catch (error) {
      console.error('Error generating 3D model screenshot:', error);
      return null;
    }
  };

  // Helper: Capture screenshot from 3D viewer
  const capture3DViewerScreenshot = async (file: QuoteFile): Promise<string | null> => {
    try {
      const url = await getSignedUrl(file.file_path);
      if (!url) return null;
      
      // Create a temporary container for the 3D viewer
      const container = document.createElement('div');
      container.style.width = '200px';
      container.style.height = '150px';
      container.style.position = 'absolute';
      container.style.left = '-9999px';
      container.style.background = '#2d3748';
      document.body.appendChild(container);
      
      // Create a simple 3D viewer component
      const viewerHtml = `
        <div style="width:200px;height:150px;background:#2d3748;border:2px solid #4a5568;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;">
          <div style="font-size:24px;color:#718096;">🧊</div>
          <div style="font-size:12px;color:#a0aec0;margin-top:8px;">${file.file_name.split('.').pop()?.toUpperCase() || '3D'}</div>
          <div style="font-size:10px;color:#e2e8f0;margin-top:4px;text-align:center;max-width:180px;overflow:hidden;text-overflow:ellipsis;">
            ${file.file_name.length > 15 ? file.file_name.substring(0, 12) + '...' : file.file_name}
          </div>
          <div style="font-size:8px;color:#cbd5e0;margin-top:4px;">3D Model</div>
        </div>
      `;
      
      container.innerHTML = viewerHtml;
      
      // Convert to canvas
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 150;
      
      // Use html2canvas to capture the viewer
      const screenshot = await html2canvas(container, { 
        scale: 2,
        backgroundColor: '#2d3748',
        width: 200,
        height: 150
      });
      
      // Cleanup
      document.body.removeChild(container);
      
      return screenshot.toDataURL('image/png');
    } catch (error) {
      console.error('Error capturing 3D viewer screenshot:', error);
      return null;
    }
  };

  const downloadPdf = async () => {
    if (!order || !customer) return;

    // Check if files are still being loaded
    if (isProcessingFiles) {
      toast({
        title: 'Please wait',
        description: 'Files are still being organized. Please try again in a moment.',
        variant: 'destructive',
      });
      return;
    }

    try {

    // Check if user is a partner
    const isPartner = user?.role === 'partner_seller';

    // Use the organized partFiles state instead of creating a local variable
    // The partFiles state is populated by fetchQuoteFiles function

    // Generate file list for all items using organized files
    const itemsWithFiles = orderItems.map((item) => {
      let filesForItem = [];
      
      // Find the corresponding RFQ part for this order item
      const correspondingPart = parts.find(part => part.name === item.product_name);
      
      console.log(`Processing item: ${item.product_name}`);
      console.log(`Corresponding RFQ part:`, correspondingPart);
      console.log(`Available partFiles keys:`, Object.keys(partFiles));
      
      if (correspondingPart && partFiles[correspondingPart.id]) {
        // Use the same logic as RFQ section: partFiles[part.id]
        console.log(`Files for part ${correspondingPart.id}:`, partFiles[correspondingPart.id]);
        filesForItem = partFiles[correspondingPart.id].map(f => {
          if (f.file_path) {
            const pathParts = f.file_path.split('/');
            return pathParts[pathParts.length - 1] || f.file_name;
          }
          return f.file_name;
        });
        console.log(`Processed files for item:`, filesForItem);
      } else {
        // WORKAROUND: If no part found, try to find files by searching through all files
        console.log(`No corresponding part found, trying workaround...`);
        
        // Search through all quoteFiles to find files that might belong to this item
        const potentialFiles = quoteFiles.filter(file => {
          const productNameLower = item.product_name.toLowerCase();
          const fileNameLower = file.file_name.toLowerCase();
          const filePathLower = file.file_path.toLowerCase();
          
          // Try to match by file name containing product name
          if (fileNameLower.includes(productNameLower) || productNameLower.includes(fileNameLower)) {
            return true;
          }
          
          // Try to match by file path containing product name
          if (filePathLower.includes(productNameLower)) {
            return true;
          }
          
          // Try to match by part number patterns (e.g., "Part 1" matching "part-1")
          const partNumberMatch = productNameLower.match(/part\s*(\d+)/i);
          if (partNumberMatch) {
            const partNum = partNumberMatch[1];
            if (filePathLower.includes(`part-${partNum}`) || filePathLower.includes(`part_${partNum}`)) {
              return true;
            }
          }
          
          return false;
        });
        
        console.log(`Found ${potentialFiles.length} potential files for item ${item.product_name}:`, potentialFiles);
        
        filesForItem = potentialFiles.map(f => {
          if (f.file_path) {
            const pathParts = f.file_path.split('/');
            return pathParts[pathParts.length - 1] || f.file_name;
          }
          return f.file_name;
        });
      }
      
      return {
        ...item,
        files: filesForItem
      };
    });
    
    console.log('Final itemsWithFiles:', itemsWithFiles);

    // Payment against the customer's purchase order (roadmap WP 8.2); a partner's copy names neither.
    const purchase = isPartner ? null : await fetchStaffPurchase({ order: order.id }).catch(() => {
      toast({ title: 'Check the payment terms', description: 'It could not be read whether this order is paid against a purchase order. The PDF shows the usual terms.', variant: 'destructive' });
      return null;
    });
    const againstPo = purchasePdfLines(purchase?.terms ?? null);

    // Prepare the data structure for PDF
    const data = {
      seller: {
        company_name: 'MICRONS HUB DV Ε.Ε.',
        address_lines: [
          'Industrial Area Street B Number 4',
          'Heraklion Greece 71601',
          '+306970077401',
          'info@micronshub.eu',
          'VAT ID EL803129638'
        ],
      },
      buyer: isPartner ? {
        name: '',
        company: '',
        address_lines: [''],
        country: '',
      } : {
        name: (customer.first_name || '') + ' ' + (customer.last_name || ''),
        company: customer.company_name || '',
        address_lines: [customer.street_address || '', (customer.city || '') + ', ' + (customer.zip_code || '')],
        country: customer.country || '',
      },
      order_id: generateOrderId(),
      title: order.title,
      date: order.created_at,
      start_date: order.start_date,
      delivery_date: order.delivery_date,
      status: order.status,
      partner: partners.find(p => p.id === order.partner_id)?.company_name || '',
      items: itemsWithFiles.map((item) => ({
        product_name: item.product_name,
        description: item.description || '',
        quantity: item.quantity,
        files: item.files,
        // Hide prices for partners and make them blank as requested
        unit_price: null,
        total_price: null,
      })),
      conditions: {
        delivery_time: '21 working days',
        shipping_terms: 'CIP',
        payment_terms: againstPo?.payment ?? '14 days net',
        validity_days: '14 days',
      },
      footer_notes: [
        'This order is subject to our general terms and conditions.',
        'All prices are net, plus VAT where applicable.'
      ],
      terms_url: 'https://www.micronshub.eu/en/terms', // was microns-hub.com (rebuild step fix-pdf); dashboard documents stay English
    };

    // Create a container for html2canvas rendering
    const container = document.createElement('div');
    container.style.width = '800px';
    container.style.fontFamily = 'Helvetica, Arial, sans-serif';
    container.style.fontSize = '12px';
    container.style.color = '#222';
    container.style.background = '#fff';
    container.style.padding = '32px';

    // Use an absolute path for the logo and set width for reliability
    const logoHtml = `<img src='/logo.png' style="width:180px;height:auto;display:block;" />`;

    // Build the HTML for the PDF (header, info, items table, conditions, footer)
    container.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        ${logoHtml}
        <div style="text-align:right;">
          <div style="font-size:20px;font-weight:bold;">${data.seller.company_name}</div>
          <div style="font-size:12px;">${data.seller.address_lines.join('<br/>')}</div>
        </div>
      </div>
      <hr style="margin:16px 0; border: 1px solid #e0e0e0;" />
      <div style="display:flex;justify-content:space-between;">
        <div>
          <b>Buyer:</b><br/>
          ${data.buyer.name}<br/>
          ${data.buyer.company}<br/>
          ${data.buyer.address_lines.join('<br/>')}<br/>
          ${data.buyer.country}
        </div>
        <div style="text-align:right;">
          <b>Order ID:</b> ${data.order_id}<br/>
          <b>Order Title:</b> ${data.title}<br/>
          <b>Order Date:</b> ${format(new Date(data.date), 'yyyy-MM-dd')}<br/>
          <b>Start Date:</b> ${data.start_date ? format(new Date(data.start_date), 'yyyy-MM-dd') : 'Not set'}<br/>
          <b>Delivery Date:</b> ${data.delivery_date ? format(new Date(data.delivery_date), 'yyyy-MM-dd') : 'Not set'}<br/>
          <b>Status:</b> ${data.status.toUpperCase()}<br/>
          ${againstPo ? `<b>Customer PO:</b> ${againstPo.number}<br/>` : ''}
          ${data.partner ? `<b>Production Partner:</b> ${data.partner}` : ''}
        </div>
      </div>
      <h2 style="text-align:center;margin:24px 0 8px 0; color:#1a237e;">PURCHASE ORDER</h2>
      <table style="width:100%;border-collapse:collapse;margin-top:24px;">
        <thead>
          <tr style="background:#f3f4f6;">
            <th style="border:1px solid #ccc;padding:6px;">Item</th>
            <th style="border:1px solid #ccc;padding:6px;">Files</th>
            <th style="border:1px solid #ccc;padding:6px;">Description</th>
            <th style="border:1px solid #ccc;padding:6px;">Quantity</th>
          </tr>
        </thead>
        <tbody>
          ${data.items.map(item => `
            <tr>
              <td style="border:1px solid #ccc;padding:6px;">${item.product_name}</td>
              <td style="border:1px solid #ccc;padding:6px;white-space:pre-line;color:#1976d2;font-size:10px;">
                ${item.files && item.files.length > 0 ? item.files.join('<br/>') : '—'}
              </td>
              <td style="border:1px solid #ccc;padding:6px;white-space:pre-line;">${item.description}</td>
              <td style="border:1px solid #ccc;padding:6px;text-align:right;">${item.quantity}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
      <div style="margin-top:24px;float:right;width:320px;">
        <table style="width:100%;font-size:13px;background:#f5f7fa;border-radius:8px;box-shadow:0 1px 4px #e0e0e0;">
          <tr><td style="color:#333;">Total Amount:</td><td style="text-align:right;color:#333;">—</td></tr>
          <tr><td style="color:#333;">Currency:</td><td style="text-align:right;color:#333;">—</td></tr>
          <tr style="font-weight:bold;"><td style="padding:8px 0 8px 8px;">Shipping Cost:</td><td style="text-align:right;padding:8px 8px 8px 0;">—</td></tr>
        </table>
      </div>
      <div style="clear:both;"></div>
      <div style="margin-top:32px;">
        <b style="color:#1a237e;">Conditions:</b><br/>
        <ul style="margin:0 0 0 16px;padding:0;font-size:13px;color:#333;background:#f5f7fa;border-radius:8px;padding:12px 16px;box-shadow:0 1px 4px #e0e0e0;">
          <li><b>Delivery Time:</b> ${data.conditions.delivery_time}</li>
          <li><b>Shipping Terms:</b> ${data.conditions.shipping_terms}</li>
          <li><b>Payment Terms:</b> ${data.conditions.payment_terms}</li>
          <li><b>Offer Validity:</b> ${data.conditions.validity_days}</li>
        </ul>
      </div>
      
      <div style="margin-top:32px;text-align:center;font-size:12px;color:#1a237e;background:#f8f9fa;padding:16px;border-radius:8px;border:1px solid #e0e0e0;">
        <strong>This order is subject to our general terms and conditions.</strong><br/><br/>
        All prices and shipping costs will be provided separately. Should you have any questions, please do not hesitate to call us at <strong>+306970077401</strong>
      </div>
      
      <div style="margin-top:32px;display:flex;justify-content:space-between;font-size:10px;color:#444;">
        <div style="text-align:left;">
          <div style="font-weight:bold;margin-bottom:4px;">MICRONS HUB DV Ε.Ε.</div>
          <div>Industrial Area Street B Number 4</div>
          <div>Heraklion Greece</div>
          <div>71601</div>
        </div>
        
        <div style="text-align:center;">
          <div style="font-weight:bold;margin-bottom:4px;">Trade Register</div>
          <div>Greece</div>
          <div style="margin-top:8px;font-weight:bold;">VAT ID</div>
          <div>EL803129638</div>
        </div>
        
        <div style="text-align:center;">
          <div style="font-weight:bold;margin-bottom:4px;">Managing Directors</div>
          <div>Dimitris Vardalachakis</div>
        </div>
        
        <div style="text-align:right;">
          <div style="font-weight:bold;margin-bottom:4px;">Bank Account</div>
          <div>National Bank of Greece</div>
          <div style="margin-top:4px;">SWIFT Code: ETHNGRAA</div>
          <div style="margin-top:4px;">GR4901102040000020400891170</div>
          <div style="margin-top:4px;">SWIFT/BIC: ETHNGRAA</div>
        </div>
      </div>
      
      <div style="margin-top:32px;font-size:10px;color:#444;">
        ${data.footer_notes.map(note => `<div>${note}</div>`).join('')}
        <div style="margin-top:8px;"><a href='${data.terms_url}' style='color:#1976d2;text-decoration:underline;'>General Sale and Delivery Terms and Conditions</a></div>
      </div>
    `;

    document.body.appendChild(container);
    await new Promise(resolve => setTimeout(resolve, 100)); // Wait for DOM
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', putOnlyUsedFonts: true });
    const canvas = await html2canvas(container, { scale: 4, useCORS: true });
    const imgData = canvas.toDataURL('image/png');
    const imgProps = pdf.getImageProperties(imgData);
    const pageWidth = pdf.internal.pageSize.getWidth();
    const pageHeight = pdf.internal.pageSize.getHeight();
    const pdfWidth = pageWidth - 20; // 10mm margin each side
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;

    pdf.addImage(imgData, 'PNG', 10, 10, pdfWidth, pdfHeight);
    pdf.setFontSize(9);
    pdf.text(`Page 1`, pageWidth - 30, pageHeight - 10);

    pdf.save(`order_${data.order_id}.pdf`);
    document.body.removeChild(container);
    
    // Track PDF download
    trackFileDownload(`order_${data.order_id}.pdf`, 'pdf');
    trackUserInteraction('download', 'order_pdf');
    
    toast({
      title: 'Success',
      description: 'PDF downloaded successfully',
    });
    } catch (error) {
      console.error('Error generating PDF:', error);
      // Clean up container if it was added to the DOM
      try { document.body.removeChild(container); } catch (_) {}
      toast({
        title: 'Error',
        description: 'Failed to generate PDF. Please try again.',
        variant: 'destructive',
      });
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'new':
        return <Badge className={pill('blue')}>New</Badge>;
      case 'in_progress':
        return <Badge className={pill('violet')}>In Progress</Badge>;
      case 'completed':
        return <Badge className={pill('green')}>Completed</Badge>;
      case 'cancelled':
        return <Badge className={pill('red')}>Cancelled</Badge>;
      default:
        return <Badge className={pill('slate')}>{status}</Badge>;
    }
  };

  const getProductionStatusBadge = (productionStatus?: string) => {
    if (!productionStatus) return null;
    
    switch (productionStatus) {
      case 'pending':
        return <Badge className={`ml-2 ${pill('amber')}`}>Pending Production</Badge>;
      case 'in_production':
        return <Badge className={`ml-2 ${pill('blue')}`}>In Production</Badge>;
      case 'ready':
        return <Badge className={`ml-2 ${pill('green')}`}>Ready for Delivery</Badge>;
      case 'completed':
        return <Badge className={`ml-2 ${pill('green')}`}>Production Completed</Badge>;
      default:
        return <Badge className={`ml-2 ${pill('slate')}`}>{productionStatus}</Badge>;
    }
  };

  const formatCurrency = (amount: number, currency: string) => {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount);
  };

  const handleEditToggle = () => {
    if (order?.partner_id) {
      setSelectedPartnerId(order.partner_id);
    }
    setIsEditMode(!isEditMode);
  };

  const handleSaveChanges = async () => {
    if (!order || !id) return;
    
    try {
      const previousPartnerId = order.partner_id;
      const newPartnerId = selectedPartnerId || order.partner_id;
      
      const { error } = await supabase
        .from('orders')
        .update({
          title: order.title,
          status: order.status,
          partner_id: newPartnerId,
          start_date: order.start_date,
          delivery_date: order.delivery_date,
          total_amount: order.total_amount,
          updated_at: new Date().toISOString()
        })
        .eq('id', id);
        
      if (error) throw error;
      
      // Send partner notification if a new partner is assigned
      if (newPartnerId && newPartnerId !== previousPartnerId) {
        try {
          const { notifyPartnerOfOrderAssignment } = await import('../utils/partnerNotificationUtils');
          await notifyPartnerOfOrderAssignment(
            id,
            newPartnerId,
            order.title,
            order.start_date || new Date().toISOString(),
            order.delivery_date || new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
            order.total_amount,
            order.currency || 'EUR'
          );
        } catch (notificationError) {
          console.error('Failed to send partner notification:', notificationError);
          // Don't fail the order update if notification fails
        }
      }
      
      toast({
        title: "Success",
        description: "Order updated successfully",
      });
      
      setIsEditMode(false);
      fetchOrderDetails();
    } catch (error: any) {
      console.error('Error updating order:', error);
      toast({
        title: "Error",
        description: "Failed to update order",
        variant: "destructive",
      });
    }
  };

  const handleCancelEdit = () => {
    setIsEditMode(false);
    // Reset to original values
    fetchOrderDetails();
  };

  const handleProductionStatusChange = async (newStatus: 'in_production' | 'ready') => {
    if (!order || !id) return;
    
    try {
      const updateData: any = { production_status: newStatus };
      
      // If starting production, update the start_date to current date
      if (newStatus === 'in_production' && order.production_status !== 'in_production') {
        updateData.start_date = new Date().toISOString();
      }
      
      const { error } = await supabase
        .from('orders')
        .update(updateData)
        .eq('id', id);
        
      if (error) throw error;
      
      // Update local state
      setOrder(prev => prev ? { 
        ...prev, 
        production_status: newStatus,
        start_date: newStatus === 'in_production' ? new Date().toISOString() : prev.start_date
      } : null);
      
      // Send email notification
      try {
        const partner = partners.find(p => p.id === order.partner_id);
        if (partner) {
          await fetchWithAuth('/api/notifications', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              action: 'production-status',
              partnerName: partner.company_name,
              orderId: order.id,
              orderTitle: order.title,
              status: newStatus === 'in_production' ? 'started' : 'finished',
              startDate: newStatus === 'in_production' ? new Date().toISOString() : order.start_date,
              deliveryDate: order.delivery_date,
              totalAmount: order.total_amount,
              currency: order.currency
            }),
          });
        }
      } catch (emailError) {
        console.error('Error sending production status notification:', emailError);
        // Don't fail the main operation if email fails
      }
      
      toast({
        title: "Success",
        description: `Order status updated to ${newStatus === 'in_production' ? 'In Production' : 'Ready'}`,
      });
    } catch (error: any) {
      console.error('Error updating production status:', error);
      toast({
        title: "Error",
        description: "Failed to update production status",
        variant: "destructive",
      });
    }
  };

  const handleProductionCostsUpdate = async (costs: {
    material_costs: number;
    working_hours_costs: number;
    total_production_costs: number;
    vat_amount: number;
    total_with_vat: number;
  }) => {
    if (!order || !id) return;
    
    try {
      const { error } = await supabase
        .from('orders')
        .update(costs)
        .eq('id', id);
        
      if (error) throw error;
      
      // Update local state
      setOrder(prev => prev ? { ...prev, ...costs } : null);
      
      toast({
        title: "Success",
        description: "Production costs updated successfully",
      });
    } catch (error: any) {
      console.error('Error updating production costs:', error);
      toast({
        title: "Error",
        description: "Failed to update production costs",
        variant: "destructive",
      });
    }
  };

  const handleStatusChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!order) return;
    setOrder({
      ...order,
      status: e.target.value as any
    });
  };
  
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    if (!order) return;
    const { name, value, type } = e.target;
    
    if (type === 'number') {
      setOrder({
        ...order,
        [name]: parseFloat(value)
      });
    } else {
      setOrder({
        ...order,
        [name]: value
      });
    }
  };

  const handleDownloadFile = async (filePath: string, fileName?: string) => {
    try {
      await downloadAndSaveFile(filePath, fileName);
      
      // Track file download
      if (fileName) {
        const fileExtension = fileName.split('.').pop() || 'unknown';
        trackFileDownload(fileName, fileExtension);
      }
      
      toast({
        title: "Download started",
        description: `Downloading ${fileName || 'file'}`,
      });
    } catch (error: any) {
      console.error('Download error:', error);
      toast({
        title: "Download Error",
        description: error.message || "Failed to download file",
        variant: "destructive",
      });
    }
  };

  const getFilesForPart = (partId: string | null) => {
    if (!partId) return [];
    return quoteFiles.filter(file => file.part_id === partId);
  };
  
  const getGeneralFiles = () => {
    return quoteFiles.filter(file => file.part_id === null);
  };

  // Helper: Download all files as zip (using RFQ number and ID)
  const handleDownloadAllFiles = async () => {
    if (!order?.rfq_id || !rfq?.rfq_number) {
      toast({ title: 'Error', description: 'Missing RFQ info', variant: 'destructive' });
      return;
    }
    await downloadAllRfqFiles(order.rfq_id, rfq.rfq_number);
  };

  // Helper: Download all files for a part as zip
  const handleDownloadPartFiles = async (partId: string, partName: string) => {
    if (!order?.rfq_id) return;
    // Get all files for this part
    const files = await getRfqFiles(order.rfq_id, partId);
    if (!files.length) {
      toast({ title: 'No files', description: 'No files for this part', variant: 'destructive' });
      return;
    }
    // Use JSZip to zip and download
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    const downloadPromises = files.map(async (file) => {
      const signedUrl = await getSignedUrl(file.file_path);
      if (!signedUrl) return null;
      const response = await fetch(signedUrl);
      if (!response.ok) return null;
      const blob = await response.blob();
      zip.file(file.file_name, blob);
      return file.file_name;
    });
    await Promise.all(downloadPromises);
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(zipBlob);
    link.download = `${partName.replace(/\s+/g, '_')}-Files.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Generate manufacturing drawing PDF from 3D files (client-side)
  const [drawingLoading, setDrawingLoading] = useState<string | null>(null);

  const buildPartInfo = (file: QuoteFile, idx: number): PartInfo => {
    const rfqPart = parts[idx] as any;
    const item = orderItems[idx] as any;
    const ov = rfqPart?.original_values;

    // Prefer the RFQ part's original_values (human-readable labels); fall back
    // to parsing the order item's free-text description so the manufacturing
    // drawing gets real material/process/thickness/etc. instead of blanks.
    const specs = {
      material: ov?.materialSubtypeLabel || ov?.materialLabel || ov?.material || '',
      process: ov?.processLabel || ov?.process || '',
      thickness: ov?.thickness || '',
      tolerance: ov?.toleranceLabel || ov?.tolerance || '',
      surfaceRoughness: ov?.surfaceRoughnessLabel || ov?.surfaceRoughness || '',
      surfaceTreatment: ov?.surfaceTreatmentLabel || ov?.surfaceTreatment || '',
    };
    if (item?.description) {
      const lines = item.description.split('\n').map((l: string) => l.trim()).filter(Boolean);
      for (const line of lines) {
        const lower = line.toLowerCase();
        const val = () => line.split(':').slice(1).join(':').trim();
        if (!specs.process && (lower.startsWith('process:') || lower.startsWith('manufacturing process:'))) specs.process = val();
        else if (!specs.material && lower.startsWith('material:')) specs.material = val();
        else if (!specs.surfaceRoughness && (lower.startsWith('surface roughness:') || lower.startsWith('roughness:'))) specs.surfaceRoughness = val();
        else if (!specs.surfaceTreatment && (lower.startsWith('surface treatment:') || lower.startsWith('treatment:') || lower.startsWith('finishing:'))) specs.surfaceTreatment = val();
        else if (!specs.tolerance && lower.startsWith('tolerance:')) specs.tolerance = val();
        else if (!specs.thickness && lower.startsWith('thickness:')) specs.thickness = val().replace(/\s*mm\s*$/i, '');
      }
    }

    const rawQty = item?.quantity ?? rfqPart?.quantity;
    const quantity = typeof rawQty === 'number'
      ? rawQty
      : (rawQty != null && rawQty !== '' ? Number(rawQty) : undefined);

    return {
      name: file.file_name.replace(/\.[^.]+$/, ''),
      material: specs.material,
      process: specs.process,
      thickness: specs.thickness,
      tolerance: specs.tolerance,
      surfaceRoughness: specs.surfaceRoughness,
      surfaceTreatment: specs.surfaceTreatment,
      quantity: Number.isFinite(quantity as number) ? quantity : undefined,
      needsBending:
        ov?.needsBending === true || ov?.needsBending === 'true' ||
        rfqPart?.needsBending === true || rfqPart?.needsBending === 'true',
    };
  };

  const handleManufacturingDrawing = async (file: QuoteFile, partIdx: number) => {
    try {
      setDrawingLoading(file.id);
      const signedUrl = await getSignedUrl(file.file_path);
      if (!signedUrl) {
        toast({ title: 'Error', description: 'Could not get file URL', variant: 'destructive' });
        return;
      }
      const partInfo = buildPartInfo(file, partIdx);
      await generateManufacturingPdfWithFallback(signedUrl, file.file_name, partInfo);
      toast({ title: 'Manufacturing Drawing Generated', description: 'PDF downloaded successfully.' });
    } catch (error: any) {
      console.error('Manufacturing drawing error:', error);
      toast({ title: 'Drawing Error', description: error.message || 'Failed to generate manufacturing drawing PDF.', variant: 'destructive' });
    } finally {
      setDrawingLoading(null);
    }
  };

  // Helper: Open 3D viewer modal for a file
  const handleOpen3DViewer = async (file: QuoteFile) => {
    const url = await getSignedUrl(file.file_path);
    setViewerFileUrl(url);
    setViewerFileType(file.file_type);
    setViewerFileName(file.file_name);
    setViewerOpen(true);
  };

  if (loading) {
    return (
      <PersistentDashboardLayout>
        <div role="status">
          <div className="animate-pulse space-y-4 motion-reduce:animate-none">
            <div className="h-4 bg-mh-rule rounded-md w-1/4"></div>
            <div className="h-8 bg-mh-rule rounded-md w-1/2"></div>
            <div className="h-32 rounded-[10px] border border-mh-rule bg-white"></div>
          </div>
        </div>
      </PersistentDashboardLayout>
    );
  }

  if (!order) {
    return (
      <PersistentDashboardLayout>
        <div>
          <BackToDashboardButton />
          <div className={`${CARD} mt-4 border-dashed border-mh-rule-strong px-6 py-14 text-center`}>
            <h2 className="text-xl font-extrabold tracking-[-0.02em] text-mh-graphite">Order not found</h2>
            <p className="text-mh-muted mt-2">The order you're looking for doesn't exist.</p>
            <Button className="mt-4" onClick={() => navigate('/dashboard')}>
              Return to Dashboard
            </Button>
          </div>
        </div>
      </PersistentDashboardLayout>
    );
  }

  return (
    <PersistentDashboardLayout>
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <BackToDashboardButton />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => navigate('/dashboard/requests')}>
            Back to RFQ & Orders
          </Button>
          <Button 
            variant="outline" 
            onClick={downloadPdf}
            disabled={isProcessingFiles}
            title={isProcessingFiles ? "Files are being organized..." : "Download PDF"}
          >
            <Download className="h-4 w-4 mr-2" />
            {isProcessingFiles ? "Processing..." : "Download PDF"}
          </Button>
          {user?.role === 'partner_seller' && order?.partner_id && (
            <div className="flex gap-2">
              <Button
                variant="default"
                onClick={() => handleProductionStatusChange('in_production')}
                disabled={order.production_status === 'in_production'}
                className="bg-mh-action hover:bg-[#075985]"
              >
                <Factory className="h-4 w-4 mr-2" />
                Start Production
              </Button>
              <Button
                variant="default"
                onClick={() => handleProductionStatusChange('ready')}
                disabled={order.production_status === 'ready' || order.production_status === 'completed'}
                className="bg-emerald-700 hover:bg-emerald-800"
              >
                <Package className="h-4 w-4 mr-2" />
                Order Ready
              </Button>
            </div>
          )}
          {/* Indoors: Mark as Finished button for admin when partner is Indoors */}
          {user?.role !== 'partner_seller' && order?.partner_id && partners.find(p => p.id === order.partner_id)?.company_name === 'Indoors' && order.status !== 'completed' && (
            <Button
              variant="default"
              className="bg-emerald-700 hover:bg-emerald-800"
              onClick={async () => {
                if (!id) return;
                try {
                  const { error } = await supabase
                    .from('orders')
                    .update({ status: 'completed', production_status: 'completed' })
                    .eq('id', id);
                  if (error) throw error;
                  setOrder(prev => prev ? { ...prev, status: 'completed' as any, production_status: 'completed' } : null);
                  toast({ title: 'Success', description: 'Order marked as finished' });
                } catch (error: any) {
                  toast({ title: 'Error', description: error.message || 'Failed to update', variant: 'destructive' });
                }
              }}
            >
              <Package className="h-4 w-4 mr-2" />
              Mark as Finished
            </Button>
          )}
          {user?.role !== 'partner_seller' && (
            <>
          {!isEditMode ? (
            <Button variant="outline" onClick={handleEditToggle}>
              <Edit3 className="h-4 w-4 mr-2" />
              Edit Order
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button onClick={handleSaveChanges}>
                <Save className="h-4 w-4 mr-2" />
                Save Changes
              </Button>
              <Button variant="outline" onClick={handleCancelEdit}>
                <X className="h-4 w-4 mr-2" />
                Cancel
              </Button>
            </div>
          )}
          <Button variant="destructive" onClick={() => setDeleteDialogOpen(true)}>
            <Trash2 className="h-4 w-4 mr-2" />
            Delete
          </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <Card className={`${CARD} min-w-0 shadow-none`}>
          <CardHeader className="border-b border-mh-rule px-4 py-4 sm:px-6">
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div>
                {isEditMode ? (
                  <div className="space-y-4">
                    <div>
                      <Label htmlFor="edit_title" className="text-sm font-medium">Order Title</Label>
                      <input
                        id="edit_title"
                        name="title"
                        value={order.title}
                        onChange={handleInputChange}
                        className="mt-1 h-10 w-full rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="edit_status" className="text-sm font-medium">Status</Label>
                        <select
                          id="edit_status"
                          name="status"
                          value={order.status}
                          onChange={handleStatusChange}
                          className="mt-1 h-10 w-full rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal"
                        >
                          <option value="new">New</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>
                      <div>
                        <Label htmlFor="edit_partner" className="text-sm font-medium">Production Partner</Label>
                        <select
                          id="edit_partner"
                          value={selectedPartnerId}
                          onChange={(e) => setSelectedPartnerId(e.target.value)}
                          className="mt-1 h-10 w-full rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal"
                        >
                          <option value="">Select a partner...</option>
                          {partners.map((partner) => (
                            <option key={partner.id} value={partner.id}>
                              {partner.company_name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <CardTitle className="font-mono text-xl font-semibold tracking-[-0.01em] text-mh-graphite">{order.po_number || order.title}</CardTitle>
                    <div className="flex items-center space-x-2 mt-1 flex-wrap gap-y-1">
                      <p className="text-sm text-mh-muted">
                        Order ID: <span className="font-mono text-mh-graphite">{order.po_number || generateOrderId()}</span>
                      </p>
                      {(order as any).from_rfq_number && (
                        <Badge variant="outline" className="rounded-full border-sky-200 bg-[#EFF6FF] px-2 text-[11px] font-semibold text-mh-teal">
                          From RFQ: <span className="ml-1 font-mono">{(order as any).from_rfq_number}</span>
                        </Badge>
                      )}
                      <p className="text-sm text-mh-muted">
                        | Order for {user?.role === 'partner_seller' ? '' : order?.customer_name}
                      </p>
                    </div>
                  </>
                )}
              </div>
              {!isEditMode && (
                <div className="flex flex-wrap items-center gap-y-1">
                  {getStatusBadge(order.status)}
                  {getProductionStatusBadge(order.production_status)}
                  {/* Debug info - remove in production */}
                  {process.env.NODE_ENV === 'development' && (
                    <div className="text-xs text-slate-500 ml-4">
                      Debug: User role = {user?.role || 'undefined'}
                    </div>
                  )}
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-6 px-4 pt-5 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-2">
                <h3 className={`${DT} mb-2`}>Order Details</h3>
                <div className="space-y-2">
                  {isEditMode ? (
                    <div>
                      <Label htmlFor="edit_total_amount" className="text-sm font-medium">Total Amount</Label>
                      <input
                        id="edit_total_amount"
                        name="total_amount"
                        type="number"
                        value={order.total_amount}
                        onChange={handleInputChange}
                        className="mt-1 h-10 w-full rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal"
                        disabled={user?.role === 'partner_seller'}
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-sm">
                        <span className="text-mh-muted">Total Amount:</span>{' '}
                        <span className={`font-semibold text-mh-graphite ${MONO}`}>{user?.role === 'partner_seller' ? '' : formatCurrency(order.total_amount, order.currency)}</span>
                      </p>
                      {user?.role === 'partner_seller' && (
                        <p className="text-sm">
                          <span className="text-mh-muted">Revenue:</span>{' '}
                          <span className={`font-medium text-emerald-700 ${MONO}`}>
                            €{(order?.total_with_vat || 0).toFixed(2)}
                          </span>
                        </p>
                      )}
                      {user?.role === 'admin' && (
                        <p className="text-sm">
                          <span className="text-mh-muted">Cost:</span>{' '}
                          <span className={`font-medium text-red-700 ${MONO}`}>
                            €{(order?.total_with_vat || 0).toFixed(2)}
                          </span>
                        </p>
                      )}
                    </div>
                  )}
                  <p className="text-sm">
                    <span className="text-mh-muted">Created:</span>{' '}
                    <span className={`text-mh-graphite ${MONO}`}>{format(new Date(order.created_at), 'PPP')}</span>
                  </p>
                  {order.partner_id && (
                    <p className="text-sm">
                      <span className="text-mh-muted">Production Partner:</span>{' '}
                      {partners.find(p => p.id === order.partner_id)?.company_name || 'Assigned'}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <h3 className={`${DT} mb-2`}>Production Schedule</h3>
                <div className="space-y-2">
                  {isEditMode ? (
                    <div className="space-y-2">
                      <div>
                        <Label htmlFor="edit_start_date" className="text-sm font-medium">Start Date</Label>
                        <input
                          id="edit_start_date"
                          name="start_date"
                          type="date"
                          value={order.start_date ? new Date(order.start_date).toISOString().split('T')[0] : ''}
                          onChange={handleInputChange}
                          className="mt-1 h-10 w-full rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal"
                        />
                      </div>
                      <div>
                        <Label htmlFor="edit_delivery_date" className="text-sm font-medium">Delivery Date</Label>
                        <input
                          id="edit_delivery_date"
                          name="delivery_date"
                          type="date"
                          value={order.delivery_date ? new Date(order.delivery_date).toISOString().split('T')[0] : ''}
                          onChange={handleInputChange}
                          className="mt-1 h-10 w-full rounded-lg border border-mh-control bg-white px-3 text-sm text-mh-graphite focus:outline-none focus:ring-2 focus:ring-mh-teal/25 focus:border-mh-teal"
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm">
                        <span className="text-mh-muted">Start Date:</span>{' '}
                        <span className={`text-mh-graphite ${MONO}`}>{order.start_date ? format(new Date(order.start_date), 'PPP') : 'Not set'}</span>
                      </p>
                      <p className="text-sm">
                        <span className="text-mh-muted">Delivery Date:</span>{' '}
                        <span className={`text-mh-graphite ${MONO}`}>{order.delivery_date ? format(new Date(order.delivery_date), 'PPP') : 'Not set'}</span>
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* General files */}
            {isProcessingFiles && (
              <div className="border-t border-mh-rule pt-4 mt-4" role="status">
                <div className="flex items-center gap-2 text-mh-teal">
                  <div className="animate-spin rounded-full h-4 w-4 border-2 border-mh-rule border-t-mh-teal motion-reduce:animate-none"></div>
                  <span className="text-sm">Organizing files...</span>
                </div>
              </div>
            )}
            
            {getGeneralFiles().length > 0 && (
              <div className="border-t border-mh-rule pt-4 mt-4">
                <h3 className={`${DT} mb-2`}>Quote Files</h3>
                <div className="flex flex-wrap gap-2">
                  {getGeneralFiles().map((file) => (
                    <Button
                      key={file.id}
                      variant="outline"
                      size="sm"
                      onClick={() => handleDownloadFile(file.file_path, file.file_name)}
                      className="flex items-center gap-1"
                    >
                      <FileText className="h-4 w-4 mr-1 text-mh-teal" aria-hidden="true" />
                      <span className="truncate max-w-[180px] font-mono text-[12.5px]">{file.file_name}</span>
                      <Download className="h-4 w-4 ml-1" aria-hidden="true" />
                    </Button>
                  ))}
                </div>
              </div>
            )}

            {/* Add Download All Files as Zip button if there are any files */}
            {quoteFiles.length > 0 && (
              <div className="mb-4 flex gap-2">
                <Button variant="outline" onClick={handleDownloadAllFiles}>
                  <Download className="h-4 w-4 mr-2" />
                  Download All Files (Zip)
                </Button>
              </div>
            )}



            <div>
              <h3 className="mb-4 text-[15px] font-bold text-mh-graphite">Order Items</h3>
              <div className="space-y-4">
                {orderItems.map((item, idx) => {
                  // Find files associated with this order item
                  let itemFiles: QuoteFile[] = [];

                  if (parts[idx] && parts[idx].id) {
                    itemFiles = quoteFiles.filter(file => file.part_id === parts[idx].id);
                  } else {
                    itemFiles = quoteFiles.filter(file => {
                      if ((file as any).part_name === item.product_name) return true;
                      const productNameLower = item.product_name.toLowerCase();
                      const fileNameLower = file.file_name.toLowerCase();
                      const partNumberMatch = productNameLower.match(/part\s*(\d+)/i);
                      if (partNumberMatch) {
                        const partNum = partNumberMatch[1];
                        return fileNameLower.includes(`-${partNum}.`) || fileNameLower.includes(`-${partNum}-`);
                      }
                      return false;
                    });
                  }

                  // Parse specs - prefer original_values from RFQ parts if available
                  let descSpecs: Record<string, string> = {};
                  const rfqPart = parts[idx] as any;
                  if (rfqPart?.original_values) {
                    const ov = rfqPart.original_values;
                    descSpecs = {
                      process: ov.processLabel || ov.process || '',
                      material: ov.materialSubtypeLabel || ov.materialLabel || ov.material || '',
                      surfaceRoughness: ov.surfaceRoughnessLabel || ov.surfaceRoughness || '',
                      surfaceTreatment: ov.surfaceTreatmentLabel || ov.surfaceTreatment || '',
                      tolerance: ov.toleranceLabel || ov.tolerance || '',
                      thickness: ov.thickness || '',
                    };
                  } else if (item.description) {
                    const lines = item.description.split('\n').map((l: string) => l.trim()).filter(Boolean);
                    for (const line of lines) {
                      const lower = line.toLowerCase();
                      if (lower.startsWith('process:') || lower.startsWith('manufacturing process:')) descSpecs.process = line.split(':').slice(1).join(':').trim();
                      else if (lower.startsWith('material:')) descSpecs.material = line.split(':').slice(1).join(':').trim();
                      else if (lower.startsWith('surface roughness:') || lower.startsWith('roughness:')) descSpecs.surfaceRoughness = line.split(':').slice(1).join(':').trim();
                      else if (lower.startsWith('surface treatment:') || lower.startsWith('treatment:') || lower.startsWith('finishing:')) descSpecs.surfaceTreatment = line.split(':').slice(1).join(':').trim();
                      else if (lower.startsWith('tolerance:')) descSpecs.tolerance = line.split(':').slice(1).join(':').trim();
                      else if (lower.startsWith('thickness:')) descSpecs.thickness = line.split(':').slice(1).join(':').trim().replace(/\s*mm\s*$/i, '');
                    }
                  }

                  const threeDFile = findBest3DFile(itemFiles);
                  const has3DFile = !!threeDFile;
                  const isPartner = user?.role === 'partner_seller';

                  return (
                    <div key={item.id} className="flex gap-3 items-start">
                      {/* 3D Thumbnail */}
                      <div className="hidden sm:block flex-shrink-0">
                        {threeDFile && signedUrls[threeDFile.id] ? (
                          <Suspense
                            fallback={
                              <div className="h-[200px] w-[200px] rounded-[10px] bg-mh-paper border border-mh-rule flex items-center justify-center">
                                <div className="animate-spin rounded-full h-6 w-6 border-2 border-mh-rule border-t-mh-teal" />
                              </div>
                            }
                          >
                            <PartThumbnail3D fileUrl={signedUrls[threeDFile.id]} fileName={threeDFile.file_name} />
                          </Suspense>
                        ) : (
                          <PictureThumb
                            file={firstPicture(itemFiles)}
                            className="h-[200px] w-[200px] rounded-[10px] border border-mh-rule bg-mh-paper object-contain"
                            fallback={
                              <div className="h-[200px] w-[200px] rounded-[10px] bg-mh-paper border border-mh-rule flex flex-col items-center justify-center">
                                <Box className="h-8 w-8 text-slate-500" aria-hidden="true" />
                                <span className="text-[11px] text-mh-muted mt-1">No 3D file</span>
                              </div>
                            }
                          />
                        )}
                      </div>

                      {/* Part card */}
                      <div className="flex-1 min-w-0">
                        <PartSpecsCard
                          index={idx}
                          currency={order.currency || 'EUR'}
                          part={{
                            product_name: item.product_name,
                            description: item.description,
                            quantity: item.quantity,
                            unit_price: isPartner ? undefined : item.unit_price,
                            total_price: isPartner ? undefined : item.total_price,
                            material: descSpecs.material,
                            process: descSpecs.process,
                            tolerance: descSpecs.tolerance,
                            surfaceRoughness: descSpecs.surfaceRoughness,
                            surfaceTreatment: descSpecs.surfaceTreatment,
                            thickness: descSpecs.thickness,
                            needsBending: rfqPart?.original_values?.needsBending === true || rfqPart?.original_values?.needsBending === 'true' || rfqPart?.needsBending,
                            dimensions: rfqPart?.dimensions || rfqPart?.original_values?.dimensions,
                            volume: rfqPart?.volume || rfqPart?.original_values?.volume,
                            surfaceArea: rfqPart?.surfaceArea,
                            fileCount: itemFiles.length,
                          }}
                          onView3D={has3DFile ? () => handleOpen3DViewer(threeDFile!) : undefined}
                          showPricing={!isPartner}
                          showActions={true}
                        />
                        {/* PDF Generation buttons for 3D files */}
                        {itemFiles.filter(f => is3DFile(f.file_name)).length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {itemFiles.filter(f => is3DFile(f.file_name)).map(file => (
                              <Button
                                key={file.id}
                                variant="outline"
                                size="sm"
                                className="gap-1.5 text-xs"
                                disabled={drawingLoading === file.id}
                                onClick={() => handleManufacturingDrawing(file, idx)}
                                title="Generate manufacturing drawing PDF with isometric view and flat pattern"
                              >
                                <FileOutput className="h-3.5 w-3.5" />
                                {drawingLoading === file.id ? 'Generating...' : 'Manufacturing Drawing'}
                              </Button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right Sidebar */}
        <div className="min-w-0 space-y-4">
          {/* Production Costs Box */}
          {(user?.role === 'admin' || user?.role === 'partner_seller') && (
            <ProductionCostsBox 
              order={order}
              onUpdate={handleProductionCostsUpdate}
            />
          )}
          
          {/* Photo, shipping and mails to the customer; renders nothing while agent.order_updates is off */}
          <OrderUpdatesPanel
            orderId={order.id}
            productionStatus={order.production_status}
            onProductionStatus={(s) => setOrder(prev => prev ? { ...prev, production_status: s as Order['production_status'] } : null)}
          />

          {/* Staff only; renders nothing while agent.case_studies is off and nothing was asked */}
          {user?.role !== 'partner_seller' && <CaseStudyPanel orderId={order.id} />}
          {user?.role !== 'partner_seller' && <PurchaseCard orderId={order.id} />}

          {/* Customer Information */}
          {user?.role !== 'partner_seller' && (
            <Card className={`${CARD} h-fit shadow-none`}>
              <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                <CardTitle className="text-[15px] font-bold text-mh-graphite">Customer Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 px-4 pt-4">
                {customer ? (
                  <>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>Company</h3>
                      <p className="font-semibold text-mh-graphite">{customer.company_name}</p>
                    </div>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>VAT/Tax ID</h3>
                      <p className={`text-mh-graphite ${MONO}`}>{customer.vat_tax_id || 'Not provided'}</p>
                    </div>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>Contact Person</h3>
                      <p className="text-mh-graphite">{customer.first_name || 'Not provided'} {customer.last_name || ''}</p>
                    </div>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>Email</h3>
                      <p className="text-mh-graphite [overflow-wrap:anywhere]">{customer.email || 'Not provided'}</p>
                    </div>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>Phone</h3>
                      <p className={`text-mh-graphite ${MONO}`}>{customer.phone || 'Not provided'}</p>
                    </div>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>Address</h3>
                      <p className="text-mh-graphite whitespace-pre-line">{customer.street_address || customer.address || 'Not provided'}</p>
                    </div>
                    <div className="border-b border-mh-rule pb-3">
                      <h3 className={`${DT} mb-1`}>City</h3>
                      <p className="text-mh-graphite">{customer.city || 'Not provided'}</p>
                    </div>
                    <div>
                      <h3 className={`${DT} mb-1`}>Country</h3>
                      <p className="text-mh-graphite">{customer.country || 'Not provided'}</p>
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg border border-dashed border-mh-rule-strong text-center py-8 text-mh-muted">
                    <p>No customer assigned</p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Dialogs */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Order</DialogTitle>
          </DialogHeader>
          <p>Are you sure you want to delete this order? This action cannot be undone.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
            <Button variant="destructive" onClick={handleDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 3D Viewer Modal */}
      <ThreeDViewerModal
        open={viewerOpen}
        onClose={() => setViewerOpen(false)}
        fileUrl={viewerFileUrl}
        fileType={viewerFileType}
        fileName={viewerFileName}
      />
    </div>
    </PersistentDashboardLayout>
  );
}

// Production Costs Box Component Interface
interface ProductionCostsBoxProps {
  order: Order | null;
  onUpdate: (costs: { 
    material_costs: number; 
    working_hours_costs: number; 
    total_production_costs: number; 
    vat_amount: number; 
    total_with_vat: number;
  }) => void;
}

const ProductionCostsBox = ({ order, onUpdate }: ProductionCostsBoxProps) => {
  const [isEditing, setIsEditing] = useState(false);
  const [costs, setCosts] = useState({
    material_costs: order?.material_costs || 0,
    working_hours_costs: order?.working_hours_costs || 0,
    total_production_costs: order?.total_production_costs || 0,
    vat_amount: 0,
    total_with_vat: 0,
  });

  useEffect(() => {
    const materialCosts = order?.material_costs || 0;
    const workingHoursCosts = order?.working_hours_costs || 0;
    const totalProductionCosts = materialCosts + workingHoursCosts;
    const vatAmount = totalProductionCosts * 0.24;
    const totalWithVat = totalProductionCosts + vatAmount;
    
    setCosts({
      material_costs: materialCosts,
      working_hours_costs: workingHoursCosts,
      total_production_costs: totalProductionCosts,
      vat_amount: vatAmount,
      total_with_vat: totalWithVat,
    });
  }, [order]);

  const handleInputChange = (field: string, value: string) => {
    const numValue = parseFloat(value) || 0;
    const newCosts = {
      ...costs,
      [field]: numValue,
    };
    
    // Recalculate totals
    const totalProductionCosts = newCosts.material_costs + newCosts.working_hours_costs;
    const vatAmount = totalProductionCosts * 0.24;
    const totalWithVat = totalProductionCosts + vatAmount;
    
    setCosts({
      ...newCosts,
      total_production_costs: totalProductionCosts,
      vat_amount: vatAmount,
      total_with_vat: totalWithVat,
    });
  };

  const handleSave = () => {
    onUpdate(costs);
    setIsEditing(false);
  };

  const handleCancel = () => {
    const materialCosts = order?.material_costs || 0;
    const workingHoursCosts = order?.working_hours_costs || 0;
    const totalProductionCosts = materialCosts + workingHoursCosts;
    const vatAmount = totalProductionCosts * 0.24;
    const totalWithVat = totalProductionCosts + vatAmount;
    
    setCosts({
      material_costs: materialCosts,
      working_hours_costs: workingHoursCosts,
      total_production_costs: totalProductionCosts,
      vat_amount: vatAmount,
      total_with_vat: totalWithVat,
    });
    setIsEditing(false);
  };

  return (
    <Card className="w-full rounded-[10px] border-mh-rule shadow-none">
      <CardHeader className="border-b border-mh-rule px-4 py-3.5">
        <CardTitle className="flex items-center text-[15px] font-bold text-mh-graphite">
          <span className="mr-2.5 grid h-[30px] w-[30px] place-items-center rounded-lg bg-mh-tint text-mh-teal"><Factory className="h-4 w-4" aria-hidden="true" /></span>
          Production Costs
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 px-4 pt-4">
        {isEditing ? (
          <>
            <div className="space-y-3">
              <div>
                <Label htmlFor="material_costs" className="text-sm font-medium">Material Costs (€)</Label>
                <Input
                  id="material_costs"
                  type="number"
                  step="0.01"
                  value={costs.material_costs}
                  onChange={(e) => handleInputChange('material_costs', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label htmlFor="working_hours_costs" className="text-sm font-medium">Working Hours Costs (€)</Label>
                <Input
                  id="working_hours_costs"
                  type="number"
                  step="0.01"
                  value={costs.working_hours_costs}
                  onChange={(e) => handleInputChange('working_hours_costs', e.target.value)}
                  className="mt-1"
                />
              </div>
              <div className="pt-2 border-t border-mh-rule">
                <Label htmlFor="total_production_costs" className="text-sm font-medium">Subtotal (€)</Label>
                <Input
                  id="total_production_costs"
                  type="number"
                  step="0.01"
                  value={costs.total_production_costs}
                  readOnly
                  className="mt-1 bg-mh-paper font-mono"
                />
              </div>
              <div>
                <Label htmlFor="vat_amount" className="text-sm font-medium">VAT 24% (€)</Label>
                <Input
                  id="vat_amount"
                  type="number"
                  step="0.01"
                  value={costs.vat_amount}
                  readOnly
                  className="mt-1 bg-mh-paper font-mono"
                />
              </div>
              <div className="pt-2 border-t border-mh-rule">
                <Label htmlFor="total_with_vat" className="text-sm font-medium font-bold">Total with VAT (€)</Label>
                <Input
                  id="total_with_vat"
                  type="number"
                  step="0.01"
                  value={costs.total_with_vat}
                  readOnly
                  className="mt-1 bg-[#EFF6FF] font-mono font-bold"
                />
              </div>
            </div>
            <div className="flex gap-2 pt-2">
              <Button onClick={handleSave} size="sm" className="flex-1">
                <Save className="h-4 w-4 mr-1" />
                Save
              </Button>
              <Button onClick={handleCancel} variant="outline" size="sm" className="flex-1">
                <X className="h-4 w-4 mr-1" />
                Cancel
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span className="text-sm text-mh-muted">Material Costs:</span>
                <span className="font-mono font-medium text-mh-graphite tabular-nums">€{costs.material_costs.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-mh-muted">Working Hours:</span>
                <span className="font-mono font-medium text-mh-graphite tabular-nums">€{costs.working_hours_costs.toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-mh-rule">
                <span className="text-sm font-medium text-mh-graphite">Subtotal:</span>
                <span className="font-mono font-medium text-mh-graphite tabular-nums">€{costs.total_production_costs.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-mh-muted">VAT 24%:</span>
                <span className="font-mono font-medium text-mh-graphite tabular-nums">€{costs.vat_amount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between items-baseline pt-2 border-t border-mh-rule">
                <span className="text-sm font-bold text-mh-teal">Total with VAT:</span>
                <span className="font-mono font-semibold text-lg text-mh-teal tabular-nums">€{costs.total_with_vat.toFixed(2)}</span>
              </div>
            </div>
            <Button 
              onClick={() => setIsEditing(true)} 
              variant="outline" 
              size="sm" 
              className="w-full"
            >
              <Edit3 className="h-4 w-4 mr-1" />
              Edit Costs
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
};
