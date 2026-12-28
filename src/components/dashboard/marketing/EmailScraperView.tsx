import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fetchWithAuth } from '@/utils/apiAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/lib/toast';
import { Globe, Search, UserPlus, Loader2, Trash2, Upload, CheckCircle2 } from 'lucide-react';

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

interface ScrapeResult {
  url: string;
  status: 'success' | 'error' | 'no_emails' | 'pending';
  emails: string[];
  companyName: string | null;
  error?: string;
  added?: boolean;
}

const EmailScraperView = () => {
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [singleUrl, setSingleUrl] = useState('');
  const [bulkUrls, setBulkUrls] = useState('');
  const [results, setResults] = useState<ScrapeResult[]>([]);
  const queryClient = useQueryClient();

  const bulkUrlList = bulkUrls
    .split('\n')
    .map(u => u.trim())
    .filter(u => u.length > 0);

  // Scrape mutation
  const scrapeMutation = useMutation({
    mutationFn: async (urls: string[]) => {
      // Normalize URLs - add https:// if missing
      const normalizedUrls = urls.map(url => {
        if (!url.startsWith('http://') && !url.startsWith('https://')) {
          return 'https://' + url;
        }
        return url;
      });

      const response = await fetchWithAuth('/api/scrape-website', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: normalizedUrls }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Scrape request failed');
      }

      return response.json();
    },
    onSuccess: (data) => {
      setResults(data.results);
      const found = data.results.filter(
        (r: ScrapeResult) => r.status === 'success' && r.emails.length > 0
      );
      if (found.length > 0) {
        toast.success(`Found emails on ${found.length} of ${data.results.length} website(s)`);
      } else {
        toast.info('No emails found on the scanned website(s)');
      }
    },
    onError: (error: Error) => {
      toast.error('Scraping failed: ' + error.message);
    },
  });

  // Add to contacts mutation
  const addContactMutation = useMutation({
    mutationFn: async (result: ScrapeResult) => {
      let hostname = '';
      try {
        hostname = new URL(result.url).hostname.replace(/^www\./, '');
      } catch {
        hostname = 'unknown';
      }

      for (const email of result.emails) {
        // Check if subscriber already exists
        const { data: existing } = await supabase
          .from('marketing_subscribers')
          .select('id')
          .eq('email', email)
          .maybeSingle();

        if (existing) {
          toast.info(`${email} already exists in subscribers`);
          continue;
        }

        const { error } = await supabase
          .from('marketing_subscribers')
          .insert({
            email,
            name: result.companyName || null,
            tags: ['scraped', hostname],
            status: 'active',
          });

        if (error) throw error;
      }
    },
    onSuccess: (_, result) => {
      queryClient.invalidateQueries({ queryKey: ['subscribers'] });
      // Mark as added in local state
      setResults(prev =>
        prev.map(r => (r.url === result.url ? { ...r, added: true } : r))
      );
      toast.success('Contact(s) added to subscribers');
    },
    onError: (error: Error) => {
      toast.error('Failed to add contact: ' + error.message);
    },
  });

  const handleSingleScan = () => {
    if (!singleUrl.trim()) return;
    scrapeMutation.mutate([singleUrl.trim()]);
  };

  const handleBulkScan = () => {
    if (bulkUrlList.length === 0) return;
    if (bulkUrlList.length > 25) {
      toast.error('Maximum 25 URLs at a time');
      return;
    }
    scrapeMutation.mutate(bulkUrlList);
  };

  const handleAddAll = async () => {
    const successResults = results.filter(
      r => r.status === 'success' && r.emails.length > 0 && !r.added
    );
    for (const result of successResults) {
      await addContactMutation.mutateAsync(result);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && mode === 'single') {
      e.preventDefault();
      handleSingleScan();
    }
  };

  const successCount = results.filter(r => r.status === 'success').length;
  const totalEmails = results.reduce((sum, r) => sum + r.emails.length, 0);
  const addableResults = results.filter(
    r => r.status === 'success' && r.emails.length > 0 && !r.added
  );

  return (
    <div className="space-y-4">
      {/* Input Section */}
      <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
        <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
          <CardTitle className="flex items-center gap-2 text-base font-bold text-mh-graphite">
            <Globe className="h-5 w-5 text-mh-teal" />
            Website Email Scraper
          </CardTitle>
          <CardDescription>
            Enter website URLs to find company email addresses and names. Tip: try /contact or /about pages for best results.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-4 sm:p-5">
          {/* Mode Toggle */}
          <div className="flex gap-2">
            <Button
              variant={mode === 'single' ? 'default' : 'outline'}
              size="sm"
              className={`h-9 rounded-lg font-semibold ${mode === 'single' ? 'bg-mh-teal text-white hover:bg-[#075985]' : 'border-mh-rule-strong text-mh-graphite'}`}
              onClick={() => setMode('single')}
            >
              <Search className="mr-2 h-4 w-4" />
              Single URL
            </Button>
            <Button
              variant={mode === 'bulk' ? 'default' : 'outline'}
              size="sm"
              className={`h-9 rounded-lg font-semibold ${mode === 'bulk' ? 'bg-mh-teal text-white hover:bg-[#075985]' : 'border-mh-rule-strong text-mh-graphite'}`}
              onClick={() => setMode('bulk')}
            >
              <Upload className="mr-2 h-4 w-4" />
              Bulk Import
            </Button>
          </div>

          {mode === 'single' ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="flex-1">
                <Input
                  className="h-10 rounded-lg font-mono text-sm"
                  placeholder="https://example.com/contact"
                  value={singleUrl}
                  onChange={e => setSingleUrl(e.target.value)}
                  onKeyDown={handleKeyDown}
                />
              </div>
              <Button
                className="h-10 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]"
                onClick={handleSingleScan}
                disabled={!singleUrl.trim() || scrapeMutation.isPending}
              >
                {scrapeMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Search className="mr-2 h-4 w-4" />
                )}
                Scan Website
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <Label htmlFor="bulk-urls" className="font-semibold text-mh-graphite">
                  Paste URLs (one per line)
                  {bulkUrlList.length > 0 && (
                    <Badge variant="secondary" className="ml-2 rounded-full bg-mh-tint font-mono text-mh-teal hover:bg-mh-tint">
                      {bulkUrlList.length} URL{bulkUrlList.length !== 1 ? 's' : ''}
                    </Badge>
                  )}
                </Label>
                <Textarea
                  id="bulk-urls"
                  placeholder={"https://company1.com/contact\nhttps://company2.com/about\nhttps://company3.com"}
                  value={bulkUrls}
                  onChange={e => setBulkUrls(e.target.value)}
                  rows={6}
                  className="mt-1.5 rounded-lg font-mono text-sm"
                />
              </div>
              <Button
                className="h-10 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]"
                onClick={handleBulkScan}
                disabled={bulkUrlList.length === 0 || scrapeMutation.isPending}
              >
                {scrapeMutation.isPending ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Search className="mr-2 h-4 w-4" />
                )}
                Scan All ({bulkUrlList.length})
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Results Section */}
      {results.length > 0 && (
        <Card className="overflow-hidden rounded-[10px] border-mh-rule shadow-none">
          <CardHeader className="border-b border-mh-rule p-4 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="text-base font-bold text-mh-graphite">Scan Results</CardTitle>
                <CardDescription>
                  Found {totalEmails} email{totalEmails !== 1 ? 's' : ''} across {successCount} website{successCount !== 1 ? 's' : ''}
                </CardDescription>
              </div>
              <div className="flex gap-2">
                {addableResults.length > 0 && (
                  <Button
                    onClick={handleAddAll}
                    disabled={addContactMutation.isPending}
                    size="sm"
                    className="h-9 rounded-lg bg-mh-teal font-bold text-white hover:bg-[#075985]"
                  >
                    {addContactMutation.isPending ? (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    ) : (
                      <UserPlus className="mr-2 h-4 w-4" />
                    )}
                    Add All to Contacts ({addableResults.length})
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 rounded-lg border-mh-rule-strong font-semibold text-mh-graphite"
                  onClick={() => setResults([])}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Clear
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent className="overflow-x-auto p-0">
            <Table className={DASH_TABLE}>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[250px]">Website</TableHead>
                  <TableHead>Company Name</TableHead>
                  <TableHead>Emails Found</TableHead>
                  <TableHead className="w-[100px]">Status</TableHead>
                  <TableHead className="w-[150px] !text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {results.map((result, index) => (
                  <TableRow key={index}>
                    <TableCell className="font-mono text-xs truncate max-w-[250px]" title={result.url}>
                      {result.url}
                    </TableCell>
                    <TableCell>
                      {result.companyName || <span className="text-mh-muted">—</span>}
                    </TableCell>
                    <TableCell>
                      {result.emails.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {result.emails.map((email, i) => (
                            <Badge key={i} variant="secondary" className="rounded-md bg-mh-desk font-mono text-xs font-medium text-mh-slate hover:bg-mh-desk">
                              {email}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-mh-muted text-sm">None</span>
                      )}
                    </TableCell>
                    <TableCell>
                      {result.status === 'success' && (
                        <Badge className={`${PILL_OK} dark:bg-green-900 dark:text-green-200`}>
                          Found
                        </Badge>
                      )}
                      {result.status === 'no_emails' && (
                        <Badge variant="secondary" className={PILL_NEUTRAL}>No emails</Badge>
                      )}
                      {result.status === 'error' && (
                        <Badge variant="destructive" title={result.error} className={PILL_BAD}>
                          Error
                        </Badge>
                      )}
                      {result.status === 'pending' && (
                        <Badge variant="outline" className="gap-1 rounded-full border-transparent bg-mh-tint font-bold text-mh-teal">
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                          Scanning
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="!text-right">
                      {result.status === 'success' && result.emails.length > 0 && (
                        result.added ? (
                          <Badge className="rounded-full border-transparent bg-[#ECFDF5] font-bold text-mh-ok hover:bg-[#ECFDF5] dark:bg-green-900 dark:text-green-200">
                            <CheckCircle2 className="mr-1 h-3 w-3" />
                            Added
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 rounded-lg border-mh-rule-strong font-semibold text-mh-graphite"
                            onClick={() => addContactMutation.mutate(result)}
                            disabled={addContactMutation.isPending}
                          >
                            <UserPlus className="mr-1 h-3 w-3" />
                            Add
                          </Button>
                        )
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default EmailScraperView;
