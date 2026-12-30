import PictureThumb, { firstPicture } from '@/components/rfq/PictureThumb';
import { drawingOf, isModelFile, modelOf, specsOfPart, thumbOf } from '@/components/shared/partFiles';
import { materialOfValues } from '../../workers/shared/src/business/part-text';
import { customerFiles } from '@/components/customer-portal/portalQuote';
import React, { useState, useEffect, Suspense, useRef, lazy } from 'react';
import { choiceNet, choiceOf, CREATE_ORDER_PARAM, createOrder, offerWithChoices, OrderChoice, OrderChoiceError } from '@/components/quotes/OrderChoice';
import type { Picks, PortalRfq, QuoteOffer } from '@/components/customer-portal/portalQuote';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import {
  Download, FileText, Plus, Edit2, Trash2, CheckCircle,
  XCircle, Loader2, ChevronLeft, Send, Edit,
  Trash, FileDown, ShoppingBag, Upload, User, Box, Eye, FileOutput, LayoutGrid
} from 'lucide-react';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import PartSpecsCard from '@/components/shared/PartSpecsCard';
import { getSignedUrl } from '@/utils/awsS3Storage';

const PartThumbnail3D = lazy(() => import('@/components/shared/PartThumbnail3D'));
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { RequestFitCard } from '@/components/rfq/FitBlock';
import SubmittedDetailsCard from '@/components/rfq/SubmittedDetailsCard';
import { refreshStoredFiles, useStoredFiles } from '@/components/rfq/storedFiles';
import { useQueryClient } from '@tanstack/react-query';
import ReplacementCard from '@/components/rfq/ReplacementCard';
import NdaCard from '@/components/rfq/NdaCard';
import ReorderCard from '@/components/rfq/ReorderCard';
import PurchaseCard from '@/components/shared/PurchaseCard';
import TargetPriceCard from '@/components/rfq/TargetPriceCard';
import SuggestionCard from '@/components/rfq/SuggestionCard';
import { applySpec, specOfPart, type PartSpec } from '@/components/rfq/partSpec';
import { PartSpecFields } from '@/components/rfq/PartSpecFields';
import { docOfPart, isAddedPart } from '../../workers/shared/src/business/quality-docs';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { 
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle 
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { PartnerCostCard } from '@/components/partner-cost/PartnerCost';
import RfqFileList from '@/components/rfq/RfqFileList';
import RfqFileUpload from '@/components/rfq/RfqFileUpload';
import RfqFileDownload from '@/components/rfq/RfqFileDownload';
import { downloadAndSaveRfqFile, deleteRfqFile, getRfqFiles, downloadAllRfqFiles } from '@/utils/rfqFileStorage';
import { deleteFolderFromS3 } from '@/utils/awsS3Storage';
import { RFQ, RfqItem } from '@/types/customer';
import { Database } from '@/integrations/supabase/types';
import ThreeDViewerModal from '@/components/ThreeDViewerModal';
import { CustomerSearchAssign } from '@/components/customers/CustomerSearchAssign';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
  DrawerClose,
} from '@/components/ui/drawer';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
// import Breadcrumbs from '@/components/Breadcrumbs';
import ErrorBoundary from '@/components/ErrorBoundary';
import { BackToDashboardButton } from '@/components/dashboard/BackToDashboardButton';
import { useDashboardCrumb } from '@/components/dashboard/shell/DashboardShell';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { generateAndSendRFQPDF } from '@/utils/rfqPdfEmailService';
// The offer PDF goes to the customer, so it is printed in the customer's language (rebuild step fix-pdf); the
// dashboard screens around it stay English (owner, 14 Dec 2026).
import { bytesToBase64, offerPdfInput, renderOfferPdf } from '@/utils/offerPdf';
import { saveBlob } from '@/utils/zipFiles';
import { unpricedParts, UnpricedPartsNotice } from '@/components/quotes/unpricedParts';
import { canUnfold, downloadManufacturingPdf, dxfForNesting, extractFlatPattern, reasonAgainst, unfoldOptions, type PartInfo } from '@/utils/serverManufacturingPdf';
import { FlatPatternDialog } from '@/components/sheetmetal/TechnicalDrawingViewer';
import { fetchWithAuth, useApiUnauthorized } from '@/utils/apiAuth';
import { CARD, DT, MONO, PAGE_H1, SPINNER, pill } from '@/components/dashboard/orders/opsStyles';

// Add QuoteFile interface
interface QuoteFile {
  id: string;
  rfq_id: string;
  part_id?: string | null;
  file_name: string;
  file_path: string;
  file_type: string;
  file_size: number;
  created_at: string;
}

interface RfqDetailsProps {
  // ... keep existing props if any
}

type RfqRow = Database['public']['Tables']['rfqs']['Row'];

const RfqDetails = (props: RfqDetailsProps) => {
  const navigate = useNavigate();
  // The server gives a production partner no customer, so the page has no customer cards for one.
  const partnerView = useAuth().user?.role === 'partner_seller';
  const { id } = useParams();
  const { toast } = useToast();
  const apiUnauthorized = useApiUnauthorized();
  const queryClient = useQueryClient();
  
  const [rfq, setRfq] = useState<any>(null);
  useDashboardCrumb(rfq?.rfq_number || null);
  const [customer, setCustomer] = useState<any>(null);
  const [quoteFiles, setQuoteFiles] = useState<QuoteFile[]>([]);
  const [rfqItems, setRfqItems] = useState<any[]>([]);
  const [generalFiles, setGeneralFiles] = useState<QuoteFile[]>([]);
  const [partFiles, setPartFiles] = useState<Record<string, QuoteFile[]>>({});
  const [selectedItem, setSelectedItem] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isAddItemDialogOpen, setIsAddItemDialogOpen] = useState(false);
  const [isEditItemDialogOpen, setIsEditItemDialogOpen] = useState(false);
  const [isDeleteItemDialogOpen, setIsDeleteItemDialogOpen] = useState(false);
  const [isDeleteRfqDialogOpen, setIsDeleteRfqDialogOpen] = useState(false);
  const [isCreateOrderDialogOpen, setIsCreateOrderDialogOpen] = useState(false);
  const [choiceOffer, setChoiceOffer] = useState<QuoteOffer | null | undefined>(undefined); // undefined: not read yet
  const [orderPicks, setOrderPicks] = useState<Picks>({});
  const [choiceError, setChoiceError] = useState(false);
  const [choiceTry, setChoiceTry] = useState(0);
  const choiceRfqId = isCreateOrderDialogOpen ? id : undefined;
  useEffect(() => {
    if (!choiceRfqId) return;
    let current = true;
    setOrderPicks({});
    setChoiceOffer(undefined);
    setChoiceError(false);
    offerWithChoices(choiceRfqId).then((o) => current && setChoiceOffer(o), () => current && setChoiceError(true));
    return () => {
      current = false;
    };
  }, [choiceRfqId, choiceTry]);
  // The request list sends a quote with choices here (CREATE_ORDER_PARAM).
  const [searchParams, setSearchParams] = useSearchParams();
  const orderAsked = searchParams.has(CREATE_ORDER_PARAM) && Boolean(rfq);
  useEffect(() => {
    if (!orderAsked) return;
    setSearchParams((p) => { p.delete(CREATE_ORDER_PARAM); return p; }, { replace: true });
    setIsCreateOrderDialogOpen(true);
  }, [orderAsked]); // eslint-disable-line react-hooks/exhaustive-deps
  const [isCustomerAssignDialogOpen, setIsCustomerAssignDialogOpen] = useState(false);
  const [isDeletionError, setIsDeletionError] = useState(false);
  const [deletionErrorMessage, setDeletionErrorMessage] = useState('');
  const [rfqNumber, setRfqNumber] = useState<string>("");
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerFile, setViewerFile] = useState<any>(null);
  const [drawingViewer, setDrawingViewer] = useState<{ file: QuoteFile; item: any } | null>(null);
  const [isCheckingReferences, setIsCheckingReferences] = useState(false);
  const [newOrderTitle, setNewOrderTitle] = useState('');
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendWarning, setSendWarning] = useState(false);
  // The new-request mail links each file here (?file=<name>, or its id when two have the same name; workers/ops/src/data-plane/rfq-notify.ts).
  const fileAsked = quoteFiles.length > 0 ? searchParams.get('file') : null;
  useEffect(() => {
    if (!fileAsked) return;
    setSearchParams((p) => { p.delete('file'); return p; }, { replace: true });
    const file = quoteFiles.find((f) => f.id === fileAsked) ?? quoteFiles.find((f) => f.file_name === fileAsked);
    if (!file) {
      toast({ title: 'File not found', description: `"${fileAsked}" is not stored with this request.`, variant: 'destructive' });
    } else if (isModelFile(file.file_name)) {
      void getSignedUrl(file.file_path).then((url) => {
        if (!url) return;
        setViewerFile({ url, type: 'model', name: file.file_name });
        setViewerOpen(true);
      });
    } else {
      downloadAndSaveRfqFile(file.file_path, file.file_name).catch(() => toast({ title: 'Download failed', description: file.file_name, variant: 'destructive' }));
    }
  }, [fileAsked]); // eslint-disable-line react-hooks/exhaustive-deps
  const [filesRefreshTrigger, setFilesRefreshTrigger] = useState(0);
  const [fileDrawerOpen, setFileDrawerOpen] = useState(false);
  const [selectedPartIdForFiles, setSelectedPartIdForFiles] = useState<string | null>(null);
  const [animationParent] = useAutoAnimate();
  const [selectedPartnerId, setSelectedPartnerId] = useState<string>('');
  const [productionPartners, setProductionPartners] = useState<any[]>([]);
  const [isLoadingPartners, setIsLoadingPartners] = useState(false);
  const [signedUrls, setSignedUrls] = useState<Record<string, string>>({});

  /** The specification in the edit dialog (src/components/rfq/partSpec.ts). */
  const [spec, setSpec] = useState<PartSpec | null>(null);
  const [newItem, setNewItem] = useState<Partial<RfqItem>>({
    product_name: "",
    description: "",
    quantity: 1,
    unit_price: 0,
    total_price: 0
  });

  useEffect(() => {
    if (id) {
      fetchRfqDetails();
      // Mark this RFQ as viewed (removes NEW badge in listing)
      try {
        const stored = JSON.parse(localStorage.getItem('viewedRfqIds') || '[]');
        if (!stored.includes(id)) {
          stored.push(id);
          localStorage.setItem('viewedRfqIds', JSON.stringify(stored));
        }
      } catch { /* ignore */ }
    }
  }, [id]);

  // Fetch files when rfqItems are loaded
  useEffect(() => {
    if (id && rfqItems.length > 0) {
      fetchQuoteFiles();
    }
  }, [id, rfqItems]);

  // Files that arrive while the page is open (the visitor still uploads): the part cards show them as well. Only a change of
  // the stored list reads again, and only once this page has read its own.
  const storedIds = useStoredFiles(rfq).files.data?.map((f) => f.id).sort().join() ?? null;
  const loadedIds = useRef<string | null>(null);
  useEffect(() => {
    if (storedIds !== null && loadedIds.current !== null && storedIds !== loadedIds.current) {
      setFilesRefreshTrigger((n) => n + 1);
      fetchQuoteFiles();
    }
  }, [storedIds]);

  // Fetch files associated with this RFQ
  const fetchQuoteFiles = async () => {
    if (!id) return;
    
    try {
      console.log('Fetching quote files for RFQ:', id);
      const files = await getRfqFiles(id);
      console.log('Files retrieved:', files);
      loadedIds.current = files.map((f) => f.id).sort().join();
      setQuoteFiles(files);
      
      // Organize files by parts
      const general: QuoteFile[] = [];
      const byPart: Record<string, QuoteFile[]> = {};
      
      // Get the list of part IDs from rfqItems
      const partIds = rfqItems.map(item => item.id);
      
      // Create mapping of part name to part ID for matching by name
      const partNameToId: Record<string, string> = {};
      rfqItems.forEach(item => {
        // Clean part name for matching
        const cleanName = item.product_name.replace(/\s+/g, '-').toLowerCase();
        partNameToId[cleanName] = item.id;
        
        // Also add simplified versions
        if (cleanName.includes('part-')) {
          const simpleName = cleanName.replace('part-', '');
          partNameToId[simpleName] = item.id;
        }
      });
      
      console.log('Part name to ID mapping:', partNameToId);
      
      files.forEach(file => {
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
                for (const item of rfqItems) {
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
                  
                  // Try matching directly with rfqItems
                  if (!matchedPartId) {
                    for (const item of rfqItems) {
                      const itemNameClean = item.product_name.toLowerCase().replace(/\s+/g, '-');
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
      });
      
      console.log('General files:', general.length);
      console.log('Files by part:', Object.keys(byPart).map(k => `${k}: ${byPart[k].length}`));
      
      setGeneralFiles(general);
      setPartFiles(byPart);

      // Generate signed URLs for 3D files
      const allFiles = [...general, ...Object.values(byPart).flat()];
      const threeDFiles = allFiles.filter(f => isModelFile(f.file_name));
      const urlMap: Record<string, string> = {};
      await Promise.all(threeDFiles.map(async (f) => {
        const url = await getSignedUrl(f.file_path);
        if (url) urlMap[f.id] = url;
      }));
      setSignedUrls(urlMap);
    } catch (error) {
      console.error('Error fetching quote files:', error);
    }
  };

  useEffect(() => {
    if (newItem.quantity !== undefined && newItem.unit_price !== undefined) {
      setNewItem({
        ...newItem,
        total_price: newItem.quantity * newItem.unit_price
      });
    }
  }, [newItem.quantity, newItem.unit_price]);

  useEffect(() => {
    if (selectedItem) {
      setNewItem({
        product_name: selectedItem.product_name,
        description: selectedItem.description,
        quantity: selectedItem.quantity,
        unit_price: selectedItem.unit_price,
        total_price: selectedItem.total_price
      });
      setSpec(specOfPart(selectedItem));
    }
  }, [selectedItem]);

  const fetchRfqDetails = async () => {
    if (!id) return;
    
    try {
      setLoading(true);
      
      // Fetch RFQ details
      const { data: rfqData, error: rfqError } = await supabase
        .from('rfqs')
        .select(`
          *,
          customers (
            id,
            company_name,
            contact_name,
            first_name,
            last_name,
            email,
            phone,
            mobile,
            vat_tax_id,
            street_address,
            address,
            city,
            zip_code,
            country,
            position
          )
        `)
        .eq('id', id)
        .single();
      
      if (rfqError) {
        console.error('Error fetching RFQ:', rfqError);
        toast({
          title: "Error",
          description: "Failed to load RFQ details",
          variant: "destructive",
        });
        setLoading(false);
        return;
      }
      
      if (!rfqData) {
        console.error('RFQ not found');
        setLoading(false);
        return;
      }

      // Cast rfqData to include the custom fields (type assertion)
      const typedRfqData = rfqData as any;
      
      setRfq(typedRfqData);
      // Use linked customer record, or fall back to contact info stored directly on the RFQ
      if (typedRfqData.customers) {
        setCustomer(typedRfqData.customers);
      } else if (typedRfqData.company_name || typedRfqData.contact_email) {
        // Build a synthetic customer object from RFQ-level contact fields
        setCustomer({
          id: null,
          company_name: typedRfqData.company_name || '',
          first_name: typedRfqData.contact_first_name || '',
          last_name: typedRfqData.contact_last_name || '',
          contact_name: `${typedRfqData.contact_first_name || ''} ${typedRfqData.contact_last_name || ''}`.trim(),
          email: typedRfqData.contact_email || '',
          phone: typedRfqData.contact_phone || '',
          mobile: typedRfqData.mobile || '',
          vat_tax_id: typedRfqData.vat_id || '',
          street_address: typedRfqData.address || '',
          address: typedRfqData.address || '',
          city: typedRfqData.city || '',
          zip_code: typedRfqData.zip_code || '',
          country: typedRfqData.country || '',
          position: typedRfqData.contact_position || '',
        });
      }
      
      // Set RFQ number from the database or generate one
      if (typedRfqData.rfq_number) {
        setRfqNumber(typedRfqData.rfq_number);
      } else {
        // Fallback to RFQ-ID-DATE format
        const createdDate = new Date(typedRfqData.created_at);
        const formattedDate = format(createdDate, 'ddMMyyyy');
        const tempRfqNumber = `RFQ-${formattedDate}-1`;
        setRfqNumber(tempRfqNumber);
        
        // Update the RFQ with the generated number if it doesn't have one
        await supabase
          .from('rfqs')
          .update({ rfq_number: tempRfqNumber } as any)
          .eq('id', id);
      }
      
      // Parse parts_details from JSONB
      if (typedRfqData.parts_details && Array.isArray(typedRfqData.parts_details)) {
        // Use parts_details from JSONB field
        setRfqItems(typedRfqData.parts_details);
        // Note: fetchQuoteFiles() is triggered by the useEffect watching rfqItems
        // Do NOT call it here - rfqItems state has not updated yet in this render cycle,
        // so the function would read stale (empty) rfqItems and fail to match files.
      } else {
        // Fetch from rfq_items table as fallback (though we're not using this table now)
        const { data: itemsData, error: itemsError } = await supabase
          .from('rfq_items')
          .select('*')
          .eq('rfq_id', id)
          .order('id');
        
        if (itemsError) {
          console.error('Error fetching RFQ items:', itemsError);
        } else {
          setRfqItems(itemsData || []);
        }
        // Note: fetchQuoteFiles() is triggered by the useEffect watching rfqItems
      }
      
    } catch (error) {
      console.error('Error in fetchRfqDetails:', error);
      toast({
        title: "Error",
        description: "An unexpected error occurred",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Fetch production partners for order creation
  const fetchProductionPartners = async () => {
    setIsLoadingPartners(true);
    try {
      const { data: partners, error } = await supabase
        .from('production_partners')
        .select('id, company_name, contact_name, email, specializations')
        .eq('active', true);
      
      if (error) throw error;
      setProductionPartners(partners || []);
    } catch (error) {
      console.error('Error fetching production partners:', error);
      toast({
        title: "Error",
        description: "Failed to load production partners",
        variant: "destructive",
      });
    } finally {
      setIsLoadingPartners(false);
    }
  };

  const handleCreateOrder = async () => {
    if (!rfq) return;
    
    setIsCreatingOrder(true);
    
    try {
      // A choice is quantities and speeds; the server has the prices and sets the delivery date.
      const order = await createOrder(rfq.id, choiceOf(choiceOffer, orderPicks));
      if (!order.created) {
        toast({ title: 'Order already exists', description: 'This request already has an order. Opening it.' });
        setIsCreateOrderDialogOpen(false);
        navigate(`/dashboard/orders/${order.orderId}`);
        return;
      }
      if (selectedPartnerId && selectedPartnerId !== 'none') {
        // The partner is told the delivery date of the order.
        const { data: assigned, error: partnerError } = await supabase.from('orders').update({ partner_id: selectedPartnerId }).eq('id', order.orderId).select('delivery_date').single();
        if (partnerError) throw partnerError;
        try {
          const { notifyPartnerOfOrderAssignment } = await import('../utils/partnerNotificationUtils');
          const startDate = new Date().toISOString();
          await notifyPartnerOfOrderAssignment(
            order.orderId,
            selectedPartnerId,
            newOrderTitle,
            startDate,
            assigned.delivery_date ?? '',
            choiceNet(rfq as unknown as PortalRfq, choiceOffer, orderPicks) ?? rfq.total_amount,
            'EUR'
          );
        } catch (notificationError) {
          console.error('Failed to send partner notification:', notificationError);
          // Don't fail the order creation if notification fails
        }
      }
      
      toast({
        title: "Success",
        description: "Order created successfully",
      });
      
      setIsCreateOrderDialogOpen(false);
      
      // Navigate to the order page
      navigate(`/dashboard/orders/${order.orderId}`);
      
    } catch (error: any) {
      console.error("Error creating order:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to create order",
        variant: "destructive",
      });
    } finally {
      setIsCreatingOrder(false);
    }
  };

  const handleCustomerAssign = async (customer: any) => {
    if (!rfq) return;
    
    try {
      const customerId = customer?.id || null;
      
      const { error } = await supabase
        .from('rfqs')
        .update({ customer_id: customerId })
        .eq('id', rfq.id);

      if (error) throw error;

      toast({
        title: "Success",
        description: customer ? `Customer ${customer.company_name} assigned to RFQ successfully` : "Customer assignment removed successfully",
      });

      // Refresh RFQ details to get the updated customer information
      fetchRfqDetails();
      setIsCustomerAssignDialogOpen(false);
    } catch (error: any) {
      console.error('Error assigning customer:', error);
      toast({
        title: "Error",
        description: error.message || "Failed to assign customer",
        variant: "destructive",
      });
    }
  };

  // Modified handleFileDownload function
  const handleFileDownload = async (file: QuoteFile) => {
    try {
      toast({
        title: "Download started",
        description: `Downloading file: ${file.file_name}`,
      });
      
      await downloadAndSaveRfqFile(file.file_path, file.file_name);
    } catch (error: any) {
      console.error("Error downloading file:", error);
      toast({
        title: "Download failed",
        description: error.message || "Failed to download file",
        variant: "destructive",
      });
    }
  };

  const handleAddItem = async () => {
    if (!id || !newItem.product_name) return;
    
    try {
      // Get current RFQ data
      const { data: rfqData, error: rfqError } = await supabase
        .from('rfqs')
        .select('parts_details')
        .eq('id', id)
        .single();
      
      if (rfqError) throw rfqError;
      
      const now = new Date().toISOString();
      
      // Create new item with ID
      const newItemWithId: RfqItem = {
        id: crypto.randomUUID(),
        rfq_id: id,
        product_name: newItem.product_name || '',
        description: newItem.description || '',
        quantity: newItem.quantity || 0,
        unit_price: newItem.unit_price || 0,
        total_price: newItem.total_price || 0,
        created_at: now,
        updated_at: now
      };
      
      // Update parts_details array
      const currentParts = ((rfqData as unknown as { parts_details: RfqItem[] })?.parts_details || []) as RfqItem[];
      const updatedParts = [...currentParts, newItemWithId];
      
      // Update RFQ with new parts_details
      const { error: updateError } = await supabase
        .from('rfqs')
        .update({ parts_details: updatedParts } as unknown as RfqRow)
        .eq('id', id);
      
      if (updateError) throw updateError;
      
      // Update local state
      setRfqItems([...rfqItems, newItemWithId]);
      setIsAddItemDialogOpen(false);
      resetItemForm();
      
      toast({
        title: "Success",
        description: "Item added successfully",
      });
      
      // Update total
      const newTotal = rfqItems.reduce((sum, item) => sum + item.total_price, 0) + newItemWithId.total_price;
      await updateRfqTotal(newTotal);
    } catch (error) {
      console.error('Error adding item:', error);
      toast({
        title: "Error",
        description: "Failed to add item",
        variant: "destructive",
      });
    }
  };

  const handleUpdateItem = async () => {
    if (!id || !selectedItem || !newItem.product_name) return;
    
    try {
      // Get current RFQ data
      const { data: rfqData, error: rfqError } = await supabase
        .from('rfqs')
        .select('parts_details')
        .eq('id', id)
        .single();
      
      if (rfqError) throw rfqError;
      
      const now = new Date().toISOString();
      
      // Update item in parts_details array
      const currentParts = ((rfqData as unknown as { parts_details: RfqItem[] })?.parts_details || []) as RfqItem[];
      const edited = (part: RfqItem) => applySpec({ ...part, description: newItem.description || '' }, specOfPart(selectedItem), spec ?? specOfPart(selectedItem));
      const updatedParts = currentParts.map((part) => 
        part.id === selectedItem.id
          ? {
              ...part,
              product_name: newItem.product_name || '',
              ...edited(part),
              quantity: newItem.quantity || 0,
              unit_price: newItem.unit_price || 0,
              total_price: newItem.total_price || 0,
              updated_at: now
            }
          : part
      );
      
      // Update RFQ with new parts_details
      const { error: updateError } = await supabase
        .from('rfqs')
        .update({ parts_details: updatedParts } as unknown as RfqRow)
        .eq('id', id);
      
      if (updateError) throw updateError;
      
      // Update local state
      setRfqItems(rfqItems.map(item =>
        item.id === selectedItem.id
          ? {
              ...item,
              product_name: newItem.product_name || '',
              ...edited(item),
              quantity: newItem.quantity || 0,
              unit_price: newItem.unit_price || 0,
              total_price: newItem.total_price || 0,
              updated_at: now
            }
          : item
      ));
      
      setIsEditItemDialogOpen(false);
      resetItemForm();
      setSelectedItem(null);
      
      toast({
        title: "Success",
        description: "Item updated successfully",
      });
      
      // Update total
      const newTotal = rfqItems.reduce((sum, item) => 
        item.id === selectedItem.id ? sum + (newItem.total_price || 0) : sum + item.total_price, 0
      );
      await updateRfqTotal(newTotal);
    } catch (error) {
      console.error('Error updating item:', error);
      toast({
        title: "Error",
        description: "Failed to update item",
        variant: "destructive",
      });
    }
  };

  const handleDeleteItem = async () => {
    if (!id || !selectedItem) return;
    
    try {
      // Get current RFQ data
      const { data: rfqData, error: rfqError } = await supabase
        .from('rfqs')
        .select('parts_details')
        .eq('id', id)
        .single();
      
      if (rfqError) throw rfqError;
      
      // Remove item from parts_details array
      const currentParts = ((rfqData as unknown as { parts_details: RfqItem[] })?.parts_details || []) as RfqItem[];
      const updatedParts = currentParts.filter((part) => part.id !== selectedItem.id);
      
      // Update RFQ with new parts_details
      const { error: updateError } = await supabase
        .from('rfqs')
        .update({ parts_details: updatedParts } as unknown as RfqRow)
        .eq('id', id);
      
      if (updateError) throw updateError;
      
      // Update local state
      setRfqItems(rfqItems.filter(item => item.id !== selectedItem.id));
      setIsDeleteItemDialogOpen(false);
      setSelectedItem(null);
      
      toast({
        title: "Success",
        description: "Item deleted successfully",
      });
      
      // Update total
      const newTotal = rfqItems.reduce((sum, item) => 
        item.id === selectedItem.id ? sum : sum + item.total_price, 0
      );
      await updateRfqTotal(newTotal);
    } catch (error) {
      console.error('Error deleting item:', error);
      toast({
        title: "Error",
        description: "Failed to delete item",
        variant: "destructive",
      });
    }
  };

  const handleDeleteRfq = async () => {
    if (!rfq) return;
    
    try {
      setIsCheckingReferences(true);
      
      const { data: relatedOrders, error: ordersError } = await supabase
        .from('orders')
        .select('id')
        .eq('rfq_id', rfq.id);

      if (ordersError) throw ordersError;

      if (relatedOrders && relatedOrders.length > 0) {
        setIsDeletionError(true);
        setDeletionErrorMessage("Cannot delete this RFQ because it is referenced by one or more orders. Please remove the references from the orders first.");
        setIsDeleteRfqDialogOpen(false);
        setIsCheckingReferences(false);
        return;
      }

      // Delete all files from S3 bucket
      if (rfqNumber) {
        try {
          // Delete the entire folder for this RFQ
          const success = await deleteFolderFromS3(rfqNumber);
          if (success) {
            console.log(`Successfully deleted S3 folder for RFQ ${rfqNumber}`);
          } else {
            console.log(`No files found to delete for RFQ ${rfqNumber}`);
          }
        } catch (s3Error) {
          console.error("Error deleting files from S3:", s3Error);
          // Continue with RFQ deletion even if S3 deletion fails
        }
      }

      // Delete RFQ files references from database
      const { data: rfqFiles, error: filesError } = await supabase
        .from('rfq_files')
        .select('id')
        .eq('rfq_id', rfq.id);
      
      if (filesError) throw filesError;
      
      if (rfqFiles && rfqFiles.length > 0) {
        const { error: deleteFilesError } = await supabase
          .from('rfq_files')
          .delete()
          .eq('rfq_id', rfq.id);
        
        if (deleteFilesError) throw deleteFilesError;
      }

      // Delete the RFQ itself (parts_details is stored within the RFQ as JSONB)
      const { error: rfqError } = await supabase
        .from('rfqs')
        .delete()
        .eq('id', rfq.id);

      if (rfqError) {
        throw rfqError;
      }

      toast({
        title: "Success",
        description: "RFQ deleted successfully",
      });

      navigate('/dashboard/requests');
    } catch (error: any) {
      console.error("Delete error:", error);
      setIsDeletionError(true);
      
      if (error.code === '23503') {
        setDeletionErrorMessage("Cannot delete this RFQ because it is referenced by another record. Please remove all dependencies first.");
      } else {
        setDeletionErrorMessage(error.message || "Failed to delete RFQ");
      }
    } finally {
      setIsCheckingReferences(false);
      setIsDeleteRfqDialogOpen(false);
    }
  };

  const updateRfqTotal = async (newTotal: number) => {
    if (!rfq) return;
    
    try {
      const { error } = await supabase
        .from('rfqs')
        .update({ total_amount: newTotal })
        .eq('id', rfq.id);

      if (error) throw error;
    } catch (error: any) {
      console.error("Failed to update RFQ total:", error);
    }
  };

  /** `unpricedSeen`: staff have read which parts have no price. The status is "sent" only after the mail was accepted. */
  const handleUpdateStatus = async (newStatus: 'draft' | 'sent' | 'received' | 'approved' | 'rejected', unpricedSeen = false) => {
    if (!rfq || sending) return;
    if (newStatus === 'sent' && !customer?.email) {
      toast({ title: 'No customer to send to', description: 'Assign a customer with an e-mail address to this request first.', variant: 'destructive' });
      return;
    }
    if (newStatus === 'sent' && !unpricedSeen && unpricedParts(rfqItems).length > 0) {
      setSendWarning(true);
      return;
    }
    setSendWarning(false);
    let mailed = false;

    try {
      // If marking as sent, send email with PDF
      if (newStatus === 'sent') {
        setSending(true);
        toast({ title: 'Sending the quote', description: 'Making the PDF and sending it to the customer.' });

        const emailResult = await generateAndSendRFQPDF(rfq, customer, async () => bytesToBase64(await generateRFQPDF()));
        if (!emailResult.success) {
          toast({ title: 'The quote was not sent', description: `${emailResult.message} The status is unchanged.`, variant: 'destructive' });
          return;
        }
        mailed = true;
      }

      // Update RFQ status
      const { error } = await supabase
        .from('rfqs')
        .update({ status: newStatus })
        .eq('id', rfq.id);

      if (error) throw error;

      toast(newStatus === 'sent'
        ? { title: 'Quote sent', description: `The PDF is on its way to ${customer.email}.` }
        : { title: 'Success', description: `The request is now ${newStatus === 'received' ? 'under review' : newStatus}.` });

      fetchRfqDetails();
    } catch (error: any) {
      toast({
        title: mailed ? 'The quote was sent, but the status could not be saved' : 'Error',
        description: error.message || 'Failed to update status',
        variant: 'destructive',
      });
    } finally {
      setSending(false);
    }
  };

  const handleItemInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    
    if (name === 'quantity' || name === 'unit_price') {
      const numValue = parseFloat(value) || 0;
      setNewItem({
        ...newItem,
        [name]: numValue
      });
    } else {
      setNewItem({
        ...newItem,
        [name]: value
      });
    }
  };

  const resetItemForm = () => {
    setNewItem({
      product_name: "",
      description: "",
      quantity: 1,
      unit_price: 0,
      total_price: 0
    });
  };

  /** The offer as a text PDF (src/utils/offerPdf.ts), in the customer's language. */
  const generateRFQPDF = (): Promise<Uint8Array> => {
    if (!rfq) throw new Error('The request is not loaded yet');
    const filesOf = (partId: string) => (partFiles[partId] || []).map((f) => f.file_path?.split('/').pop() || f.file_name);
    return renderOfferPdf(offerPdfInput(rfq, rfqNumber, customer, rfqItems, filesOf));
  };

  const handleDownloadPdf = async () => {
    try {
      saveBlob(new Blob([(await generateRFQPDF()) as BlobPart], { type: 'application/pdf' }), `offer_${rfq?.rfq_number || id}.pdf`);
      toast({ title: 'PDF saved' });
    } catch (error) {
      console.error('Error generating PDF:', error);
      toast({ title: 'Error', description: 'Failed to generate PDF', variant: 'destructive' });
    }
  };

  const formatCurrency = (amount: number, currency: string) => {
    return new Intl.NumberFormat('en-US', { 
      style: 'currency', 
      currency 
    }).format(amount);
  };

  const getStatusBadge = (status: string) => {
    switch(status) {
      // The word the customer reads too (portalQuote.ts): nobody has worked on the request yet.
      case 'draft':
        return <Badge className={pill('slate')}>Received</Badge>;
      case 'received':
        return <Badge className={pill('amber')}>Under review</Badge>;
      case 'sent':
        return <Badge className={pill('blue')}>Sent</Badge>;
      case 'approved':
        return <Badge className={pill('green')}>Approved</Badge>;
      case 'rejected':
        return <Badge className={pill('red')}>Rejected</Badge>;
      default:
        return <Badge className={pill('slate')}>{status}</Badge>;
    }
  };

  // ── Inline price editing ──────────────────────────────────
  const handlePriceChange = async (itemId: string, unitPrice: number) => {
    const updatedItems = rfqItems.map((item: any) => {
      if (item.id === itemId) {
        const qty = item.quantity || 1;
        return { ...item, unit_price: unitPrice, total_price: unitPrice * qty };
      }
      return item;
    });
    setRfqItems(updatedItems);

    // Compute new total
    const newTotal = updatedItems.reduce((sum: number, item: any) => sum + (item.total_price || 0), 0);

    // Save to DB (parts_details JSONB + total_amount)
    try {
      const { error } = await supabase
        .from('rfqs')
        .update({ parts_details: updatedItems, total_amount: newTotal } as any)
        .eq('id', id!);
      if (error) throw error;
      setRfq((prev: any) => prev ? { ...prev, total_amount: newTotal } : prev);
      toast({ title: 'Price updated', description: `Total: €${newTotal.toFixed(2)}` });
    } catch (err: any) {
      toast({ title: 'Error saving price', description: err.message, variant: 'destructive' });
    }
  };

  // Generate manufacturing drawing PDF from 3D files (client-side)
  const [drawingLoading, setDrawingLoading] = useState<string | null>(null);
  const [nestingOpen, setNestingOpen] = useState(false);
  const [nestingLoading, setNestingLoading] = useState(false);
  const [nestingStep, setNestingStep] = useState('');
  /** Ends the reading of the files when the dialog is closed; a large one takes a minute or two. */
  const nestingStop = useRef<AbortController | null>(null);
  useEffect(() => () => nestingStop.current?.abort(), []);
  const [nestingResult, setNestingResult] = useState<any>(null);
  const [nestingError, setNestingError] = useState<string | null>(null);
  const [selectedSheetSize, setSelectedSheetSize] = useState<{ w: number; h: number } | null>(null);
  const [dbMaterials, setDbMaterials] = useState<any[]>([]);
  const [selectedDbMaterial, setSelectedDbMaterial] = useState<string>('');

  // Standard fallback sheets (used when no DB materials available)
  const STANDARD_SHEETS = [
    { w: 1000, h: 500, name: '1000 x 500' },
    { w: 1000, h: 1000, name: '1000 x 1000' },
    { w: 1250, h: 625, name: '1250 x 625' },
    { w: 1500, h: 750, name: '1500 x 750' },
    { w: 2000, h: 1000, name: '2000 x 1000' },
    { w: 2500, h: 1250, name: '2500 x 1250' },
    { w: 3000, h: 1500, name: '3000 x 1500' },
  ];

  // Fetch sheet metal materials from database
  useEffect(() => {
    const fetchDbMaterials = async () => {
      try {
        const { data, error } = await supabase
          .from('materials')
          .select('*')
          .eq('category', 'sheet_metal')
          .eq('is_active', true)
          .order('name');
        if (!error && data) setDbMaterials(data);
      } catch { /* DB materials optional */ }
    };
    fetchDbMaterials();
  }, []);

  const handleNesting = async () => {
    const stop = new AbortController();
    nestingStop.current = stop;
    setNestingLoading(true);
    setNestingError(null);
    setNestingResult(null);
    setNestingOpen(true);

    try {
      /** One DXF for the sheets: the customer's, or the flat pattern of a STEP file with its measured thickness. */
      type NestEntry = { file: QuoteFile; item: any; dxf: string; thickness?: number };
      const nestNotes: string[] = [];
      /** Parts that belong into the result, and those that are not in it with every piece. */
      const wanted = new Set<string>();
      const missing = new Set<string>();
      const nameOf = (item: any): string => item.product_name || 'A part';

      // A DXF that an earlier nesting stored is left aside: some of those are wrong, and unfolding again takes a moment.
      const sent = new Set(customerFiles(quoteFiles, rfqItems).map(f => f.id));
      const dxfJobs: { file: QuoteFile; item: any }[] = [];
      const stepJobs: { file: QuoteFile; item: any }[] = [];
      /** The STEP file of a part, if it can be unfolded. */
      const stepOf = new Map<string, QuoteFile>();
      for (const item of rfqItems) {
        const itemFiles = partFiles[item.id] || [];
        const dxfFiles = itemFiles.filter(f => /\.dxf$/i.test(f.file_name) && sent.has(f.id));
        const step = itemFiles.find(f => canUnfold(f.file_name, item.original_values?.process));
        if (step) stepOf.set(item.id, step);
        if (dxfFiles.length > 0) dxfJobs.push(...dxfFiles.map((file) => ({ file, item })));
        else if (step) stepJobs.push({ file: step, item });
        else if (/sheet|laser|plasma|bend/i.test(item.original_values?.process ?? '')) {
          const old = itemFiles.find(f => /\.dxf$/i.test(f.file_name));
          nestNotes.push(`Left out: ${item.product_name || 'a part'}. ${old ? `${old.file_name} looks like an old flat pattern of our own, and those can be wrong. If the customer sent it, upload it again.` : 'It has no DXF and no STEP file.'}`);
          missing.add(item.id);
        } else {
          // Read from a mail that did not say how the part is made.
          if (!item.original_values?.process && !isAddedPart(item as unknown as Record<string, unknown>)) nestNotes.push(`Not in this result: ${item.product_name || 'a part'}. It has no process, no DXF and no STEP file.`);
          continue;
        }
        wanted.add(item.id);
      }

      // Flat patterns of STEP files, made in the browser; one that did not pass its check is not nested. Nothing is stored.
      const unfoldAll = async (jobs: { file: QuoteFile; item: any }[]): Promise<NestEntry[]> => {
        const entries: NestEntry[] = [];
        for (const [i, { file, item }] of jobs.entries()) {
          setNestingStep(`Unfolding part ${i + 1} of ${jobs.length}: ${file.file_name}`);
          try {
            const { result } = await extractFlatPattern(file, buildPartInfo(file, item), stop.signal);
            const reason = reasonAgainst(result);
            const dxf = result.ok && !reason ? dxfForNesting(result) : null;
            if (!result.ok || !dxf) { nestNotes.push(`Left out: ${file.file_name}. ${reason ?? ''}`.trim()); continue; }
            nestNotes.push(...result.warnings.map((w) => `${file.file_name}: ${w}`));
            entries.push({ file, item, dxf, thickness: result.thickness });
          } catch (err) {
            if (stop.signal.aborted) throw err;
            console.warn(`Failed to extract flat pattern from ${file.file_name}:`, err);
            nestNotes.push(`Left out: ${file.file_name}. ${(err as Error).message}`);
          }
        }
        return entries;
      };

      let entries: NestEntry[] = await unfoldAll(stepJobs);
      if (entries.length + dxfJobs.length === 0) {
        setNestingError(`There is no flat pattern to nest. Upload a DXF file for each sheet metal part.${nestNotes.length ? ` ${nestNotes.join(' ')}` : ''}`);
        return;
      }

      setNestingStep('Placing the parts on the sheets');
      for (const { file, item } of dxfJobs) {
        // Mint a fresh presigned URL — cached ones expire after 3600s.
        const url = await getSignedUrl(file.file_path);
        const text = url ? await fetch(url, { signal: stop.signal }).then((r) => (r.ok ? r.text() : null)).catch(() => null) : null;
        if (stop.signal.aborted) return;
        if (text === null) nestNotes.push(`Left out: ${file.file_name}. The file could not be downloaded. Please try again.`);
        else entries.push({ file, item, dxf: text });
      }

      const place = async (list: NestEntry[]): Promise<any> => {
        const response = await fetchWithAuth('/api/notifications', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: stop.signal,
          body: JSON.stringify({
            action: 'nest',
            files: list.map((entry) => entry.dxf),
            metadata: {
              parts: list.map(({ file, item, thickness }, fileIndex) => {
                const ov = item.original_values as Record<string, any> | undefined;
                // A part can have more than one DXF: then only the name of the file tells them apart.
                const several = list.filter((other) => other.item === item).length > 1;
                return {
                  fileIndex,
                  name: several || !item.product_name ? `${item.product_name ? `${item.product_name}, ` : ''}${file.file_name}` : item.product_name,
                  material: (ov && materialOfValues(ov)) || 'unknown',
                  thickness: thickness || unfoldOptions(buildPartInfo(file, item)).expectedThickness || 1,
                  quantity: item.quantity || 1,
                };
              }),
              config: {
                gap: 3,
                edgeMargin: 5,
                rotationMode: '90deg',
                optimizationLevel: 'balanced',
                ...(selectedSheetSize ? { sheetSize: selectedSheetSize } : {}),
              },
            },
          }),
        });
        const answer = await response.json();
        if (!response.ok || !answer.success) throw new Error(answer.error || answer.message || 'Nesting failed');
        return answer;
      };
      /** The entries that are not on the sheets with every piece. */
      const leftOutOf = (answer: any): Set<number> => new Set([
        ...(answer.skipped ?? []).map((s: { index: number }) => s.index),
        ...(answer.parts ?? []).filter((p: any) => p.placed < p.wanted).map((p: any) => p.index),
      ]);

      let result = entries.length > 0 ? await place(entries) : null;
      let skipped = leftOutOf(result ?? {});

      // A DXF that can not be cut from (often a drawing with several views) does not stop a part that has a STEP file too.
      const instead = [...stepOf].map(([itemId, file]) => ({ file, item: rfqItems.find((i) => i.id === itemId) }))
        .filter(({ item }) => dxfJobs.some((job) => job.item === item) && !entries.some((entry, index) => entry.item === item && !skipped.has(index)));
      if (instead.length > 0) {
        const unfolded = await unfoldAll(instead);
        if (unfolded.length > 0) {
          const reasonOf = new Map(unfolded.map(({ item }) => [item, (result?.skipped ?? []).filter((s: any) => entries[s.index]?.item === item).map((s: any) => `${entries[s.index].file.file_name}: ${s.reason}`).join(' ')]));
          setNestingStep('Placing the parts on the sheets');
          entries = [...entries.filter((entry) => !reasonOf.has(entry.item)), ...unfolded];
          result = await place(entries);
          skipped = leftOutOf(result);
          for (const [index, { file, item }] of entries.entries()) {
            if (reasonOf.has(item)) nestNotes.push(`${nameOf(item)}: the flat pattern of ${file.file_name} ${skipped.has(index) ? 'was tried' : 'is on the sheets'}, not the DXF. ${reasonOf.get(item)}`.trim());
          }
        }
      }

      if (!result) {
        setNestingError(`There is nothing to nest. ${nestNotes.join(' ')}`);
        return;
      }

      for (const itemId of wanted) if (!entries.some((entry, index) => entry.item.id === itemId && !skipped.has(index))) missing.add(itemId);
      for (const { file, item, thickness } of entries) {
        if (!thickness && !unfoldOptions(buildPartInfo(file, item)).expectedThickness) nestNotes.push(`${file.file_name}: no thickness was given, so 1 mm was assumed. Enter the thickness of the part before you buy or cut.`);
      }
      // Where the names and folders do not tell whose DXF it is, a person has to look.
      for (const [index, { file, item }] of entries.entries()) {
        const step = stepOf.get(item.id);
        if (step && step !== file && file.file_type === 'application/dxf' && !skipped.has(index)) nestNotes.push(`${nameOf(item)}: ${file.file_name} is on the sheets, not the flat pattern of ${step.file_name}. Check that the DXF is not older than the STEP file.`);
      }
      // A drawing and its revision, or two flat patterns: only a person can tell.
      for (const item of new Set(entries.map((entry) => entry.item))) {
        const count = entries.filter((entry, index) => entry.item === item && !skipped.has(index)).length;
        if (count > 1) nestNotes.push(`${nameOf(item)} has ${count} DXF files. ${count === 2 ? 'Both' : 'All'} are in the result, ${item.quantity || 1} of each. If they show the same part, the totals are too high.`);
      }

      setNestingResult({ ...result, warnings: [...nestNotes, ...(result.warnings ?? [])], leftOut: missing.size, wanted: wanted.size });
    } catch (error: any) {
      if (stop.signal.aborted) return;
      console.error('Nesting error:', error);
      setNestingError(error.message || 'An unexpected error occurred during nesting.');
    } finally {
      // A run that was replaced or closed leaves the state of the next one alone.
      if (nestingStop.current === stop) setNestingLoading(false);
    }
  };

  const buildPartInfo = (file: QuoteFile, item: any): PartInfo => {
    const ov = item?.original_values as Record<string, any> | undefined;
    return {
      name: file.file_name.replace(/\.[^.]+$/, ''),
      material: (ov && materialOfValues(ov)) || '',
      process: ov?.processLabel || ov?.process || '',
      thickness: ov?.thickness || '',
      tolerance: ov?.toleranceLabel || ov?.tolerance || '',
      surfaceRoughness: ov?.surfaceRoughnessLabel || ov?.surfaceRoughness || '',
      surfaceTreatment: ov?.surfaceTreatmentLabel || ov?.surfaceTreatment || '',
      quantity: Number(item?.quantity) > 0 ? Number(item.quantity) : undefined,
      needsBending: ov?.needsBending === true || ov?.needsBending === 'true',
    };
  };

  const handleManufacturingDrawing = async (file: QuoteFile, item: any) => {
    try {
      setDrawingLoading(file.id);
      await downloadManufacturingPdf(file, buildPartInfo(file, item));
      toast({ title: 'Manufacturing Drawing Generated', description: 'PDF downloaded successfully.' });
    } catch (error: any) {
      console.error('Manufacturing drawing error:', error);
      toast({ title: 'Drawing Error', description: error.message || 'Failed to generate manufacturing drawing PDF.', variant: 'destructive' });
    } finally {
      setDrawingLoading(null);
    }
  };

  /** With a fresh address: the ones the thumbnails were loaded with expire after an hour, and this page stays open longer. */
  const handleView3DFile = async (file: { file_path: string; file_name: string }) => {
    const url = await getSignedUrl(file.file_path).catch(() => null);
    if (!url) {
      toast({ title: 'Error', description: `${file.file_name} could not be opened. Please try again.`, variant: 'destructive' });
      return;
    }
    setViewerFile({ url, type: 'model', name: file.file_name });
    setViewerOpen(true);
  };

  const refreshFiles = () => {
    console.log('Refreshing files...');
    setFilesRefreshTrigger(prev => prev + 1);
    fetchQuoteFiles();
    if (id) refreshStoredFiles(queryClient, id); // the fit and "Files not received" read them too
  };

  const handleFileUploadComplete = (success: boolean) => {
    console.log('File upload complete, success:', success);
    if (success) {
      refreshFiles();
      // Close the dialog after a short delay to show the success message
      setTimeout(() => {
        setFileDrawerOpen(false);
      }, 1500);
    }
  };

  const showPartFiles = (partId: string) => {
    setSelectedPartIdForFiles(partId);
    setFileDrawerOpen(true);
  };

  // Handle downloading all files as a zip
  const handleDownloadAllFiles = async () => {
    if (!id || !rfqNumber) {
      toast({
        title: "Error",
        description: "Missing RFQ information",
        variant: "destructive",
      });
      return;
    }
    
    try {
      toast({
        title: "Preparing Download",
        description: "Creating zip file of all RFQ files...",
      });
      
      const count = await downloadAllRfqFiles(id, rfqNumber, rfqItems);
      
      toast({
        title: "Zip saved",
        description: `${count} file${count === 1 ? '' : 's'}`,
      });
    } catch (error: any) {
      console.error("Error downloading all files:", error);
      toast({
        title: "Download failed",
        description: error.message || "Failed to download files",
        variant: "destructive",
      });
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center" role="status">
        <div className="flex flex-col items-center gap-3">
          <div className={SPINNER}></div>
          <p className="text-sm text-mh-muted">Loading RFQ details...</p>
        </div>
      </div>
    );
  }

  if (!rfq) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => navigate('/dashboard/requests')}
            className="flex items-center gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Back to Quotes
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Dashboard
          </Button>
          <h1 className={`${PAGE_H1} order-first mr-auto w-full sm:w-auto`}>RFQ Not Found</h1>
        </div>
        <Card className={`${CARD} shadow-none`}>
          <CardContent className="p-6 text-mh-slate">
            <p>The requested RFQ could not be found. It may have been deleted or you may not have permission to view it.</p>
            <Button 
              onClick={() => navigate('/dashboard/requests')} 
              className="mt-4"
            >
              Return to Quotes
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // All files but the patterns our own nesting once stored; the list of the files at the end of the page shows those too.
  const sentFiles = new Set(customerFiles(quoteFiles, rfqItems).map((f) => f.id));

  return (
    <ErrorBoundary>
      <div className="w-full max-w-none space-y-4">
        {apiUnauthorized && (
          <div role="alert" className="flex items-center justify-between gap-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            <span>Your session has expired, so the last request was refused.</span>
            <Link
              to={`/login?returnTo=${encodeURIComponent(window.location.pathname + window.location.search)}`}
              className="font-medium underline whitespace-nowrap"
            >
              Sign in again
            </Link>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => navigate('/dashboard/requests')}
            className="flex items-center gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Back to Quotes
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={() => navigate('/dashboard')}
            className="flex items-center gap-2"
          >
            <ChevronLeft className="h-4 w-4" />
            Dashboard
          </Button>
          <h1 className={`${PAGE_H1} order-first mr-auto w-full sm:w-auto`}>RFQ Details</h1>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
          <Card className={`${CARD} min-w-0 shadow-none`}>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-mh-rule px-4 py-3.5 sm:px-6">
              <CardTitle className="text-[15px] font-bold text-mh-graphite">RFQ Information</CardTitle>
              <div className="flex items-center gap-2 flex-wrap">
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={handleDownloadPdf}
                >
                  <Download className="h-4 w-4 mr-1" />
                  Download PDF
                </Button>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={() => setIsCustomerAssignDialogOpen(true)}
                >
                  <User className="h-4 w-4 mr-1" />
                  Assign Customer
                </Button>
                <Button 
                  variant="outline" 
                  size="sm"
                  onClick={() => setIsCreateOrderDialogOpen(true)}
                >
                  <ShoppingBag className="h-4 w-4 mr-1" />
                  Create Order
                </Button>
                {rfq.status === 'draft' && (
                  <Button 
                    variant="outline" 
                    size="sm"
                    onClick={() => handleUpdateStatus('sent')}
                    disabled={sending}
                  >
                    <Send className="h-4 w-4 mr-1" />
                    {sending ? 'Sending…' : 'Mark as Sent'}
                  </Button>
                )}
                {rfq.status === 'sent' && (
                  <>
                    <Button 
                      variant="outline" 
                      size="sm"
                      onClick={() => handleUpdateStatus('received')}
                    >
                      <CheckCircle className="h-4 w-4 mr-1" />
                      Back to review
                    </Button>
                  </>
                )}
              </div>
            </CardHeader>
            <CardContent className="px-4 pt-5 sm:px-6">
              <div className="flex flex-col sm:flex-row justify-between gap-6 mb-6">
                <div className="space-y-4">
                  <div>
                    <h3 className={DT}>RFQ Number</h3>
                    <p className={`mt-1 text-lg font-semibold text-mh-graphite ${MONO}`}>{rfq.rfq_number}</p>
                  </div>
                  <div>
                    <h3 className={DT}>Title</h3>
                    <p className="mt-1 font-semibold text-mh-graphite">{rfq.title}</p>
                  </div>
                  {!partnerView && (
                    <div>
                      <h3 className={DT}>Customer</h3>
                      <p className="mt-1 text-mh-slate [overflow-wrap:anywhere]">
                        {[...new Set([customer?.company_name || rfq.customer_name, [customer?.first_name, customer?.last_name].filter(Boolean).join(' ') || customer?.contact_name].filter(Boolean))].join(', ') || 'Not assigned'}
                      </p>
                    </div>
                  )}
                </div>
                <div className="space-y-4">
                  <div>
                    <h3 className={DT}>Status</h3>
                    <div className="mt-1">{getStatusBadge(rfq.status)}</div>
                  </div>
                  <div>
                    <h3 className={DT}>Created Date</h3>
                    <p className={`mt-1 text-mh-slate ${MONO}`}>{format(new Date(rfq.created_at), "MMMM d, yyyy")}</p>
                  </div>
                  <div>
                    <h3 className={DT}>Due Date</h3>
                    <p className={`mt-1 text-mh-slate ${MONO}`}>{format(new Date(rfq.due_date), "MMMM d, yyyy")}</p>
                  </div>
                </div>
                <div className="space-y-4">
                  <div>
                    <h3 className={DT}>Total Amount</h3>
                    <p className={`mt-1 text-xl font-semibold text-mh-graphite ${MONO}`}>{formatCurrency(rfq.total_amount, rfq.currency)}</p>
                  </div>
                  <div>
                    <h3 className={DT}>Shipping Cost</h3>
                    <div className="flex items-center gap-2">
                      <Input
                        type="text"
                        value={rfq.shipping_cost || ''}
                        onChange={(e) => {
                          const value = e.target.value;
                          // Allow any input for better user experience
                          // We'll validate and save when user finishes typing
                          setRfq({
                            ...rfq,
                            shipping_cost: value === '' ? 0 : parseFloat(value.replace(',', '.')) || 0
                          });
                        }}
                        onBlur={async () => {
                          // Save to database when user finishes editing
                          const value = rfq.shipping_cost || '';
                          const shippingCost = value === '' ? 0 : parseFloat(value.toString().replace(',', '.')) || 0;
                          
                          try {
                            const { error } = await supabase
                              .from('rfqs')
                              .update({ shipping_cost: shippingCost })
                              .eq('id', rfq.id);
                            
                            if (error) throw error;
                            
                            // Recalculate total amount
                            const itemsTotal = rfqItems.reduce((sum, item) => sum + item.total_price, 0);
                            const newTotal = itemsTotal + shippingCost;
                            
                            // Update RFQ total
                            await updateRfqTotal(newTotal);
                            
                            toast({
                              title: "Success",
                              description: "Shipping cost updated successfully",
                            });
                          } catch (error) {
                            console.error('Error updating shipping cost:', error);
                            toast({
                              title: "Error",
                              description: "Failed to update shipping cost",
                              variant: "destructive",
                            });
                          }
                        }}
                        className="w-24 font-mono"
                        placeholder="0.00"
                      />
                      <span className="text-sm text-slate-500">EUR</span>
                    </div>
                  </div>
                  <div>
                    <h3 className={DT}>Version</h3>
                    <p className={`mt-1 text-mh-slate ${MONO}`}>v{rfq.version}</p>
                  </div>
                </div>
              </div>

              <div className="mt-6">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-[15px] font-bold text-mh-graphite">Items</h3>
                  {rfqItems.length > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      disabled={nestingLoading}
                      onClick={handleNesting}
                    >
                      {nestingLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Nesting...
                        </>
                      ) : (
                        <>
                          <LayoutGrid className="h-4 w-4" />
                          Nesting Layout
                        </>
                      )}
                    </Button>
                  )}
                </div>
                <div ref={animationParent} className="space-y-4">
                  {rfqItems.length === 0 ? (
                    <Card className="rounded-[10px] border-dashed border-mh-rule-strong shadow-none">
                      <CardContent className="flex flex-col items-center justify-center py-12 text-center">
                        <span className="mb-3 grid h-12 w-12 place-items-center rounded-[10px] bg-mh-tint text-mh-teal"><Box className="h-6 w-6" aria-hidden="true" /></span>
                        <p className="text-base font-bold text-mh-graphite mb-1">No items added yet</p>
                        <p className="text-sm text-mh-muted">Click "Add Item" below to add parts to this RFQ.</p>
                      </CardContent>
                    </Card>
                  ) : (
                    rfqItems.map((item, index) => {
                      const specs = specsOfPart(item);
                      const itemPartFiles = partFiles[item.id] || [];
                      const threeDFile = modelOf(itemPartFiles);
                      const drawing = drawingOf(itemPartFiles.filter((f) => sentFiles.has(f.id)));
                      const thumb = thumbOf(itemPartFiles, signedUrls);

                      return (
                        <div key={item.id} className="flex gap-3 items-start">
                          {/* 3D Thumbnail */}
                          <div className="hidden sm:block flex-shrink-0">
                            {thumb ? (
                              <Suspense
                                fallback={
                                  <div className="h-[200px] w-[200px] rounded-[10px] bg-mh-paper border border-mh-rule flex items-center justify-center">
                                    <div className="animate-spin rounded-full h-6 w-6 border-2 border-mh-rule border-t-mh-teal" />
                                  </div>
                                }
                              >
                                <PartThumbnail3D fileUrl={thumb.url} fileName={thumb.name} />
                              </Suspense>
                            ) : (
                              <PictureThumb
                                file={firstPicture(itemPartFiles)}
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
                              index={index}
                              currency={rfq.currency || 'EUR'}
                              part={{
                                product_name: item.product_name,
                                description: item.description,
                                quantity: item.quantity,
                                unit_price: item.unit_price,
                                total_price: item.total_price,
                                ...specs,
                                dimensions: item.original_values?.dimensions || item.dimensions,
                                volume: item.original_values?.volume || item.volume,
                                fileCount: itemPartFiles.length,
                              }}
                              onView3D={threeDFile ? () => void handleView3DFile(threeDFile) : undefined}
                              onDownloadDrawing={drawing ? () => void handleFileDownload(drawing) : undefined}
                              onEdit={() => {
                                setSelectedItem(item);
                                setIsEditItemDialogOpen(true);
                              }}
                              onDelete={() => {
                                setSelectedItem(item);
                                setIsDeleteItemDialogOpen(true);
                              }}
                              showPricing
                              showActions
                              onPriceChange={(unitPrice) => handlePriceChange(item.id, unitPrice)}
                            />
                            {/* Flat pattern and shop drawing, for sheet metal parts */}
                            {itemPartFiles.filter(f => canUnfold(f.file_name, specs.process)).length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-2">
                                {itemPartFiles.filter(f => canUnfold(f.file_name, specs.process)).map(file => (
                                  <div key={file.id} className="flex flex-wrap gap-1.5">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="gap-1.5 text-xs"
                                      onClick={() => setDrawingViewer({ file, item })}
                                      title="Flat pattern, bend table and DXF"
                                    >
                                      <FileOutput className="h-3.5 w-3.5" />
                                      Flat pattern
                                    </Button>
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      className="gap-1.5 text-xs"
                                      disabled={drawingLoading === file.id}
                                      onClick={() => handleManufacturingDrawing(file, item)}
                                      title="PDF with the flat pattern, the bend table and views of the part"
                                    >
                                      <Download className="h-3.5 w-3.5" />
                                      {drawingLoading === file.id ? 'Making the PDF' : 'Shop drawing (PDF)'}
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}

                  {/* Summary row */}
                  {rfqItems.length > 0 && (
                    <Card className="rounded-[10px] border-mh-rule bg-mh-paper shadow-none">
                      <CardContent className="py-3 px-5">
                        <div className="flex flex-col gap-1 text-sm">
                          {rfq.shipping_cost > 0 && (
                            <div className="flex justify-between">
                              <span className="text-mh-muted">Shipping Cost:</span>
                              <span className={`font-medium text-mh-graphite ${MONO}`}>{formatCurrency(rfq.shipping_cost, rfq.currency)}</span>
                            </div>
                          )}
                          <div className="flex justify-between font-bold text-base text-mh-graphite">
                            <span>Total:</span>
                            <span className={MONO}>{formatCurrency(rfq.total_amount, rfq.currency)}</span>
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </div>
                
                <div className="mt-4 flex justify-end">
                  <Button
                    onClick={() => setIsAddItemDialogOpen(true)}
                    className="flex min-h-[40px] items-center gap-2 bg-mh-action text-white hover:bg-[#075985]"
                    size="sm"
                  >
                    <Plus className="h-4 w-4" />
                    Add Item
                  </Button>
                </div>
              </div>

              <div className="mt-8 border-t border-mh-rule pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <h3 className="text-[15px] font-bold text-mh-graphite">Files</h3>
                  <div className="flex space-x-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSelectedPartIdForFiles(null);
                        setFileDrawerOpen(true);
                      }}
                    >
                      <Upload className="h-4 w-4 mr-2" />
                      Upload Files
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadAllFiles}
                    >
                      <Download className="h-4 w-4 mr-2" />
                      Download All
                    </Button>
                  </div>
                </div>
                
                {/* Files grouped by part */}
                <div className="space-y-6">
                  {rfqItems.map((item) => {
                    const filesForThisPart = partFiles[item.id] || [];
                    
                    return (
                      <div key={item.id} className="rounded-[10px] border border-mh-rule bg-mh-paper p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <h4 className="font-semibold text-mh-graphite">Part: {item.product_name}</h4>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => showPartFiles(item.id)}
                            className="text-xs"
                          >
                            Upload Files for this Part
                          </Button>
                        </div>
                        
                        {filesForThisPart.length > 0 ? (
                          <RfqFileList 
                            rfqId={rfq.id}
                            partId={item.id}
                            refresh={filesRefreshTrigger}
                            onRefreshRequest={refreshFiles}
                          />
                        ) : (
                          <div className="rounded-lg border border-dashed border-mh-rule-strong bg-white text-center py-3 text-mh-muted text-sm">
                            No files uploaded for this part yet
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="min-w-0 space-y-4">
            {/* Customer Information */}
            <div className="grid grid-cols-1 gap-4">
              {rfq?.id && <ReplacementCard rfqId={rfq.id} parts={rfqItems} />}
              {rfq?.id && <ReorderCard rfqId={rfq.id} />}
              <RequestFitCard rfq={rfq} />
              {!partnerView && <SubmittedDetailsCard rfq={rfq} customer={customer} onCustomerUpdated={() => fetchRfqDetails()} />}
              {rfq?.id && <NdaCard rfqId={rfq.id} contactEmail={rfq.contact_email} />}
              {rfq?.id && <PurchaseCard rfqId={rfq.id} />}
              {rfq?.id && <TargetPriceCard rfqId={rfq.id} />}
              {rfq?.id && <SuggestionCard rfqId={rfq.id} />}
              {!partnerView && (
              <Card className={`${CARD} h-fit shadow-none`}>
                <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                  <CardTitle className="text-[15px] font-bold text-mh-graphite">Customer Information</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 px-4 pt-4">
                  {customer && (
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
                        <h3 className={`${DT} mb-1`}>Position</h3>
                        <p className="text-mh-graphite">{customer.position || 'Not provided'}</p>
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
                        <h3 className={`${DT} mb-1`}>Mobile</h3>
                        <p className={`text-mh-graphite ${MONO}`}>{customer.mobile || 'Not provided'}</p>
                      </div>
                      <div className="border-b border-mh-rule pb-3">
                        <h3 className={`${DT} mb-1`}>Address</h3>
                        <p className="text-mh-graphite whitespace-pre-line">{customer.address || 'Not provided'}</p>
                      </div>
                      <div className="border-b border-mh-rule pb-3">
                        <h3 className={`${DT} mb-1`}>City</h3>
                        <p className="text-mh-graphite">{customer.city || 'Not provided'}</p>
                      </div>
                      <div className="border-b border-mh-rule pb-3">
                        <h3 className={`${DT} mb-1`}>ZIP Code</h3>
                        <p className={`text-mh-graphite ${MONO}`}>{customer.zip_code || 'Not provided'}</p>
                      </div>
                      <div>
                        <h3 className={`${DT} mb-1`}>Country</h3>
                        <p className="text-mh-graphite">{customer.country || 'Not provided'}</p>
                      </div>
                    </>
                  )}
                  {!customer && (
                    <div className="rounded-lg border border-dashed border-mh-rule-strong text-center py-8 text-mh-muted">
                      <p>No customer assigned</p>
                    </div>
                  )}
                </CardContent>
              </Card>
              )}
            </div>
            
            <Card className={`${CARD} shadow-none`}>
              <CardHeader className="border-b border-mh-rule px-4 py-3.5">
                <CardTitle className="text-[15px] font-bold text-mh-graphite">Delivery Options</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 px-4 pt-4">
                {rfq && (
                  <>
                    <div>
                      <h3 className={DT}>Delivery Speed</h3>
                      <p className="mt-1 font-semibold text-mh-graphite">{rfq.delivery_speed || 'Standard'}</p>
                    </div>
                    {rfq.max_delivery_date && (
                      <div>
                        <h3 className={DT}>Delivery Needed By</h3>
                        <p className={`mt-1 text-mh-slate ${MONO}`}>{rfq.max_delivery_date}</p>
                      </div>
                    )}
                    {rfq.latest_offer_date && (
                      <div>
                        <h3 className={DT}>Quote Needed By</h3>
                        <p className={`mt-1 text-mh-slate ${MONO}`}>{rfq.latest_offer_date}</p>
                      </div>
                    )}
                    {rfq.general_notes && (
                      <div>
                        <h3 className={DT}>General Notes</h3>
                        <p className="mt-1 whitespace-pre-line text-mh-slate">{rfq.general_notes}</p>
                      </div>
                    )}
                    {rfq.internal_request_number && (
                      <div>
                        <h3 className={DT}>Internal Request Number</h3>
                        <p className={`mt-1 text-mh-slate ${MONO}`}>{rfq.internal_request_number}</p>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            {id && <PartnerCostCard rfqId={id} />}
          </div>
        </div>

        {/* Dialog for file upload */}
        <Dialog open={fileDrawerOpen} onOpenChange={setFileDrawerOpen}>
          <DialogContent className="sm:max-w-[600px]">
            <DialogHeader>
              <DialogTitle>
                {selectedPartIdForFiles 
                  ? `Upload Files for Part: ${rfqItems.find(i => i.id === selectedPartIdForFiles)?.product_name || ''}` 
                  : 'Upload RFQ Files'}
              </DialogTitle>
            </DialogHeader>
            <ErrorBoundary>
              <RfqFileUpload 
                rfqId={rfq.id} 
                partId={selectedPartIdForFiles || undefined}
                onUploadComplete={handleFileUploadComplete}
              />
              <div className="mt-6">
                <h3 className="text-md font-medium mb-3">Uploaded Files</h3>
                <RfqFileList 
                  rfqId={rfq.id}
                  partId={selectedPartIdForFiles || undefined}
                  key={selectedPartIdForFiles || 'general'}
                  refresh={filesRefreshTrigger}
                  onRefreshRequest={refreshFiles}
                />
              </div>
            </ErrorBoundary>
          </DialogContent>
        </Dialog>

        {/* Add Item Dialog */}
        <Dialog open={isAddItemDialogOpen} onOpenChange={setIsAddItemDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Add New Item</DialogTitle>
              <DialogDescription>
                Add a new item to this RFQ.
              </DialogDescription>
            </DialogHeader>
            
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <label htmlFor="product_name">Product Name</label>
                <Input
                  id="product_name"
                  name="product_name"
                  value={newItem.product_name || ""}
                  onChange={handleItemInputChange}
                  placeholder="Enter product name"
                />
              </div>
              
              <div className="grid gap-2">
                <label htmlFor="description">Description</label>
                <Textarea
                  id="description"
                  name="description"
                  value={newItem.description || ""}
                  onChange={handleItemInputChange}
                  placeholder="Enter product description"
                  rows={3}
                />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <label htmlFor="quantity">Quantity</label>
                  <Input
                    id="quantity"
                    name="quantity"
                    type="number"
                    value={newItem.quantity || ""}
                    onChange={handleItemInputChange}
                    min={1}
                  />
                </div>
                
                <div className="grid gap-2">
                  <label htmlFor="unit_price">Unit Price ({rfq?.currency})</label>
                  <Input
                    id="unit_price"
                    name="unit_price"
                    type="number"
                    value={newItem.unit_price || ""}
                    onChange={handleItemInputChange}
                    min={0}
                    step={0.01}
                  />
                </div>
              </div>
              
              <div className="grid gap-2">
                <label htmlFor="total_price">Total Price</label>
                <Input
                  id="total_price"
                  value={formatCurrency(newItem.total_price || 0, rfq?.currency || "EUR")}
                  disabled
                />
              </div>
            </div>
            
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsAddItemDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleAddItem}>Add Item</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit Item Dialog */}
        <Dialog open={isEditItemDialogOpen} onOpenChange={setIsEditItemDialogOpen}>
          <DialogContent className="max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Item</DialogTitle>
              <DialogDescription>
                Make changes to the selected item.
              </DialogDescription>
            </DialogHeader>
            
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <label htmlFor="edit_product_name">Product Name</label>
                <Input
                  id="edit_product_name"
                  name="product_name"
                  value={newItem.product_name || ""}
                  onChange={handleItemInputChange}
                />
              </div>
              
              {spec && selectedItem && docOfPart(selectedItem as unknown as Record<string, unknown>) === null && <PartSpecFields spec={spec} onChange={setSpec} />}

              <div className="grid gap-2">
                <label htmlFor="edit_description">Description</label>
                <Textarea
                  id="edit_description"
                  name="description"
                  value={newItem.description || ""}
                  onChange={handleItemInputChange}
                  rows={3}
                />
              </div>
              
              <div className="grid grid-cols-2 gap-4">
                <div className="grid gap-2">
                  <label htmlFor="edit_quantity">Quantity</label>
                  <Input
                    id="edit_quantity"
                    name="quantity"
                    type="number"
                    value={newItem.quantity || ""}
                    onChange={handleItemInputChange}
                    min={1}
                  />
                </div>
                
                <div className="grid gap-2">
                  <label htmlFor="edit_unit_price">Unit Price ({rfq?.currency})</label>
                  <Input
                    id="edit_unit_price"
                    name="unit_price"
                    type="number"
                    value={newItem.unit_price || ""}
                    onChange={handleItemInputChange}
                    min={0}
                    step={0.01}
                  />
                </div>
              </div>
              
              <div className="grid gap-2">
                <label htmlFor="edit_total_price">Total Price</label>
                <Input
                  id="edit_total_price"
                  value={formatCurrency(newItem.total_price || 0, rfq?.currency || "EUR")}
                  disabled
                />
              </div>
            </div>
            
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsEditItemDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={handleUpdateItem}>Update Item</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Item Dialog */}
        <AlertDialog open={isDeleteItemDialogOpen} onOpenChange={setIsDeleteItemDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Are you sure?</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently delete this item
                from the RFQ.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction 
                onClick={handleDeleteItem}
                className="bg-red-700 hover:bg-red-800"
              >
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Delete RFQ Dialog */}
        <AlertDialog open={isDeleteRfqDialogOpen} onOpenChange={setIsDeleteRfqDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete RFQ</AlertDialogTitle>
              <AlertDialogDescription>
                This action cannot be undone. This will permanently delete this RFQ and all its items.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction 
                onClick={handleDeleteRfq}
                className="bg-red-700 hover:bg-red-800"
                disabled={isCheckingReferences}
              >
                {isCheckingReferences ? (
                  <>
                    <div className="h-4 w-4 mr-2 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                    Checking...
                  </>
                ) : (
                  'Delete'
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Deletion Error Dialog */}
        <AlertDialog open={isDeletionError} onOpenChange={setIsDeletionError}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Cannot Delete RFQ</AlertDialogTitle>
              <AlertDialogDescription>
                {deletionErrorMessage}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogAction>Ok</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Create Order Dialog */}
        <Dialog open={isCreateOrderDialogOpen} onOpenChange={(open) => {
          setIsCreateOrderDialogOpen(open);
          if (open) {
            fetchProductionPartners();
          }
        }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create Order</DialogTitle>
              <DialogDescription>
                Create a new order based on this RFQ. This will copy all items and customer information.
              </DialogDescription>
            </DialogHeader>
            
            <div className="grid gap-4 py-4">
              <div className="grid gap-2">
                <label className="text-sm text-mh-muted">Order ID will be auto-generated (PO-DDMMYYYY-N)</label>
              </div>
              <UnpricedPartsNotice names={unpricedParts(rfqItems)} what="order" />
              {choiceError && <OrderChoiceError onRetry={() => setChoiceTry((n) => n + 1)} />}
              {choiceOffer && rfq && <OrderChoice rfq={rfq as unknown as PortalRfq} offer={choiceOffer} picks={orderPicks} onPick={(n, p) => setOrderPicks((s) => ({ ...s, [n]: p }))} money={(n) => formatCurrency(n, rfq.currency)} />}
              
              <div className="grid gap-2">
                <label htmlFor="production_partner">Production Partner (Optional)</label>
                <Select value={selectedPartnerId} onValueChange={setSelectedPartnerId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select a production partner" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No partner assigned</SelectItem>
                    {isLoadingPartners ? (
                      <SelectItem value="loading" disabled>Loading partners...</SelectItem>
                    ) : (
                      productionPartners.map((partner) => (
                        <SelectItem key={partner.id} value={partner.id}>
                          {partner.company_name} - {partner.specializations?.join(', ') || 'No specializations'}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                <p className="text-sm text-mh-muted">
                  Assigning a production partner will give them access to view and manage this order.
                </p>
              </div>
            </div>
            
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsCreateOrderDialogOpen(false)}>
                Cancel
              </Button>
              <Button 
                onClick={handleCreateOrder}
                disabled={isCreatingOrder || choiceOffer === undefined}
              >
                {isCreatingOrder ? (
                  <>
                    <div className="h-4 w-4 mr-2 animate-spin rounded-full border-2 border-white border-t-transparent"></div>
                    Creating...
                  </>
                ) : (
                  unpricedParts(rfqItems).length > 0 ? 'Create order anyway' : 'Create Order'
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={sendWarning} onOpenChange={setSendWarning}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Send this quote?</DialogTitle>
              <DialogDescription>Enter the missing prices first, or send the quote as it is.</DialogDescription>
            </DialogHeader>
            <UnpricedPartsNotice names={unpricedParts(rfqItems)} what="quote" />
            <DialogFooter>
              <Button variant="outline" onClick={() => setSendWarning(false)}>Back to the prices</Button>
              <Button onClick={() => handleUpdateStatus('sent', true)}>Send anyway</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Nesting Layout Dialog */}
        <Dialog open={nestingOpen} onOpenChange={(open) => { setNestingOpen(open); if (!open) nestingStop.current?.abort(); }}>
          <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-[95vw] lg:max-w-[1400px] max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Nesting Layout</DialogTitle>
              <DialogDescription>
                Parts grouped by material and thickness, nested onto standard sheets.
              </DialogDescription>
            </DialogHeader>

            {/* Sheet size & material selector */}
            <div className="flex flex-wrap items-center gap-3 border-b pb-3">
              {/* DB material selection */}
              {dbMaterials.length > 0 && (
                <>
                  <label className="text-sm font-medium whitespace-nowrap">Material:</label>
                  <Select
                    value={selectedDbMaterial}
                    onValueChange={(val) => {
                      setSelectedDbMaterial(val);
                      if (val) {
                        const mat = dbMaterials.find((m: any) => m.id === val);
                        if (mat) {
                          // If the material has associated stock with known dimensions, could auto-select
                          // For now just store the selection for display
                        }
                      }
                    }}
                  >
                    <SelectTrigger className="w-[260px]">
                      <SelectValue placeholder="Select from inventory..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="">Any material</SelectItem>
                      {dbMaterials.map((m: any) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name}{m.grade ? ` ${m.grade}` : ''}{m.thickness_mm ? ` — ${m.thickness_mm}mm` : ''}
                          {m.density_kg_per_m3 ? ` (${m.density_kg_per_m3} kg/m³)` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </>
              )}
              <label className="text-sm font-medium whitespace-nowrap">Sheet Size:</label>
              <Select
                value={selectedSheetSize ? `${selectedSheetSize.w}x${selectedSheetSize.h}` : 'auto'}
                onValueChange={(val) => {
                  if (val === 'auto') {
                    setSelectedSheetSize(null);
                  } else {
                    const [w, h] = val.split('x').map(Number);
                    setSelectedSheetSize({ w, h });
                  }
                }}
              >
                <SelectTrigger className="w-[200px]">
                  <SelectValue placeholder="Auto" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">Auto (smallest fit)</SelectItem>
                  {STANDARD_SHEETS.map(s => (
                    <SelectItem key={s.name} value={`${s.w}x${s.h}`}>{s.name} mm</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                variant="outline"
                size="sm"
                disabled={nestingLoading}
                onClick={handleNesting}
              >
                {nestingLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Re-run Nesting'}
              </Button>
            </div>

            {nestingLoading && (
              <div className="flex flex-col items-center justify-center py-16">
                <Loader2 className="h-8 w-8 animate-spin text-primary mb-3" />
                <p className="max-w-full break-words px-4 text-center text-sm text-mh-muted" role="status">{nestingStep}</p>
              </div>
            )}

            {nestingError && (
              <div className="py-8 text-center">
                <XCircle className="h-8 w-8 text-destructive mx-auto mb-2" />
                <p className="text-sm text-destructive">{nestingError}</p>
              </div>
            )}

            {nestingResult && (
              <div className="min-w-0 space-y-6">
                {/* Above the totals: they are too small when a part is missing. */}
                {nestingResult.warnings?.length > 0 && (
                  <div role="alert" className="rounded-lg border border-mh-warn/40 bg-[#FFFBEB] p-3 text-sm text-mh-graphite">
                    <p className="mb-1 mt-0 font-bold">
                      {nestingResult.groups?.length === 0 ? 'There is nothing on the sheets.'
                        : nestingResult.leftOut > 0 ? `${nestingResult.leftOut} of ${nestingResult.wanted} parts ${nestingResult.leftOut === 1 ? 'is' : 'are'} not in this result: the totals below are too low.`
                          : 'Check before you buy or cut'}
                    </p>
                    <ul className="m-0 list-disc space-y-0.5 break-words pl-5">
                      {nestingResult.warnings.map((w: string, i: number) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Summary */}
                {nestingResult.groups?.length !== 0 && <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-[10px] border border-mh-rule bg-white p-3 text-center">
                    <p className="font-mono text-2xl font-semibold text-mh-graphite">{nestingResult.summary?.totalParts || 0}</p>
                    <p className="text-xs font-bold uppercase tracking-[0.05em] text-mh-muted">Total Parts</p>
                  </div>
                  <div className="rounded-[10px] border border-mh-rule bg-white p-3 text-center">
                    <p className="font-mono text-2xl font-semibold text-mh-graphite">{nestingResult.summary?.totalSheets || 0}</p>
                    <p className="text-xs font-bold uppercase tracking-[0.05em] text-mh-muted">Sheets Needed</p>
                  </div>
                  <div className="rounded-[10px] border border-mh-rule bg-white p-3 text-center">
                    <p className="font-mono text-2xl font-semibold text-mh-graphite">{nestingResult.summary?.overallUtilization || 0}%</p>
                    <p className="text-xs font-bold uppercase tracking-[0.05em] text-mh-muted">Utilization</p>
                  </div>
                  <div className="rounded-[10px] border border-mh-rule bg-white p-3 text-center">
                    <p className="font-mono text-2xl font-semibold text-mh-graphite">{nestingResult.summary?.totalSheetsWeightKg ?? nestingResult.summary?.totalWeightKg ?? 0} kg</p>
                    <p className="text-xs font-bold uppercase tracking-[0.05em] text-mh-muted">Material to buy</p>
                    <p className="text-[11px] text-mh-muted mt-0.5">Finished: {nestingResult.summary?.totalPartsWeightKg ?? '—'} kg</p>
                  </div>
                </div>}

                {/* Groups */}
                {nestingResult.groups?.map((group: any, gi: number) => (
                  <div key={gi} className="rounded-[10px] border border-mh-rule overflow-hidden">
                    <div className="bg-mh-paper border-b border-mh-rule px-4 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <h4 className="font-semibold text-sm text-mh-graphite">
                          {group.material} &middot; {group.thickness}mm
                        </h4>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-mh-muted">
                          <span className="font-medium">Sheet: {group.sheetSize?.w} x {group.sheetSize?.h}mm</span>
                          <span>{group.totalSheets} sheet{group.totalSheets !== 1 ? 's' : ''}</span>
                          <span>Avg. util: {group.avgUtilization}%</span>
                        </div>
                      </div>
                      {/* Material summary: total dimensions + weight */}
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-1.5 text-xs">
                        <span className="bg-mh-tint text-mh-teal px-2 py-0.5 rounded font-medium">
                          Total area: {group.totalMaterialDimensions?.totalAreaM2 || '—'} m²
                        </span>
                        <span className="bg-amber-50 text-amber-800 px-2 py-0.5 rounded font-medium">
                          Material to buy: {group.sheetsWeightKg ?? group.weightKg ?? '—'} kg
                        </span>
                        <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded font-medium">
                          Finished parts: {group.partsWeightKg ?? '—'} kg
                        </span>
                        <span className="text-slate-500">({group.densityKgM3 || '—'} kg/m³)</span>
                      </div>
                    </div>

                    <div className="p-4 space-y-4">
                      {group.sheets?.map((sheet: any, si: number) => (
                        <div key={si}>
                          <div className="flex flex-col gap-1 mb-2">
                            <div className="flex items-center justify-between">
                              <p className="text-xs font-medium text-mh-muted">
                                Sheet {si + 1} &mdash; {sheet.placements?.length} part{sheet.placements?.length !== 1 ? 's' : ''} &middot; {sheet.utilization}% utilization
                              </p>
                            {sheet.nestedDxfBase64 && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 text-xs gap-1"
                                onClick={() => {
                                  const byteCharacters = atob(sheet.nestedDxfBase64);
                                  const byteArray = new Uint8Array(byteCharacters.length);
                                  for (let i = 0; i < byteCharacters.length; i++) {
                                    byteArray[i] = byteCharacters.charCodeAt(i);
                                  }
                                  const blob = new Blob([byteArray], { type: 'application/dxf' });
                                  const url = URL.createObjectURL(blob);
                                  const a = document.createElement('a');
                                  a.href = url;
                                  a.download = `nested_${group.material}_${group.thickness}mm_sheet${si + 1}.dxf`;
                                  a.click();
                                  URL.revokeObjectURL(url);
                                }}
                              >
                                <Download className="h-3 w-3" />
                                DXF
                              </Button>
                            )}
                            </div>
                            {/* Used area info */}
                            {sheet.usedBbox && (
                              <div className="flex flex-wrap items-center gap-3 text-xs text-mh-muted">
                                <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded">
                                  Used area: {sheet.usedBbox.w} x {sheet.usedBbox.h} mm
                                </span>
                                <span className="bg-[#EFF6FF] text-mh-teal border border-sky-200 px-2 py-0.5 rounded">
                                  Part fill: {sheet.usedUtilization || 0}% of used area
                                </span>
                                <span className="bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded">
                                  Finished parts: {sheet.partsWeightKg ?? sheet.usedWeightKg ?? 0} kg
                                </span>
                                <span className="bg-violet-50 text-violet-800 border border-violet-200 px-2 py-0.5 rounded">
                                  Raw sheet: {sheet.sheetWeightKg ?? '—'} kg
                                </span>
                              </div>
                            )}
                          </div>
                          {sheet.previewSvg && (
                            <div
                              className="overflow-x-auto rounded border bg-white"
                              dangerouslySetInnerHTML={{ __html: sheet.previewSvg }}
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {/* Grand Total Summary */}
                {nestingResult.groups?.length > 1 && (
                  <div className="rounded-[10px] border border-mh-rule bg-mh-paper p-4">
                    <h4 className="font-semibold text-sm text-mh-graphite mb-2">Total Material Required</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      {nestingResult.groups.map((group: any, gi: number) => (
                        <div key={gi} className="rounded-lg border border-mh-rule bg-white p-2">
                          <p className="text-xs text-mh-muted">{group.material} {group.thickness}mm</p>
                          <p className="font-medium">{group.totalSheets} x {group.sheetSize?.w}x{group.sheetSize?.h}mm</p>
                          <p className="text-xs text-mh-muted">{group.totalMaterialDimensions?.totalAreaM2 || '—'} m² &middot; raw {group.sheetsWeightKg ?? group.weightKg ?? '—'} kg / parts {group.partsWeightKg ?? '—'} kg</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 pt-2 border-t border-mh-rule flex flex-wrap items-center gap-x-6 gap-y-1 text-sm font-medium text-mh-graphite">
                      <span>Total Sheets: {nestingResult.summary?.totalSheets || 0}</span>
                      <span>Material to buy: {nestingResult.summary?.totalSheetsWeightKg ?? nestingResult.summary?.totalWeightKg ?? 0} kg</span>
                      <span>Finished parts: {nestingResult.summary?.totalPartsWeightKg ?? '—'} kg</span>
                      <span>Overall Utilization: {nestingResult.summary?.overallUtilization || 0}%</span>
                    </div>
                  </div>
                )}

              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Customer Assignment Dialog */}
        <CustomerSearchAssign
          currentCustomerId={rfq?.customer_id}
          onCustomerSelect={handleCustomerAssign}
          isOpen={isCustomerAssignDialogOpen}
          onClose={() => setIsCustomerAssignDialogOpen(false)}
          title="Assign Customer to RFQ"
          description="Search and assign a customer to this RFQ"
        />
      </div>

      {/* 3D Viewer Modal */}
      {viewerFile && (
        <ThreeDViewerModal
          open={viewerOpen}
          onClose={() => setViewerOpen(false)}
          fileUrl={viewerFile.url}
          fileType={viewerFile.type}
          fileName={viewerFile.name}
        />
      )}

      {drawingViewer && (
        <FlatPatternDialog
          file={drawingViewer.file}
          part={buildPartInfo(drawingViewer.file, drawingViewer.item)}
          onClose={() => setDrawingViewer(null)}
        />
      )}
    </ErrorBoundary>
  );
};

export default RfqDetails;
