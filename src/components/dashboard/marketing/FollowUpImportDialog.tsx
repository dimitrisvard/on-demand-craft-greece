import React, { useState, useRef } from 'react';
import Papa from 'papaparse';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ScrollArea } from '@/components/ui/scroll-area';
import { toast } from '@/lib/toast';
import { Upload, GitBranch, Loader2, AlertCircle } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';

// Redesign table look: #F8FAFC uppercase header, 44px hairline rows with hover. The ! utilities override the global
// !important table rules of src/styles/blog-content.css (boxed cells, striping) for this table only.
const DASH_TABLE = "!m-0 !text-sm [&_th]:min-w-0 [&_td]:min-w-0 [&_th]:!h-9 [&_th]:!border-0 [&_th]:!border-b [&_th]:!border-solid [&_th]:!border-mh-rule [&_th]:!bg-mh-paper [&_th]:!px-4 [&_th]:!py-0 [&_th]:!align-middle [&_th]:!text-[11.5px] [&_th]:!font-bold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:!text-mh-muted [&_td]:!border-0 [&_td]:!border-b [&_td]:!border-solid [&_td]:!border-mh-rule [&_td]:!px-4 [&_td]:!py-2.5 [&_td]:!align-middle [&_td]:text-mh-slate [&_tr:nth-child(n)]:!bg-white [&_tbody_tr:nth-child(n):hover]:!bg-mh-paper [&_tbody_tr:last-child_td]:!border-b-0";

interface FollowUpRow {
  recipient_email: string;
  subject: string;
  body: string;
  delay_days: number;
  sequence_number: number;
}

interface Props {
  campaignId: string;
  onImported?: () => void;
}

const FollowUpImportDialog = ({ campaignId, onImported }: Props) => {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<FollowUpRow[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setErrors([]);
    setRows([]);

    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        const parseErrors: string[] = [];
        const parsed: FollowUpRow[] = [];

        result.data.forEach((row, idx) => {
          const email = row['recipient_email'] || row['email'] || row['Email'] || '';
          const subject = row['subject'] || row['Subject'] || '';
          const body = row['body'] || row['Body'] || row['content'] || '';
          const delayDays = parseInt(row['delay_days'] || row['delay'] || '3');
          const seqNum = parseInt(row['sequence_number'] || row['sequence'] || '2');

          if (!email) {
            parseErrors.push(`Row ${idx + 2}: Missing recipient_email`);
            return;
          }
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            parseErrors.push(`Row ${idx + 2}: Invalid email "${email}"`);
            return;
          }
          if (!subject) {
            parseErrors.push(`Row ${idx + 2}: Missing subject`);
            return;
          }
          if (!body) {
            parseErrors.push(`Row ${idx + 2}: Missing body`);
            return;
          }
          if (isNaN(delayDays) || delayDays < 1) {
            parseErrors.push(`Row ${idx + 2}: delay_days must be >= 1`);
            return;
          }
          if (isNaN(seqNum) || seqNum < 2) {
            parseErrors.push(`Row ${idx + 2}: sequence_number must be >= 2 (1 is the initial email)`);
            return;
          }

          parsed.push({
            recipient_email: email,
            subject,
            body,
            delay_days: delayDays,
            sequence_number: seqNum,
          });
        });

        if (parseErrors.length > 0 && parsed.length === 0) {
          setErrors(parseErrors);
        } else {
          if (parseErrors.length > 0) setErrors(parseErrors);
          setRows(parsed);
        }
      },
      error: (err) => {
        setErrors([`Failed to parse CSV: ${err.message}`]);
      },
    });
  };

  const handleImport = async () => {
    if (rows.length === 0) {
      toast.error('No valid rows to import');
      return;
    }

    setIsImporting(true);
    try {
      // Resolve emails to subscriber IDs, validate they exist in this campaign's recipients or subscribers
      const subscriberMap = new Map<string, string>();

      const uniqueEmails = [...new Set(rows.map((r) => r.recipient_email))];

      for (const email of uniqueEmails) {
        const { data: subscriber } = await supabase
          .from('marketing_subscribers')
          .select('id')
          .eq('email', email)
          .maybeSingle();

        if (!subscriber) {
          toast.error(`Email not found in subscribers: ${email}`);
          setIsImporting(false);
          return;
        }
        subscriberMap.set(email, subscriber.id);
      }

      // Insert follow-up records
      const followUps = rows
        .map((row) => {
          const subscriberId = subscriberMap.get(row.recipient_email);
          if (!subscriberId) return null;
          return {
            campaign_id: campaignId,
            subscriber_id: subscriberId,
            custom_subject: row.subject,
            custom_body: row.body,
            sequence_number: row.sequence_number,
            delay_days: row.delay_days,
            status: 'pending',
          };
        })
        .filter(Boolean);

      const { error } = await supabase
        .from('marketing_campaign_recipients')
        .insert(followUps);

      if (error) throw error;

      toast.success(`Imported ${followUps.length} follow-up emails`);
      setOpen(false);
      setRows([]);
      setErrors([]);
      onImported?.();
    } catch (error: any) {
      console.error('Follow-up import error:', error);
      toast.error(`Import failed: ${error.message}`);
    } finally {
      setIsImporting(false);
    }
  };

  const handleClose = () => {
    setOpen(false);
    setRows([]);
    setErrors([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); else setOpen(true); }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <GitBranch className="w-4 h-4 mr-2" /> Import Follow-ups
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-bold text-mh-graphite">
            <GitBranch className="w-5 h-5 text-mh-teal" /> Import Follow-up Emails
          </DialogTitle>
          <DialogDescription>
            Import follow-up emails for existing campaign recipients.
            CSV columns: <code>recipient_email, subject, body, delay_days, sequence_number</code>
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 flex-1 overflow-hidden">
          <div className="p-3 bg-mh-paper border border-mh-rule rounded-lg text-xs text-mh-muted">
            <p className="font-semibold text-mh-graphite mb-1">CSV Format Example:</p>
            <code>recipient_email,subject,body,delay_days,sequence_number</code><br />
            <code>john@example.com,Following up,&lt;p&gt;Hi John...&lt;/p&gt;,3,2</code><br />
            <code>john@example.com,Last check-in,&lt;p&gt;Just checking...&lt;/p&gt;,7,3</code>
          </div>

          <div className="space-y-2">
            <Label>CSV File</Label>
            <div
              className="border-2 border-dashed border-mh-rule-strong bg-mh-paper rounded-lg p-6 text-center cursor-pointer hover:border-mh-teal hover:bg-mh-tint transition-colors"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="w-8 h-8 mx-auto mb-2 text-mh-teal" />
              <p className="text-sm text-mh-muted">Click to upload CSV</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={handleFileChange}
              />
            </div>
          </div>

          {errors.length > 0 && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  {errors.slice(0, 5).map((err, i) => <li key={i}>{err}</li>)}
                  {errors.length > 5 && <li>...and {errors.length - 5} more</li>}
                </ul>
              </AlertDescription>
            </Alert>
          )}

          {rows.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Preview ({rows.length} follow-ups)</Label>
                <span className="text-xs text-mh-muted">Showing first 5</span>
              </div>
              <ScrollArea className="h-[200px] border border-mh-rule rounded-lg">
                <Table className={DASH_TABLE}>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Email</TableHead>
                      <TableHead>Subject</TableHead>
                      <TableHead>Delay</TableHead>
                      <TableHead>Seq #</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.slice(0, 5).map((row, i) => (
                      <TableRow key={i}>
                        <TableCell className="font-mono text-xs">{row.recipient_email}</TableCell>
                        <TableCell className="text-xs max-w-[150px] truncate">{row.subject}</TableCell>
                        <TableCell className="font-mono text-xs">+{row.delay_days} days</TableCell>
                        <TableCell className="font-mono text-xs">#{row.sequence_number}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
            </div>
          )}
        </div>

        <DialogFooter className="mt-4">
          <Button variant="outline" onClick={handleClose}>Cancel</Button>
          <Button
            onClick={handleImport}
            disabled={rows.length === 0 || isImporting}
          >
            {isImporting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Import {rows.length > 0 ? `(${rows.length} follow-ups)` : ''}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default FollowUpImportDialog;
