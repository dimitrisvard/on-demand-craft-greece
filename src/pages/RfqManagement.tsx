import React, { useState, useEffect, useMemo, lazy, Suspense } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { RFQ, RfqItem } from "@/types/customer";
import { britishMetal, materialOfValues } from '../../workers/shared/src/business/part-text';
import { docOfPart } from '../../workers/shared/src/business/quality-docs';
import { Database } from '@/integrations/supabase/types';
import { getSignedUrl } from '@/utils/awsS3Storage';
import { calculateWeight, formatWeight } from '@/utils/materialDensity';
import {
  FilePlus,
  Search,
  MoreHorizontal,
  Eye,
  Trash2,
  Send,
  FileCheck,
  UserPlus,
  FileText,
  Package,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Plus,
  Download,
  Copy,
  Layers,
  Weight,
  Box,
  Sparkles,
  X,
} from "lucide-react";

const PartThumbnail3D = lazy(() => import('@/components/shared/PartThumbnail3D'));
import type { PartThumbnail3DMetrics } from '@/components/shared/PartThumbnail3D';
const is3DFile = (name: string) => /\.(stl|obj|glb|gltf|step|stp)$/i.test(name);

/** Family and grade in one line and in our spelling; the part card of the request shows the same words. */
const shownMaterial = (part: any): string => materialOfValues(part?.original_values ?? {}) ?? britishMetal(part?.material ?? '');
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CustomerSearchAssign } from "@/components/customers/CustomerSearchAssign";
import { CREATE_ORDER_PARAM, orderFromList } from "@/components/quotes/OrderChoice";
import { unpricedParts } from "@/components/quotes/unpricedParts";
import { vatLabel } from "@/components/dashboard/orders/orderAmounts";
import PersistentDashboardLayout from "@/components/dashboard/PersistentDashboardLayout";
import ReplacementBadges from "@/components/rfq/ReplacementBadges";
import { agentQueries } from "@/lib/agentDb";
import { fetchReplacements, fetchRequestChannels, requestChannelLabel } from "@/components/dashboard/orders/requestChannels";
import { DueThisWeekList } from "@/components/dashboard/orders/DueThisWeekList";
import { useTranslation } from "react-i18next";
import { CARD, CARD_LINK, EMPTY, ICON_TILE, INPUT, INPUT_FULL, MONO, PAGE_H1, PAGE_HEAD, PAGE_LEAD, SEG, SEG_BTN, SEG_OFF, SEG_ON, SPINNER, TAG, pill } from "@/components/dashboard/orders/opsStyles";
import { format } from "date-fns";

type RfqStatus = "draft" | "sent" | "received" | "approved" | "rejected";
type RfqRow = Database['public']['Tables']['rfqs']['Row'];

type Customer = {
  id: string;
  company_name: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  contact_name?: string;
  vat_tax_id?: string;
};

// Status config matching customer-side
const RFQ_STATUS_CONFIG: Record<RfqStatus, { label: string; className: string }> = {
  // The words of the customer portal (portalQuote.ts): a request nobody has worked on is "Received" on both sides.
  draft: { label: 'Received', className: pill('slate') },
  sent: { label: 'Quoted', className: pill('blue') },
  received: { label: 'Under review', className: pill('amber') },
  approved: { label: 'Approved', className: pill('green') },
  rejected: { label: 'Rejected', className: pill('red') },
};

const ORDER_STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  new: { label: 'New', className: pill('blue') },
  pending: { label: 'Pending', className: pill('amber') },
  in_progress: { label: 'In Progress', className: pill('violet') },
  completed: { label: 'Completed', className: pill('green') },
  cancelled: { label: 'Cancelled', className: pill('red') },
};

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const;

function formatCurrency(amount: number, currency: string = 'EUR'): string {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency }).format(amount);
}

/**
 * Requests and quotes (/dashboard/requests) and Orders (/dashboard/orders): one page, two menu entries. The tab
 * follows the URL, so each entry has its own address and the old ?tab=orders link is redirected (dashboardNav.ts).
 */
export default function RfqManagement({ section = 'requests' }: { section?: 'requests' | 'orders' } = {}) {
  const { t } = useTranslation();
  const [rfqs, setRfqs] = useState<RFQ[]>([]);
  const [reorders, setReorders] = useState<ReadonlySet<string>>(new Set());
  const [orders, setOrders] = useState<any[]>([]);
  const [rfqItems, setRfqItems] = useState<RfqItem[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedRfq, setSelectedRfq] = useState<RFQ | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
  const [isRfqDialogOpen, setIsRfqDialogOpen] = useState(false);
  const [isItemDialogOpen, setIsItemDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isCustomerAssignDialogOpen, setIsCustomerAssignDialogOpen] = useState(false);
  const [isOrderCustomerAssignDialogOpen, setIsOrderCustomerAssignDialogOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<RfqStatus | "all">("all");
  const mainTab: "rfqs" | "orders" = section === 'orders' ? 'orders' : 'rfqs';
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [isCustomerDropdownOpen, setIsCustomerDropdownOpen] = useState(false);
  const [expandedCards, setExpandedCards] = useState<Set<string>>(new Set());
  const [partIndexes, setPartIndexes] = useState<Record<string, number>>({});
  // Thumbnail state: key (rfqId or partId) -> { url, name } for 3D files
  const [rfqThumbnails, setRfqThumbnails] = useState<Record<string, { url: string; name: string }>>({});
  // Per-part thumbnail: partId -> { url, name }
  const [partThumbnails, setPartThumbnails] = useState<Record<string, { url: string; name: string }>>({});
  // Volume state: key -> volume in mm³ (computed when thumbnail 3D model loads)
  const [rfqVolumes, setRfqVolumes] = useState<Record<string, number>>({});

  const toggleExpand = (id: string) => {
    setExpandedCards(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const navigatePart = (id: string, direction: 'prev' | 'next', totalParts: number) => {
    setPartIndexes(prev => {
      const current = prev[id] || 0;
      const next = direction === 'next'
        ? (current + 1) % totalParts
        : (current - 1 + totalParts) % totalParts;
      return { ...prev, [id]: next };
    });
  };

  const [newRfq, setNewRfq] = useState<Partial<RFQ>>({
    title: "",
    customer_id: "",
    status: "draft" as RfqStatus,
    currency: "EUR",
    due_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    version: 1
  });

  const [newItem, setNewItem] = useState<Partial<RfqItem>>({
    product_name: "",
    description: "",
    quantity: 1,
    unit_price: 0,
    total_price: 0
  });

  /** rfq id -> channel (lead_attribution); a request without one falls back to its own data. */
  const [requestChannels, setRequestChannels] = useState<Record<string, string>>({});
  /** rfq id -> safety answer of a replacement part (urgent). */
  const [replacements, setReplacements] = useState<Record<string, string> | null>(null);

  const { toast } = useToast();
  const navigate = useNavigate();
  // The server gives a production partner no customer, so its cards do not say "Unassigned".
  const partnerView = useAuth().user?.role === 'partner_seller';

  useEffect(() => {
    fetchRfqs();
    fetchCustomers();
    fetchOrders();
    fetchRequestChannels().then(setRequestChannels);
    fetchReplacements().then(setReplacements);
    // Made with "Reorder" in the customer portal (roadmap WP 8.1); the list works without it.
    agentQueries.reorderRfqIds().then((ids) => setReorders(new Set(ids)), () => undefined);
  }, []);

  useEffect(() => { setCurrentPage(1); }, [mainTab, pageSize, searchQuery, dateFrom, dateTo, statusFilter]);

  useEffect(() => {
    if (newItem.unit_price !== undefined && newItem.quantity !== undefined) {
      setNewItem(prev => ({ ...prev, total_price: (prev.unit_price || 0) * (prev.quantity || 0) }));
    }
  }, [newItem.unit_price, newItem.quantity]);

  // ── Data fetching ──────────────────────────────────────────
  async function fetchRfqs() {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('rfqs')
        .select('*, customers(company_name, email, phone, vat_tax_id)')
        .order('created_at', { ascending: false });

      if (error) throw error;

      const transformedData: RFQ[] = (data || []).map(item => ({
        id: item.id,
        title: item.title,
        customer_id: item.customer_id,
        customer_name: item.customers?.company_name || (item as any).company_name || 'Unassigned',
        rfq_number: (item as any).rfq_number,
        status: item.status as RfqStatus,
        total_amount: item.total_amount || 0,
        currency: item.currency || 'EUR',
        created_at: item.created_at,
        due_date: item.due_date || new Date().toISOString(),
        version: item.version || 1,
        parts_details: (item as unknown as { parts_details: RfqItem[] }).parts_details || [],
        customer: item.customers as any,
        source: (item as unknown as { source?: string }).source,
      }));

      setRfqs(transformedData);
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to load RFQs", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  async function fetchCustomers() {
    try {
      const { data, error } = await supabase
        .from('customers')
        .select('id, company_name, email, first_name, last_name, contact_name, vat_tax_id')
        .order('company_name', { ascending: true });
      if (error) throw error;
      // Use company_name, fall back to contact_name/email so self-registered customers are visible
      const mapped: Customer[] = (data || []).map((c: any) => ({
        id: c.id,
        company_name: c.company_name || c.contact_name || `${c.first_name || ''} ${c.last_name || ''}`.trim() || c.email || 'Unknown',
        email: c.email || '',
        first_name: c.first_name || '',
        last_name: c.last_name || '',
        contact_name: c.contact_name || '',
        vat_tax_id: c.vat_tax_id || '',
      }));
      setCustomers(mapped);
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to load customers", variant: "destructive" });
    }
  }

  async function fetchOrders() {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*, customers(company_name, email, phone, vat_tax_id), rfqs(customer_id, rfq_number, parts_details, customers(company_name, email, phone, vat_tax_id))')
        .order('created_at', { ascending: false });

      if (error) throw error;
      const transformed = (data || []).map((item: any) => {
        // Use order's customer, fall back to RFQ's customer
        const directCustomer = item.customers;
        const rfqCustomer = item.rfqs?.customers;
        const cust = directCustomer || rfqCustomer;
        return {
          ...item,
          customer_name: cust?.company_name || item.rfqs?.company_name || 'Unassigned',
          customer_email: cust?.email,
          customer_phone: cust?.phone,
          customer_vat: cust?.vat_tax_id,
          parts_details: item.rfqs?.parts_details || [],
          from_rfq_number: item.from_rfq_number || item.rfqs?.rfq_number || '',
        };
      });
      setOrders(transformed);
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to load orders", variant: "destructive" });
    }
  }

  // ── Fetch 3D file thumbnails for all RFQs (per-rfq + per-part) ──
  async function fetchThumbnails(rfqIds: string[]) {
    if (rfqIds.length === 0) return;
    try {
      const { data: files } = await supabase
        .from('rfq_files')
        .select('id, rfq_id, part_id, file_name, file_path')
        .in('rfq_id', rfqIds);
      if (!files || files.length === 0) return;

      // First 3D file per rfq_id (fallback thumbnail)
      const firstPerRfq: Record<string, { file_path: string; file_name: string }> = {};
      // First 3D file per part_id
      const firstPerPart: Record<string, { file_path: string; file_name: string }> = {};
      for (const f of files as any[]) {
        if (!is3DFile(f.file_name)) continue;
        if (!firstPerRfq[f.rfq_id]) {
          firstPerRfq[f.rfq_id] = { file_path: f.file_path, file_name: f.file_name };
        }
        if (f.part_id && !firstPerPart[f.part_id]) {
          firstPerPart[f.part_id] = { file_path: f.file_path, file_name: f.file_name };
        }
      }

      // Generate signed URLs for both maps
      const allEntries = [
        ...Object.entries(firstPerRfq).map(([k, v]) => ({ key: k, ...v, type: 'rfq' as const })),
        ...Object.entries(firstPerPart).map(([k, v]) => ({ key: k, ...v, type: 'part' as const })),
      ];
      const results = await Promise.all(
        allEntries.map(async (entry) => {
          const url = await getSignedUrl(entry.file_path);
          return url ? { key: entry.key, url, name: entry.file_name, type: entry.type } : null;
        })
      );
      const rfqMap: Record<string, { url: string; name: string }> = {};
      const partMap: Record<string, { url: string; name: string }> = {};
      for (const r of results) {
        if (!r) continue;
        if (r.type === 'rfq') rfqMap[r.key] = { url: r.url, name: r.name };
        else partMap[r.key] = { url: r.url, name: r.name };
      }
      setRfqThumbnails(prev => ({ ...prev, ...rfqMap }));
      setPartThumbnails(prev => ({ ...prev, ...partMap }));
    } catch (e) {
      // Silent fail — thumbnails are not critical
    }
  }

  // Load thumbnails when RFQs or orders change
  useEffect(() => {
    const rfqIds = rfqs.map(r => r.id);
    const orderRfqIds = orders.filter(o => o.rfq_id).map(o => o.rfq_id);
    const allIds = [...new Set([...rfqIds, ...orderRfqIds])];
    if (allIds.length > 0) fetchThumbnails(allIds);
  }, [rfqs, orders]);

  // ── Filtered & paginated data ──────────────────────────────
  const filteredRfqs = useMemo(() => {
    let result = [...rfqs];

    if (statusFilter !== "all") {
      result = result.filter(r => r.status === statusFilter);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(r =>
        (r.rfq_number || '').toLowerCase().includes(q) ||
        (r.title || '').toLowerCase().includes(q) ||
        (r.customer_name || '').toLowerCase().includes(q)
      );
    }
    if (dateFrom) {
      const from = new Date(dateFrom);
      result = result.filter(r => new Date(r.created_at) >= from);
    }
    if (dateTo) {
      const to = new Date(dateTo);
      to.setHours(23, 59, 59, 999);
      result = result.filter(r => new Date(r.created_at) <= to);
    }
    return result;
  }, [rfqs, statusFilter, searchQuery, dateFrom, dateTo]);

  const filteredOrders = useMemo(() => {
    let result = [...orders];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(o =>
        generateOrderId(o).toLowerCase().includes(q) ||
        (o.title || '').toLowerCase().includes(q) ||
        (o.customer_name || '').toLowerCase().includes(q)
      );
    }
    if (dateFrom) {
      const from = new Date(dateFrom);
      result = result.filter(o => new Date(o.created_at) >= from);
    }
    if (dateTo) {
      const to = new Date(dateTo);
      to.setHours(23, 59, 59, 999);
      result = result.filter(o => new Date(o.created_at) <= to);
    }
    return result;
  }, [orders, searchQuery, dateFrom, dateTo]);

  const currentItems = mainTab === 'rfqs' ? filteredRfqs : filteredOrders;
  const totalItems = currentItems.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = currentItems.slice((safePage - 1) * pageSize, safePage * pageSize);

  // ── Order ID generation ────────────────────────────────────
  const generateOrderId = (order: any) => {
    const orderDate = new Date(order.created_at);
    const day = String(orderDate.getDate()).padStart(2, '0');
    const month = String(orderDate.getMonth() + 1).padStart(2, '0');
    const year = orderDate.getFullYear();
    const dateStr = `${day}${month}${year}`;

    const sameDateOrders = orders
      .filter(o => {
        const d = new Date(o.created_at);
        return d.getDate() === orderDate.getDate() && d.getMonth() === orderDate.getMonth() && d.getFullYear() === orderDate.getFullYear();
      })
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

    const seqIndex = sameDateOrders.findIndex(o => o.id === order.id);
    return `PO-${dateStr}-${seqIndex >= 0 ? seqIndex + 1 : 1}`;
  };

  // ── RFQ Actions ────────────────────────────────────────────
  const handleAddRfq = async () => {
    try {
      if (!newRfq.title || !newRfq.customer_id) {
        toast({ title: "Error", description: "Title and customer are required", variant: "destructive" });
        return;
      }
      // `company_name` is NOT NULL on the rfqs table, so it must always be provided.
      // Derive it from the selected customer, falling back to the RFQ title.
      const selectedCustomer = customers.find(c => c.id === newRfq.customer_id);
      const companyName = selectedCustomer?.company_name || newRfq.title || 'Unassigned';
      const { data, error } = await supabase
        .from('rfqs')
        .insert([{ title: newRfq.title, company_name: companyName, customer_id: newRfq.customer_id, status: newRfq.status, currency: newRfq.currency, due_date: newRfq.due_date, version: newRfq.version, total_amount: 0 }])
        .select();

      if (error) throw error;
      toast({ title: "Success", description: "RFQ created successfully" });

      if (data && data.length > 0) {
        navigate(`/dashboard/requests/${data[0].id}`);
      } else {
        fetchRfqs();
        setIsRfqDialogOpen(false);
      }
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to create RFQ", variant: "destructive" });
    }
  };

  const handleUpdateRfqStatus = async (rfqId: string, newStatus: RfqStatus) => {
    // The server approves the request together with its order.
    if (newStatus === 'approved') return createOrderFromRfq(rfqId, true);
    try {
      const { error } = await supabase.from('rfqs').update({ status: newStatus }).eq('id', rfqId);
      if (error) throw error;
      toast({ title: "Success", description: `RFQ ${newStatus}` });
      fetchRfqs();
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to update RFQ status", variant: "destructive" });
    }
  };

  /** Written by the server; a quote with choices goes to the request page, where staff pick what the customer named. So does
   *  a request with parts without a price: the "Create Order" dialog there names them. */
  const createOrderFromRfq = async (rfqId: string, approve = false) => {
    const unpriced = unpricedParts(rfqs.find((r) => r.id === rfqId)?.parts_details);
    if (unpriced.length > 0) {
      toast({ title: 'Not all parts have a price', description: `Without a price: ${unpriced.join(', ')}. No order was created yet.` });
      navigate(`/dashboard/requests/${rfqId}?${CREATE_ORDER_PARAM}=1`);
      return;
    }
    try {
      const order = await orderFromList(rfqId);
      if (order === 'choose') {
        toast({ title: 'This quote has choices', description: 'Set what the customer named, then create the order.' });
        navigate(`/dashboard/requests/${rfqId}?${CREATE_ORDER_PARAM}=1`);
        return;
      }
      if (!order.created && approve) {
        const { error } = await supabase.from('rfqs').update({ status: 'approved' }).eq('id', rfqId);
        if (error) throw error;
      }
      toast(order.created
        ? { title: 'Success', description: `Order ${order.poNumber ?? ''} created successfully` }
        : { title: 'Order already exists', description: `This request already has the order ${order.poNumber ?? ''}.` });
      fetchOrders();
      fetchRfqs();
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to create order", variant: "destructive" });
    }
  };

  const handleDeleteRfq = async (id: string) => {
    try {
      const { error } = await supabase.from('rfqs').delete().eq('id', id);
      if (error) throw error;
      setRfqs(prev => prev.filter(r => r.id !== id));
      toast({ title: "Success", description: "RFQ deleted" });
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to delete RFQ", variant: "destructive" });
    } finally {
      setDeleteConfirmId(null);
    }
  };

  const handleCustomerAssign = async (customer: any) => {
    if (!selectedRfq) return;
    try {
      const { error } = await supabase.from('rfqs').update({ customer_id: customer?.id || null }).eq('id', selectedRfq.id);
      if (error) throw error;
      toast({ title: "Success", description: customer ? `Customer ${customer.company_name} assigned` : "Customer removed" });
      setIsCustomerAssignDialogOpen(false);
      setSelectedRfq(null);
      fetchRfqs();
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to assign customer", variant: "destructive" });
    }
  };

  const handleOrderCustomerAssign = async (customer: any) => {
    if (!selectedOrder) return;
    try {
      const { error } = await supabase.from('orders').update({ customer_id: customer?.id || null }).eq('id', selectedOrder.id);
      if (error) throw error;
      toast({ title: "Success", description: customer ? `Customer ${customer.company_name} assigned` : "Customer removed" });
      setIsOrderCustomerAssignDialogOpen(false);
      setSelectedOrder(null);
      fetchOrders();
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to assign customer", variant: "destructive" });
    }
  };

  const generateRfqNumber = async (): Promise<string> => {
    const now = new Date();
    const day = String(now.getDate()).padStart(2, '0');
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const year = now.getFullYear();
    const dateStr = `${day}${month}${year}`;
    const prefix = `RFQ-${dateStr}-`;

    // Count existing RFQs with same prefix
    const { data: todayRfqs } = await supabase
      .from('rfqs')
      .select('title')
      .like('title', `${prefix}%`);

    const seq = (todayRfqs?.length || 0) + 1;
    return `${prefix}${seq}`;
  };

  const handleOpenCreateRfq = async () => {
    const rfqNumber = await generateRfqNumber();
    setNewRfq(prev => ({ ...prev, title: rfqNumber, customer_id: '' }));
    setCustomerSearch('');
    setIsCustomerDropdownOpen(false);
    setIsRfqDialogOpen(true);
  };

  const handleRfqInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setNewRfq({ ...newRfq, [e.target.name]: e.target.value });
  };

  // ── Helpers ────────────────────────────────────────────────
  const getPartsQtySummary = (rfq: RFQ): string | null => {
    if (!rfq.parts_details || rfq.parts_details.length === 0) return null;
    const sent = rfq.parts_details.filter((p) => docOfPart(p) === null);
    const partsCount = sent.length;
    const totalQty = sent.reduce((sum, item) => sum + (item.quantity || 0), 0);
    return `${partsCount} / ${totalQty}`;
  };

  const getProcess = (rfq: RFQ): string | null => {
    if (!rfq.parts_details || rfq.parts_details.length === 0) return null;
    return rfq.parts_details[0].product_name || null;
  };

  // Track which RFQs have been viewed (persisted in localStorage)
  const [viewedRfqIds, setViewedRfqIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('viewedRfqIds');
      return new Set(stored ? JSON.parse(stored) : []);
    } catch { return new Set(); }
  });

  // Check if an RFQ is "new" — received status or created within 48h, AND not yet viewed
  const isNewRfq = (rfq: RFQ): boolean => {
    if (viewedRfqIds.has(rfq.id)) return false;
    if (rfq.status === 'received') return true;
    const created = new Date(rfq.created_at);
    const hoursAgo = (Date.now() - created.getTime()) / (1000 * 60 * 60);
    return hoursAgo < 48 && rfq.status === 'draft';
  };

  // ── RFQ Card ──────────────
  const renderRfqCard = (rfq: RFQ) => {
    const partsQty = getPartsQtySummary(rfq);
    const statusConfig = RFQ_STATUS_CONFIG[rfq.status];
    const isDeleting = deleteConfirmId === rfq.id;
    const isNew = isNewRfq(rfq);

    // Collect tags from parts
    const processes = new Set<string>();
    let hasBending = false;
    let hasLaserMarking = false;
    (rfq.parts_details || []).forEach((part: any) => {
      const ov = part.original_values || {};
      const process = ov.processLabel || ov.process || part.process || '';
      if (process) processes.add(process);
      if (ov.needsBending === true || ov.needsBending === 'true' || part.needsBending) hasBending = true;
      const treatment = (ov.surfaceTreatmentLabel || ov.surfaceTreatment || part.surfaceTreatment || '').toLowerCase();
      if (treatment.includes('laser') || treatment.includes('marking') || treatment.includes('engrav')) hasLaserMarking = true;
    });

    const rfqThumb = rfqThumbnails[rfq.id];
    // Get material from first part for weight calculation
    const firstPart = (rfq.parts_details || [])[0] as any;
    const rfqMaterial = shownMaterial(firstPart);
    const rfqVolume = rfqVolumes[rfq.id];
    const rfqWeight = rfqVolume && rfqMaterial ? calculateWeight(rfqVolume, rfqMaterial) : null;

    return (
      <div key={rfq.id} className={`${CARD} ${CARD_LINK} mb-3 ${isNew ? 'border-l-4 border-l-mh-teal' : ''}`}>
        <div className="p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            {/* Thumbnail */}
            <div className="flex-shrink-0 hidden sm:block">
              {rfqThumb ? (
                <Suspense fallback={<div className="h-[144px] w-[144px] rounded-lg bg-mh-paper border border-mh-rule flex items-center justify-center"><div className="animate-spin rounded-full h-4 w-4 border-2 border-mh-rule border-t-mh-teal" /></div>}>
                  <PartThumbnail3D
                    fileUrl={rfqThumb.url}
                    fileName={rfqThumb.name}
                    size={144}
                    onMetrics={(m) => {
                      setRfqVolumes(prev => {
                        if (prev[rfq.id]) return prev;
                        return { ...prev, [rfq.id]: m.volume };
                      });
                    }}
                  />
                  {rfqWeight != null && rfqWeight > 0 && (
                    <p className="text-[10px] text-mh-muted text-center mt-0.5 flex items-center justify-center gap-0.5">
                      <Weight className="h-3 w-3" />{formatWeight(rfqWeight)}
                    </p>
                  )}
                </Suspense>
              ) : (
                <div className="h-[144px] w-[144px] rounded-lg bg-mh-paper border border-mh-rule flex flex-col items-center justify-center">
                  <Box className="h-5 w-5 text-slate-500" aria-hidden="true" />
                </div>
              )}
            </div>

            {/* Left: ID, customer, date, status */}
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  to={`/dashboard/requests/${rfq.id}`}
                  className="font-mono text-sm font-semibold text-mh-teal hover:text-[#075985] hover:underline truncate"
                >
                  {rfq.rfq_number || rfq.title || `RFQ ${rfq.id.slice(0, 8)}`}
                </Link>
                {isNew && (
                  <span className="inline-flex items-center gap-1 bg-mh-action text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wide">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />New
                  </span>
                )}
                <Badge className={statusConfig.className}>
                  {statusConfig.label}
                </Badge>
                <ReplacementBadges safety={replacements?.[rfq.id]} parts={rfq.parts_details} />
                {reorders.has(rfq.id) && <Badge className="bg-mh-tint text-mh-teal">Reorder: quote fast</Badge>}
              </div>
              {/* Tags row */}
              {(processes.size > 0 || hasBending || hasLaserMarking) && (
                <div className="flex flex-wrap gap-1">
                  {Array.from(processes).map(p => (
                    <Badge key={p} variant="outline" className={TAG}>{p}</Badge>
                  ))}
                  {hasBending && (
                    <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px] font-semibold bg-[#FFFBEB] text-[#92400E] border-amber-200">Bending</Badge>
                  )}
                  {hasLaserMarking && (
                    <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px] font-semibold bg-[#F5F3FF] text-[#5B21B6] border-violet-200">Laser Marking</Badge>
                  )}
                </div>
              )}
              <div className="flex items-center gap-x-4 gap-y-1 text-sm text-mh-muted flex-wrap">
                {!partnerView && (
                  <>
                    <span className="font-semibold text-mh-graphite">{rfq.customer_name}</span>
                    <span className="hidden sm:inline">·</span>
                  </>
                )}
                <span className={MONO}>{format(new Date(rfq.created_at), 'MMM dd, yyyy')}</span>
                <span className="hidden sm:inline">·</span>
                <span title="Where the request came from">{requestChannelLabel(requestChannels[rfq.id], rfq.source, rfq.parts_details)}</span>
                {rfq.due_date && (
                  <>
                    <span className="hidden sm:inline">·</span>
                    <span>Due: <span className={MONO}>{format(new Date(rfq.due_date), 'MMM dd, yyyy')}</span></span>
                  </>
                )}
              </div>
            </div>

            {/* Right: parts/qty, total, actions */}
            <div className="flex items-center gap-4 sm:gap-6 flex-shrink-0">
              {partsQty && (
                <div className="text-right">
                  <p className="text-xs font-semibold text-mh-muted whitespace-nowrap">Parts / Qty</p>
                  <p className={`text-sm font-semibold text-mh-graphite whitespace-nowrap ${MONO}`}>{partsQty}</p>
                </div>
              )}
              <div className="text-right">
                <p className={`text-lg font-semibold text-mh-graphite whitespace-nowrap ${MONO}`}>
                  {formatCurrency(rfq.total_amount, rfq.currency)}
                </p>
              </div>

              <div className="flex items-center gap-1">
                {/* Expand/collapse button */}
                {rfq.parts_details && rfq.parts_details.length > 0 && (
                  <Button variant="outline" size="sm" className="gap-1 text-xs font-medium" onClick={() => toggleExpand(rfq.id)} title="Show parts overview">
                    {expandedCards.has(rfq.id) ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    <span className="hidden sm:inline">Parts</span>
                  </Button>
                )}
                <Button variant="ghost" size="sm" asChild>
                  <Link to={`/dashboard/requests/${rfq.id}`}>
                    <Eye className="h-4 w-4 mr-1" />
                    <span className="hidden sm:inline">View</span>
                  </Link>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {rfq.status === 'draft' && (
                      <DropdownMenuItem onClick={() => handleUpdateRfqStatus(rfq.id, 'sent')}>
                        <Send className="mr-2 h-4 w-4" /> Mark as Sent
                      </DropdownMenuItem>
                    )}
                    {rfq.status === 'sent' && (
                      <DropdownMenuItem onClick={() => handleUpdateRfqStatus(rfq.id, 'received')}>
                        <FileCheck className="mr-2 h-4 w-4" /> Back to review
                      </DropdownMenuItem>
                    )}
                    {rfq.status === 'received' && (
                      <>
                        <DropdownMenuItem onClick={() => handleUpdateRfqStatus(rfq.id, 'approved')}>
                          <FileCheck className="mr-2 h-4 w-4" /> Approve & Create Order
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleUpdateRfqStatus(rfq.id, 'rejected')}>
                          <Trash2 className="mr-2 h-4 w-4" /> Reject
                        </DropdownMenuItem>
                      </>
                    )}
                    {rfq.status !== 'approved' && (
                      <DropdownMenuItem onClick={() => createOrderFromRfq(rfq.id)}>
                        <Package className="mr-2 h-4 w-4" /> Convert to Order
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => { setSelectedRfq(rfq); setIsCustomerAssignDialogOpen(true); }}>
                      <UserPlus className="mr-2 h-4 w-4" /> Assign Customer
                    </DropdownMenuItem>
                    <DropdownMenuItem className="text-destructive" onClick={() => setDeleteConfirmId(rfq.id)}>
                      <Trash2 className="mr-2 h-4 w-4" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                {isDeleting && (
                  <div className="flex items-center gap-1 ml-1">
                    <Button variant="destructive" size="sm" onClick={() => handleDeleteRfq(rfq.id)}>Confirm</Button>
                    <Button variant="ghost" size="sm" onClick={() => setDeleteConfirmId(null)}>Cancel</Button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Expandable parts overview */}
          {expandedCards.has(rfq.id) && rfq.parts_details && rfq.parts_details.length > 0 && (() => {
            const pd = rfq.parts_details;
            const currentIdx = partIndexes[rfq.id] || 0;
            const part = pd[currentIdx] as any;
            const ov = part?.original_values || {};
            const material = shownMaterial(part);
            const process = ov.processLabel || ov.process || part?.process || '';
            const thickness = ov.thickness || part?.thickness || '';
            const surfaceTreatment = ov.surfaceTreatmentLabel || ov.surfaceTreatment || '';
            const tolerance = ov.toleranceLabel || ov.tolerance || '';
            const surfaceRoughness = ov.surfaceRoughnessLabel || ov.surfaceRoughness || '';
            const needsBending = ov.needsBending === true || ov.needsBending === 'true';
            const volume = part?.volume || ov.volume || rfqVolumes[part?.id] || rfqVolumes[rfq.id];
            const estWeight = volume && material ? calculateWeight(volume, material) : null;
            // Per-part thumbnail (falls back to rfq-level)
            const partThumb = (part?.id && partThumbnails[part.id]) || rfqThumbnails[rfq.id];
            return (
              <div className="border-t border-mh-rule mt-4 pt-4">
                <div className="flex items-center gap-3">
                  {/* Navigation arrows */}
                  <Button variant="outline" size="sm" className="h-8 w-8 p-0" disabled={pd.length <= 1} onClick={() => navigatePart(rfq.id, 'prev', pd.length)}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {/* Per-part thumbnail */}
                  <div className="flex-shrink-0 hidden sm:block">
                    {partThumb ? (
                      <Suspense fallback={<div className="h-[128px] w-[128px] rounded-lg bg-mh-paper border border-mh-rule flex items-center justify-center"><div className="animate-spin rounded-full h-3 w-3 border-2 border-mh-rule border-t-mh-teal" /></div>}>
                        <PartThumbnail3D
                          fileUrl={partThumb.url}
                          fileName={partThumb.name}
                          size={128}
                          onMetrics={(m) => {
                            if (part?.id) setRfqVolumes(prev => prev[part.id] ? prev : { ...prev, [part.id]: m.volume });
                          }}
                        />
                      </Suspense>
                    ) : (
                      <div className="h-[128px] w-[128px] rounded-lg bg-mh-paper border border-mh-rule flex flex-col items-center justify-center">
                        <Box className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  {/* Part info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-mh-graphite truncate">{part?.product_name || part?.name || `Part ${currentIdx + 1}`}</span>
                      <span className={`text-xs text-mh-muted ${MONO}`}>({currentIdx + 1}/{pd.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-mh-muted mt-1">
                      {material && <span><Layers className="h-3 w-3 inline mr-0.5" aria-hidden="true" />{material}</span>}
                      {process && <span>{process}</span>}
                      {thickness && <span>t: {thickness}mm</span>}
                      {part?.quantity > 0 && <span>Qty: {part.quantity}</span>}
                      {part?.dimensions && <span>{part.dimensions.x?.toFixed(1)}x{part.dimensions.y?.toFixed(1)}x{part.dimensions.z?.toFixed(1)}mm</span>}
                      {estWeight != null && estWeight > 0 && <span><Weight className="h-3 w-3 inline mr-0.5" />{formatWeight(estWeight)}</span>}
                    </div>
                    {/* Additional specs row */}
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-mh-muted mt-0.5">
                      {surfaceTreatment && surfaceTreatment !== 'none' && <span>Finish: {surfaceTreatment}</span>}
                      {tolerance && <span>Tol: {tolerance}</span>}
                      {surfaceRoughness && <span>Ra: {surfaceRoughness}</span>}
                      {needsBending && <span className="text-amber-800 font-medium">Bending</span>}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="h-8 w-8 p-0" disabled={pd.length <= 1} onClick={() => navigatePart(rfq.id, 'next', pd.length)}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  // ── Order Card (matching customer-side pattern) ────────────
  const renderOrderCard = (order: any) => {
    const orderId = order.po_number || generateOrderId(order);
    const statusConfig = ORDER_STATUS_CONFIG[order.status] || { label: order.status, className: 'bg-mh-desk text-mh-slate' };
    const isDeleting = deleteConfirmId === order.id;

    // Get first part's thumbnail info
    const partsDetails = order.parts_details || [];
    const sentCount = partsDetails.filter((p: any) => docOfPart(p) === null).length;
    const partsSummary = sentCount > 0
      ? `${sentCount} part${sentCount > 1 ? 's' : ''}`
      : null;

    // Collect tags from parts
    const tags: { label: string; className: string }[] = [];
    const processes = new Set<string>();
    let hasBending = false;
    let hasLaserMarking = false;
    partsDetails.forEach((part: any) => {
      const ov = part.original_values || {};
      const process = ov.processLabel || ov.process || part.process || '';
      if (process) processes.add(process);
      if (ov.needsBending === true || ov.needsBending === 'true' || part.needsBending) hasBending = true;
      const treatment = (ov.surfaceTreatmentLabel || ov.surfaceTreatment || part.surfaceTreatment || '').toLowerCase();
      if (treatment.includes('laser') || treatment.includes('marking') || treatment.includes('engrav')) hasLaserMarking = true;
    });

    const orderThumb = order.rfq_id ? rfqThumbnails[order.rfq_id] : null;
    const orderFirstPart = partsDetails[0] as any;
    const orderMaterial = shownMaterial(orderFirstPart);
    const orderRfqId = order.rfq_id || order.id;
    const orderVolume = rfqVolumes[orderRfqId];
    const orderWeight = orderVolume && orderMaterial ? calculateWeight(orderVolume, orderMaterial) : null;

    return (
      <div key={order.id} className={`${CARD} ${CARD_LINK} mb-3`}>
        <div className="p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
            {/* Thumbnail */}
            <div className="flex-shrink-0 hidden sm:block">
              {orderThumb ? (
                <Suspense fallback={<div className="h-[144px] w-[144px] rounded-lg bg-mh-paper border border-mh-rule flex items-center justify-center"><div className="animate-spin rounded-full h-4 w-4 border-2 border-mh-rule border-t-mh-teal" /></div>}>
                  <PartThumbnail3D
                    fileUrl={orderThumb.url}
                    fileName={orderThumb.name}
                    size={144}
                    onMetrics={(m) => {
                      setRfqVolumes(prev => {
                        if (prev[orderRfqId]) return prev;
                        return { ...prev, [orderRfqId]: m.volume };
                      });
                    }}
                  />
                  {orderWeight != null && orderWeight > 0 && (
                    <p className="text-[10px] text-mh-muted text-center mt-0.5 flex items-center justify-center gap-0.5">
                      <Weight className="h-3 w-3" />{formatWeight(orderWeight)}
                    </p>
                  )}
                </Suspense>
              ) : (
                <div className="h-[144px] w-[144px] rounded-lg bg-mh-paper border border-mh-rule flex flex-col items-center justify-center">
                  <Box className="h-5 w-5 text-slate-500" aria-hidden="true" />
                </div>
              )}
            </div>

            {/* Left: order ID, title, customer, dates */}
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center gap-3 flex-wrap">
                <Link
                  to={`/dashboard/orders/${order.id}`}
                  className="text-sm font-semibold text-mh-teal hover:text-[#075985] hover:underline truncate font-mono"
                >
                  {orderId}
                </Link>
                <Badge className={statusConfig.className}>
                  {statusConfig.label}
                </Badge>
                {order.production_status && order.production_status !== order.status && (
                  <Badge variant="outline" className={TAG}>
                    {order.production_status.replace('_', ' ')}
                  </Badge>
                )}
                {order.from_rfq_number && (
                  <Badge variant="outline" className="rounded-full border-sky-200 bg-[#EFF6FF] px-2 text-[11px] font-semibold text-mh-teal">
                    From RFQ: <span className="ml-1 font-mono">{order.from_rfq_number}</span>
                  </Badge>
                )}
              </div>
              {/* Tags row */}
              {(processes.size > 0 || hasBending || hasLaserMarking) && (
                <div className="flex flex-wrap gap-1 mt-1">
                  {Array.from(processes).map(p => (
                    <Badge key={p} variant="outline" className={TAG}>{p}</Badge>
                  ))}
                  {hasBending && (
                    <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px] font-semibold bg-[#FFFBEB] text-[#92400E] border-amber-200">Bending</Badge>
                  )}
                  {hasLaserMarking && (
                    <Badge variant="outline" className="rounded-full px-2 py-0 text-[11px] font-semibold bg-[#F5F3FF] text-[#5B21B6] border-violet-200">Laser Marking</Badge>
                  )}
                </div>
              )}
              <div className="flex items-center gap-x-4 gap-y-1 text-sm text-mh-muted flex-wrap">
                {!partnerView && (
                  <>
                    <span className="font-semibold text-mh-graphite">{order.customer_name}</span>
                    <span className="hidden sm:inline">·</span>
                  </>
                )}
                <span className={MONO}>{format(new Date(order.created_at), 'MMM dd, yyyy')}</span>
                {order.start_date && (
                  <>
                    <span className="hidden sm:inline">·</span>
                    <span>Start: <span className={MONO}>{format(new Date(order.start_date), 'MMM dd, yyyy')}</span></span>
                  </>
                )}
                {order.delivery_date && (
                  <>
                    <span className="hidden sm:inline">·</span>
                    <span>Due: <span className={MONO}>{format(new Date(order.delivery_date), 'MMM dd, yyyy')}</span></span>
                  </>
                )}
              </div>
              {/* Customer info row */}
              {(order.customer_email || order.customer_phone || order.customer_vat) && (
                <div className="flex items-center gap-x-4 gap-y-1 text-xs text-mh-muted flex-wrap">
                  {order.customer_email && <span>{order.customer_email}</span>}
                  {order.customer_phone && <span>{order.customer_phone}</span>}
                  {order.customer_vat && <span>VAT: <span className={MONO}>{order.customer_vat}</span></span>}
                </div>
              )}
            </div>

            {/* Right: total, actions */}
            <div className="flex items-center gap-4 sm:gap-6 flex-shrink-0">
              {partsSummary && (
                <div className="text-right">
                  <p className="text-xs font-semibold text-mh-muted">Parts</p>
                  <p className="text-sm font-semibold text-mh-graphite">{partsSummary}</p>
                </div>
              )}
              <div className="text-right">
                <p className={`text-lg font-semibold text-mh-graphite whitespace-nowrap ${MONO}`}>
                  {order.total_amount ? formatCurrency(order.total_amount, order.currency || 'EUR') : '—'}
                </p>
                {order.sale_net != null && (
                  <p className="text-xs text-mh-muted">
                    net <span className={MONO}>{formatCurrency(order.sale_net, order.currency || 'EUR')}</span> · {vatLabel(order)}
                  </p>
                )}
                {order.total_with_vat > 0 && (
                  <p className="text-xs text-mh-muted">
                    production cost incl. VAT: <span className={MONO}>{formatCurrency(order.total_with_vat, 'EUR')}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1">
                {/* Expand/collapse button */}
                {partsDetails.length > 0 && (
                  <Button variant="outline" size="sm" className="gap-1 text-xs font-medium" onClick={() => toggleExpand(order.id)} title="Show parts overview">
                    {expandedCards.has(order.id) ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    <span className="hidden sm:inline">Parts</span>
                  </Button>
                )}
                <Button variant="ghost" size="sm" asChild>
                  <Link to={`/dashboard/orders/${order.id}`}>
                    <Eye className="h-4 w-4 mr-1" />
                    <span className="hidden sm:inline">View</span>
                  </Link>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => navigate(`/dashboard/orders/${order.id}`)}>
                      <Eye className="mr-2 h-4 w-4" /> View Details
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => { setSelectedOrder(order); setIsOrderCustomerAssignDialogOpen(true); }}>
                      <UserPlus className="mr-2 h-4 w-4" /> Assign Customer
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>

          {/* Expandable parts overview */}
          {expandedCards.has(order.id) && partsDetails.length > 0 && (() => {
            const pd = partsDetails;
            const currentIdx = partIndexes[order.id] || 0;
            const part = pd[currentIdx] as any;
            const ov = part?.original_values || {};
            const material = shownMaterial(part);
            const process = ov.processLabel || ov.process || part?.process || '';
            const thickness = ov.thickness || part?.thickness || '';
            const surfaceTreatment = ov.surfaceTreatmentLabel || ov.surfaceTreatment || '';
            const tolerance = ov.toleranceLabel || ov.tolerance || '';
            const surfaceRoughness = ov.surfaceRoughnessLabel || ov.surfaceRoughness || '';
            const needsBending = ov.needsBending === true || ov.needsBending === 'true';
            const volume = part?.volume || ov.volume || rfqVolumes[part?.id] || rfqVolumes[orderRfqId];
            const estWeight = volume && material ? calculateWeight(volume, material) : null;
            const partThumb = (part?.id && partThumbnails[part.id]) || (order.rfq_id ? rfqThumbnails[order.rfq_id] : null);
            return (
              <div className="border-t border-mh-rule mt-4 pt-4">
                <div className="flex items-center gap-3">
                  <Button variant="outline" size="sm" className="h-8 w-8 p-0" disabled={pd.length <= 1} onClick={() => navigatePart(order.id, 'prev', pd.length)}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {/* Per-part thumbnail */}
                  <div className="flex-shrink-0 hidden sm:block">
                    {partThumb ? (
                      <Suspense fallback={<div className="h-[128px] w-[128px] rounded-lg bg-mh-paper border border-mh-rule flex items-center justify-center"><div className="animate-spin rounded-full h-3 w-3 border-2 border-mh-rule border-t-mh-teal" /></div>}>
                        <PartThumbnail3D
                          fileUrl={partThumb.url}
                          fileName={partThumb.name}
                          size={128}
                          onMetrics={(m) => {
                            if (part?.id) setRfqVolumes(prev => prev[part.id] ? prev : { ...prev, [part.id]: m.volume });
                          }}
                        />
                      </Suspense>
                    ) : (
                      <div className="h-[128px] w-[128px] rounded-lg bg-mh-paper border border-mh-rule flex flex-col items-center justify-center">
                        <Box className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-mh-graphite truncate">{part?.product_name || part?.name || `Part ${currentIdx + 1}`}</span>
                      <span className={`text-xs text-mh-muted ${MONO}`}>({currentIdx + 1}/{pd.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-mh-muted mt-1">
                      {material && <span><Layers className="h-3 w-3 inline mr-0.5" aria-hidden="true" />{material}</span>}
                      {process && <span>{process}</span>}
                      {thickness && <span>t: {thickness}mm</span>}
                      {part?.quantity > 0 && <span>Qty: {part.quantity}</span>}
                      {part?.dimensions && <span>{part.dimensions.x?.toFixed(1)}x{part.dimensions.y?.toFixed(1)}x{part.dimensions.z?.toFixed(1)}mm</span>}
                      {estWeight != null && estWeight > 0 && <span><Weight className="h-3 w-3 inline mr-0.5" />{formatWeight(estWeight)}</span>}
                    </div>
                    {/* Additional specs row */}
                    <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-mh-muted mt-0.5">
                      {surfaceTreatment && surfaceTreatment !== 'none' && <span>Finish: {surfaceTreatment}</span>}
                      {tolerance && <span>Tol: {tolerance}</span>}
                      {surfaceRoughness && <span>Ra: {surfaceRoughness}</span>}
                      {needsBending && <span className="text-amber-800 font-medium">Bending</span>}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" className="h-8 w-8 p-0" disabled={pd.length <= 1} onClick={() => navigatePart(order.id, 'next', pd.length)}>
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    );
  };

  // ── Pagination (matching customer-side pattern) ────────────
  const renderPagination = () => {
    if (totalItems <= PAGE_SIZE_OPTIONS[0]) return null;

    const pages: (number | 'ellipsis')[] = [];
    if (totalPages <= 7) {
      for (let i = 1; i <= totalPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safePage > 3) pages.push('ellipsis');
      for (let i = Math.max(2, safePage - 1); i <= Math.min(totalPages - 1, safePage + 1); i++) pages.push(i);
      if (safePage < totalPages - 2) pages.push('ellipsis');
      pages.push(totalPages);
    }

    return (
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mt-4 pt-4 border-t border-mh-rule">
        <div className="flex items-center gap-2 text-sm text-mh-muted">
          <span>Show</span>
          <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="h-9 rounded-lg border border-mh-control bg-white px-2 font-mono text-sm text-mh-graphite">
            {PAGE_SIZE_OPTIONS.map((size) => (<option key={size} value={size}>{size}</option>))}
          </select>
          <span>per page ({totalItems} total)</span>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={safePage <= 1}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          {pages.map((page, idx) =>
            page === 'ellipsis' ? (
              <span key={`e-${idx}`} className="px-2 text-mh-muted">...</span>
            ) : (
              <Button key={page} variant={page === safePage ? 'default' : 'outline'} size="sm" className="min-w-[36px] font-mono" onClick={() => setCurrentPage(page)}>
                {page}
              </Button>
            )
          )}
          <Button variant="outline" size="sm" onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={safePage >= totalPages}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  };

  // ── Empty state ────────────────────────────────────────────
  const renderEmptyState = (type: 'rfqs' | 'orders') => (
    <div className={EMPTY}>
      <div className={`${ICON_TILE} mb-4 h-12 w-12`}>
        {type === 'rfqs' ? <FileText className="h-6 w-6" aria-hidden="true" /> : <Package className="h-6 w-6" aria-hidden="true" />}
      </div>
      <h3 className="text-base font-bold text-mh-graphite mb-1">No {type === 'rfqs' ? 'RFQs' : 'orders'} found</h3>
      <p className="text-sm text-mh-muted mb-5 max-w-md">
        {type === 'rfqs'
          ? 'Create a new RFQ to get started with quoting.'
          : 'Orders are created when RFQs are approved.'}
      </p>
      {type === 'rfqs' && (
        <Button onClick={handleOpenCreateRfq} size="sm" className="gap-1.5">
          <Plus className="h-3.5 w-3.5" /> New RFQ
        </Button>
      )}
    </div>
  );

  // ── Loading state ──────────────────────────────────────────
  const renderLoading = () => (
    <div className={`${CARD} flex items-center justify-center py-20`} role="status">
      <div className={SPINNER} />
    </div>
  );

  // ── Tab content ────────────────────────────────────────────
  const renderContent = () => {
    if (loading) return renderLoading();

    if (paginatedItems.length === 0) return renderEmptyState(mainTab);

    return (
      <>
        {mainTab === 'rfqs'
          ? paginatedItems.map((rfq: any) => renderRfqCard(rfq))
          : paginatedItems.map((order: any) => renderOrderCard(order))
        }
        {renderPagination()}
      </>
    );
  };

  const rfqCount = rfqs.length;
  const orderCount = orders.length;

  return (
    <PersistentDashboardLayout>
      <div className="space-y-4">
        {/* Page header */}
        <div className={PAGE_HEAD}>
          <div className="flex items-center gap-3">
            <div>
              <h1 className={PAGE_H1}>
                {mainTab === 'orders' ? t('dash_nav_orders', 'Orders') : t('dash_nav_requests', 'Requests and quotes')}
              </h1>
              <p className={PAGE_LEAD}>
                {mainTab === 'orders'
                  ? t('dash_orders_lead', 'Production orders, their customers and delivery dates.')
                  : t('dash_requests_lead', 'Requests for quotation and the quotes sent for them.')}
              </p>
            </div>
          </div>
          <Button onClick={handleOpenCreateRfq} className="min-h-[40px] gap-1.5 bg-mh-action text-white hover:bg-[#075985]">
            <Plus className="h-4 w-4" aria-hidden="true" /> New RFQ
          </Button>
        </div>

        {/* Content */}
        <div className="space-y-4">
          {/* Filters bar */}
          <div className={`${CARD} p-3 sm:p-4 space-y-3`}>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" aria-hidden="true" />
                <input
                  type="text"
                  placeholder="Search by RFQ number, order ID, title, or customer..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={`${INPUT_FULL} pl-9`}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold text-mh-muted whitespace-nowrap">From</label>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={`${INPUT} min-w-0 flex-1 font-mono sm:flex-none`} />
                <label className="text-xs font-semibold text-mh-muted whitespace-nowrap">To</label>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={`${INPUT} min-w-0 flex-1 font-mono sm:flex-none`} />
              </div>
            </div>
          </div>

          {/* Tabs */}
          {mainTab === 'orders' && <DueThisWeekList orders={partnerView ? orders.map((o: any) => ({ ...o, customer_name: null })) : orders} />}
          <Tabs value={mainTab} onValueChange={(v) => navigate(v === 'orders' ? '/dashboard/orders' : '/dashboard/requests')}>
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <TabsList className="h-auto rounded-lg border border-mh-rule-strong bg-white p-[3px]">
                <TabsTrigger value="rfqs">
                  RFQs
                  {rfqCount > 0 && (
                    <span className="ml-1.5 rounded-full bg-mh-tint px-2 py-0.5 font-mono text-[11px] font-semibold text-mh-teal">{rfqCount}</span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="orders">
                  Orders
                  {orderCount > 0 && (
                    <span className="ml-1.5 rounded-full bg-mh-tint px-2 py-0.5 font-mono text-[11px] font-semibold text-mh-teal">{orderCount}</span>
                  )}
                </TabsTrigger>
              </TabsList>

              {/* Status filter pills for RFQs */}
              {mainTab === 'rfqs' && (
                <div className={SEG}>
                  {(['all', 'draft', 'sent', 'received', 'approved', 'rejected'] as const).map(s => (
                    <button
                      key={s}
                      onClick={() => setStatusFilter(s)}
                      aria-pressed={statusFilter === s}
                      className={`${SEG_BTN} ${statusFilter === s ? SEG_ON : SEG_OFF}`}
                    >
                      {s === 'all' ? 'All' : RFQ_STATUS_CONFIG[s].label}
                    </button>
                  ))}
                </div>
              )}

            </div>

            <div className="mt-4">
              <TabsContent value="rfqs" className="mt-0">{renderContent()}</TabsContent>
              <TabsContent value="orders" className="mt-0">{renderContent()}</TabsContent>
            </div>
          </Tabs>
        </div>
      </div>

      {/* ── Dialogs ────────────────────────────────────────── */}

      {/* New RFQ Dialog */}
      <Dialog open={isRfqDialogOpen} onOpenChange={setIsRfqDialogOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Create New RFQ</DialogTitle>
            <DialogDescription>Enter the details for the new request for quotation.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <label htmlFor="title" className="text-sm font-medium">RFQ Title *</label>
              <Input id="title" name="title" value={newRfq.title} onChange={handleRfqInputChange} placeholder="e.g., Q1 2025 Parts Order" required />
            </div>
            <div className="space-y-2">
              <label htmlFor="customer_id" className="text-sm font-medium">Customer *</label>
              <div className="relative">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                  <Input
                    placeholder="Search by name, company, email, or VAT..."
                    className="pl-10"
                    value={customerSearch}
                    onChange={(e) => {
                      setCustomerSearch(e.target.value);
                      setIsCustomerDropdownOpen(true);
                      if (!e.target.value) {
                        setNewRfq(prev => ({ ...prev, customer_id: '' }));
                      }
                    }}
                    onFocus={() => setIsCustomerDropdownOpen(true)}
                  />
                </div>
                {newRfq.customer_id && (
                  <div className="mt-1.5 flex items-center gap-2 bg-[#EFF6FF] border border-sky-200 rounded-md px-3 py-1.5">
                    <span className="text-sm font-medium text-mh-graphite">{customers.find(c => c.id === newRfq.customer_id)?.company_name}</span>
                    <button type="button" onClick={() => { setNewRfq(prev => ({ ...prev, customer_id: '' })); setCustomerSearch(''); }} className="ml-auto text-sky-600 hover:text-[#075985]"><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                {isCustomerDropdownOpen && !newRfq.customer_id && (
                  <div className="absolute z-50 w-full mt-1 bg-white border border-mh-rule rounded-lg shadow-lg max-h-[240px] overflow-y-auto">
                    {(() => {
                      const q = customerSearch.toLowerCase();
                      const filtered = q
                        ? customers.filter(c =>
                            c.company_name.toLowerCase().includes(q) ||
                            (c.email || '').toLowerCase().includes(q) ||
                            (c.contact_name || '').toLowerCase().includes(q) ||
                            (c.first_name || '').toLowerCase().includes(q) ||
                            (c.last_name || '').toLowerCase().includes(q) ||
                            (c.vat_tax_id || '').toLowerCase().includes(q)
                          )
                        : customers.slice(0, 15);
                      if (filtered.length === 0) {
                        return <div className="px-4 py-3 text-sm text-slate-500">No customers found</div>;
                      }
                      return filtered.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          className="w-full text-left px-4 py-2.5 hover:bg-slate-50 border-b border-mh-rule last:border-b-0 transition-colors"
                          onClick={() => {
                            setNewRfq(prev => ({ ...prev, customer_id: c.id }));
                            setCustomerSearch(c.company_name);
                            setIsCustomerDropdownOpen(false);
                          }}
                        >
                          <p className="text-sm font-medium text-mh-graphite">{c.company_name}</p>
                          <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
                            {c.email && <span>{c.email}</span>}
                            {c.vat_tax_id && <><span className="text-slate-500">|</span><span className="font-mono">{c.vat_tax_id}</span></>}
                          </div>
                        </button>
                      ));
                    })()}
                  </div>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="currency" className="text-sm font-medium">Currency</label>
                <select id="currency" name="currency" value={newRfq.currency} onChange={handleRfqInputChange} className="w-full p-2 border rounded-md">
                  <option value="EUR">EUR</option>
                  <option value="USD">USD</option>
                  <option value="GBP">GBP</option>
                </select>
              </div>
              <div className="space-y-2">
                <label htmlFor="due_date" className="text-sm font-medium">Due Date</label>
                <Input id="due_date" name="due_date" type="date" value={newRfq.due_date} onChange={handleRfqInputChange} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsRfqDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleAddRfq}>Create RFQ</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Customer Assignment Dialogs */}
      <CustomerSearchAssign
        currentCustomerId={selectedRfq?.customer_id}
        onCustomerSelect={handleCustomerAssign}
        isOpen={isCustomerAssignDialogOpen}
        onClose={() => setIsCustomerAssignDialogOpen(false)}
        title="Assign Customer to RFQ"
        description="Search and assign a customer to this RFQ"
      />
      <CustomerSearchAssign
        currentCustomerId={selectedOrder?.customer_id}
        onCustomerSelect={handleOrderCustomerAssign}
        isOpen={isOrderCustomerAssignDialogOpen}
        onClose={() => setIsOrderCustomerAssignDialogOpen(false)}
        title="Assign Customer to Order"
        description="Search and assign a customer to this order"
      />
    </PersistentDashboardLayout>
  );
}
