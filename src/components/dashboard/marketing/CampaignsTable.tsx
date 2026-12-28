import React, { useState } from 'react';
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
import { Badge } from '@/components/ui/badge';
import { toast } from '@/lib/toast';
import { Edit, Trash2, Send, Loader2, Play, Eye } from 'lucide-react';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import CampaignProgress from './CampaignProgress';
import CampaignImportDialog from './CampaignImportDialog';
import { campaignSendMessage, startCampaignSend } from '@/utils/campaignSend';

// Redesign status pills: tinted background + dot + the existing word.
const PILL = "gap-1.5 rounded-full border-transparent font-bold before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-['']";
const PILL_OK = `${PILL} bg-[#ECFDF5] text-mh-ok hover:bg-[#ECFDF5]`;
const PILL_BAD = `${PILL} bg-[#FEF2F2] text-mh-problem hover:bg-[#FEF2F2]`;
const PILL_WARN = `${PILL} bg-[#FFFBEB] text-[#92400E] hover:bg-[#FFFBEB]`;
const PILL_INFO = `${PILL} bg-mh-tint text-mh-teal hover:bg-mh-tint`;
const PILL_NEUTRAL = `${PILL} bg-mh-desk text-mh-slate hover:bg-mh-desk`;
const CAMPAIGN_STATUS_PILL: Record<string, string> = { sent: PILL_OK, draft: PILL_NEUTRAL, scheduled: PILL_INFO, sending: PILL_WARN };

// Redesign table look: #F8FAFC uppercase header, 44px hairline rows with hover. The ! utilities override the global
// !important table rules of src/styles/blog-content.css (boxed cells, striping) for this table only.
const DASH_TABLE = "!m-0 !text-sm [&_th]:min-w-0 [&_td]:min-w-0 [&_th]:!h-9 [&_th]:!border-0 [&_th]:!border-b [&_th]:!border-solid [&_th]:!border-mh-rule [&_th]:!bg-mh-paper [&_th]:!px-4 [&_th]:!py-0 [&_th]:!align-middle [&_th]:!text-[11.5px] [&_th]:!font-bold [&_th]:uppercase [&_th]:tracking-[0.05em] [&_th]:!text-mh-muted [&_td]:!border-0 [&_td]:!border-b [&_td]:!border-solid [&_td]:!border-mh-rule [&_td]:!px-4 [&_td]:!py-2.5 [&_td]:!align-middle [&_td]:text-mh-slate [&_tr:nth-child(n)]:!bg-white [&_tbody_tr:nth-child(n):hover]:!bg-mh-paper [&_tbody_tr:last-child_td]:!border-b-0";

interface Campaign {
  id: string;
  name: string;
  subject_a: string;
  status: 'draft' | 'scheduled' | 'sending' | 'sent' | 'cancelled';
  scheduled_at: string | null;
  created_at: string;
  sent_count: number;
  target_tags?: string[];
}

const CampaignsTable = () => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: campaigns, isLoading } = useQuery({
    queryKey: ['campaigns'],
    queryFn: async () => {
      // Fetch all subscribers to calculate target counts locally
      const { data: subscribers } = await supabase
        .from('marketing_subscribers')
        .select('id, tags, status');

      const { data, error } = await supabase
        .from('marketing_campaigns')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      return data?.map(c => {
        let recipientCount = 0;
        const targetTags = c.target_tags || [];
        
        if (!subscribers) {
             recipientCount = 0;
        } else if (!targetTags || targetTags.length === 0) {
             // If no tags, assume all active subscribers (or all subscribers depending on logic, usually active)
             recipientCount = subscribers.filter(s => s.status === 'active').length;
        } else {
             recipientCount = subscribers.filter(s => {
                if (s.status !== 'active') return false;
                const subTags = Array.isArray(s.tags) ? s.tags : [];
                return targetTags.some((tag: string) => subTags.includes(tag));
             }).length;
        }
        
        // Ensure recipient count is at least sent_count to avoid > 100% if subscribers were deleted
        recipientCount = Math.max(recipientCount, c.sent_count || 0);
        
        return { ...c, total_recipients: recipientCount };
      }) as (Campaign & { total_recipients: number })[];
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('marketing_campaigns')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      toast.success('Campaign deleted');
    },
  });

  const sendMutation = useMutation({
    mutationFn: async (id: string) => {
        // The Worker route first; the edge function only as its fallback (src/utils/campaignSend.ts)
        return startCampaignSend(id);
    },
    onSuccess: (result) => {
        queryClient.invalidateQueries({ queryKey: ['campaigns'] });
        const message = campaignSendMessage(result, 'table');
        if (message.kind === 'success') toast.success(message.text);
        else toast.error(message.text);
    },
    onError: (error) => {
        console.error("Send error:", error);
        toast.error("Failed to start sending");
    }
  });

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-mh-teal" />
      </div>
    );
  }

  const getStatusColor = (status: string) => {
    switch (status) {
        case 'sent': return 'default'; // primary/black
        case 'draft': return 'secondary'; // gray
        case 'scheduled': return 'outline';
        case 'sending': return 'destructive'; // Or warning color
        default: return 'secondary';
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <CampaignImportDialog onImported={() => queryClient.invalidateQueries({ queryKey: ['campaigns'] })} />
      </div>
      <div className="overflow-hidden rounded-[10px] border border-mh-rule bg-white">
      <Table className={DASH_TABLE}>
        <TableHeader>
          <TableRow>
            <TableHead className="w-[50px]">#</TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Subject</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Scheduled / Sent</TableHead>
            <TableHead>Stats</TableHead>
            <TableHead className="!text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {campaigns?.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="text-center py-8 text-mh-muted">
                No campaigns found. Create your first one!
              </TableCell>
            </TableRow>
          ) : (
            campaigns?.map((campaign, idx) => (
              <TableRow key={campaign.id}>
                <TableCell className="font-mono text-mh-muted text-sm">{idx + 1}</TableCell>
                <TableCell className="font-semibold !text-mh-graphite">{campaign.name}</TableCell>
                <TableCell className="max-w-[200px] truncate" title={campaign.subject_a}>
                    {campaign.subject_a}
                </TableCell>
                <TableCell className="w-[200px]">
                    {(campaign.status === 'sending' || campaign.status === 'sent') ? (
                        <CampaignProgress 
                            campaignId={campaign.id} 
                            totalRecipients={campaign.total_recipients || 100} 
                            initialSentCount={campaign.sent_count}
                            status={campaign.status}
                        />
                    ) : (
                        <Badge variant={getStatusColor(campaign.status) as any} className={CAMPAIGN_STATUS_PILL[campaign.status] ?? PILL_NEUTRAL}>
                            {campaign.status}
                        </Badge>
                    )}
                </TableCell>
                <TableCell className="whitespace-nowrap font-mono text-xs">
                    {campaign.scheduled_at 
                        ? format(new Date(campaign.scheduled_at), 'PPP p') 
                        : (campaign.status === 'sent' ? 'Completed' : '-')}
                </TableCell>
                <TableCell>
                    <div className="flex flex-col font-mono text-xs">
                        <span>{campaign.sent_count} Sent</span>
                        {/* Can add Open/Click rates here later */}
                    </div>
                </TableCell>
                <TableCell className="!text-right">
                  <div className="flex justify-end gap-2">
                    <Button 
                        variant="ghost" 
                        size="icon" 
                        title="View Details"
                        onClick={() => navigate(`/dashboard/email-marketing/campaigns/${campaign.id}`)}
                    >
                        <Eye className="h-4 w-4" />
                    </Button>

                    {campaign.status === 'draft' && (
                        <Button 
                            variant="outline" 
                            size="sm"
                            title="Send Now"
                            onClick={() => {
                                if(confirm('Are you sure you want to send this campaign now?')) {
                                    sendMutation.mutate(campaign.id);
                                }
                            }}
                        >
                            <Send className="h-4 w-4" />
                        </Button>
                    )}
                     <Button 
                        variant="ghost" 
                        size="icon" 
                        title="Delete"
                        onClick={() => {
                            if(confirm('Are you sure you want to delete this campaign?')) {
                                deleteMutation.mutate(campaign.id);
                            }
                        }}
                    >
                      <Trash2 className="h-4 w-4 text-mh-problem" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
      </div>
    </div>
  );
};

export default CampaignsTable;
