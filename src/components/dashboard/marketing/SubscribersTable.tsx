import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { toast } from '@/lib/toast';
import { Upload, Download, Trash2, Search, Loader2 } from 'lucide-react';
import Papa, { ParseResult } from 'papaparse';
import AddSubscriberDialog from './AddSubscriberDialog';

// Redesign status pills: tinted background + dot + the existing word.
const PILL = "gap-1.5 rounded-full border-transparent font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-['']";
const PILL_OK = `${PILL} bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]`;
const PILL_BAD = `${PILL} bg-[#FEF2F2] text-mh-problem hover:bg-[#FEF2F2]`;
const PILL_WARN = `${PILL} bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]`;
const PILL_INFO = `${PILL} bg-mh-tint text-mh-teal hover:bg-mh-tint`;
const PILL_NEUTRAL = `${PILL} bg-mh-desk text-mh-slate hover:bg-mh-desk`;

// Redesign table look: #F8FAFC uppercase header, 44px hairline rows with hover. The ! utilities override the global
// !important table rules of src/styles/blog-content.css (boxed cells, striping) for this table only.
const DASH_TABLE = "!m-0 !text-sm [&_th]:min-w-0 [&_td]:min-w-0 [&_th]:!h-9 [&_th]:!border-0 [&_th]:!border-b [&_th]:!border-solid [&_th]:!border-mh-rule [&_th]:!bg-mh-paper [&_th]:!px-4 [&_th]:!py-0 [&_th]:!align-middle [&_th]:!text-[11.5px] [&_th]:!font-bold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:!text-mh-muted [&_td]:!border-0 [&_td]:!border-b [&_td]:!border-solid [&_td]:!border-mh-rule [&_td]:!px-4 [&_td]:!py-2.5 [&_td]:!align-middle [&_td]:text-mh-slate [&_tr:nth-child(n)]:!bg-white [&_tbody_tr:nth-child(n):hover]:!bg-mh-paper [&_tbody_tr:last-child_td]:!border-b-0";

// Define the type to match Supabase's generated type for marketing_subscribers
interface Subscriber {
  id: string;
  email: string;
  name: string | null;
  tags: any | null; // Using any for JSON type flexibility
  status: string | null;
  created_at: string;
  updated_at: string;
}

const SubscribersTable = () => {
  const [search, setSearch] = useState('');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [listName, setListName] = useState('');
  const queryClient = useQueryClient();

  // Fetch subscribers
  const { data: subscribers, isLoading } = useQuery({
    queryKey: ['subscribers'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('marketing_subscribers')
        .select('*')
        .not('tags', 'cs', '["_csv_only"]')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return data as Subscriber[];
    },
  });

  // Import mutation
  const importMutation = useMutation({
    mutationFn: async (rows: any[]) => {
      // Format data for insertion
      const formattedData = rows.map((row) => {
        // Handle tags properly - they should be an array of strings for JSONB
        let rowTags: string[] = [];
        
        // Handle CSV tags which might be comma separated string or array
        const rawTags = row.tags || row.Tags || row.TAGS;
        
        if (Array.isArray(rawTags)) {
            rowTags = rawTags;
        } else if (typeof rawTags === 'string') {
            rowTags = rawTags.split(',').map((t: string) => t.trim()).filter(Boolean);
        }

        // Add list name to tags if provided
        if (listName && !rowTags.includes(listName)) {
            rowTags.push(listName);
        }
        
        return {
            email: row.email || row.Email || row['E-mail'] || row['e-mail'],
            name: row.name || row.Name || row['Full Name'],
            tags: rowTags, // Pass as array, Supabase handles conversion to JSONB
            status: 'active',
        };
      }).filter(row => row.email); // Ensure email exists

      const { error } = await supabase
        .from('marketing_subscribers')
        .upsert(formattedData, { onConflict: 'email', ignoreDuplicates: false });

      if (error) throw error;
      return formattedData.length;
    },
    onSuccess: (count) => {
      queryClient.invalidateQueries({ queryKey: ['subscribers'] });
      setIsImportOpen(false);
      toast.success(`Successfully imported ${count} subscribers`);
      setImporting(false);
      setListName(''); // Clear list name after successful import
    },
    onError: (error) => {
      console.error('Import error:', error);
      toast.error('Failed to import subscribers');
      setImporting(false);
    },
  });

  // Delete mutation
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('marketing_subscribers')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['subscribers'] });
      toast.success('Subscriber removed');
    },
  });

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setImporting(true);
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header) => header.trim(), // Trim headers to avoid mismatch
      complete: (results: ParseResult<any>) => {
        if (results.errors.length > 0) {
            console.warn("CSV Parse Warnings:", results.errors);
            // Filter out duplicate header errors if they are not critical
            // Using loose comparison for error codes as types might vary
            const criticalErrors = results.errors.filter((e: any) => e.code !== 'TooManyFields' && e.code !== 'NotEnoughFields');
            if(criticalErrors.length > 0) {
                 toast.warning(`CSV parsed with ${criticalErrors.length} warnings. check console.`);
            }
        }
        importMutation.mutate(results.data);
      },
      error: (error) => {
        console.error('CSV Parse Error:', error);
        toast.error('Failed to parse CSV file');
        setImporting(false);
      },
    });
  };

  const filteredSubscribers = subscribers?.filter(sub => 
    sub.email.toLowerCase().includes(search.toLowerCase()) || 
    (sub.name && sub.name.toLowerCase().includes(search.toLowerCase()))
  ) || [];

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-mh-teal" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-mh-rule bg-white p-3">
        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search className="absolute left-3 top-3 h-4 w-4 text-mh-muted" />
          <Input
            placeholder="Search subscribers..."
            className="h-10 rounded-lg pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <AddSubscriberDialog />
          <Dialog open={isImportOpen} onOpenChange={setIsImportOpen}>
            <DialogTrigger asChild>
              <Button variant="outline" className="h-10 rounded-lg border-mh-rule-strong font-semibold text-mh-graphite">
                <Upload className="mr-2 h-4 w-4" /> Import CSV
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Import Subscribers</DialogTitle>
                <DialogDescription>
                  Upload a CSV file with columns: email, name (optional), tags (optional).
                </DialogDescription>
              </DialogHeader>
              <div className="grid gap-4 py-4">
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="listName" className="text-right">
                    List Name
                  </Label>
                  <Input
                    id="listName"
                    placeholder="e.g. Newsletter Jan 2025"
                    value={listName}
                    onChange={(e) => setListName(e.target.value)}
                    className="col-span-3"
                  />
                </div>
                <div className="grid grid-cols-4 items-center gap-4">
                  <Label htmlFor="csv" className="text-right">
                    CSV File
                  </Label>
                  <Input
                    id="csv"
                    type="file"
                    accept=".csv"
                    onChange={handleFileUpload}
                    className="col-span-3"
                    disabled={importing}
                  />
                </div>
              </div>
              <DialogFooter>
                 {importing && <span className="text-sm text-mh-muted flex items-center"><Loader2 className="mr-2 h-3 w-3 animate-spin"/> Importing...</span>}
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="overflow-hidden rounded-[10px] border border-mh-rule bg-white">
        <Table className={DASH_TABLE}>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Tags</TableHead>
              <TableHead className="!text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredSubscribers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-mh-muted">
                  No subscribers found.
                </TableCell>
              </TableRow>
            ) : (
              filteredSubscribers.map((subscriber) => (
                <TableRow key={subscriber.id}>
                  <TableCell className="font-semibold !text-mh-graphite">{subscriber.name || '-'}</TableCell>
                  <TableCell className="font-mono text-[13px]">{subscriber.email}</TableCell>
                  <TableCell>
                    <Badge variant={subscriber.status === 'active' ? 'default' : 'secondary'} className={subscriber.status === 'active' ? PILL_OK : PILL_NEUTRAL}>
                      {subscriber.status}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {/* Handle JSONB tags which might be string or array */}
                      {Array.isArray(subscriber.tags) && subscriber.tags.map((tag: string, i: number) => (
                        <Badge key={i} variant="outline" className="rounded-md border-mh-rule bg-mh-paper text-xs font-semibold text-mh-slate">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="!text-right">
                    <Button 
                        variant="ghost" 
                        size="icon" 
                        onClick={() => {
                            if(confirm('Are you sure you want to delete this subscriber?')) {
                                deleteMutation.mutate(subscriber.id);
                            }
                        }}
                    >
                      <Trash2 className="h-4 w-4 text-mh-problem" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <div className="text-sm text-mh-muted text-center">
        Showing {filteredSubscribers.length} of {subscribers?.length || 0} subscribers
      </div>
    </div>
  );
};

export default SubscribersTable;
